/**
 * URL CANONICAL của các trang chi tiết CÔNG KHAI — cấu trúc
 * THEO DANH MỤC (Tín lệnh 2026-12-03 17:01 + đính chính
 * 17:09: "bosuutap" trong mẫu là ĐOẠN LITERAL, không phải
 * slug bộ sưu tập):
 *
 *   Sản phẩm thường + Boost : /<slug-danh-mục>/<slug-sản-phẩm>
 *                             (vd /discord/boost)
 *   DANH SÁCH bộ sưu tập    : /<slug-danh-mục>/bosuutap
 *                             (vd /discord/bosuutap)
 *   Chi tiết BỘ sưu tập     : /<slug-danh-mục>/bosuutap/<slug-bộ>
 *                             (vd /discord/bosuutap/cc-night-terrors)
 *   Chi tiết MÓN decor      : /<slug-danh-mục>/bosuutap/<slug-bộ>/<slug-món>
 *                             (vd /discord/bosuutap/cc-night-terrors/always-watching-4979)
 *   (Tín chốt dạng cuối 2026-12-03 17:10: món có CẢ tên bộ
 *   lẫn tên món trong đường dẫn.)
 *
 * File THUẦN (không import gì) — dùng chung cho server
 * (trang chi tiết, sitemap, redirect) lẫn client (lưới shop).
 * URL cũ /san-pham/<slug> + /bo-suu-tap/<slug> vẫn sống bằng
 * redirect vĩnh viễn sang đây (middleware + trang cũ).
 */

export const BOOST_PATH = "/discord/boost";
/** Trang DANH SÁCH bộ sưu tập decor (nhà canonical của mục
 * Trang trí — thay /san-pham/trang-tri-discord cũ). */
export const DECOR_LIST_PATH = "/discord/bosuutap";

/** Slugify lỏng cho URL: bỏ dấu tiếng Việt, thường hoá, mọi
 * dãy ký tự ngoài [a-z0-9] thành 1 gạch ngang. */
export function slugifyLoose(input: string): string {
  return (input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Slug của 1 MÓN decor trong URL: "<tên đã slugify>-<id>".
 * Tên món TRÙNG nhau ngay trong cùng một bộ (dữ kiện
 * production: "Trapped Souls" xuất hiện 2 lần trong bộ Night
 * Terrors) nên tên trơn không thể làm khoá duy nhất — hậu tố
 * id bảo đảm duy nhất tuyệt đối và là khoá resolve: món đổi
 * tên thì URL cũ vẫn tra ra đúng món rồi 301 về slug mới. */
export function decorItemSlug(name: string, id: number): string {
  return `${slugifyLoose(name) || "mon"}-${id}`;
}

export function decorItemPath(collectionSlug: string, item: { id: number; name: string }): string {
  return `${DECOR_LIST_PATH}/${collectionSlug}/${decorItemSlug(item.name, item.id)}`;
}

export function decorCollectionPath(collectionSlug: string): string {
  return `${DECOR_LIST_PATH}/${collectionSlug}`;
}

export type PuniCatLike = { id: string; slug?: string; active?: boolean };
export type PuniProdLike = { slug: string; categoryId?: string | null };

/** Slug danh mục của 1 sản phẩm (chỉ tính danh mục đang bật);
 * không có danh mục / danh mục đang tắt -> null. */
export function categorySlugOf(categoryId: string | null | undefined, categories: PuniCatLike[]): string | null {
  if (!categoryId) return null;
  const c = categories.find((x) => x.id === categoryId && x.active !== false);
  return c?.slug ? c.slug : null;
}

/** Đường dẫn canonical của 1 sản phẩm catalog: có danh mục
 * đang bật -> /<slug-danh-mục>/<slug-sản-phẩm>; CHƯA có danh
 * mục -> giữ nguyên /san-pham/<slug> làm fallback (lệnh Tín:
 * không bịa danh mục mới cho sản phẩm chưa thuộc đâu). */
export function productPath(p: PuniProdLike, categories: PuniCatLike[]): string {
  const cs = categorySlugOf(p.categoryId, categories);
  return cs ? `/${cs}/${p.slug}` : `/san-pham/${p.slug}`;
}
