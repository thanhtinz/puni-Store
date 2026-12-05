import type { MetadataRoute } from "next";
import { prisma } from "@/lib/db";
import { siteBaseUrl } from "@/lib/email-verify";
import { getSiteUrl } from "@/lib/settings";
import { regularCatalogWhere } from "@/lib/order-scope";
import { BOOST_PATH, DECOR_LIST_PATH, categorySlugOf, decorCollectionPath, productPath } from "@/lib/puni-urls";

export const dynamic = "force-dynamic";

/** Sitemap XML: chỉ trang CÔNG KHAI (trang chủ, premium, bảng giá, bài viết đã đăng,
 *  sản phẩm premium đang bán). Khu khách/admin không đưa vào. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (await getSiteUrl()) || siteBaseUrl();
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/premium`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
  ];
  try {
    const posts = await prisma.post.findMany({ where: { published: true }, select: { slug: true, updatedAt: true }, take: 500 });
    for (const p of posts) entries.push({ url: `${base}/bai-viet/${p.slug}`, lastModified: p.updatedAt, changeFrequency: "weekly", priority: 0.6 });
    // Chỉ sản phẩm cửa hàng THƯỜNG — sản phẩm khu riêng Discord
    // không thuộc catalog chung nên không quảng bá URL của chúng.
    // URL theo CANONICAL: có danh mục shop đang bật (không phải
    // bộ sưu tập cc-/ss-) -> /<danh-mục>/<slug>; chưa có -> /premium/<slug>.
    const products = await prisma.premiumProduct.findMany({ where: { active: true, ...regularCatalogWhere() }, select: { slug: true, updatedAt: true, category: { select: { slug: true, active: true } } }, take: 500 });
    for (const p of products) {
      const cs = p.category && p.category.active && !/^(cc|ss)-/.test(p.category.slug) ? p.category.slug : null;
      entries.push({ url: cs ? `${base}/${cs}/${p.slug}` : `${base}/premium/${p.slug}`, lastModified: p.updatedAt, changeFrequency: "weekly", priority: 0.7 });
    }
  } catch {}
  // Trang CHI TIẾT CÔNG KHAI của shop bot theo URL DANH MỤC
  // (Tín chốt 2026-12-03 17:01/17:09/17:10): sản phẩm
  // /<danh-mục>/<slug> (chưa có danh mục -> /san-pham/<slug>
  // qua productPath), Boost /discord/boost, danh sách bộ
  // /discord/bosuutap + từng bộ /discord/bosuutap/<slug-bộ>.
  // Nguồn riêng (DB bot) — lỗi thì bỏ qua, sitemap không sập.
  try {
    const { listShopCatalog } = await import("@/lib/shop-catalog");
    const { listPuniBoostPackages } = await import("@/lib/puni-boost");
    const { listWebDecorCollections } = await import("@/lib/puni-decor-web");
    const catalog = await listShopCatalog();
    const activeCats = new Set(catalog.categories.filter((c) => c.active).map((c) => c.id));
    const pricedVariants = new Set(catalog.variants.filter((v) => v.active && Number(v.priceVnd) > 0).map((v) => v.productId));
    for (const p of catalog.products) {
      if (!p.active || (p.categoryId != null && !activeCats.has(p.categoryId)) || !pricedVariants.has(p.id)) continue;
      const cs = categorySlugOf(p.categoryId, catalog.categories);
      entries.push({ url: cs ? `${base}/${cs}/${p.slug}` : `${base}/premium/${p.slug}`, lastModified: now, changeFrequency: "weekly", priority: 0.8 });
    }
    // Boost chỉ còn 1 trang chi tiết duy nhất /discord/boost
    // (Tín lệnh 2026-12-03 13:36 + scheme danh mục 17:01) —
    // sitemap 1 entry.
    if ((await listPuniBoostPackages(true)).length) {
      entries.push({ url: `${base}${BOOST_PATH}`, lastModified: now, changeFrequency: "weekly", priority: 0.7 });
    }
    entries.push({ url: `${base}${DECOR_LIST_PATH}`, lastModified: now, changeFrequency: "weekly", priority: 0.7 });
    for (const c of await listWebDecorCollections()) {
      entries.push({ url: `${base}${decorCollectionPath(c.slug)}`, lastModified: now, changeFrequency: "weekly", priority: 0.6 });
    }
  } catch {}
  return entries;
}
