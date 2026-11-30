// Lõi bán hàng Puni Store — toàn bộ thao tác tiền/kho nằm ở đây, handler Discord chỉ gọi vào.
// Luật fail-closed (Bộ luật khi code):
//  - Trừ tiền + trừ kho + tạo đơn chạy trong MỘT transaction Serializable: bất kỳ lớp nào
//    trượt (thiếu dư, thiếu kho, variant tắt...) là rollback toàn bộ — không đơn dở, không trừ nửa vời.
//  - Trừ số dư bằng updateMany có điều kiện balanceVnd >= total (điều kiện nằm trong WHERE,
//    DB tự khoá dòng) — không đọc số dư rồi trừ ở tầng ứng dụng.
//  - Chiếm kho bằng updateMany có điều kiện status = AVAILABLE: 2 người mua cùng lúc thì
//    đúng 1 người chiếm được StockItem, không bao giờ giao trùng.
//  - Không có nhánh "lỗi thì vẫn giao hàng / vẫn cộng tiền": lỗi là ném ShopError và dừng.
import type { PrismaClient } from "@prisma/client";
import { decryptSecret, encryptSecret } from "./secret-box";
import { makeOrderCode } from "./format";

export type ShopErrorCode =
  | "INVALID_INPUT"
  | "USER_NOT_FOUND"
  | "VARIANT_NOT_FOUND"
  | "VARIANT_INACTIVE"
  | "INSUFFICIENT_BALANCE"
  | "OUT_OF_STOCK"
  | "BALANCE_WOULD_GO_NEGATIVE";

export class ShopError extends Error {
  code: ShopErrorCode;
  constructor(code: ShopErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const MAX_QTY_PER_ORDER = 10;

export async function ensureUser(
  db: PrismaClient,
  discordId: string,
  username: string,
  globalName?: string | null,
) {
  return db.discordUser.upsert({
    where: { id: discordId },
    create: { id: discordId, username, globalName: globalName ?? null },
    update: { username, globalName: globalName ?? undefined },
  });
}

export interface CatalogVariant {
  id: string;
  name: string;
  priceVnd: bigint;
  available: number;
}
export interface CatalogProduct {
  id: string;
  name: string;
  description: string | null;
  categoryName: string | null;
  variants: CatalogVariant[];
}

/** Danh mục đang bán: sản phẩm + variant active, kèm số kho AVAILABLE từng variant. */
export async function listCatalog(db: PrismaClient): Promise<CatalogProduct[]> {
  const products = await db.product.findMany({
    where: { active: true },
    orderBy: [{ name: "asc" }],
    include: {
      category: true,
      variants: {
        where: { active: true },
        orderBy: [{ createdAt: "asc" }],
        include: { _count: { select: { stock: { where: { status: "AVAILABLE" } } } } },
      },
    },
  });
  return products.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    categoryName: p.category?.name ?? null,
    variants: p.variants.map((v) => ({
      id: v.id,
      name: v.name,
      priceVnd: v.priceVnd,
      available: v._count.stock,
    })),
  }));
}

export async function getProductDetail(db: PrismaClient, productId: string): Promise<CatalogProduct | null> {
  const all = await listCatalog(db);
  return all.find((p) => p.id === productId) ?? null;
}

export interface PurchaseResult {
  orderCode: string;
  productName: string;
  variantName: string;
  quantity: number;
  unitVnd: bigint;
  totalVnd: bigint;
  balanceAfter: bigint;
  /** Dữ liệu stock đã giải mã để giao cho khách — mỗi phần tử là 1 StockItem. */
  deliveryItems: string[];
}

/**
 * Mua hàng bằng số dư. Toàn bộ trong 1 transaction Serializable.
 * Thứ tự lớp bảo vệ: validate đầu vào → variant tồn tại + active + product active →
 * chiếm kho (điều kiện AVAILABLE) → trừ tiền (điều kiện đủ dư) → tạo đơn DELIVERED + sổ cái.
 * Chiếm kho trước trừ tiền để ca tranh kho fail sớm; rollback lo phần còn lại.
 */
export async function purchase(
  db: PrismaClient,
  input: { userId: string; username: string; globalName?: string | null; variantId: string; quantity: number },
): Promise<PurchaseResult> {
  // Serializable có thể bị Postgres huỷ 1 phía khi 2 giao dịch tranh cùng kho (P2034).
  // Thử lại tối đa 3 lần: lần chạy lại sẽ thấy kho/số dư MỚI và fail-closed đúng lý do
  // (OUT_OF_STOCK / INSUFFICIENT_BALANCE) thay vì lộ lỗi thô của DB cho khách.
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await attemptPurchase(db, input);
    } catch (err) {
      lastErr = err;
      const code = (err as { code?: string })?.code;
      if (code !== "P2034") throw err;
    }
  }
  throw lastErr;
}

