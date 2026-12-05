import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { PUNI_BOOST_PRODUCT_SLUG } from "@/lib/puni-store-db";
import { listShopCatalog } from "@/lib/shop-catalog";
import { listPuniBoostPackages } from "@/lib/puni-boost";
import { productScopeWhere } from "@/lib/activity-admin";

/**
 * TỔNG QUAN SẢN PHẨM — CHỈ ĐỌC cho admin thường (Tín chốt
 * 2026-12-01 19:13): Mini App admin + cửa /admin chỉ XEM danh
 * sách sản phẩm; cấu hình (tạo/sửa/xoá/đổi giá/nhập kho) chỉ
 * còn ở dash chủ shop /tinklh → "Sản phẩm & Giá".
 *
 * Hàm này GỘP 3 họ từ đúng các nguồn mà /tinklh đang cấu hình:
 *  - PREMIUM: catalog HỢP NHẤT (listShopCatalog — sản
 *    phẩm/gói/giá VNĐ/kho còn/đã bán/trạng thái; TRỪ sản phẩm
 *    neo Boost slug "boost-discord" — nó thuộc họ Boost, chỉ là
 *    vỏ neo cho đánh giá Boost) + catalog web Premium THẬT
 *    (productScopeWhere("premium") — NGUỒN SỰ THẬT DUY NHẤT ở
 *    activity-admin: providerId NULL **và** giao tay MANUAL/
 *    AUTO_STOCK. Bản cũ chỉ lọc providerId NULL nên quét cả
 *    994 game FZR mồ côi + 1.701 decor nguồn decor đời đầu cũ (đều
 *    fulfillment API, nguồn đã xoá) vào mục này — Tín bắt
 *    2026-12-04 "sao nó hiện hết vào premium").
 *  - BOOST: gói PuniBoostPackage (tự đặt giá, fulfil Veyra).
 *  - DECOR: bộ sưu tập cc-/ss- + số món + trạng thái; giá bán
 *    từng món là giá đã tính theo % markup, LƯU ở variant.price
 *    lúc đồng bộ SubSavr (ssSellVnd) — UI đọc chi tiết món qua
 *    GET /api/activity/admin/products?scope=decor như cũ.
 * Chỉ ĐỌC — không ghi bất cứ đâu.
 */
export async function getAdminProductsOverview() {
  const [bot, boost, web, decorCollections, settings] = await Promise.all([
    listShopCatalog().catch(() => null),
    listPuniBoostPackages(false).catch(() => []),
    prisma.premiumProduct
      .findMany({
        where: productScopeWhere("premium") as never,
        orderBy: [{ sort: "asc" }, { id: "asc" }],
        include: {
          category: { select: { name: true } },
          variants: {
            orderBy: [{ sort: "asc" }, { id: "asc" }],
            select: { id: true, name: true, price: true, active: true, stockQty: true, outOfStock: true },
          },
        },
      })
      .catch(() => []),
    prisma.premiumCategory
      .findMany({
        where: { OR: [{ slug: { startsWith: "cc-" } }, { slug: { startsWith: "ss-" } }] },
        include: { _count: { select: { products: true } } },
        orderBy: { id: "asc" },
      })
      .catch(() => []),
    getSettings().catch(() => null),
  ]);

  return {
    premium: {
      bot: bot
        ? {
            categories: bot.categories.map((c) => ({
              id: c.id, name: c.name, active: c.active, productCount: c.productCount,
            })),
            products: bot.products
              .filter((p) => p.slug !== PUNI_BOOST_PRODUCT_SLUG)
              .map((p) => ({
                id: p.id, name: p.name, categoryName: p.categoryName, active: p.active,
                variants: bot.variants
                  .filter((v) => v.productId === p.id)
                  .map((v) => ({
                    id: v.id, name: v.name, priceVnd: Number(v.priceVnd) || 0,
                    active: v.active, stockAvailable: v.stockAvailable, stockSold: v.stockSold,
                  })),
              })),
          }
        : null,
      web: web.filter((p) => p.slug !== PUNI_BOOST_PRODUCT_SLUG).map((p) => ({
        id: p.id, name: p.name, active: p.active, categoryName: p.category?.name ?? null,
        variants: p.variants.map((v) => ({
          id: v.id, name: v.name, price: v.price, active: v.active,
          stockQty: v.stockQty, outOfStock: v.outOfStock,
        })),
      })),
    },
    boost: boost.map((b) => ({
      id: b.id, name: b.name, boosts: b.boosts, months: b.months,
      priceVnd: b.priceVnd, active: b.active,
    })),
    decor: {
      markupPercent: settings?.subsavr_markup_percent ?? "",
      totalProducts: decorCollections.reduce((s, c) => s + c._count.products, 0),
      collections: decorCollections.map((c) => ({
        id: c.id, name: c.name, slug: c.slug, active: c.active, productCount: c._count.products,
      })),
    },
  };
}
