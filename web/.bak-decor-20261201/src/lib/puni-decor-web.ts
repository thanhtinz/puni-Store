import { prisma } from "./db";
import { isCollectionCategorySlug, listActivityDecorCollections } from "./activity-admin";
import { createDiscordOrder } from "./discord-shop";
import { parsePurchaseData, type DirectMethodId } from "./purchase";

/**
 * TRANG TRÍ DISCORD cho khách trên WEB (Tín lệnh 2026-12-01):
 * bộ sưu tập -> sản phẩm trong bộ -> mua / thử trang trí, chạy
 * bằng ĐÚNG dữ liệu decor thật đã đồng bộ (PremiumCategory slug
 * cc-/ss- + PremiumProduct có provider — cùng nguồn với khu decor
 * trong admin/staff, xem listActivityDecorCollections).
 *
 * Mua decor trên web dùng ĐÚNG luồng đơn Discord trực tiếp đã
 * sống (createDiscordOrder: tạo PremiumOrder + phiên thanh toán
 * trực tiếp SePay/BNT Pay của hệ purchase, webhook hệ purchase
 * chốt tiền, fulfillDiscordOrder giao — có cả đường SubSavr).
 * KHÔNG dựng đường tiền mới, KHÔNG đụng cấu hình cổng.
 */

export type WebDecorCollection = {
  id: number; name: string; slug: string; bannerUrl: string | null; productCount: number;
};

export async function listWebDecorCollections(): Promise<WebDecorCollection[]> {
  const cols = await listActivityDecorCollections();
  return cols.map((c) => ({
    id: c.id, name: c.name, slug: c.slug, bannerUrl: c.bannerUrl,
    productCount: c.activeProductCount,
  }));
}

export type WebDecorProduct = {
  id: number; name: string; tagline: string | null; imageUrl: string | null;
  animUrl: string | null; color: string; kind: string | null;
  variants: { id: number; name: string; price: number }[];
};

/** Sản phẩm ĐANG BÁN trong 1 bộ sưu tập (bộ phải đang bật + đúng
 *  slug bộ sưu tập; sản phẩm phải có provider = hàng decor thật). */
export async function listWebDecorProducts(collectionId: number): Promise<{ collection: WebDecorCollection; products: WebDecorProduct[] } | null> {
  const cat = await prisma.premiumCategory.findUnique({
    where: { id: Math.floor(Number(collectionId)) || 0 },
    select: { id: true, name: true, slug: true, bannerUrl: true, active: true },
  });
  if (!cat || !cat.active || !isCollectionCategorySlug(cat.slug)) return null;
  const products = await prisma.premiumProduct.findMany({
    where: { active: true, providerId: { not: null }, categoryId: cat.id },
    orderBy: [{ id: "desc" }],
    select: {
      id: true, name: true, tagline: true, imageUrl: true, animUrl: true,
      color: true, providerKind: true,
      variants: {
        where: { active: true, price: { gt: 0 } },
        orderBy: [{ sort: "asc" }, { id: "asc" }],
        select: { id: true, name: true, price: true },
      },
    },
  });
  return {
    collection: { id: cat.id, name: cat.name, slug: cat.slug, bannerUrl: cat.bannerUrl, productCount: products.length },
    products: products
      .filter((p) => p.variants.length > 0)
      .map((p) => ({
        id: p.id, name: p.name, tagline: p.tagline, imageUrl: p.imageUrl,
        animUrl: p.animUrl, color: p.color, kind: p.providerKind,
        variants: p.variants,
      })),
  };
}

/** Toàn bộ sản phẩm decor đang bán kèm bộ của chúng — cho trang
 *  THỬ TRANG TRÍ (lưới món áp lên avatar mẫu). Giới hạn cứng để
 *  payload không phình theo catalog (khách lọc theo bộ ở client
 *  hoặc qua tham số collectionId). */
