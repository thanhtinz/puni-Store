// Lõi bán hàng Puni Store — THANH TOÁN TRỰC TIẾP từng đơn, KHÔNG số dư/ví.
// Luồng (đúng cơ chế bot cũ):
//   chọn hàng -> tạo đơn AWAITING_PAYMENT + giữ kho RESERVED có hết hạn
//   -> khách chuyển khoản theo mã đơn -> tiền về được xác nhận (webhook cổng
//      hoặc admin xác nhận trong Mini App) -> đơn PAID -> poller giao hàng.
//   Quá hạn chưa trả -> CANCELED + nhả kho về AVAILABLE.
// Luật fail-closed: chưa PAID thì KHÔNG giao; giao bằng CAS PAID -> DELIVERED
// trong 1 transaction Serializable nên không bao giờ giao trùng; giữ/nhả kho
// đều bằng updateMany có điều kiện trạng thái — lỗi là rollback toàn bộ.
import type { PrismaClient } from "@prisma/client";
import { decryptSecret, encryptSecret } from "./secret-box";
import { makeOrderCode } from "./format";
import { getPayConfig, payReady } from "./pay-config";
import { creditSavingsForOrder } from "./savings";
import { finalizeCouponForOrder, releaseCouponForOrder } from "./coupon";

export type ShopErrorCode =
  | "INVALID_INPUT"
  | "VARIANT_NOT_FOUND"
  | "VARIANT_INACTIVE"
  | "OUT_OF_STOCK"
  | "PAY_NOT_CONFIGURED";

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
  /** Giá hiển thị cho khách/staff. Với sản phẩm thuộc catalog hợp
   *  nhất (DB web), đây là giá ĐÃ áp Flash Sale khi có đợt đang
   *  chạy (lib/web-catalog tính) — khớp số tiền web tính trong
   *  đơn; catalog legacy của DB bot không có flash (để trống). */
  priceVnd: bigint;
  available: number;
  /** % Flash Sale đang áp cho gói này (chỉ catalog hợp nhất);
   *  vắng/0 = không có flash. */
  flashPercent?: number;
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
        include: { _count: { select: { stock: { where: { status: "AVAILABLE", orderId: null } } } } },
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

// ---------- Tạo đơn chờ thanh toán + giữ kho ----------

export interface PendingOrderResult {
  orderId: string;
  orderCode: string;
  productName: string;
  variantName: string;
  quantity: number;
  unitVnd: bigint;
  totalVnd: bigint;
  expiresAt: Date;
}

/** Xung đột serialize của Postgres có 2 mặt qua Prisma: P2034
 *  (transaction conflict) và P2010 bọc lỗi raw với meta.code 40001
 *  (serialization_failure — gặp ở $queryRaw FOR UPDATE khi đua
 *  ghi đồng thời). Cả hai đều an toàn để chạy lại transaction. */
function isSerializationConflict(err: unknown): boolean {
  const e = err as { code?: string; meta?: { code?: string } };
  if (e?.code === "P2034") return true;
  if (e?.code === "P2010" && e?.meta?.code === "40001") return true;
  return false;
}

/** Chạy lại transaction Serializable khi vướng xung đột ghi
 *  — dùng chung cho các engine giao dịch. Có
 *  backoff + jitter: nhiều transaction đua nhau trên cùng một
 *  dòng nóng mà chạy lại ngay lập tức thì lại
 *  đâm nhau tiếp; giãn ra ngẫu nhiên mới lần lượt qua được. */
export async function withSerializableRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isSerializationConflict(err)) throw err;
      const backoff = Math.min(500, 25 * 2 ** attempt) + Math.floor(Math.random() * 40);
      await new Promise((r) => setTimeout(r, backoff));
    }
  }
  throw lastErr;
}

/**
 * Tạo đơn AWAITING_PAYMENT + giữ kho RESERVED trong 1 transaction.
 * Lớp bảo vệ: cổng phải có ÍT NHẤT MỘT nhà cung cấp sẵn sàng (SePay đủ
 * thông tin ngân hàng, hoặc Boltcoin đủ khoá + tỉ giá — fail-closed,
 * chưa cấu hình thì không tạo đơn) -> variant/product active -> còn đủ kho
 * AVAILABLE -> chiếm tạm bằng điều kiện status = AVAILABLE.
 */
