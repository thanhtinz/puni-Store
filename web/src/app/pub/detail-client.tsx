"use client";

/** Phần TƯƠNG TÁC của trang chi tiết sản phẩm CÔNG KHAI
 *  (/san-pham/<slug>, /bo-suu-tap/<slug> — Tín lệnh 2026-12-02):
 *  vỏ chrome (DetailChrome dưới đây — header + footer DÙNG
 *  CHUNG với trang chủ qua pub/chrome, thay hẳn header gọn
 *  riêng trước đây theo lệnh Tín 2026-12-02 11:36) và HỘP MUA (chọn gói + bộ −/+ số lượng + tổng tiền
 *  cập nhật theo số lượng). XEM chi tiết không cần đăng nhập;
 *  bấm Mua: chưa có phiên web -> mở POPUP ĐĂNG NHẬP tại chỗ (đúng
 *  cơ chế trang chủ), có phiên rồi -> vào thẳng cửa hàng /user
 *  nơi panel mua tạo đơn thật (cùng bộ chọn số lượng ở đó). */
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import LoginPopup from "../w/login-popup";
import { CartProvider, makeCookieApi, useCart, type Api } from "../w/cart-store";
import { PubFooter, PubHeader } from "./chrome";
{/* Santa pixel ĐÃ GỠ HẲN khỏi seasonal-fx (Tín lệnh 2026-12-03 18:22) — file đó nay chỉ còn tuyết + dây đèn. */}
import { PUB_DICT, pubLocale, LANG_COOKIE, CURRENCY_COOKIE, type Lang, type PubDict } from "./i18n";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { toast } from "@/components/toast";
import type { CustomFieldDef } from "@/lib/custom-fields";

export type DetailVariant = {
  id: string;
  name: string;
  price: number;
  /** Chỉ catalog bot mới có số kho; null = không hiển thị kho. */
  stockAvailable?: number | null;
  /** Hết hàng ĐÃ TÍNH Ở SERVER theo luật từng kiểu giao
   *  (lib/shop-catalog): hàng GIAO THỦ CÔNG không hết chỉ vì
   *  kho item trống. Thiếu cờ (payload cũ) thì suy từ
   *  stockAvailable như luật cũ. */
  soldOut?: boolean;
  /** Trần số lượng theo kho từ server (null = không trần). */
  stockCap?: number | null;
  /** Trường tuỳ chỉnh của gói (chỉ catalog bot): form mua render
   *  ô điền TRƯỚC khi tạo đơn (Tín lệnh 2026-12-03 19:38). */
  customFields?: CustomFieldDef[];
  /** Chỉ decor: cổng số dư SubSavr đóng cho gói này (tầng tạo
   *  đơn cũng chặn đúng điều kiện — lib/subsavr-gate). */
  outOfStock?: boolean;
};

/** Gói còn đặt được không ở trang chi tiết công khai — cùng
 *  một luật variantOut của web-shop-v10, bản riêng cho
 *  DetailVariant (module pub không import ngược miniapp). */
export function detailVariantOut(v: DetailVariant): boolean {
  if (typeof v.soldOut === "boolean") return v.soldOut;
  return typeof v.stockAvailable === "number" && v.stockAvailable <= 0;
}

/** Locale hiển thị của trang chi tiết (DetailChrome giữ state +
 *  cookie; hộp mua đọc qua context để giá quy đổi theo tiền tệ
 *  khách chọn ngay tại chỗ). */
export const DetailLocaleCtx = createContext<{
  lang: Lang;
  currency: CurrencyCode;
  rates: Record<string, number> | null;
}>({ lang: "vi", currency: "VND", rates: null });

/** API cookie-only của trang chi tiết công khai (DetailChrome
 *  cung cấp): form mua thật (PubBuySection) đọc qua hook này —
 *  cùng phiên cookie với phần còn lại của web khách. */
export const DetailApiCtx = createContext<Api | null>(null);

export function useDetailApi(): Api {
  const a = useContext(DetailApiCtx);
  if (!a) throw new Error("useDetailApi phải dùng bên trong DetailChrome");
  return a;
}

