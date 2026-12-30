"use client";

/** Trang chủ công khai v10 — phần tương tác (client): burger menu
 *  mở drawer (Vào server / Đăng nhập Discord / chuyển VI-EN),
 *  ticker CSS animation, lưới shop là nội dung chính của trang.
 *  Các khối dưới lưới (dải tin cậy, Cách mua, Tin cậy, FAQ trang
 *  chủ, CTA) ĐÃ GỠ theo lệnh Tín 2026-12-03 13:22 — trang chủ
 *  chỉ còn header + lưới + BXH (dữ liệu thật) + footer; FAQ có
 *  trang riêng /faq. Toàn bộ dữ liệu hiển thị đến từ props
 *  server (page.tsx) — file này không tự chế số liệu nào. */
import { useEffect, useMemo, useRef, useState } from "react";
import { SeasonalSnow } from "@/components/seasonal-fx";
import { PubFooter, PubHeader } from "./chrome";
import { PUB_DICT, pubLocale, shopHelpAddress, LANG_COOKIE, CURRENCY_COOKIE, type Lang, type PubDict } from "./i18n";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { PUB_CSS } from "./styles";
import type { PubHomeData } from "./types";
import WebShopV10 from "../miniapp/web-shop-v10";
import { CartProvider, makeCookieApi, useCart, type Api } from "../w/cart-store";
import LoginPopup from "../w/login-popup";
import { accountNavFor } from "./detail-client";
import { IDiscord, IMail, PubCover } from "./icons";
import { readViewed, type ViewedItem } from "./viewed";
import type { PubCard } from "./types";

/** Giá gốc VNĐ -> chuỗi theo TIỀN TỆ khách đã chọn (quy đổi bằng
 *  snapshot tỉ giá server gửi kèm; thiếu tỉ giá thì hiện VNĐ gốc). */
function fmtVnd(n: number, lang: Lang, currency: CurrencyCode, rates: Record<string, number> | null): string {
  return formatMoney(n, currency, rates, pubLocale(lang));
}
function fmtSpent(vnd: string, lang: Lang, currency: CurrencyCode, rates: Record<string, number> | null): string {
  const n = Number(vnd);
  return Number.isFinite(n) ? fmtVnd(n, lang, currency, rates) : `${vnd}đ`;
}