export async function createPendingOrder(
  db: PrismaClient,
  input: { userId: string; username: string; globalName?: string | null; variantId: string; quantity: number; payMethod?: string },
): Promise<PendingOrderResult> {
  const qty = input.quantity;
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_ORDER) {
    throw new ShopError("INVALID_INPUT", `Số lượng phải từ 1 đến ${MAX_QTY_PER_ORDER}`);
  }
  if (!input.variantId) throw new ShopError("INVALID_INPUT", "Thiếu variant");

  const cfg = await getPayConfig(db);
  if (!payReady(cfg)) {
    throw new ShopError("PAY_NOT_CONFIGURED", "Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.");
  }
  const expiresAt = new Date(Date.now() + cfg.sessionMinutes * 60_000);

  return withSerializableRetry(() =>
    db.$transaction(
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

        const order = await tx.order.create({
          data: {
            code: `PENDING-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            userId: user.id,
            status: "AWAITING_PAYMENT",
            totalVnd: total,
            expiresAt,
            // Đường thanh toán khách đã chọn trong cổng duy nhất
            // (SEPAY mặc định; BOLTCOIN khi khách chọn thanh toán bằng USDT).
            payMethod: input.payMethod === "BOLTCOIN" || input.payMethod === "BNTPAY" ? "BOLTCOIN" : "SEPAY",
          },
        });
        const orderCode = makeOrderCode(order.seq);

        const candidates = await tx.stockItem.findMany({
          where: { variantId: variant.id, status: "AVAILABLE", orderId: null },
          orderBy: { createdAt: "asc" },
          take: qty,
          select: { id: true },
        });
        if (candidates.length < qty) {
          throw new ShopError("OUT_OF_STOCK", `Kho chỉ còn ${candidates.length} — không đủ ${qty} bạn cần`);
        }
        const claimed = await tx.stockItem.updateMany({
          where: { id: { in: candidates.map((c) => c.id) }, variantId: variant.id, status: "AVAILABLE", orderId: null },
          data: { status: "RESERVED", orderId: order.id },
        });
        if (claimed.count !== qty) {
          throw new ShopError("OUT_OF_STOCK", "Kho vừa có người giữ trước — thử lại giúp mình");
        }
        await tx.order.update({ where: { id: order.id }, data: { code: orderCode } });
        // Snapshot dòng đơn ngay từ lúc tạo (chưa có deliveryData — chỉ ghi khi giao).
        await tx.orderItem.create({
          data: {
            orderId: order.id,
            variantId: variant.id,
            productName: variant.product.name,
            variantName: variant.name,
            priceVnd: variant.priceVnd,
            quantity: qty,
          },
        });

        return {
          orderId: order.id,
          orderCode,
          productName: variant.product.name,
          variantName: variant.name,
          quantity: qty,
          unitVnd: variant.priceVnd,
          totalVnd: total,
          expiresAt,
        };
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
    ),
  );
}

/** Gắn dữ kiện của nhà cung cấp vào đơn chờ (payMeta JSON) — với
 *  BOLTCOIN là orderToken + số USDT CHÍNH XÁC + địa chỉ ví + mạng +
 *  checkoutUrl từ phản hồi tạo đơn của cổng; webhook đối chiếu số
 *  USDT trong này trước khi chốt PAID. */
export async function attachOrderPayMeta(db: PrismaClient, orderId: string, payMeta: Record<string, unknown>): Promise<void> {
  await db.order.update({ where: { id: orderId }, data: { payMeta: JSON.stringify(payMeta) } });
}

/** Huỷ NGAY 1 đơn AWAITING_PAYMENT + nhả kho RESERVED (khác
 *  expireOrder ở chỗ không chờ hết hạn): dùng khi bước tạo thanh toán
 *  phía cổng lỗi giữa chừng sau khi đơn đã tạo (vd Boltcoin từ chối) —
 *  đơn không được để treo ở trạng thái chờ một đường tiền không tồn
 *  tại. CAS theo trạng thái nên đơn đã đổi trạng thái khác thì bỏ qua. */
export async function cancelPendingOrder(db: PrismaClient, orderId: string): Promise<boolean> {
  return withSerializableRetry(() =>
    db.$transaction(
      async (tx) => {
        const cas = await tx.order.updateMany({
          where: { id: orderId, status: "AWAITING_PAYMENT" },
          data: { status: "CANCELED" },
        });
        if (cas.count !== 1) return false;
        await tx.stockItem.updateMany({
          where: { orderId, status: "RESERVED" },
          data: { status: "AVAILABLE", orderId: null },
        });
        // MÃ GIẢM GIÁ: đơn huỷ -> trả lượt (redemption RESERVED ->
        // RELEASED + discountVnd về 0) trong cùng transaction.
        await releaseCouponForOrder(tx, orderId);
        return true;
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
    ),
  );
}

// ---------- Giao hàng khi đơn đã PAID ----------

export function fieldsReady(raw: string | null, completed: Date | null): boolean {
  if (!raw?.trim()) return true;
  try {
    const fields: unknown = JSON.parse(raw);
    return Array.isArray(fields) && fields.every(field =>
      field && typeof field.label === "string" && field.label.trim() &&
      typeof field.required === "boolean" && (!field.required || completed != null));
  } catch { return false; }
}

export interface DeliverResult {
  orderId: string;
  orderCode: string;
  userId: string;
  productName: string;
  variantName: string;
  quantity: number;
  totalVnd: bigint;
  deliveryItems: string[];
  // Tiền tiết kiệm đã cộng cho khách ở lần chốt này (0n nếu đơn
  // không giảm giá) — xem src/lib/savings.ts.
  savingsCreditedVnd: bigint;
}

/**
 * Giao 1 đơn đã PAID. CAS PAID -> DELIVERED nằm TRONG transaction: poller
 * chạy trùng / xác nhận 2 lần cũng chỉ giao đúng 1 lần (lần sau thấy status
 * khác PAID là bỏ qua, trả null). Kho RESERVED của đơn -> SOLD, OrderItem
 * ghi deliveryData MÃ HOÁ. Trả null nếu đơn không ở trạng thái PAID.
 */
export async function deliverPaidOrder(db: PrismaClient, orderId: string): Promise<DeliverResult | null> {
  return withSerializableRetry(() =>
    db.$transaction(
      async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: orderId },
          select: {
            id: true, status: true, code: true, userId: true, totalVnd: true,
            discountVnd: true, infoCompletedAt: true,
            items: { take: 2, select: {
              id: true, productName: true, variantName: true, quantity: true, variantId: true,
              variant: { select: { customFields: true } },
            } },
          },
        });
        if (!order || order.status !== "PAID") return null;
        // Chỉ xử lý đơn một dòng do createPendingOrder hoặc web cùng schema tạo.
        // Snapshot thiếu, nhiều dòng hoặc đã giao một phần cần đối soát thủ công.
        const item = order.items[0];
        if (order.items.length !== 1 || !item.variantId || !item.variant || item.quantity < 1) {
          throw new ShopError("INVALID_INPUT", "Dòng đơn không hợp lệ, cần đối soát");
        }
        if (!fieldsReady(item.variant.customFields, order.infoCompletedAt)) return null;
        const reserved = await tx.stockItem.findMany({
          where: { orderId },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, status: true, variantId: true, dataEnc: true },
          take: item.quantity + 1,
        });
        if (reserved.length !== item.quantity ||
            reserved.some(r => r.variantId !== item.variantId || r.status !== "RESERVED")) {
          throw new ShopError("OUT_OF_STOCK", "Kho giữ không khớp dòng đơn, cần đối soát");
        }
        const cas = await tx.order.updateMany({
          where: { id: orderId, status: "PAID" },
          data: { status: "DELIVERED" },
        });
        if (cas.count !== 1) return null;
        const sold = await tx.stockItem.updateMany({
          where: { id: { in: reserved.map(r => r.id) }, orderId, variantId: item.variantId, status: "RESERVED" },
          data: { status: "SOLD" },
        });
        if (sold.count !== item.quantity) throw new ShopError("OUT_OF_STOCK", "Kho đã thay đổi");
        const deliveryPlain = reserved.map(r => decryptSecret(r.dataEnc));
        const distinct = new Set(deliveryPlain.map(value => value.trim()));
        if (distinct.has("") || distinct.size !== item.quantity) {
          throw new ShopError("INVALID_INPUT", "Dữ liệu kho trống hoặc trùng trong đơn");
        }
        const written = await tx.orderItem.updateMany({
          where: { id: item.id, orderId, variantId: item.variantId, quantity: item.quantity, deliveryData: null },
          data: { deliveryData: encryptSecret(deliveryPlain.join("\n")) },
        });
        if (written.count !== 1) throw new ShopError("INVALID_INPUT", "Dòng đơn đã thay đổi hoặc đã giao");
        // TIỀN TIẾT KIỆM: đơn đã chốt tại đây (CAS PAID -> DELIVERED
        // ở trên chỉ 1 transaction thắng) — cộng đúng số tiền được
        // giảm của đơn vào savingsVnd của khách TRONG CÙNG
        // transaction này (idempotent theo orderId, xem savings.ts).
        // Đây là điểm chốt đơn DUY NHẤT của bot: poller giao mọi
        // đơn PAID đều qua hàm này.
        const savingsCreditedVnd = await creditSavingsForOrder(tx, order);
        // MÃ GIẢM GIÁ: đơn chốt tại đây -> chốt luôn lượt dùng của
        // mã (redemption RESERVED -> USED) trong CÙNG transaction;
        // CAS ở trên thắng 1 lần nên chốt lượt cũng đúng 1 lần.
        await finalizeCouponForOrder(tx, orderId);
        return {
          orderId,
          orderCode: order.code,
          userId: order.userId,
          productName: item.productName,
          variantName: item.variantName,
          quantity: reserved.length,
          totalVnd: order.totalVnd,
          deliveryItems: deliveryPlain,
          savingsCreditedVnd,
        };
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
    ),
  );
}

// ---------- Hết hạn: huỷ đơn + nhả kho ----------

/** Huỷ 1 đơn AWAITING_PAYMENT đã quá hạn + nhả kho RESERVED về AVAILABLE.
 *  Trả true nếu đã huỷ; false nếu đơn chưa quá hạn/đã đổi trạng thái. */
export async function expireOrder(db: PrismaClient, orderId: string): Promise<boolean> {
  return withSerializableRetry(() =>
    db.$transaction(
      async (tx) => {
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order || order.status !== "AWAITING_PAYMENT") return false;
        if (!order.expiresAt || order.expiresAt.getTime() > Date.now()) return false;
        const cas = await tx.order.updateMany({
          where: { id: orderId, status: "AWAITING_PAYMENT" },
          data: { status: "CANCELED" },
        });
        if (cas.count !== 1) return false;
        await tx.stockItem.updateMany({
          where: { orderId, status: "RESERVED" },
          data: { status: "AVAILABLE", orderId: null },
        });
        // MÃ GIẢM GIÁ: đơn hết hạn -> trả lượt như huỷ tay.
        await releaseCouponForOrder(tx, orderId);
        return true;
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
    ),
  );
}

// ---------- Truy vấn cho poller ----------

// Rotate by immutable sequence so blocked orders cannot permanently crowd out newer ones.
export async function paidBatch(db: PrismaClient, after = 0, take = 20) {
  const rows = await db.order.findMany({
    where: { status: "PAID", seq: { gt: after } },
    orderBy: { seq: "asc" }, take: take + 1, select: { id: true, seq: true },
  });
  return { ids: rows.slice(0, take).map(r => r.id), next: rows.length > take ? rows[take - 1].seq : 0 };
}

export async function listPaidOrderIds(db: PrismaClient, take = 20): Promise<string[]> {
  return (await paidBatch(db, 0, take)).ids;
}

export async function listExpiredOrderIds(db: PrismaClient, take = 20): Promise<string[]> {
  const rows = await db.order.findMany({
    where: { status: "AWAITING_PAYMENT", expiresAt: { lt: new Date() } },
    orderBy: { expiresAt: "asc" },
    take,
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

// ---------- Đơn của khách ----------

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
