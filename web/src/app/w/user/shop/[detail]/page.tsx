import { permanentRedirect } from "next/navigation";
import { listShopCatalog } from "@/lib/shop-catalog";
import { BOOST_PATH, productPath } from "@/lib/puni-urls";

/**
 * Route nội bộ /w/user/shop/<key> — từ tái cấu trúc 2026-12-03
 * trang này KHÔNG còn render chi tiết nữa: trang chi tiết sản
 * phẩm DUY NHẤT ở cửa web là trang công khai theo URL DANH
 * MỤC /<danh-mục>/<slug> (Tín chốt 2026-12-03 17:01; chưa có
 * danh mục thì /san-pham/<slug> qua productPath). Middleware
 * chỉ còn rewrite /user/shop/sp-<id> về đây (boost đã 301
 * thẳng ở middleware); trang này tra slug thật của sản phẩm
 * trong catalog rồi 308 sang canonical. Không tra được (sản
 * phẩm đã xoá/tắt) -> về trang chủ.
 */
export const dynamic = "force-dynamic";

export default async function WebUserShopDetailRedirectPage({
  params,
}: {
  params: Promise<{ detail: string }>;
}) {
  const { detail } = await params;
  const boostM = /^boost-(\d+)$/.exec(detail);
  if (boostM) permanentRedirect(`${BOOST_PATH}?pkg=${boostM[1]}`);
  const spM = /^sp-(.+)$/.exec(detail);
  if (spM) {
    try {
      const catalog = await listShopCatalog();
      const p = catalog.products.find((x) => String(x.id) === spM[1]);
      if (p?.slug) permanentRedirect(`/premium/${p.slug}`);
    } catch { /* rơi về trang chủ bên dưới */ }
  }
  permanentRedirect("/");
}