/** Mục TÀI KHOẢN ở đường dẫn GỐC cho drawer của header dùng
 *  chung (thứ tự khớp WEB_USER_TAB_KEYS; nhãn theo PUB_DICT
 *  acctNav của từng ngôn ngữ). Dùng chung: trang chi tiết,
 *  trang chủ, chrome tài khoản. */
/* Mục "Sản phẩm" (/#dich-vu) ĐÃ GỠ khỏi nhóm tài khoản ở
 * drawer (Tín lệnh 2026-12-03 18:02) — mảng này, ACCT_ICONS ở
 * chrome.tsx và acctNav/acctNavDesc trong i18n phải luôn cùng
 * độ dài và cùng thứ tự theo index. */
export const ACCOUNT_NAV_HREFS = ["/profile", "/orders", "/tickets", "/recruit", "/board", "/coupons", "/support", "/faq"];

export function accountNavFor(lang: Lang): { href: string; label: string }[] {
  const labels = PUB_DICT[lang].acctNav;
  return ACCOUNT_NAV_HREFS.map((href, i) => ({ href, label: labels[i] ?? href }));
}

function useFmtMoney() {
  const { lang, currency, rates } = useContext(DetailLocaleCtx);
  return (n: number) => formatMoney(Math.round(n) || 0, currency, rates, pubLocale(lang));
}

export function DetailBuyBox({
  kind, variants, boosts, months, loggedIn, googleConfigured, outOfStock,
}: {
  kind: "product" | "boost" | "decor";
  variants: DetailVariant[];
  boosts?: number | null;
  months?: number | null;
  loggedIn: boolean;
  googleConfigured: boolean;
  /** Boost: cả 2 nguồn đều hết cho duration này -> thay toàn bộ
   *  khối mua bằng thông báo tạm hết hàng. */
  outOfStock?: boolean;
}) {
  const fmtVnd = useFmtMoney();
  const { lang } = useContext(DetailLocaleCtx);
  const t = PUB_DICT[lang];
  const [variantId, setVariantId] = useState<string>(variants[0]?.id ?? "");
  const [qtyRaw, setQtyRaw] = useState(1);
  const [loginOpen, setLoginOpen] = useState(false);
  const sel = variants.find((v) => v.id === variantId) ?? variants[0];
  const unit = kind === "boost" ? (variants[0]?.price ?? 0) : (sel?.price ?? 0);
  const stockCap = kind === "product" && sel && typeof sel.stockCap === "number"
    ? sel.stockCap
    : kind === "product" && sel && typeof sel.stockAvailable === "number" && sel.stockAvailable > 0
      ? sel.stockAvailable
      : 10;
  const maxQty = Math.max(1, Math.min(10, stockCap));
  const qty = Math.min(Math.max(1, qtyRaw), maxQty);
  const total = unit * qty;

  return (
    <div className="dt-buybox">
      {kind !== "boost" && variants.length > 0 && (
        <>
          <span className="dt-vlabel">{t.choosePlan}</span>
          <div className="dt-vchips">
            {variants.map((v) => {
              const out = kind === "product" && detailVariantOut(v);
              return (
                <button
                  key={v.id}
                  type="button"
                  disabled={out}
                  className={`dt-vchip${v.id === (sel?.id ?? "") ? " on" : ""}`}
                  onClick={() => setVariantId(v.id)}
                >
                  {v.name} · {fmtVnd(v.price)}{out ? ` · ${t.outOfStock}` : ""}
                </button>
              );
            })}
          </div>
        </>
      )}
      {kind === "boost" && (
        <p style={{ fontSize: 13.5, color: "#3D3D42", lineHeight: 1.55 }}>
          {t.boostBoxDesc.replace("{boosts}", String(boosts)).replace("{months}", String(months))}
        </p>
      )}
      {kind === "boost" && outOfStock ? (
        <div style={{ marginTop: 14, padding: "14px 16px", borderRadius: 14, background: "#FDECEA", color: "#B3261E", fontSize: 14, fontWeight: 700, lineHeight: 1.55 }}>
          {t.boostOutOfStockNote}
        </div>
      ) : (
      <>
      {/* Bộ −/+ SỐ LƯỢNG — cùng luật với panel mua trong /user
          (Tín lệnh 2026-12-02: cái nào cũng phải có). */}
      <div className="dt-qtyrow">
        <span className="lbl">
          {t.qtyLabel}
          {kind === "boost" && boosts ? <span> · = {boosts * qty} boost</span> : null}
          {kind === "product" && maxQty < 10 ? <span> · {t.qtyLeftTpl.replace("{n}", String(maxQty))}</span> : null}
        </span>
        <span className="dt-stepper">
          <button type="button" aria-label={t.qtyDecrease} disabled={qty <= 1} onClick={() => setQtyRaw(qty - 1)}>−</button>
          <b className="num">{qty}</b>
          <button type="button" aria-label={t.qtyIncrease} disabled={qty >= maxQty} onClick={() => setQtyRaw(qty + 1)}>+</button>
        </span>
      </div>
      <div className="dt-total">
        <span>{t.totalLabel}</span>
        <b className="num">{fmtVnd(total)}</b>
      </div>
      {loggedIn ? (
        <a href="/#dich-vu" className="dt-buybtn" style={{ display: "block", textAlign: "center", textDecoration: "none" }}>
          {t.buyNow} · {fmtVnd(total)}
        </a>
      ) : (
        <button type="button" className="dt-buybtn" onClick={() => setLoginOpen(true)}>
          {t.buyNow} · {fmtVnd(total)}
        </button>
      )}
      <p className="dt-note">
        {loggedIn ? t.buyNoteIn : t.buyNoteOut}
      </p>
      </>
      )}
      {loginOpen && (
        <LoginPopup googleConfigured={googleConfigured} onClose={() => setLoginOpen(false)} lang={lang} />
      )}
    </div>
  );
}

