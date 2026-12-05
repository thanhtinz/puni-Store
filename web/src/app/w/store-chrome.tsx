"use client";

/** CHROME KHÁCH THỐNG NHẤT cho cửa WEB (tái cấu trúc 2026-12-03
 *  theo lệnh Tín: bỏ /user, landing thành trang chính, MỘT
 *  header + footer + menu duy nhất như đợt trước). Chrome này
 *  bọc các trang TÀI KHOẢN ở đường dẫn gốc (/profile, /orders,
 *  /tickets...) bằng ĐÚNG pub chrome của trang chủ (PubHeader +
 *  PubFooter; từ 2026-12-04 drawer chỉ còn danh mục + 4 mục cố
 *  định, tài khoản qua dropdown user trên header, chọn Ngôn
 *  ngữ & Tiền tệ nằm trên HEADER — lệnh Tín 15:44, trước đó ở
 *  footer) và MỘT giỏ hàng dùng chung
 *  (cart-store) — thay hẳn web-user-chrome riêng của khu
 *  /user trước đây.
 *
 *  Nội dung panel (ActivityUserPanel) vẫn là lõi cũ, nhận
 *  webChrome {tab, onTab, shopNode} như trước; onTab nay điều
 *  hướng sang ĐƯỜNG DẪN GỐC của từng mục. Mini App Discord
 *  không dùng chrome này (giữ nguyên 100%). */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import WebShopV10 from "../miniapp/web-shop-v10";
import { CartProvider, useCart, type Api } from "./cart-store";
import type { WebChromeProps } from "./web-user-chrome";
import { PubFooter, PubHeader } from "@/app/pub/chrome";
import { PUB_CSS } from "@/app/pub/styles";
import { LANG_COOKIE, CURRENCY_COOKIE, type Lang } from "@/app/pub/i18n";
import { accountNavFor } from "@/app/pub/detail-client";
import { SeasonalSnow } from "@/components/seasonal-fx";
import { isWebTabKey } from "@/lib/web-tabs";
import type { CurrencyCode } from "@/lib/money";

export type StoreChromeExtras = {
  siteName: string;
  googleConfigured: boolean;
  inviteHref: string;
  tagline: string;
  footerText: string;
  supportEmail: string;
  devFacebookUrl: string;
  devDiscordUrl: string;
  showReviews: boolean;
  showFaq: boolean;
  seasonalTheme: "off" | "christmas";
  initialLang: Lang;
  initialCurrency: CurrencyCode;
};

/** Ánh xạ mục user -> ĐƯỜNG DẪN GỐC trên punistore.com. */
export const USER_ROOT_PATH: Record<string, string> = {
  profile: "/profile",
  shop: "/",
  orders: "/orders",
  tickets: "/tickets",
  recruit: "/recruit",
  board: "/board",
  coupons: "/coupons",
  support: "/support",
  faq: "/faq",
};

type ProfileLike = { username: string; botName?: string; avatarUrl?: string | null; rankName?: string | null };

