import { prisma } from "./db";
import { parseCustomFieldDefs } from "./custom-fields";
import { productImages } from "./format";
import type { PuniCardStat, PuniCatalog } from "./puni-store-db";

/**
 * CATALOG HỢP NHẤT (Tín chốt 2026-12-04 21:15): Category +
 * Product + Variant của shop sống ở MỘT nhà duy nhất là các
 * bảng Premium* trong DB web. Web công khai, /tinklh, Mini App,
 * API staff/admin và bot Discord đều phải đọc cùng nguồn này.
 *
 * Hàm này giữ NGUYÊN shape PuniCatalog của catalog bot cũ để
 * các bề mặt đang dùng shape đó không phải đổi kiểu dữ liệu:
 * id Int của web được xuất thành chuỗi, giá Int xuất thành
 * chuỗi VNĐ, customFields được parse sẵn. Sản phẩm decor của
 * nhà cung cấp (providerId != null) KHÔNG thuộc catalog này —
 * chúng vẫn đi đường decor/SubSavr riêng; bộ sưu tập cc-/ss-
 * cũng không phải danh mục shop.
 */

const COLLECTION_SLUG = /^(cc|ss)-/;

function iconUrl(icon: string | null): string | null {
  if (!icon) return null;
  const v = icon.trim();
  return v.startsWith("/") || v.startsWith("http://") || v.startsWith("https://") ? v : null;
}

export async function listShopCatalog(): Promise<PuniCatalog> {
  const [categories, products, variants, stockCounts] = await Promise.all([
    prisma.premiumCategory.findMany({
      where: { NOT: { slug: { startsWith: "cc-" } } },
      orderBy: [{ sort: "asc" }, { id: "asc" }],
    }),
    prisma.premiumProduct.findMany({
      where: { providerId: null },
      include: { category: { select: { name: true } } },
      orderBy: [{ sort: "asc" }, { id: "asc" }],
    }),
    prisma.premiumVariant.findMany({
      where: { product: { providerId: null } },
      include: { product: { select: { name: true, fulfillment: true } } },
      orderBy: [{ sort: "asc" }, { id: "asc" }],
    }),
    prisma.premiumStock.groupBy({
      by: ["variantId", "status"],
      _count: { _all: true },
    }).catch(() => []),
  ]);

  const shopCategories = categories.filter((c) => !COLLECTION_SLUG.test(c.slug));
  const productCount = new Map<number, number>();
  for (const p of products) {
    if (p.categoryId != null) productCount.set(p.categoryId, (productCount.get(p.categoryId) ?? 0) + 1);
  }
  const stock = new Map<number, { available: number; sold: number }>();
  for (const row of stockCounts as { variantId: number; status: string; _count: { _all: number } }[]) {
    const cur = stock.get(row.variantId) ?? { available: 0, sold: 0 };
    if (row.status === "AVAILABLE") cur.available = row._count._all;
    if (row.status === "SOLD") cur.sold = row._count._all;
    stock.set(row.variantId, cur);
  }

  return {
    categories: shopCategories.map((c) => ({
      id: String(c.id),
      name: c.name,
      slug: c.slug,
      iconUrl: iconUrl(c.icon),
      sortOrder: c.sort,
      active: c.active,
      productCount: productCount.get(c.id) ?? 0,
    })),
    products: products.map((p) => ({
      id: String(p.id),
      categoryId: p.categoryId == null ? null : String(p.categoryId),
      categoryName: p.category?.name ?? null,
      name: p.name,
      slug: p.slug,
      description: p.description,
      active: p.active,
      /* Ảnh bìa THẬT (cùng nguồn trang chi tiết Premium đọc:
       * images[0], thiếu thì imageUrl) để MỌI lưới/thẻ dùng
       * đúng 1 ảnh như trang chi tiết (Tín bắt lỗi đồng bộ
       * 2026-12-05 01:00 — lưới vẽ bìa khác trang chi tiết). */
      imageUrl: productImages(p.images, p.imageUrl)[0] ?? null,
    })),
    variants: variants.map((v) => {
      const counts = v.product.fulfillment === "AUTO_STOCK"
        ? stock.get(v.id) ?? { available: 0, sold: 0 }
        : { available: 0, sold: 0 };
      return {
        id: String(v.id),
        productId: String(v.productId),
        productName: v.product.name,
        name: v.name,
        priceVnd: String(v.price),
        active: v.active,
        stockAvailable: counts.available,
        stockSold: counts.sold,
        customFields: parseCustomFieldDefs(v.customFields),
      };
    }),
  };
}

/** Sao/số đánh giá/số đã bán của sản phẩm thuộc catalog hợp
 * nhất, key = id sản phẩm dạng chuỗi như PuniCatalog. Số đã
 * bán chỉ tính đơn PremiumOrder đã giao/hoàn tất. */
export async function getShopCardStats(): Promise<Record<string, PuniCardStat>> {
  const out: Record<string, PuniCardStat> = {};
  const ensure = (id: number): PuniCardStat => (out[String(id)] ??= { avg: null, rated: 0, sold: 0 });
  const [reviews, sold] = await Promise.all([
    prisma.premiumReview.groupBy({
      by: ["productId"],
      _avg: { rating: true },
      _count: { _all: true },
    }).catch(() => []),
    prisma.premiumOrder.groupBy({
      by: ["variantId"],
      where: { status: { in: ["DELIVERED", "COMPLETED"] } },
      _sum: { quantity: true },
    }).catch(() => []),
  ]);
  for (const r of reviews as { productId: number; _avg: { rating: number | null }; _count: { _all: number } }[]) {
    const st = ensure(r.productId);
    st.avg = r._avg.rating == null ? null : Math.round(Number(r._avg.rating) * 10) / 10;
    st.rated = r._count._all || 0;
  }
  if ((sold as unknown[]).length) {
    const variantIds = (sold as { variantId: number }[]).map((r) => r.variantId);
    const variants = await prisma.premiumVariant.findMany({
      where: { id: { in: variantIds } },
      select: { id: true, productId: true },
    }).catch(() => []);
    const productByVariant = new Map(variants.map((v) => [v.id, v.productId]));
    for (const r of sold as { variantId: number; _sum: { quantity: number | null } }[]) {
      const pid = productByVariant.get(r.variantId);
      if (pid != null) ensure(pid).sold += Number(r._sum.quantity || 0);
    }
  }
  return out;
}
