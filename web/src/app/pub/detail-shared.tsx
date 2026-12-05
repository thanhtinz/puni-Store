/** Mảnh SERVER dùng chung cho các trang chi tiết công khai
 *  (/san-pham/<slug> + /bo-suu-tap/<slug>): vỏ trang (font +
 *  PUB_CSS + chrome DÙNG CHUNG với trang chủ qua DetailChrome —
 *  cùng header/footer, không còn bản rút gọn riêng) và khối
 *  ĐÁNH GIÁ render thẳng từ lib (không qua API có phiên — khách
 *  chưa đăng nhập vẫn đọc được, dữ liệu là đánh giá thật đã
 *  công khai trong shop). Không bịa đánh giá: nguồn trống thì
 *  hiện trạng thái trống. */
import localFont from "next/font/local";
import { getSettings } from "@/lib/settings";
import { getPuniLeaderboard, listPuniSupportAdmin, type PuniFeedbackList } from "@/lib/puni-store-db";
import { PUB_CSS } from "./styles";
import { DetailChrome, ReviewFormPub, type PubReviewFormData } from "./detail-client";
import { reviewFormLocked } from "./review-form-state";
import { PUB_DICT, pubLocale, type Lang, type PubDict } from "./i18n";

const beVietnamPro = localFont({
  src: [
    { path: "../miniapp/fonts/BeVietnamPro-Regular.ttf", weight: "400", style: "normal" },
    { path: "../miniapp/fonts/BeVietnamPro-SemiBold.ttf", weight: "600", style: "normal" },
    { path: "../miniapp/fonts/BeVietnamPro-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-bvp",
  display: "swap",
});

export type PubViewer = { name: string; avatarUrl?: string | null; rankName?: string | null } | null;

/** Tên RANK chi tiêu hiện tại của khách (dropdown user ở
 *  header — Tín lệnh 2026-12-04): ĐÚNG công thức route profile
 *  (chi tiêu đã chốt ở DB bot + Setting discord_rank_tiers qua
 *  lib/puni-rank). Fail-soft: lỗi/không có dữ liệu -> null. */
export async function getPubRankName(discordId: string): Promise<string | null> {
  try {
    const { getPuniSelfProfile } = await import("@/lib/puni-store-db");
    const { computePuniRank } = await import("@/lib/puni-rank");
    const [self, settings] = await Promise.all([
      getPuniSelfProfile(discordId).catch(() => null),
      getSettings().catch(() => null),
    ]);
    return computePuniRank(settings?.discord_rank_tiers, Number(self?.spentVnd) || 0).tierName;
  } catch {
    return null;
  }
}

/** Đọc trạng thái PHIÊN WEB (giống hệt trang chủ công khai):
 *  có phiên via="web" -> header hiện avatar + tên; chưa có ->
 *  nút Đăng nhập mở popup. Lỗi đọc phiên -> coi như chưa login. */
export async function getPubViewer(): Promise<PubViewer> {
  try {
    const { cookies } = await import("next/headers");
    const { ACTIVITY_COOKIE, getActivitySessionFromToken } = await import("@/lib/discord-activity");
    const jar = await cookies();
    const s = await getActivitySessionFromToken(jar.get(ACTIVITY_COOKIE)?.value);
    if (!s || s.via !== "web") return null;
    let avatarUrl: string | null = null;
    let rankName: string | null = null;
    if (/^\d{5,25}$/.test(s.discordId)) {
      avatarUrl = await (await import("@/lib/puni-discord-user"))
        .getPuniDiscordIdentity(s.discordId)
        .then((i) => i.avatarUrl)
        .catch(() => null);
      rankName = await getPubRankName(s.discordId);
    }
    return { name: s.username, avatarUrl, rankName };
  } catch {
    return null;
  }
}

/** Discord ID của phiên web (CHỈ dùng phía server để tính
 *  trạng thái form đánh giá cho đúng khách — không truyền
 *  xuống client). Chưa đăng nhập/lỗi -> null. */
export async function getPubViewerId(): Promise<string | null> {
  try {
    const { cookies } = await import("next/headers");
    const { ACTIVITY_COOKIE, getActivitySessionFromToken } = await import("@/lib/discord-activity");
    const jar = await cookies();
    const s = await getActivitySessionFromToken(jar.get(ACTIVITY_COOKIE)?.value);
    if (!s || s.via !== "web") return null;
    return /^\d{5,25}$/.test(s.discordId) ? s.discordId : null;
  } catch {
    return null;
  }
}

/** Dữ liệu phụ cho chrome dùng chung (footer + menu) — CÙNG
 *  nguồn với trang chủ (settings cấu hình website + FAQ/BXH
 *  thật): fail-soft từng mảnh, lỗi thì rơi về giá trị trống/tắt
 *  như trang chủ khi dữ liệu vắng. */
export async function getPubChromeExtras() {
  const s = await getSettings().catch(() => null);
  const support = await listPuniSupportAdmin().catch(() => null);
  const lb = await getPuniLeaderboard(1, "").catch(() => null);
  let showFaq = false;
  if (support) {
    const activeGroups = new Set(support.faqGroups.filter((g) => g.active).map((g) => g.id));
    showFaq = support.faqs.some((f) => f.active && activeGroups.has(f.groupId) && f.question && f.answerHtml);
  }
  return {
    tagline: s?.site_tagline?.trim() || "",
    footerText: s?.footer_text?.trim() || "",
    devFacebookUrl: s?.dev_facebook_url?.trim() || "",
    devDiscordUrl: s?.dev_discord_url?.trim() || "",
    inviteHref: s?.discord_invite_url?.trim() || "/",
    supportEmail: s?.support_email || "",
    seasonalTheme: (s?.web_seasonal_theme === "christmas" ? "christmas" : "off") as "off" | "christmas",
    showFaq,
    showReviews: (lb?.top?.length ?? 0) > 0,
  };
}

export async function DetailShell({
  shopName, viewer, googleConfigured, children,
}: {
  shopName: string;
  viewer: PubViewer;
  googleConfigured: boolean;
  children: React.ReactNode;
}) {
  const chrome = await getPubChromeExtras();
  const { getPubLocale } = await import("@/lib/locale");
  const { getFxSnapshot } = await import("@/lib/fx");
  const sel = await getPubLocale().catch(() => ({ lang: "vi" as const, currency: "VND" as const }));
  /* Slogan + chữ footer từ cấu hình web: dịch theo ngôn ngữ
   * khách đã chọn (cùng mục "seo"/"home" với trang chủ). */
  if (sel.lang !== "vi" && (chrome.tagline || chrome.footerText)) {
    try {
      const { localizeItems, trKey } = await import("@/lib/translate");
      const items: { entityType: string; entityId: string; field: string; source: string }[] = [];
      if (chrome.tagline) items.push({ entityType: "seo", entityId: "home", field: "tagline", source: chrome.tagline });
      if (chrome.footerText) items.push({ entityType: "seo", entityId: "home", field: "footerText", source: chrome.footerText });
      const m = await localizeItems(items, sel.lang);
      if (chrome.tagline) chrome.tagline = m.get(trKey("seo", "home", "tagline", sel.lang)) ?? chrome.tagline;
      if (chrome.footerText) chrome.footerText = m.get(trKey("seo", "home", "footerText", sel.lang)) ?? chrome.footerText;
    } catch { /* giữ bản gốc */ }
  }
  const fx = await getFxSnapshot().catch(() => null);
  return (
    <div className={beVietnamPro.variable}>
      <style>{PUB_CSS}</style>
      <DetailChrome
        shopName={shopName}
        viewer={viewer}
        googleConfigured={googleConfigured}
        initialLang={sel.lang}
        initialCurrency={sel.currency}
        fxRates={fx ? fx.rates : null}
        {...chrome}
      >
        {children}
      </DetailChrome>
    </div>
  );
}

function fmtDay(iso: string, locale = "vi-VN"): string {
  try {
    return new Date(iso).toLocaleDateString(locale);
  } catch {
    return "";
  }
}

export function ReviewsSection({
  list, sub, dict, lang, form, googleConfigured,
}: {
  list: PuniFeedbackList | null;
  sub: string;
  /** Dict theo ngôn ngữ khách đã chọn (trang gọi truyền xuống);
   *  vắng -> VI như trước. */
  dict?: PubDict;
  lang?: Lang;
  /** FORM VIẾT ĐÁNH GIÁ: trang gọi tính sẵn trạng thái form
   *  của khách (server, từ lib) rồi truyền xuống; khối form
   *  luôn hiện dưới tổng quan cho MỌI khách (UX 2026-12-04
   *  19:34) — khách đủ điều kiện (đã mua + đã giao) viết được
   *  ngay, khách chưa đủ điều kiện thấy form đầy đủ và chỉ
   *  nhận cảnh báo khi chạm vào thao tác đánh giá. Vắng ->
   *  giữ nguyên chỉ hiển thị (vd trang gói boost lẻ cũ; trang
   *  Boost duy nhất ĐÃ có form từ 2026-12-03 — kênh đánh giá
   *  riêng của sản phẩm Boost). */
  form?: PubReviewFormData | null;
  googleConfigured?: boolean;
}) {
  const t = dict ?? PUB_DICT.vi;
  const items = list?.items ?? [];
  const stats = list?.stats ?? null;
  return (
    <section className="dt-reviews">
      <h2>{t.reviewsTitle}{list && list.total > 0 ? ` (${list.total})` : ""}</h2>
      <p className="sub">{sub}</p>
      {stats && stats.ratedTotal > 0 && stats.average != null && (
        <div className="dt-rstats">
          <div className="dt-rleft">
            <span className="dt-ravg">{stats.average.toFixed(1)}</span>
            <span className="dt-ravgst" role="img" aria-label={`${stats.average} / 5`}>
              <span className="dt-ravgst-bg">★★★★★</span>
              <span className="dt-ravgst-fg" style={{ width: `${(stats.average / 5) * 100}%` }}>★★★★★</span>
            </span>
            <span className="dt-rcount">{stats.ratedTotal} {t.reviewsWord}</span>
          </div>
          <div className="dt-rbars">
            {[5, 4, 3, 2, 1].map((n) => {
              const c = stats.counts[n - 1] || 0;
              const pct = Math.round((c / stats.ratedTotal) * 100);
              return (
                <div className="dt-rrow" key={n}>
                  <span className="dt-rn">{n}</span>
                  <span className="dt-rst">★</span>
                  <span className="dt-rbar"><span style={{ width: `${pct}%` }} /></span>
                  <span className="dt-rpct">{pct}%</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {form ? <ReviewFormPub form={form} googleConfigured={!!googleConfigured} /> : null}
      {items.length === 0 ? (
        <div className="dt-empty">{form && !reviewFormLocked(form) ? (t.reviewsFirstInvite ?? PUB_DICT.vi.reviewsFirstInvite ?? t.reviewsEmpty) : t.reviewsEmpty}</div>
      ) : (
        <div className="dt-rlist">
          {items.map((r) => (
            <article key={r.id} className="dt-ritem">
              <div className="rh">
                <b>{r.customerName}</b>
                <time>{fmtDay(r.createdAt, pubLocale(lang ?? "vi"))}</time>
                {(r.productName || r.variantName) && (
                  <span className="tag">{[r.productName, r.variantName].filter(Boolean).join(" · ")}</span>
                )}
              </div>
              {r.rating ? (
                <span className="dt-stars" aria-label={`${r.rating} ${t.starWord}`}>
                  {"★".repeat(r.rating)}{"☆".repeat(Math.max(0, 5 - r.rating))}
                </span>
              ) : null}
              <p>{r.content}</p>
              {r.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.imageUrl} alt="" loading="lazy" />
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