export default function PubHome({ data }: { data: PubHomeData }) {
  const [lang, setLangState] = useState<Lang>(data.initialLang);
  const [currency, setCurrencyState] = useState<CurrencyCode>(data.initialCurrency);
  const [filter, setFilter] = useState<"all" | "premium" | "decor" | "boost">("all");
  const [loginOpen, setLoginOpen] = useState(false);
  /* Từ khoá tìm kiếm của HEADER (redesign A 2026-12-03): ô tìm
   * ở header kiểm soát trực tiếp lưới shop bên dưới; vào trang
   * từ trang khác kèm ?s=<từ khoá> (header các trang khác
   * submit về đây) thì nạp sẵn vào ô tìm. */
  const [query, setQuery] = useState("");
  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get("s");
    if (s) setQuery(s);
  }, []);
  /* Deep-link DANH MỤC từ trang chi tiết (link Danh mục ở card
   *  hero chuẩn hoá: /?cat=<slug-danh-mục>) — lưới tự áp slug
   *  thành lựa chọn dropdown khi catalog nạp xong. */
  const [catSlug, setCatSlug] = useState("");
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("cat");
    if (c) setCatSlug(c);
  }, []);

  /* Đổi ngôn ngữ/tiền tệ: giữ state + ghi cookie 1 năm để server
   * render đúng ngay từ lần tải sau (lib/locale.ts đọc). */
  const setLang = (l: Lang) => {
    setLangState(l);
    try { document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`; } catch { /* cookie bị chặn: vẫn đổi tại chỗ */ }
  };
  const setCurrency = (c: CurrencyCode) => {
    setCurrencyState(c);
    try { document.cookie = `${CURRENCY_COOKIE}=${c}; path=/; max-age=31536000; samesite=lax`; } catch { /* như trên */ }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  /* API cookie-only cho LƯỚI SHOP trên trang chủ (tái cấu trúc
   * 2026-12-03: trang chủ là cửa hàng chính): khách chưa đăng
   * nhập XEM được lưới (API đọc đã mở công khai); bấm MUA gặp
   * 401 -> mở POPUP đăng nhập tại chỗ. */
  const api = useMemo(
    () => makeCookieApi({
      onUnauthorized: () => setLoginOpen(true),
      unauthMessage: lang === "ru" ? "Войдите, чтобы продолжить." : lang === "en" ? "Please log in to continue." : "Bạn cần đăng nhập để tiếp tục.",
      silentPaths: ["/api/activity/user/shop/invite-preview", "/api/activity/user/shop/reviews"],
    }),
    [lang],
  );

  return (
    <CartProvider api={api} lang={lang} currency={currency} rates={data.fxRates}>
      <PubHomeInner
        data={data}
        lang={lang}
        currency={currency}
        onLangChange={setLang}
        onCurrencyChange={setCurrency}
        filter={filter}
        setFilter={setFilter}
        query={query}
        setQuery={setQuery}
        catSlug={catSlug}
        api={api}
      />
      {loginOpen && (
        <LoginPopup
          supportEmail={data.supportEmail}
          surface="user"
          onClose={() => setLoginOpen(false)}
          lang={lang}
        />
      )}
    </CartProvider>
  );
}

/* Icon SVG nội tuyến cho các khối trang chủ redesign (đúng
 * đường nét của mockup đã duyệt — không emoji). */
const kkIc = {
  bolt: <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z" /></svg>,
  check: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>,
  check20: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>,
  arrow: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>,
  rocket: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2c3.5 2.3 5.5 6.6 5.5 11l2.5 3.5-3.8-.5c-.9 1.7-2.3 3-4.2 4-1.9-1-3.3-2.3-4.2-4L4 16.5 6.5 13C6.5 8.6 8.5 4.3 12 2Zm0 6.5a2.25 2.25 0 1 0 0 4.5 2.25 2.25 0 0 0 0-4.5Z" /></svg>,
  spark: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 4.6L18.5 9l-4.6 1.4L12 15l-1.9-4.6L5.5 9l4.6-1.4z" /><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></svg>,
  palette: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="8.5" cy="10" r="1.3" fill="currentColor" /><circle cx="12" cy="7.5" r="1.3" fill="currentColor" /><circle cx="15.5" cy="10" r="1.3" fill="currentColor" /><path d="M12 21c-1 0-1.5-.8-1.5-1.7 0-1.2 1-1.8 2.3-1.8H16a3 3 0 0 0 3-3c0-.4-.1-.8-.2-1.2" /></svg>,
  chat: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3 21l1.9-5.6A8.5 8.5 0 1 1 21 11.5Z" /><path d="M8.5 10.5h7M8.5 13.5h4" /></svg>,
};

/** HERO BANNER tải lên (/tinklh/banner — Tín lệnh 2026-12-04
 *  14:06; chỉnh đúng ý 20:07 cùng ngày): trang chủ chỉ có ĐÚNG
 *  1 KHUNG banner ngang duy nhất — các banner LUÂN PHIÊN trong
 *  khung đó: TỰ XOAY VÒNG mỗi 5 giây + NÚT TRƯỚC/SAU cho khách
 *  tự bấm qua lại + chấm chỉ vị trí. Bấm nút tay thì nhịp tự
 *  xoay tính lại từ đầu; rê chuột vào khung thì tạm dừng xoay.
 *  Banner có link đích thì bấm vào ảnh đi tới link đó. Ảnh hiện
 *  TRỌN theo tỉ lệ gốc — width 100%, height auto, TUYỆT ĐỐI
 *  không crop (đồng bộ lỗi bìa Tín bắt ở trang chi tiết). */
function HeroBanners({ banners, lang }: { lang: Lang; banners: { imageUrl: string; href: string }[] }) {
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [focused, setFocused] = useState(false);
  const [motionOff, setMotionOff] = useState(true);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setMotionOff(media.matches || document.hidden);
    sync();
    media.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      media.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const n = banners.length;
  const curIdx = Math.min(idx, Math.max(0, n - 1));
  useEffect(() => {
    if (n <= 1 || stopped || paused || focused || motionOff) return;
    const iv = setInterval(() => setIdx((i) => (i + 1) % n), 5000);
    return () => clearInterval(iv);
  }, [n, stopped, paused, focused, motionOff, curIdx]);
  if (n === 0) return null;
  const cur = banners[curIdx];
  const go = (d: number) => setIdx((i) => (i + d + n) % n);
  const slide = (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="kk-bnimg" src={cur.imageUrl} alt={cur.href ? `Banner ${curIdx + 1} / ${n}` : ""} fetchPriority="high" />
  );
  return (
    <section className="kk-hero-bn" aria-label="Banner" onFocus={() => setFocused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      {cur.href ? (
        <a href={cur.href} {...(/^https?:\/\//i.test(cur.href) ? { target: "_blank", rel: "noreferrer noopener" } : {})}>{slide}</a>
      ) : slide}
      {n > 1 ? (
        <>
          <button type="button" className="kk-bnnav prev" aria-label={lang === "vi" ? "Banner trước" : lang === "ru" ? "Предыдущий баннер" : "Previous banner"} onClick={() => go(-1)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m14.5 5.5-6 6.5 6 6.5" /></svg>
          </button>
          <button type="button" className="kk-bnnav next" aria-label={lang === "vi" ? "Banner sau" : lang === "ru" ? "Следующий баннер" : "Next banner"} onClick={() => go(1)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9.5 5.5 6 6.5-6 6.5" /></svg>
          </button>
          {!motionOff && (
            <button className="banner-stop" type="button" aria-pressed={stopped}
              aria-label={lang === "vi" ? "Tạm dừng trình chiếu" : lang === "ru" ? "Приостановить показ" : "Pause slideshow"}
              onClick={() => setStopped((v) => !v)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <path d={stopped ? "M4 2 14 8 4 14Z" : "M3 2h4v12H3zM9 2h4v12H9z"} />
              </svg>
            </button>
          )}
          <div className="kk-bndots">
            {banners.map((b, i) => (
              <button key={i} type="button" aria-label={`Banner ${i + 1}`} aria-current={i === curIdx ? "true" : undefined} className={i === curIdx ? "on" : ""} onClick={() => setIdx(i)} />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

/** Đếm ngược của band Flash Sale (đích = giờ kết thúc đợt đang
 *  chạy / giờ mở đợt sắp tới, server gửi ISO): tick mỗi giây;
 *  chạm 0 thì tải lại trang ĐÚNG 1 lần để band/lưới cập nhật
 *  trạng thái mới (cùng cách trang /flash-sale tự làm). */
function FlashBandCountdown({ targetIso }: { targetIso: string }) {
  const [left, setLeft] = useState<number | null>(null);
  const reloaded = useRef(false);
  useEffect(() => {
    const target = new Date(targetIso).getTime();
    const tick = () => {
      const d = Math.max(0, target - Date.now());
      setLeft(d);
      if (d <= 0 && !reloaded.current) {
        reloaded.current = true;
        window.location.reload();
      }
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [targetIso]);
  if (left == null) return <b>--:--:--</b>;
  const sec = Math.floor(left / 1000);
  const hh = String(Math.floor(sec / 3600)).padStart(2, "0");
  const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");
  return <b>{hh}:{mm}:{ss}</b>;
}

/** THẺ kk dùng cho các mục trang chủ dựng ngoài lưới shop
 *  (mục theo danh mục / yêu thích / đã xem — tái cấu trúc
 *  2026-12-04): đúng khuôn thẻ đã chốt ở redesign — bìa →
 *  thân 3 dòng: Tên → Giá từ → ★ sao | Đã bán (số thật,
 *  thiếu thì hiện trung thực). Bấm cả thẻ vào chi tiết. */
type KkCardData = {
  title: string; href: string; priceFrom: number | null; cover: string;
  image?: string | null; rating?: number | null; reviewCount?: number; sold?: number; outOfStock?: boolean;
  /* Kiểu giao cho pill trên bìa — cùng luật thẻ chuẩn: có gói
   * mới có kiểu giao; chưa gói (Liên hệ) thì KHÔNG gắn pill. */
  delivery?: "auto" | "manual" | null;
};
function KkCard({ c, kk, fmt }: { c: KkCardData; kk: (k: keyof PubDict) => string; fmt: (n: number) => string }) {
  return (
    <a href={c.href} className="kk-card">
      <div className="kk-cover">
        {c.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="kk-img" src={c.image} alt="" loading="lazy" />
        ) : (
          <PubCover kind={c.cover as never} title={c.title} uid={`home-${c.href}`} />
        )}
        {/* Tag bìa ĐÚNG KHUÔN THẺ CHUẨN (như thẻ liên quan /
            thẻ bộ sưu tập): TẠM HẾT HÀNG trên-trái (.kk-oos) +
            pill giao hàng dưới-trái (.kk-dlv) — trước đây thẻ
            kk ở các mục trang chủ thiếu hẳn pill giao hàng và
            dùng badge HẾT HÀNG khác khuôn (Tín bắt lỗi ở mục
            Đã xem 2026-12-05 15:28: mọi thẻ phải gắn đủ tag). */}
        {c.outOfStock ? <span className="kk-oos">{kk("tempOutOfStock") || "TẠM HẾT HÀNG"}</span> : null}
        {c.delivery ? (
          <span className="kk-dlv">
            {c.delivery === "manual" ? (
              <><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5zM4 7.5 12 12l8-4.5M12 12v9" /></svg>{kk("kkDlvManual")}</>
            ) : (
              <><svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z" /></svg>{kk("kkDlvAuto")}</>
            )}
          </span>
        ) : null}
      </div>
      <div className="kk-cbody">
        <div className="kk-name">{c.title}</div>
        <div className="kk-price">{c.priceFrom != null ? <>{kk("kkPriceFrom")} <b>{fmt(c.priceFrom)}</b></> : <b style={{ color: "var(--shop-dim)" }}>{kk("kkContact")}</b>}</div>
        <div className="kk-rate">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="#F5A301" aria-hidden="true"><path d="M12 2.5l2.95 5.98 6.6.96-4.78 4.66 1.13 6.58L12 17.57l-5.9 3.1 1.13-6.57L2.45 9.44l6.6-.96z" /></svg>
          {c.reviewCount && c.rating != null ? <b>{c.rating.toFixed(1)}</b> : <span>{kk("kkNoRating")}</span>}
          {c.sold != null && <><span aria-hidden="true">·</span><span>{kk("kkSold")} {c.sold}</span></>}
        </div>
      </div>
    </a>
  );
}

/** MỤC "SẢN PHẨM ĐÃ XEM": đọc localStorage phía khách (các
 *  trang chi tiết ghi qua RecordView); chưa có dữ kiện thì
 *  KHÔNG render gì (mục ẩn hẳn như Tín lệnh). Hiển thị dạng
 *  HÀNG KÉO NGANG (Tín lệnh 2026-12-05 15:28): 1 hàng thẻ
 *  cuộn ngang — vuốt trên mobile, kéo chuột/cuộn ngang trên
 *  desktop; thẻ giữ đúng khuôn + kích thước thẻ lưới chính. */
function ViewedSection({ kk, fmt }: { kk: (k: keyof PubDict) => string; fmt: (n: number) => string }) {
  const [items, setItems] = useState<ViewedItem[]>([]);
  useEffect(() => { setItems(readViewed()); }, []);
  const scRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef({ down: false, startX: 0, startL: 0, moved: false });
  if (!items.length) return null;
  return (
    <>
      <div className="kk-sec-head"><h2>{kk("kkSecViewed")}</h2><span className="line" /></div>
      <div
        ref={scRef}
        className="kk-hscroll"
        style={{ marginBottom: 26 }}
        onPointerDown={(e) => {
          if (e.pointerType === "touch") return; /* mobile: vuốt gốc của trình duyệt */
          const el = scRef.current;
          if (!el) return;
          drag.current = { down: true, startX: e.clientX, startL: el.scrollLeft, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const el = scRef.current;
          if (!d.down || !el) return;
          const dx = e.clientX - d.startX;
          if (Math.abs(dx) > 5) d.moved = true;
          if (d.moved) el.scrollLeft = d.startL - dx;
        }}
        onPointerUp={() => { drag.current.down = false; }}
        onPointerLeave={() => { drag.current.down = false; }}
        onClickCapture={(e) => {
          /* Vừa kéo ngang xong thì cú click nhả chuột KHÔNG
           * được mở trang chi tiết của thẻ bị kéo qua. */
          if (drag.current.moved) {
            e.preventDefault();
            e.stopPropagation();
            drag.current.moved = false;
          }
        }}
        onDragStart={(e) => e.preventDefault()}
      >
        {items.map((v) => <KkCard key={v.vkey} c={v} kk={kk} fmt={fmt} />)}
      </div>
    </>
  );
}

function PubHomeInner({ data, lang, currency, onLangChange, onCurrencyChange, filter, setFilter, query, setQuery, catSlug, api }: {
  data: PubHomeData;
  lang: Lang;
  currency: CurrencyCode;
  onLangChange: (l: Lang) => void;
  onCurrencyChange: (c: CurrencyCode) => void;
  filter: "all" | "premium" | "decor" | "boost";
  setFilter: (f: "all" | "premium" | "decor" | "boost") => void;
  query: string;
  setQuery: (q: string) => void;
  catSlug: string;
  api: Api;
}) {
  const cart = useCart();
  const t = PUB_DICT[lang];
  const rates = data.fxRates;
  const kk = (k: keyof typeof t): string => (t[k] as string) || (PUB_DICT.en[k] as string) || (PUB_DICT.vi[k] as string) || "";
  const fmt = (n: number) => fmtVnd(n, lang, currency, rates);

  const hasLb = data.leaderboard.length > 0;
  const hasFaq = data.faqs.length > 0;

  const isXmas = data.seasonalTheme === "christmas";

  /* Dữ kiện THẬT cho hero dự phòng (redesign 2026-12-04):
   * giá Boost rẻ nhất từ đúng thẻ server đã dựng ở page.tsx
   * cho badge "chỉ từ" trên hero vẽ. (Các thẻ mini Trang trí /
   * CapCut / YouTube từng nằm cạnh hero ĐÃ GỠ — Tín lệnh
   * 2026-12-04 20:07: trang chủ chỉ 1 khung banner ngang.) */
  const boostCards = data.cards.filter((c) => c.kind === "boost" && c.priceFrom != null);
  const boostMin = boostCards.length ? Math.min(...boostCards.map((c) => c.priceFrom as number)) : null;
  /* (boostOut/boostPer của band Boost cũ đã gỡ cùng band —
   * band kem nay là Flash Sale, xem data.flashBand.) */

  return (
    <div className="pub10" id="top" lang={lang} dir={lang === "ar" ? "rtl" : undefined}>
      <style>{PUB_CSS}</style>
      {isXmas ? <SeasonalSnow /> : null}
      {/* Santa pixel ĐÃ GỠ HẲN (Tín lệnh 2026-12-03 18:22) —
          tuyết rơi + dây đèn mùa lễ giữ nguyên. */}

      {/* ======= HEADER + DRAWER dùng chung mọi trang công khai (pub/chrome) ======= */}
      <PubHeader
        shopName={data.shopName}
        viewer={data.viewer}
        inviteHref={data.inviteHref}
        supportEmail={data.supportEmail}
        seasonalTheme={data.seasonalTheme}
        lang={lang}
        onLangChange={onLangChange}
        currency={currency}
        onCurrencyChange={onCurrencyChange}
        showReviews={hasLb}
        showFaq={hasFaq}
        anchorBase=""
        logoHref="#top"
        cart={{ count: cart.count, onOpen: cart.openCart }}
        accountNav={data.viewer ? accountNavFor(lang) : undefined}
        searchValue={query}
        searchSuggestions={data.cards}
        onSearchChange={setQuery}
        onSelectCategory={(c) => setFilter(c)}
      />

      {/* ======= HERO (banner tải lên / hero Boost dự phòng)
        * + INTRO gọn 2 nút + BAND FLASH SALE (redesign
        * khotaikhoan 2026-12-04 — thứ tự khối đúng mockup đã
        * duyệt; số liệu thật từ thẻ server, xem ghi chú ở
        * boostCards phía trên) ======= */}
      <div className="wrap">
        {/* HERO = ĐÚNG 1 KHUNG NGANG (Tín 20:07): có banner đang
          * bật (tải lên ở /tinklh/banner) thì khung chạy carousel
          * banner (HeroBanners); chưa có thì giữ hero Boost vẽ
          * sẵn 1 khối ngang làm dự phòng (Tín 14:06). */}
        {data.banners.length > 0 ? (
          <HeroBanners banners={data.banners} lang={lang} />
        ) : (
        <section className="kk-hero">
          <div className="kk-hero-main">
            <span className="kick">{kk("kkHeroKick")}</span>
            {boostMin != null ? (
              <div className="burst">{kk("kkFrom")}<b>{fmt(boostMin)}</b></div>
            ) : null}
            <h2>Boost<br />Discord <span className="y">{kk("kkLevel3")}</span></h2>
            <p>{kk("kkHeroSub")}</p>
            <a className="cta" href="/discord/boost">{kk("kkHeroCta")} {kkIc.arrow}</a>
            <span className="rocket" aria-hidden="true">{kkIc.rocket}</span>
          </div>
          {/* Cột banner NHỎ (Trang trí / CapCut / YouTube) ĐÃ GỠ
            * (Tín lệnh 2026-12-04 20:07): trang chủ chỉ còn ĐÚNG
            * 1 khung banner ngang duy nhất — hero dự phòng nay là
            * 1 khối ngang trọn bề ngang, không thẻ nhỏ bên cạnh. */}
        </section>
        )}



        <section className="kk-intro">
          <div>
            <h1>{kk("kkIntroH1a")} <span className="g">{kk("kkIntroH1g")}</span></h1>
            <p>{kk("kkIntroP")}</p>
          </div>
          {/* CHỈ CÒN 2 NÚT (Tín lệnh 2026-12-04 14:07): Hỗ trợ
            * qua mail + Máy chủ Discord — 4 pill dịch vụ cũ đã
            * gỡ, khối intro cũng gọn lại (CSS kk-intro). */}
          <div className="kk-pills">
            <a className="kk-pill" href={`mailto:${shopHelpAddress(data.supportEmail)}`}><IMail size={19} />{kk("kkMailBtn")}</a>
            <a className="kk-pill" href={data.inviteHref} target="_blank" rel="noreferrer noopener"><IDiscord size={19} />{kk("kkDiscordBtn")}</a>
          </div>
        </section>

        {/* BAND KEM = FLASH SALE (Tín bắt lỗi 2026-12-04 14:09:
          * trước đây band này là Boost — SAI; Boost đã có hero +
          * thẻ ghim riêng). Số THẬT từ server (data.flashBand,
          * lib/flash): % giảm lớn nhất của đợt + giá từ thấp
          * nhất của hàng trong đợt + đếm ngược tới giờ kết
          * thúc/mở đợt. Không có đợt nào -> ẨN band hẳn. */}
        {data.flashBand ? (
          <section className="kk-band">
            <div className="bhead">
              <span className="bolt">{kkIc.bolt}</span>
              <h2>Flash <span className="r">Sale</span></h2>
              <span className="tag">{data.flashBand.name}</span>
            </div>
            <p className="price-line">
              {kk("kkFsOff")} <span className="hl">{data.flashBand.percent}%</span>
              {data.flashBand.fromPrice != null ? <> · {kk("kkFsFrom")} <span className="hl">{fmt(data.flashBand.fromPrice)}</span></> : null}
            </p>
            <div className="checks">
              <span>{kkIc.check}{kk("kkFsC1")}</span>
              <span>{kkIc.check}{kk("kkFsC2")}</span>
              <span>{kkIc.check}{kk("kkFsC3")}</span>
            </div>
            <div className="bfoot">
              <span className="bcount">{data.flashBand.mode === "active" ? kk("kkFsEndsIn") : kk("kkFsStartsIn")} <FlashBandCountdown targetIso={data.flashBand.targetIso} /></span>
              <a className="bbtn" href="/flash-sale">{kk("kkFsViewAll")} {kkIc.arrow}</a>
            </div>
          </section>
        ) : null}

        <div className="kk-sec-head"><h2>{kk("kkSecFeatured")}</h2><span className="line" /></div>
      </div>

      {/* ======= SERVICES — LƯỚI SHOP THẬT ngay trên trang chủ
        * (tái cấu trúc 2026-12-03: landing THÀNH cửa hàng chính —
        * đúng lưới shop Premium/Boost/Decor với tìm kiếm + lọc +
        * mua/giỏ/checkout như trong khu tài khoản trước đây,
        * khách vào domain là mua được ngay. Lọc từ footer/drawer:
        * Boost -> danh mục Discord (từ 2026-12-03 16:54 Boost
        * không còn pill riêng — nó là sản phẩm thuộc danh mục
        * Discord); Premium -> pill Tất cả.) ======= */}
      {/* Redesign A (2026-12-03): BỎ shead marketing của mục —
        * vào trang là header + tìm kiếm + danh mục + lưới ngay;
        * lưới tự có hàng tiêu đề "Sản phẩm" gọn kiểu A. */}
      <section className="blk" id="dich-vu" style={{ paddingTop: 6, paddingBottom: 10 }}>
        <div className="wrap">
          <WebShopV10
            key={`${lang}:${currency}:${filter}`}
            api={api}
            initialPill={filter === "boost" ? "discord" : "all"}
            initialCatSlug={catSlug || undefined}
            searchText={query}
            onSearchTextChange={setQuery}
            headerSearch
            featuredPins={data.pins}
          />
          <div style={{ textAlign: "center", marginTop: 14 }}>
            <a className="kk-viewall" href="/allproduct">{kk("kkViewAll")} {kkIc.arrow}</a>
          </div>
        </div>
      </section>

      {/* ======= MỤC THEO DANH MỤC + YÊU THÍCH + ĐÃ XEM
        * (tái cấu trúc 2026-12-04 14:18 — thứ tự Tín chốt:
        * Nổi bật -> mục danh mục -> Yêu thích -> Đã xem ->
        * intro gọn; mục nào trống dữ kiện thì ẩn hẳn) ======= */}
      <div className="wrap">
        {data.homeSections.map((sec) => (
          <div key={sec.id}>
            <div className="kk-sec-head"><h2>{sec.title}</h2><span className="line" /></div>
            <div className="kk-grid" style={{ marginBottom: 26 }}>
              {sec.cards.map((c) => <KkCard key={c.key} c={c} kk={kk} fmt={fmt} />)}
            </div>
          </div>
        ))}

        {data.favoriteCards.length > 0 ? (
          <>
            <div className="kk-sec-head"><h2>{kk("kkSecFav")}</h2><span className="line" /></div>
            <div className="kk-grid" style={{ marginBottom: 26 }}>
              {data.favoriteCards.map((c) => <KkCard key={c.key} c={c} kk={kk} fmt={fmt} />)}
            </div>
          </>
        ) : null}

        <ViewedSection kk={kk} fmt={fmt} />
      </div>


      {/* ======= BAND TỐI BỘ SƯU TẬP (redesign 2026-12-04 —
        * số liệu thật: tên bộ + bìa từ listWebDecorCollections
        * qua page.tsx; dải số liệu / Khám phá Discord / Quy
        * trình mua hàng ĐÃ GỠ theo lệnh Tín 2026-12-04 14:18)
        * ======= */}
      <div className="wrap">
        {data.decorCols.length > 0 ? (
          <section className="kk-darkband">
            <h2>{kk("kkDarkT")}</h2>
            <p>{kk("kkDarkS")}</p>
            <div className="kk-cols">
              {data.decorCols.map((c) => (
                <a key={c.slug} className="kk-col" href={`/discord/bosuutap/${c.slug}`}>
                  <div className="cv">
                    {c.bannerUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.bannerUrl} alt="" loading="lazy" />
                    ) : null}
                  </div>
                  <div className="cn"><b>{c.name}</b><span>{kk("kkViewCol")} →</span></div>
                </a>
              ))}
            </div>
          </section>
        ) : null}



      </div>

      {/* ======= LEADERBOARD (dữ liệu thật — thay khối review) ======= */}
      {hasLb ? (
        <section className="blk" id="danh-gia">
          <div className="wrap">
            <div className="shead">
              <div className="slabel">{t.lbKick}</div>
              <h2 className="stitle">{t.lbTitle}</h2>
              <p className="ssub">{t.lbSub}</p>
            </div>
            <div className="lbgrid" data-santa-platform="cards">
              {data.leaderboard.map((r) => (
                <div key={`${r.rank}-${r.name}`} className={`lbrow${r.rank <= 3 ? ` top${r.rank}` : ""}`}>
                  
                  <span className="rk num">{r.rank}</span>
                  <span className="who"><b>{r.name}</b><small>{t.lbRankNote}</small></span>
                  <span className="spent"><b className="num">{fmtSpent(r.spentVnd, lang, currency, rates)}</b><small>{r.orders} {t.lbOrders}</small></span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* ======= FOOTER dùng chung mọi trang công khai (pub/chrome) ======= */}
      <PubFooter
        shopName={data.shopName}
        tagline={data.tagline}
        footerText={data.footerText}
        inviteHref={data.inviteHref}
        supportEmail={data.supportEmail}
        devFacebookUrl={data.devFacebookUrl}
        devDiscordUrl={data.devDiscordUrl}
        lang={lang}
        showReviews={hasLb}
        showFaq={hasFaq}
        anchorBase=""
      />
    </div>
  );
}
