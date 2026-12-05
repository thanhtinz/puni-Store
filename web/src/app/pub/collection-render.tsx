/** BẢN RENDER DÙNG CHUNG của trang bộ sưu tập decor — tách
 *  ra khỏi page.tsx vì Next chỉ cho page export các trường
 *  chuẩn. Hai scheme cùng gọi vào đây: route cũ
 *  /bo-suu-tap/<slug> (sau redirect) và route mới
 *  /discord/bosuutap/<slug-bộ>. */
import { notFound } from "next/navigation";
import { DECOR_LIST_PATH, decorCollectionPath, decorItemPath } from "@/lib/puni-urls";
import { getSettings } from "@/lib/settings";
import { getBotDisplayName } from "@/lib/discord-activity";
import { getPuniCardStats, getPuniFeedbackFormData, listPuniRecentFeedback } from "@/lib/puni-store-db";
import { listWebDecorCollections, listWebDecorProducts } from "@/lib/puni-decor-web";
import { getSocialConfig } from "@/lib/social-login";
import { DetailShell, ReviewsSection, getPubViewer, getPubViewerId } from "./detail-shared";
import type { PubReviewFormData } from "./detail-client";
import { PUB_DICT, type Lang } from "./i18n";
import { HeroSocialButtons, HeroTryButton } from "./detail-hero";
import { DecorCoverPreview } from "./decor-preview";
import type { TranslateItem } from "@/lib/translate";


export async function pubLang(): Promise<Lang> {
  try {
    const { getPubLocale } = await import("@/lib/locale");
    return (await getPubLocale()).lang;
  } catch {
    return "vi";
  }
}


export async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

async function fmtPriceOf(): Promise<(n: number) => string> {
  const { getPubLocale } = await import("@/lib/locale");
  const { getFxSnapshot } = await import("@/lib/fx");
  const { formatMoney } = await import("@/lib/money");
  const { pubLocale } = await import("./i18n");
  const sel = await getPubLocale().catch(() => ({ lang: "vi" as const, currency: "VND" as const }));
  const fx = await getFxSnapshot().catch(() => null);
  return (n: number) => formatMoney(n, sel.currency, fx ? fx.rates : null, pubLocale(sel.lang));
}

export async function resolveCollection(slug: string) {
  const cols = await safe(() => listWebDecorCollections(), []);
  const col = cols.find((c) => c.slug === slug);
  if (!col) return null;
  const data = await safe(() => listWebDecorProducts(col.id), null);
  if (!data) return null;
  return data;
}

/** BẢN RENDER DUY NHẤT của trang bộ sưu tập — route cũ
 *  /bo-suu-tap/<slug> (qua default export ở cuối file, sau
 *  redirect) và route mới /discord/bosuutap/<slug-bộ> (qua
 *  renderCollectionCategorized) đều gọi vào đây. */
