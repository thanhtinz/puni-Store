/** TRANG CHI TIẾT SẢN PHẨM CÔNG KHAI (route nội bộ
 *  /pub/san-pham/<slug> — middleware nối ra punistore.com
 *  /san-pham/<slug>; Tín lệnh 2026-12-02: khách CHƯA ĐĂNG NHẬP
 *  vẫn xem được chi tiết ngay ngoài landing, mua mới cần login).
 *
 *  CẤU TRÚC URL THEO DANH MỤC (Tín lệnh 2026-12-03 17:01):
 *  URL canonical của trang này nay là /<danh-mục>/<sản-phẩm>
 *  (route /pub/[cat]/[slug] + /pub/[cat]/[col]/[item] GỌI
 *  DetailView ở đây để render — MỘT bản render duy nhất).
 *  Route /san-pham/<slug> này chỉ còn vai trò CỔNG CŨ: tra ra
 *  canonical rồi redirect vĩnh viễn (mặc định của Next là 308;
 *  đích tĩnh boost/hub đã 301 ngay ở middleware); sản phẩm
 *  CHƯA có danh mục thì /san-pham/<slug> vẫn là canonical và
 *  render tại đây như cũ (fallback theo lệnh Tín).
 *
 *  Ba loại theo slug:
 *   - <slug sản phẩm>      -> sản phẩm Premium trong catalog bot
 *   - boost-<id gói>       -> gói Boost (giá tự đặt ở /tinklh)
 *   - decor-<id món>       -> một món Trang trí Discord (SubSavr)
 *   - trang-tri-discord    -> trang giới thiệu Decor: lưới bộ sưu
 *                             tập (link sang /bo-suu-tap/<slug>)
 *  Nội dung dùng ĐÚNG dữ liệu thật của shop: ảnh bìa, tên, các
 *  gói + giá, mô tả (Product.description), đánh giá Discord của
 *  đúng sản phẩm (lib puni-store-db, render phía server — không
 *  qua API có phiên). Sản phẩm/gói/món đã tắt bán hoặc không tồn
 *  tại -> 404. Mọi nguồn lỗi -> 404/trạng thái trống, không sập. */
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { BOOST_PATH, DECOR_LIST_PATH, decorItemPath } from "@/lib/puni-urls";
import { getSettings } from "@/lib/settings";
import { getBotDisplayName } from "@/lib/discord-activity";
import { PUB_DICT } from "../../i18n";
import { fmtVnd, localizeResolved, pubLang, renderDetailCategorized, resolveSlug, safe } from "../../detail-render";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const site = await safe(() => getSettings(), null);
  const shopName = site?.site_name?.trim() || (await safe(() => getBotDisplayName(), "Puni Store"));
  const lang = await pubLang();
  const t = PUB_DICT[lang];
  const r0 = await safe(() => resolveSlug(slug), null);
  if (!r0) return { title: `${t.metaNotFoundProduct} — ${shopName}` };
  const r = await localizeResolved(r0, lang);
  const title = r.kind === "decorHub" ? `${t.chipDecor} — ${shopName}` : r.kind === "boostHub" ? `Boost Discord — ${shopName}` : `${r.title} — ${shopName}`;
  const description = r.kind === "boostHub"
    ? t.boostDesc
    : r.kind === "product"
    ? (r.description?.trim() || t.metaProductDesc.replace("{name}", r.title).replace("{shop}", shopName))
    : r.kind === "boost"
      ? t.metaBoostDesc.replace("{name}", r.title).replace("{boosts}", String(r.boosts)).replace("{months}", String(r.months)).replace("{monthsWord}", t.monthsWord).replace("{price}", fmtVnd(r.priceVnd)).replace("{shop}", shopName)
      : r.kind === "decor"
        ? t.metaDecorItemDesc.replace("{name}", r.title).replace("{col}", r.collectionName).replace("{shop}", shopName)
        : t.metaDecorHubDesc.replace("{shop}", shopName);
  return {
    title,
    description,
    openGraph: { title, description, type: "website" },
    twitter: { title, description },
  };
}


/** Đích canonical của 1 slug ở route CŨ /san-pham/<slug> —
 *  null nghĩa là /san-pham/<slug> VẪN là canonical (sản phẩm
 *  chưa có danh mục) và phải render tại đây. */
async function legacyCanonicalTarget(slug: string, sp: { pkg?: string }): Promise<string | null> {
  const r = await safe(() => resolveSlug(slug), null);
  if (!r) return null;
  switch (r.kind) {
    case "decorHub":
      return DECOR_LIST_PATH;
    case "boostHub":
      return sp?.pkg ? `${BOOST_PATH}?pkg=${sp.pkg}` : BOOST_PATH;
    case "boost":
      return `${BOOST_PATH}?pkg=${r.id}`;
    case "decor":
      return decorItemPath(r.collectionSlug, { id: r.id, name: r.title });
    case "product":
      return r.categorySlug ? `/${r.categorySlug}/${r.slug}` : null;
  }
}

/** ROUTE CŨ /san-pham/<slug>: chỉ còn vai trò cổng chuyển
 *  hướng — tra canonical rồi redirect vĩnh viễn (permanentRedirect
 *  của Next = 308; các đích tĩnh boost/danh sách đã 301 ngay ở
 *  middleware). Sản phẩm chưa có danh mục (target null) thì
 *  render tại đây như cũ. */
export default async function PubProductDetailPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ pkg?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const target = await legacyCanonicalTarget(slug, sp);
  if (target) permanentRedirect(target);
  return renderDetailCategorized(slug, sp);
}