export async function listWebDecorTryOn(collectionId?: number): Promise<{
  collections: WebDecorCollection[];
  products: (WebDecorProduct & { collectionId: number; collectionName: string })[];
}> {
  const collections = await listWebDecorCollections();
  const ids = collections.map((c) => c.id);
  if (!ids.length) return { collections, products: [] };
  const products = await prisma.premiumProduct.findMany({
    where: {
      active: true, providerId: { not: null },
      categoryId: collectionId && ids.includes(collectionId) ? collectionId : { in: ids },
    },
    orderBy: [{ id: "desc" }],
    take: 600,
    select: {
      id: true, name: true, tagline: true, imageUrl: true, animUrl: true,
      color: true, providerKind: true, categoryId: true,
      variants: {
        where: { active: true, price: { gt: 0 } },
        orderBy: [{ sort: "asc" }, { id: "asc" }],
        select: { id: true, name: true, price: true },
        take: 1,
      },
    },
  });
  const colName = new Map(collections.map((c) => [c.id, c.name]));
  return {
    collections,
    products: products
      .filter((p) => p.variants.length > 0 && p.categoryId != null)
      .map((p) => ({
        id: p.id, name: p.name, tagline: p.tagline, imageUrl: p.imageUrl,
        animUrl: p.animUrl, color: p.color, kind: p.providerKind,
        variants: p.variants,
        collectionId: p.categoryId as number,
        collectionName: colName.get(p.categoryId as number) || "",
      })),
  };
}

/**
 * Mua 1 món decor trên web cho CHÍNH khách: kiểm fail-closed gói
 * thuộc sản phẩm decor thuộc bộ sưu tập đang bật (mirror các lớp
 * kiểm của createActivityDecorOrder phía admin) rồi tạo đơn qua
 * ĐÚNG lõi createDiscordOrder (đơn + phiên thanh toán trực tiếp).
 */
export async function buyWebDecorOrder(input: {
  discordId: string; username: string; variantId: number; qty: number; method: DirectMethodId;
}): Promise<{ code: string; total: number; status: string; payData: unknown }> {
  const variantId = Math.floor(Number(input.variantId)) || 0;
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: variantId },
    select: {
      id: true, productId: true, active: true,
      product: { select: { id: true, active: true, providerId: true, categoryId: true } },
    },
  });
  if (!variant || !variant.active) throw new Error("Gói này hiện không còn bán.");
  const product = variant.product;
  if (!product || !product.active) throw new Error("Sản phẩm này đang tắt bán.");
  if (product.providerId === null) throw new Error("Sản phẩm đã chọn không phải sản phẩm Trang trí Discord.");
  if (product.categoryId == null) throw new Error("Sản phẩm không thuộc bộ sưu tập nào.");
  const cat = await prisma.premiumCategory.findUnique({
    where: { id: product.categoryId }, select: { slug: true, active: true },
  });
  if (!cat || !cat.active || !isCollectionCategorySlug(cat.slug)) throw new Error("Bộ sưu tập của sản phẩm đang tắt.");
  const qty = Math.max(1, Math.min(10, Math.floor(Number(input.qty)) || 1));
  const bundle = await createDiscordOrder({
    discordId: input.discordId,
    discordName: input.username,
    variantId,
    qty,
    method: input.method,
  });
  return {
    code: String(bundle.order.code),
    total: Number(bundle.share),
    status: String(bundle.order.status),
    payData: bundle.payData,
  };
}

/** Trạng thái + dữ kiện thanh toán của 1 đơn decor CỦA CHÍNH
 *  KHÁCH (khách hỏi lại trong lúc chờ chuyển khoản/USDT). */
export async function getWebDecorPayInfo(discordId: string, code: string): Promise<{
  orderCode: string; status: string; total: number; payData: unknown;
} | null> {
  const clean = (code || "").trim().toUpperCase();
  if (!clean) return null;
  const order = await prisma.premiumOrder.findFirst({
    where: { code: clean, discordUserId: discordId },
    select: { code: true, status: true, total: true, purchasePaymentId: true },
  });
  if (!order) return null;
  let payData: unknown = null;
  if (order.status === "AWAITING_PAYMENT" && order.purchasePaymentId) {
    const pp = await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId } });
    if (pp) {
      try { payData = parsePurchaseData(pp); } catch { payData = null; }
    }
  }
  return { orderCode: order.code, status: order.status, total: order.total, payData };
}