export default function StoreChrome({
  token,
  profile,
  extras,
  initialTab,
  shopDetailKey,
  checkoutCode,
  children,
}: {
  token: string;
  profile: ProfileLike;
  extras: StoreChromeExtras;
  initialTab?: string;
  shopDetailKey?: string;
  checkoutCode?: string;
  children: (wc: WebChromeProps) => React.ReactNode;
}) {
  const router = useRouter();
  // api() dựng ĐÚNG pattern của ActivityApp (Bearer + no-store).
  const api: Api = useCallback(
    async (path: string, opts: RequestInit = {}) => {
      const isForm = typeof FormData !== "undefined" && opts.body instanceof FormData;
      const res = await fetch(path, {
        ...opts,
        cache: "no-store",
        headers: { Accept: "application/json", ...(isForm ? {} : { "Content-Type": "application/json" }), Authorization: `Bearer ${token}`, ...(opts.headers || {}) },
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const e: any = new Error(data?.message || data?.error || `HTTP ${res.status}`);
        e.status = res.status;
        e.error = data?.error || "http_error";
        e.data = data;
        throw e;
      }
      return data;
    },
    [token],
  );

  const [lang, setLangState] = useState<Lang>(extras.initialLang);
  const [currency, setCurrencyState] = useState<CurrencyCode>(extras.initialCurrency);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`; } catch { /* vẫn đổi tại chỗ */ }
  }, []);
  const setCurrency = useCallback((c: CurrencyCode) => {
    setCurrencyState(c);
    try { document.cookie = `${CURRENCY_COOKIE}=${c}; path=/; max-age=31536000; samesite=lax`; } catch { /* vẫn đổi tại chỗ */ }
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  const [tab, setTab] = useState<string>(isWebTabKey("user", initialTab) ? initialTab : "profile");
  useEffect(() => {
    if (isWebTabKey("user", initialTab)) setTab(initialTab);
  }, [initialTab]);

  // key theo locale: đổi ngôn ngữ/tiền tệ là shop remount, gọi
  // lại API catalog (server đọc cookie mới) -> tên + giá đổi theo.
  const shopNode = useMemo(
    () => <WebShopV10 key={`${lang}:${currency}`} api={api} detailKey={shopDetailKey} checkoutCode={checkoutCode} />,
    [api, shopDetailKey, checkoutCode, lang, currency],
  );
  const wc: WebChromeProps = useMemo(
    () => ({
      tab,
      onTab: (x: string) => {
        setTab(x);
        if (isWebTabKey("user", x)) router.push(USER_ROOT_PATH[x] ?? "/profile");
      },
      shopNode,
    }),
    [tab, shopNode, router],
  );

  return (
    <CartProvider api={api} lang={lang} currency={currency} onGoOrders={() => wc.onTab("orders")}>
      <StoreChromeInner profile={profile} extras={extras} lang={lang} currency={currency} onLangChange={setLang} onCurrencyChange={setCurrency} wc={wc}>
        {children}
      </StoreChromeInner>
    </CartProvider>
  );
}

function StoreChromeInner({
  profile, extras, lang, currency, onLangChange, onCurrencyChange, wc, children,
}: {
  profile: ProfileLike;
  extras: StoreChromeExtras;
  lang: Lang;
  currency: CurrencyCode;
  onLangChange: (l: Lang) => void;
  onCurrencyChange: (c: CurrencyCode) => void;
  wc: WebChromeProps;
  children: (wc: WebChromeProps) => React.ReactNode;
}) {
  const cart = useCart();
  const isXmas = extras.seasonalTheme === "christmas";
  return (
    <div className="pub10" lang={lang} dir={lang === "ar" ? "rtl" : undefined}>
      <style>{PUB_CSS}</style>
      {isXmas ? <SeasonalSnow /> : null}
      {/* Santa pixel ĐÃ GỠ HẲN (Tín lệnh 2026-12-03 18:22). */}
      <PubHeader
        shopName={extras.siteName}
        viewer={{ name: profile.username || "", avatarUrl: profile.avatarUrl, rankName: profile.rankName ?? null }}
        googleConfigured={extras.googleConfigured}
        inviteHref={extras.inviteHref}
        seasonalTheme={extras.seasonalTheme}
        lang={lang}
        onLangChange={onLangChange}
        currency={currency}
        onCurrencyChange={onCurrencyChange}
        showReviews={extras.showReviews}
        showFaq={extras.showFaq}
        anchorBase="/"
        cart={{ count: cart.count, onOpen: cart.openCart }}
        accountNav={accountNavFor(lang)}
        searchNav
      />
      <main>
        <div className="wrap" style={{ paddingTop: 18, paddingBottom: 8 }}>
          {children(wc)}
        </div>
      </main>
      <PubFooter
        shopName={extras.siteName}
        tagline={extras.tagline}
        footerText={extras.footerText}
        inviteHref={extras.inviteHref}
        supportEmail={extras.supportEmail}
        devFacebookUrl={extras.devFacebookUrl}
        devDiscordUrl={extras.devDiscordUrl}
        lang={lang}
        showReviews={extras.showReviews}
        showFaq={extras.showFaq}
        anchorBase="/"
      />
    </div>
  );
}