async function CollectionView({ slug }: { slug: string }) {
  const data = await resolveCollection(slug);
  if (!data) notFound();
  const lang = await pubLang();
  const t = PUB_DICT[lang];
  /* Dịch động tên bộ + tên món theo ngôn ngữ đã chọn (Pha 2) —
   *  cả vi: nguồn decor là tiếng Anh, localizeItems tra hàng
   *  lang=vi cho entity decor. */
  try {
    const { getPubLocale } = await import("@/lib/locale");
    const sel = await getPubLocale();
    const { localizeItems, trKey } = await import("@/lib/translate");
    const items: TranslateItem[] = [
      { entityType: "decorCollection", entityId: String(data.collection.id), field: "name", source: data.collection.name },
    ];
    for (const p of data.products) {
      items.push({ entityType: "decorProduct", entityId: String(p.id), field: "name", source: p.name });
      if (p.tagline) items.push({ entityType: "decorProduct", entityId: String(p.id), field: "tagline", source: p.tagline });
      for (const v of p.variants) items.push({ entityType: "decorVariant", entityId: String(v.id), field: "name", source: v.name });
    }
    const m = await localizeItems(items, sel.lang);
    const g = (et: string, id: string | number, f: string, src: string) => m.get(trKey(et, String(id), f, sel.lang)) ?? src;
    data.collection.name = g("decorCollection", data.collection.id, "name", data.collection.name);
    for (const p of data.products) {
      p.name = g("decorProduct", p.id, "name", p.name);
      if (p.tagline) p.tagline = g("decorProduct", p.id, "tagline", p.tagline);
      p.variants = p.variants.map((v) => ({ ...v, name: g("decorVariant", v.id, "name", v.name) }));
    }
  } catch { /* lỗi tầng dịch -> giữ nguyên nguồn */ }
  const { collection, products } = data;

  const [site, viewer, googleCfg, reviews, cardStats] = await Promise.all([
    safe(() => getSettings(), null),
    getPubViewer(),
    safe(() => getSocialConfig("google"), null),
    safe(() => listPuniRecentFeedback(20), null),
    safe(() => getPuniCardStats(), null),
  ]);
  const decorStat = cardStats?.decor ?? null;
  const kk = (k: string): string => ((t as unknown as Record<string, string>)[k]) || ((PUB_DICT.en as unknown as Record<string, string>)[k]) || ((PUB_DICT.vi as unknown as Record<string, string>)[k]) || "";
  const shopName = site?.site_name?.trim() || (await safe(() => getBotDisplayName(), "Puni Store"));
  const fmtVnd = await fmtPriceOf();
  /* FORM ĐÁNH GIÁ luôn hiện ở mục đánh giá (Tín lệnh 2026-12-03
   * 06:31): pool chung -> form chế độ chọn sản phẩm từ đơn đã
   * giao của chính khách; chưa đăng nhập -> form vẫn hiện, bấm
   * Gửi mở popup đăng nhập trong component. */
  const viewerId = await safe(() => getPubViewerId(), null);
  const reviewForm: PubReviewFormData = viewerId
    ? { mode: "general", loggedIn: true, choices: await safe(async () => (await getPuniFeedbackFormData(viewerId, "")).choices, []) }
    : { mode: "general", loggedIn: false, choices: [] };

  /* BỐ CỤC THEO MẪU SHOP CŨ (Tín lệnh 2026-12-03 15:19):
   * hero panel (breadcrumb + bìa 31% / thông tin 69% gồm tên,
   * dòng số món) rồi mới tới lưới món; đánh giá ở cuối như
   * cũ. Card tên KHÔNG hiện giá (Tín lệnh 2026-12-03 21:39 —
   * giá chỉ nằm ở panel mua của từng món). */

  return (
    <DetailShell shopName={shopName} viewer={viewer} googleConfigured={!!googleCfg?.configured}>
      {/* Breadcrumb NGOÀI card hero (Tín lệnh 2026-12-03
          15:42), chuỗi theo scheme danh mục (chốt 2026-12-03
          17:09): Trang chủ › Discord › Bộ sưu tập › <tên bộ>. */}
      <nav className="dt-crumbs" aria-label="breadcrumb">
        <a href="/">{t.backHome}</a>
        <span className="sep">›</span>
        <a href="/">Discord</a>
        <span className="sep">›</span>
        <a href={DECOR_LIST_PATH}>{t.collectionLabel}</a>
        <span className="sep">›</span>
        <b>{collection.name}</b>
      </nav>
      {/* HERO BỘ SƯU TẬP theo khung kk (redesign 2026-12-04):
          bìa + tên + hàng sao pool decor + số món + nút Thử
          (giữ HeroSocialButtons tim yêu thích như cũ — trang
          bộ không bị mockup chi tiết phủ định). */}
      <section className="kk-detail">
        <div>
          <div className="kk-dcover">
            {collection.bannerUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="dtimg" src={collection.bannerUrl} alt={collection.name} />
            ) : (
              <span className="cover-empty" aria-hidden="true"><span>{(collection.name || "?").trim().charAt(0).toUpperCase()}</span></span>
            )}
            <HeroSocialButtons entity={{ entityType: "collection", entityId: collection.slug }} showWatch={false} />
          </div>
          <HeroTryButton href={`/#/tryon/c/${collection.id}`} label={t.tryOn} />
        </div>
        <div>
          <h1 className="kk-dtitle">{collection.name}</h1>
          <div className="kk-drate">
            {reviews?.stats && reviews.stats.ratedTotal > 0 && reviews.stats.average != null ? (
              <>
                <span className="hstars" aria-hidden="true">★★★★★<i style={{ width: `${(reviews.stats.average / 5) * 100}%` }}>★★★★★</i></span>
                <b>{reviews.stats.average.toFixed(1)}</b>
                <span aria-hidden="true">·</span>
                <span>{lang === "en" ? "Customer reviews" : "Đánh giá của khách hàng"}</span>
              </>
            ) : (
              <span>{kk("kkNoRating")}</span>
            )}
            {/* Trạng thái của BỘ theo cổng SubSavr: còn ít nhất
                1 món giao được mới là "còn hàng" — mọi món bị
                cổng số dư đóng thì bộ hiện Tạm hết hàng như
                thật (lib/subsavr-gate qua listWebDecorProducts). */}
            <span className={`pillst ${products.some((p) => !p.outOfStock) ? "in" : "out"}`}>{products.some((p) => !p.outOfStock) ? t.inStockLabel : t.outOfStock}</span>
          </div>
          <p className="dt-meta">{t.colMetaLine.replace("{n}", String(products.length))}</p>
          {/* Khối meta 3 dòng Tình trạng / Mã sản phẩm / Danh
              mục (HeroInfoRows) ĐÃ GỠ hẳn (Tín lệnh 2026-12-05
              13:53): đó là dữ kiện nội bộ, không hiện cho
              khách. Trạng thái bán của bộ vẫn còn ở pill cạnh
              hàng sao phía trên. */}
        </div>
      </section>
      {/* LƯỚI MÓN = thẻ kk cùng khuôn trang chủ (redesign
          2026-12-04): bìa + tag giao hàng tự động dưới-trái +
          thân 3 dòng Tên -> Giá từ -> ★ pool decor | Đã bán
          pool decor; bấm cả thẻ vào chi tiết món. */}
      <div className="kk-grid">
        {products.map((p) => {
          const from = Math.min(...p.variants.map((v) => v.price));
          return (
            <a key={p.id} href={decorItemPath(collection.slug, p)} className="kk-card">
              <div className="kk-cover">
                {(p.animUrl || p.imageUrl || p.fx) ? (
                  <DecorCoverPreview kind={p.kind} imageUrl={p.imageUrl} animUrl={p.animUrl} fx={p.fx} name={p.name} />
                ) : null}
                {p.outOfStock ? <span className="kk-oos">{t.tempOutOfStock}</span> : null}
                <span className="kk-dlv">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z" /></svg>
                  {kk("kkDlvAuto")}
                </span>
              </div>
              <div className="kk-cbody">
                <div className="kk-name">{p.name}</div>
                <div className="kk-price"><span className="from">{kk("kkFrom")}</span><b>{fmtVnd(from)}</b></div>
                <div className="kk-rate">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="#F5A301" aria-hidden="true"><path d="M12 2.5l2.95 5.98 6.6.96-4.78 4.66 1.13 6.58L12 17.57l-5.9 3.1 1.13-6.57L2.45 9.44l6.6-.96z" /></svg>
                  {decorStat?.avg != null ? <b style={{ color: "#1C2B4A" }}>{decorStat.avg.toFixed(1)}</b> : <span>{kk("kkNoRating")}</span>}
                  <span aria-hidden="true">|</span>
                  <span>{kk("kkSoldWord")} {decorStat?.sold ?? 0}</span>
                </div>
              </div>
            </a>
          );
        })}
      </div>
      <ReviewsSection list={reviews} sub={t.reviewsSharedDecor} dict={t} lang={lang} form={reviewForm} googleConfigured={!!googleCfg?.configured} />
    </DetailShell>
  );
}

/** Điểm vào cho ROUTE MỚI /discord/bosuutap/<slug-bộ> (route
 *  nội bộ /pub/[cat]/[slug]/[sub]): route đó đã kiểm segment
 *  khớp (cat=discord, đoạn giữa là "bosuutap", slug thuộc bộ
 *  thật) rồi mới gọi — hàm này chỉ render. */
export async function renderCollectionCategorized(slug: string) {
  return CollectionView({ slug });
}