async function attemptPurchase(
  db: PrismaClient,
  input: { userId: string; username: string; globalName?: string | null; variantId: string; quantity: number },
): Promise<PurchaseResult> {
  const qty = input.quantity;
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_ORDER) {
    throw new ShopError("INVALID_INPUT", `Số lượng phải từ 1 đến ${MAX_QTY_PER_ORDER}`);
  }
  if (!input.variantId) throw new ShopError("INVALID_INPUT", "Thiếu variant");

  return db.$transaction(
    async (tx) => {
      const user = await ensureUser(tx as unknown as PrismaClient, input.userId, input.username, input.globalName);

      const variant = await tx.variant.findUnique({
        where: { id: input.variantId },
        include: { product: true },
      });
      if (!variant) throw new ShopError("VARIANT_NOT_FOUND", "Sản phẩm không tồn tại");
      if (!variant.active || !variant.product.active) {
        throw new ShopError("VARIANT_INACTIVE", "Sản phẩm đang tạm ngừng bán");
      }
      const total = variant.priceVnd * BigInt(qty);

      // Tạo đơn PENDING trước để có seq + code (rollback sẽ xoá luôn nếu các lớp sau trượt).
      const order = await tx.order.create({
        data: {
          code: `PENDING-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          userId: user.id,
          status: "PENDING",
          totalVnd: total,
        },
      });
      const orderCode = makeOrderCode(order.seq);

      // Chiếm kho: chỉ lấy đúng các StockItem còn AVAILABLE.
      const candidates = await tx.stockItem.findMany({
        where: { variantId: variant.id, status: "AVAILABLE" },
        orderBy: { createdAt: "asc" },
        take: qty,
        select: { id: true, dataEnc: true },
      });
      if (candidates.length < qty) {
        throw new ShopError("OUT_OF_STOCK", `Kho chỉ còn ${candidates.length} — không đủ ${qty} bạn cần`);
      }
      const claimed = await tx.stockItem.updateMany({
        where: { id: { in: candidates.map((c) => c.id) }, status: "AVAILABLE" },
        data: { status: "SOLD", orderId: order.id },
      });
      if (claimed.count !== qty) {
        throw new ShopError("OUT_OF_STOCK", "Kho vừa có người mua trước — thử lại giúp mình");
      }

      // Trừ tiền: điều kiện đủ dư nằm ngay trong WHERE.
      const debited = await tx.discordUser.updateMany({
        where: { id: user.id, balanceVnd: { gte: total } },
        data: { balanceVnd: { decrement: total } },
      });
      if (debited.count !== 1) {
        const fresh = await tx.discordUser.findUnique({ where: { id: user.id }, select: { balanceVnd: true } });
        throw new ShopError(
          "INSUFFICIENT_BALANCE",
          `Số dư không đủ: cần ${total.toString()}đ, bạn có ${(fresh?.balanceVnd ?? 0n).toString()}đ`,
        );
      }
      const after = await tx.discordUser.findUnique({ where: { id: user.id }, select: { balanceVnd: true } });

      const deliveryPlain = candidates.map((c) => decryptSecret(c.dataEnc));
      await tx.orderItem.create({
        data: {
          orderId: order.id,
          variantId: variant.id,
          productName: variant.product.name,
          variantName: variant.name,
          priceVnd: variant.priceVnd,
          quantity: qty,
          deliveryData: encryptSecret(deliveryPlain.join("\n")),
        },
      });
      await tx.order.update({
        where: { id: order.id },
        data: { code: orderCode, status: "DELIVERED" },
      });
      await tx.balanceLog.create({
        data: {
          userId: user.id,
          kind: "PURCHASE",
          deltaVnd: -total,
          balanceAfter: after!.balanceVnd,
          orderCode,
        },
      });

      return {
        orderCode,
        productName: variant.product.name,
        variantName: variant.name,
        quantity: qty,
        unitVnd: variant.priceVnd,
        totalVnd: total,
        balanceAfter: after!.balanceVnd,
        deliveryItems: deliveryPlain,
      };
    },
    { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
  );
}

export interface MyOrder {
  code: string;
  status: string;
  totalVnd: bigint;
  createdAt: Date;
  items: { productName: string; variantName: string; quantity: number; priceVnd: bigint }[];
}

export async function listMyOrders(db: PrismaClient, userId: string, take = 10): Promise<MyOrder[]> {
  const orders = await db.order.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take,
    include: { items: true },
  });
  return orders.map((o) => ({
    code: o.code,
    status: o.status,
    totalVnd: o.totalVnd,
    createdAt: o.createdAt,
    items: o.items.map((i) => ({
      productName: i.productName,
      variantName: i.variantName,
      quantity: i.quantity,
      priceVnd: i.priceVnd,
    })),
  }));
}

export async function getBalance(db: PrismaClient, userId: string): Promise<bigint | null> {
  const u = await db.discordUser.findUnique({ where: { id: userId }, select: { balanceVnd: true } });
  return u?.balanceVnd ?? null;
}
