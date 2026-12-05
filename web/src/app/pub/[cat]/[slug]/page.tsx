/** ROUTE CHI TIẾT THEO DANH MỤC — 2 đoạn (Tín lệnh
 *  2026-12-03 17:01 + đính chính 17:09/17:10): public
 *  /<slug-danh-mục>/<slug-sản-phẩm> (middleware rewrite sang
 *  /pub/[cat]/[slug]). Phân giải tại đây:
 *   - slug "bosuutap" (chỉ danh mục discord) -> TRANG DANH
 *     SÁCH bộ sưu tập decor (render bằng DetailView của trang
 *     san-pham với slug hub "trang-tri-discord").
 *   - slug "boost" -> trang Boost duy nhất (chỉ discord; danh
 *     mục khác -> redirect về /discord/boost).
 *   - slug sản phẩm catalog HỢP NHẤT -> RENDER THẲNG trang
 *     chi tiết Premium tại URL danh mục này khi sản phẩm thuộc
 *     ĐÚNG danh mục ở segment đầu (sai danh mục -> redirect về
 *     canonical đúng; chưa có danh mục -> redirect về nhà
 *     fallback /premium/<slug>).
 *   - slug trùng slug BỘ SƯU TẬP -> redirect về nhà mới của
 *     bộ: /discord/bosuutap/<slug-bộ>.
 *  Render dùng ĐÚNG DetailView của trang san-pham (một bản
 *  render duy nhất cho cả hai scheme). */
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { listShopCatalog } from "@/lib/shop-catalog";
import { listWebDecorCollections } from "@/lib/puni-decor-web";
import { BOOST_PATH, DECOR_LIST_PATH, categorySlugOf, decorCollectionPath } from "@/lib/puni-urls";
import { generateMetadata as detailMetadata } from "../../san-pham/[slug]/page";
import { generateMetadata as premiumMetadata, renderPremiumDetail } from "../../../premium/[slug]/page";
import { renderDetailCategorized } from "../../detail-render";

export const dynamic = "force-dynamic";

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

type Hit =
  | { t: "detail"; slug: string }
  | { t: "premium"; slug: string }
  | { t: "list" }
  | { t: "redirect"; to: string }
  | { t: "404" };

async function resolveRoute(cat: string, slug: string): Promise<Hit> {
  if (slug === "bosuutap") {
    return cat === "discord" ? { t: "list" } : { t: "404" };
  }
  if (slug === "boost") {
    return cat === "discord" ? { t: "detail", slug } : { t: "redirect", to: BOOST_PATH };
  }
  if (slug === "trang-tri-discord") {
    /* Slug hub decor cũ lạc vào scheme mới -> về danh sách bộ. */
    return cat === "discord" ? { t: "redirect", to: DECOR_LIST_PATH } : { t: "404" };
  }
  /* Sản phẩm thuộc CATALOG HỢP NHẤT: URL danh mục này là
   * CANONICAL — thuộc đúng danh mục thì RENDER THẲNG trang
   * chi tiết Premium tại đây (200); sai danh mục -> 308 về
   * canonical đúng; chưa có danh mục -> nhà fallback là
   * /premium/<slug>. */
  const catalog = await safe(() => listShopCatalog(), null);
  const p = catalog?.products.find((x) => x.slug === slug && x.active);
  if (p) {
    const cs = categorySlugOf(p.categoryId, catalog?.categories ?? []);
    if (!cs) return { t: "redirect", to: `/premium/${slug}` };
    if (cat !== cs) return { t: "redirect", to: `/${cs}/${slug}` };
    return { t: "premium", slug };
  }
  const cols = await safe(() => listWebDecorCollections(), []);
  if (cols.some((c) => c.slug === slug)) {
    return { t: "redirect", to: decorCollectionPath(slug) };
  }
  return { t: "404" };
}

export async function generateMetadata({ params }: { params: Promise<{ cat: string; slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  /* SP catalog hợp nhất render bằng khung Premium -> metadata
   * cũng của trang Premium (tên/mô tả/OG của đúng sản phẩm). */
  if (slug !== "bosuutap" && slug !== "boost" && slug !== "trang-tri-discord") {
    const catalog = await safe(() => listShopCatalog(), null);
    if (catalog?.products.some((x) => x.slug === slug && x.active)) {
      return premiumMetadata({ params: Promise.resolve({ slug }) });
    }
  }
  return detailMetadata({ params: Promise.resolve({ slug: slug === "bosuutap" ? "trang-tri-discord" : slug }) });
}

export default async function PubCategorizedDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ cat: string; slug: string }>;
  searchParams: Promise<{ pkg?: string; msg?: string; err?: string }>;
}) {
  const { cat, slug } = await params;
  const sp = await searchParams;
  const hit = await resolveRoute(cat, slug);
  if (hit.t === "404") notFound();
  if (hit.t === "redirect") permanentRedirect(hit.to);
  if (hit.t === "premium") return renderPremiumDetail(hit.slug, sp);
  if (hit.t === "list") return renderDetailCategorized("trang-tri-discord", {});
  return renderDetailCategorized(hit.slug, sp);
}
