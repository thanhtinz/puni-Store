/** TRANG BỘ SƯU TẬP TRANG TRÍ DISCORD CÔNG KHAI (route nội bộ
 *  /pub/bo-suu-tap/<slug> — middleware nối ra punistore.com
 *  /bo-suu-tap/<slug>; Tín lệnh 2026-12-02: khách chưa đăng nhập
 *  xem được). Lưới món trong bộ dùng ĐÚNG dữ liệu decor thật
 *  (listWebDecorProducts — cùng nguồn với shop /user); bấm vào
 *  món sang trang chi tiết của món. Bộ đã tắt hoặc không tồn
 *  tại -> 404.
 *
 *  URL THEO DANH MỤC (Tín chốt 2026-12-03 17:09/17:10): nhà
 *  canonical của trang này là /discord/bosuutap/<slug-bộ>
 *  (route /pub/[cat]/[slug]/[sub] gọi renderCollectionCategorized
 *  ở đây để render — MỘT bản render duy nhất); route
 *  /bo-suu-tap/<slug> này chỉ còn vai trò cổng redirect vĩnh
 *  viễn về canonical. */
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { decorCollectionPath } from "@/lib/puni-urls";
import { getSettings } from "@/lib/settings";
import { getBotDisplayName } from "@/lib/discord-activity";
import { PUB_DICT } from "../../i18n";
import { pubLang, resolveCollection, safe } from "../../collection-render";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const site = await safe(() => getSettings(), null);
  const shopName = site?.site_name?.trim() || (await safe(() => getBotDisplayName(), "Puni Store"));
  const lang = await pubLang();
  const t = PUB_DICT[lang];
  const data = await safe(() => resolveCollection(slug), null);
  if (!data) return { title: `${t.metaNotFoundCollection} — ${shopName}` };
  let colName = data.collection.name;
  try {
    const { localizeItems, trKey } = await import("@/lib/translate");
    const m = await localizeItems([{ entityType: "decorCollection", entityId: String(data.collection.id), field: "name", source: colName }], lang);
    colName = m.get(trKey("decorCollection", String(data.collection.id), "name", lang)) ?? colName;
  } catch { /* giữ tên gốc */ }
  const title = t.metaCollectionTitle.replace("{name}", colName).replace("{shop}", shopName);
  const description = t.metaCollectionDesc.replace("{name}", colName).replace("{n}", String(data.products.length)).replace("{shop}", shopName);
  return { title, description, openGraph: { title, description, type: "website" }, twitter: { title, description } };
}


/** ROUTE CŨ /bo-suu-tap/<slug>: cổng redirect vĩnh viễn về
 *  /discord/bosuutap/<slug> (permanentRedirect của Next =
 *  308). Bộ không tồn tại -> 404 như cũ, không redirect bừa. */
export default async function PubDecorCollectionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await resolveCollection(slug);
  if (!data) {
    // Slug đời đầu "cc-..." đã đổi sang "ss-..." (2026-12-05): nếu bộ
    // tồn tại dưới slug mới thì chuyển vĩnh viễn về canonical mới.
    if (slug.startsWith("cc-")) {
      const alias = `ss-${slug.slice(3)}`;
      const target = await safe(() => resolveCollection(alias), null);
      if (target) permanentRedirect(decorCollectionPath(alias));
    }
    notFound();
  }
  permanentRedirect(decorCollectionPath(slug));
}