/** VỎ CHROME của trang chi tiết: header + footer DÙNG CHUNG với
 *  trang chủ (pub/chrome) — cùng logo ảnh, cùng menu, cùng trạng
 *  thái phiên, cùng footer đầy đủ (Tín lệnh 2026-12-02 11:36:
 *  header trang chi tiết phải giống hệt trang chủ, không giữ
 *  biến thể rút gọn). Lang VI mặc định như trang chủ; nút chuyển
 *  ngôn ngữ trong drawer đổi nhãn của chrome tại chỗ (thân trang
 *  chi tiết hiện chỉ có tiếng Việt). */
export function DetailChrome({
  shopName, viewer, googleConfigured, inviteHref, seasonalTheme,
  tagline, footerText, supportEmail, devFacebookUrl, devDiscordUrl,
  showReviews, showFaq, initialLang = "vi", initialCurrency = "VND", fxRates = null, children,
}: {
  shopName: string;
  viewer: { name: string; avatarUrl?: string | null; rankName?: string | null } | null;
  googleConfigured: boolean;
  inviteHref: string;
  seasonalTheme: "off" | "christmas";
  tagline: string;
  footerText: string;
  supportEmail: string;
  devFacebookUrl: string;
  devDiscordUrl: string;
  showReviews: boolean;
  showFaq: boolean;
  /** Locale ban đầu từ cookie (server đọc) — mặc định vi + VND. */
  initialLang?: Lang;
  initialCurrency?: CurrencyCode;
  fxRates?: Record<string, number> | null;
  children: React.ReactNode;
}) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [currency, setCurrencyState] = useState<CurrencyCode>(initialCurrency);
  const [loginOpen, setLoginOpen] = useState(false);
  const setLang = (l: Lang) => {
    setLangState(l);
    try { document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`; } catch { /* vẫn đổi tại chỗ */ }
  };
  const setCurrency = (c: CurrencyCode) => {
    setCurrencyState(c);
    try { document.cookie = `${CURRENCY_COOKIE}=${c}; path=/; max-age=31536000; samesite=lax`; } catch { /* vẫn đổi tại chỗ */ }
  };
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);
  /* API cookie-only cho form mua thật trên trang chi tiết:
   * khách chưa đăng nhập bấm mua -> 401 -> mở POPUP đăng nhập
   * tại chỗ (đúng cơ chế cũ của hộp mua rút gọn). */
  const api = useMemo(
    () => makeCookieApi({
      onUnauthorized: () => setLoginOpen(true),
      unauthMessage: lang === "en" ? "Please log in to continue." : "Bạn cần đăng nhập để tiếp tục.",
      silentPaths: ["/api/activity/user/shop/invite-preview", "/api/activity/user/shop/reviews"],
    }),
    [lang],
  );
  return (
    <CartProvider api={api} lang={lang} currency={currency}>
      <DetailApiCtx.Provider value={api}>
        <DetailChromeInner
          shopName={shopName}
          viewer={viewer}
          googleConfigured={googleConfigured}
          inviteHref={inviteHref}
          seasonalTheme={seasonalTheme}
          tagline={tagline}
          footerText={footerText}
          supportEmail={supportEmail}
          devFacebookUrl={devFacebookUrl}
          devDiscordUrl={devDiscordUrl}
          showReviews={showReviews}
          showFaq={showFaq}
          lang={lang}
          currency={currency}
          fxRates={fxRates}
          onLangChange={setLang}
          onCurrencyChange={setCurrency}
        >
          {children}
        </DetailChromeInner>
      </DetailApiCtx.Provider>
      {loginOpen && (
        <LoginPopup surface="user" googleConfigured={googleConfigured} onClose={() => setLoginOpen(false)} lang={lang} />
      )}
    </CartProvider>
  );
}

function DetailChromeInner({
  shopName, viewer, googleConfigured, inviteHref, seasonalTheme,
  tagline, footerText, supportEmail, devFacebookUrl, devDiscordUrl,
  showReviews, showFaq, lang, currency, fxRates, onLangChange, onCurrencyChange, children,
}: {
  shopName: string;
  viewer: { name: string; avatarUrl?: string | null; rankName?: string | null } | null;
  googleConfigured: boolean;
  inviteHref: string;
  seasonalTheme: "off" | "christmas";
  tagline: string;
  footerText: string;
  supportEmail: string;
  devFacebookUrl: string;
  devDiscordUrl: string;
  showReviews: boolean;
  showFaq: boolean;
  lang: Lang;
  currency: CurrencyCode;
  fxRates: Record<string, number> | null;
  onLangChange: (l: Lang) => void;
  onCurrencyChange: (c: CurrencyCode) => void;
  children: React.ReactNode;
}) {
  const cart = useCart();
  return (
    <div className="pub10" lang={lang} dir={lang === "ar" ? "rtl" : undefined}>
      {/* Santa pixel ĐÃ GỠ HẲN (Tín lệnh 2026-12-03 18:22). */}
      <PubHeader
        shopName={shopName}
        viewer={viewer}
        googleConfigured={googleConfigured}
        inviteHref={inviteHref}
        seasonalTheme={seasonalTheme}
        lang={lang}
        onLangChange={onLangChange}
        currency={currency}
        onCurrencyChange={onCurrencyChange}
        showReviews={showReviews}
        showFaq={showFaq}
        anchorBase="/"
        cart={{ count: cart.count, onOpen: cart.openCart }}
        accountNav={viewer ? accountNavFor(lang) : undefined}
        searchNav
      />
      <main>
        <div className="wrap" style={{ paddingTop: 18, paddingBottom: 8 }}>
          <DetailLocaleCtx.Provider value={{ lang, currency, rates: fxRates }}>
            {children}
          </DetailLocaleCtx.Provider>
        </div>
      </main>
      <PubFooter
        shopName={shopName}
        tagline={tagline}
        footerText={footerText}
        inviteHref={inviteHref}
        supportEmail={supportEmail}
        devFacebookUrl={devFacebookUrl}
        devDiscordUrl={devDiscordUrl}
        lang={lang}
        showReviews={showReviews}
        showFaq={showFaq}
        anchorBase="/"
      />
    </div>
  );
}

/* ---------- FORM VIẾT ĐÁNH GIÁ ở trang chi tiết CÔNG KHAI ---------- */

export type PubReviewFormData =
  | {
      mode: "product";
      productId: string;
      loggedIn: boolean;
      state: "can_review" | "already_reviewed" | "order_used" | "no_order";
      orderCode: string | null;
      ownReview: { rating: number | null; content: string; imageUrl: string | null } | null;
    }
  | {
      mode: "general";
      loggedIn: boolean;
      choices: { productId: string; productName: string; orderCode: string; reviewed: boolean }[];
    }
  | {
      /* Sản phẩm Premium WEB (trang /premium + URL danh mục):
       * kênh dữ liệu RIÊNG (bảng PremiumReview + phiên tài
       * khoản web) nhưng GIAO DIỆN + hành vi form GIỐNG HỆT
       * các họ khác (đồng bộ 2026-12-04 — trước đây Premium
       * dùng component ProductReviews riêng, khác hẳn). Nộp
       * qua API /api/pub/premium-review gọi đúng lib luật
       * chung với server action của dashboard. */
      mode: "premium";
      slug: string;
      loggedIn: boolean;
      state: "can_review" | "already_reviewed" | "no_order";
      ownReview: { rating: number | null; content: string; imageUrl: string | null } | null;
    };

async function pubApiJson(path: string, opts?: RequestInit): Promise<any> {
  const isForm = typeof FormData !== "undefined" && opts?.body instanceof FormData;
  const res = await fetch(path, {
    ...opts,
    headers: { Accept: "application/json", ...(isForm ? {} : { "Content-Type": "application/json" }), ...(opts?.headers || {}) },
  });
  const d = await res.json().catch(() => null);
  if (!res.ok || !d?.ok) {
    throw new Error((d && typeof d.error === "string" && d.error) || (d && typeof d.message === "string" && d.message) || `HTTP ${res.status}`);
  }
  return d;
}

/** FORM ĐÁNH GIÁ ở trang chi tiết công khai. Lịch sử luật:
 *  2026-12-03 06:31 form luôn hiện đầy đủ kể cả chưa mua (bấm
 *  Gửi mới báo lý do); 15:42 cùng ngày đổi sang PANEL KHOÁ
 *  thay form cho khách chưa mua — ĐÃ THAY bằng lệnh 2026-12-04
 *  19:34: form SHOW RA LUÔN cho mọi khách (chọn sao được + ô
 *  nội dung + nút Gửi), cảnh báo "phải mua mới được đánh giá"
 *  CHỈ hiện khi khách chưa đủ điều kiện BẤM VÀO thao tác đánh
 *  giá (chọn sao / đính kèm / bấm Gửi) — kèm nút Đăng nhập nếu
 *  chưa login; không nộp được khi chưa đủ điều kiện. LUẬT GỬI
 *  phía server giữ nguyên fail-closed: neo vào đơn ĐÃ GIAO của
 *  chính khách chứa đúng sản phẩm, route order/[code]/feedback
 *  tự kiểm, 1 đơn 1 đánh giá. Trạng thái form do SERVER tính
 *  sẵn (trang chi tiết render từ lib) và truyền xuống dạng
 *  props tĩnh; `gate` dưới đây chỉ quyết định NỘI DUNG cảnh
 *  báo khi khách chạm vào form, không thay lớp kiểm server. */
export function ReviewFormPub({ form, googleConfigured }: { form: PubReviewFormData; googleConfigured: boolean }) {
  const { lang } = useContext(DetailLocaleCtx);
  const t = PUB_DICT[lang];
  const fbv = PUB_DICT.vi;
  const g = (k: keyof PubDict): string => (t[k] as string) || (fbv[k] as string) || "";
  const starLabels = (t.reviewStarLabels && t.reviewStarLabels.length === 6 ? t.reviewStarLabels : fbv.reviewStarLabels) as string[];

  const choices = form.mode === "general" ? form.choices : [];
  const [selPid, setSelPid] = useState<string>(() => choices.find((c) => !c.reviewed)?.productId || choices[0]?.productId || "");
  const selected = choices.find((c) => c.productId === selPid) || null;
  const [rating, setRating] = useState(0);
  const [draft, setDraft] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [saved, setSaved] = useState<{ rating: number | null; content: string; imageUrl: string | null } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const own = saved ?? ((form.mode === "product" || form.mode === "premium") && form.state === "already_reviewed" ? form.ownReview : null);

  /* CỔNG ĐIỀU KIỆN (UX 2026-12-04 19:34): form luôn hiện đầy
   * đủ cho mọi khách; `gate` != null nghĩa là khách CHƯA đủ
   * điều kiện viết đánh giá — khi đó cảnh báo tương ứng chỉ
   * bật lên lúc khách chạm vào thao tác đánh giá (chọn sao /
   * đính kèm ảnh / bấm Gửi), kèm nút Đăng nhập nếu chưa login.
   * Khách đủ điều kiện (gate == null) dùng form như bình
   * thường. Đã đánh giá rồi (own) thì hiện đánh giá của mình. */
  const gate: { text: string; login: boolean } | null = own
    ? null
    : !form.loggedIn
      ? { text: g("reviewLockedNote"), login: true }
      : form.mode === "product" && form.state === "order_used"
        ? { text: g("reviewOrderUsed"), login: false }
        : form.mode === "product" && form.state === "no_order"
          ? { text: g("reviewNeedBuy"), login: false }
          : form.mode === "premium" && form.state === "no_order"
            ? { text: g("reviewNeedBuy"), login: false }
            : form.mode === "general" && form.choices.length === 0
            ? { text: g("reviewNeedBuyGeneral"), login: false }
            : form.mode === "general" && !selected
              ? { text: g("reviewNeedBuyGeneral"), login: false }
              : form.mode === "general" && selected && selected.reviewed
                ? { text: g("reviewAlreadyOrderTpl").replace("{code}", selected.orderCode), login: false }
                : null;
  const [warn, setWarn] = useState(false);

  const pickStar = (n: number) => {
    if (gate) { setWarn(true); return; }
    setWarn(false);
    setRating(n);
  };

  const pickImage = async (file: File | null) => {
    if (!file || uploading) return;
    if (gate) { setWarn(true); return; }
    setUploading(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      /* Ảnh đính kèm đi đúng cổng phiên của kênh dữ liệu:
       * Premium = phiên tài khoản web, các họ khác = phiên
       * activity — cùng chuẩn lưu /media qua storeUploadedImage. */
      const r = await pubApiJson(form.mode === "premium" ? "/api/pub/premium-review/image" : "/api/activity/user/feedback/image", { method: "POST", body: fd });
      setImageUrl(String(r.url));
    } catch {
      setMsg({ text: g("reviewImgFail"), err: true });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async () => {
    if (busy || uploading) return;
    /* Chưa đủ điều kiện: chỉ hiện cảnh báo (kèm nút Đăng nhập
     * trong hộp cảnh báo nếu chưa login) — không nộp. */
    if (gate) { setWarn(true); return; }
    if (rating < 1) { setMsg({ text: g("reviewPickStar"), err: true }); return; }
    const content = draft.trim();
    if (content.length < 3) { setMsg({ text: g("reviewTooShort"), err: true }); return; }
    if (form.mode === "premium") {
      /* Kênh Premium: nộp qua API gọi đúng lib luật chung
       * (lib/premium-review) — hành vi hiển thị sau gửi y hệt
       * các họ khác: hiện đánh giá của mình + nạp lại trang. */
      setBusy(true);
      setMsg(null);
      try {
        const r = await pubApiJson("/api/pub/premium-review", {
          method: "POST",
          body: JSON.stringify({ slug: form.slug, rating, content, imageUrl: imageUrl || undefined }),
        });
        setSaved({
          rating: r?.feedback?.rating ?? rating,
          content: r?.feedback?.content ?? content,
          imageUrl: r?.feedback?.imageUrl ?? imageUrl,
        });
        setMsg({ text: g("reviewThanks"), err: false });
        toast.flashLater("success", g("reviewThanks"));
        setTimeout(() => { try { window.location.reload(); } catch { /* giữ nguyên trang */ } }, 1600);
      } catch (e: any) {
        setMsg({ text: String(e?.message || g("reviewSendFail")), err: true });
      } finally {
        setBusy(false);
      }
      return;
    }
    const anchorCode = form.mode === "product" ? form.orderCode : selected?.orderCode;
    const sendPid = form.mode === "product" ? form.productId : selPid;
    if (!anchorCode) { setMsg({ text: g("reviewNeedBuy"), err: true }); return; }
    setBusy(true);
    setMsg(null);
    try {
      const r = await pubApiJson(`/api/activity/user/order/${encodeURIComponent(anchorCode)}/feedback`, {
        method: "POST",
        body: JSON.stringify({ content, rating, productId: sendPid || undefined, imageUrl: imageUrl || undefined }),
      });
      setSaved({
        rating: r?.feedback?.rating ?? rating,
        content: r?.feedback?.content ?? content,
        imageUrl: r?.feedback?.imageUrl ?? imageUrl,
      });
      setMsg({ text: g("reviewThanks"), err: false });
      toast.flashLater("success", g("reviewThanks"));
      // Danh sách + tổng quan render phía server -> nạp lại
      // trang để khách thấy đánh giá của mình trong danh sách.
      setTimeout(() => { try { window.location.reload(); } catch { /* giữ nguyên trang */ } }, 1600);
    } catch (e: any) {
      setMsg({ text: String(e?.message || g("reviewSendFail")), err: true });
    } finally {
      setBusy(false);
    }
  };

  const starRow = (val: number | null, size = 19) => (
    <span style={{ color: "#F5A301", fontSize: size, letterSpacing: 2, lineHeight: 1 }} aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} style={{ color: n <= (val ?? 0) ? "#F5A301" : "#D8D8D2" }}>★</span>
      ))}
    </span>
  );

  return (
    <div className="dt-rform">
      <h3>{g("reviewFormTitle")}</h3>
      {own ? (
        <>
          <div className="dt-rf-own">
            {own.rating ? starRow(own.rating) : null}
            <p style={{ marginTop: own.rating ? 6 : 0 }}>{own.content}</p>
            {own.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={own.imageUrl} alt="" loading="lazy" />
            ) : null}
          </div>
          <p className="dt-rf-ownnote">{saved ? g("reviewRecorded") : g("reviewAlready")}</p>
        </>
      ) : (
        <>
          {form.mode === "general" && choices.length > 0 && (
            <>
              <label className="dt-rf-plabel" htmlFor="dt-rf-sel">{g("reviewProductLabel")}</label>
              <select id="dt-rf-sel" className="dt-rf-sel" value={selPid} onChange={(e) => { setSelPid(e.target.value); setWarn(false); }}>
                {choices.map((c) => (
                  <option key={c.productId} value={c.productId}>{c.productName}{c.reviewed ? g("reviewReviewedSuffix") : ""}</option>
                ))}
              </select>
            </>
          )}
          <div className="dt-rf-stars" role="radiogroup" aria-label={g("reviewStarChoose")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} ${t.starWord}`} onClick={() => pickStar(n)}>
                <span style={{ fontSize: 30, lineHeight: 1, color: n <= rating ? "#F5A301" : "#D8D8D2" }}>★</span>
              </button>
            ))}
            <span className="lb">{rating ? starLabels[rating] : g("reviewStarChoose")}</span>
          </div>
          <textarea
            className="dt-rf-ta"
            rows={3}
            maxLength={1000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={g("reviewContentPh")}
          />
          {warn && gate && (
            <div className="dt-rf-locked" role="alert">
              <span className="lk-ic" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
              </span>
              <p>{gate.text}</p>
              {gate.login && (
                <button type="button" className="lk-btn" onClick={() => setLoginOpen(true)}>{g("login")}</button>
              )}
            </div>
          )}
          <div className="dt-rf-row">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => void pickImage(e.target.files?.[0] ?? null)} />
            {imageUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="dt-rf-thumb" src={imageUrl} alt="" />
                <button type="button" className="dt-rf-rmlink" onClick={() => setImageUrl(null)}>{g("reviewRemoveImg")}</button>
              </>
            ) : (
              <button type="button" className="dt-rf-attach" disabled={uploading} onClick={() => { if (gate) { setWarn(true); return; } fileRef.current?.click(); }}>
                {uploading ? g("reviewUploading") : g("reviewAttach")}
              </button>
            )}
            <button type="button" className="dt-rf-submit" disabled={busy || uploading} onClick={() => void submit()}>
              {busy ? g("reviewSending") : g("reviewSubmit")}
            </button>
          </div>
        </>
      )}
      {msg && <p className={`dt-rf-msg ${msg.err ? "err" : "ok"}`}>{msg.text}</p>}
      {loginOpen && (
        <LoginPopup googleConfigured={googleConfigured} onClose={() => setLoginOpen(false)} lang={lang} />
      )}
    </div>
  );
}
