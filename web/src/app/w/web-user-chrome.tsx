"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import WebShopV10 from "../miniapp/web-shop-v10";
import { isWebTabKey } from "@/lib/web-tabs";
import { ChristmasLights, SeasonalSnow } from "@/components/seasonal-fx";
import BackToTop from "@/components/back-to-top";
import { LocaleSheet } from "@/app/pub/chrome";
import { PUB_LANGS, LANG_COOKIE, CURRENCY_COOKIE, isPubLang, type Lang } from "@/app/pub/i18n";
import { IChev, IGlobe } from "@/app/pub/icons";
import { LOCALE_CSS } from "@/app/pub/styles";
import { currencyShortLabel, isCurrencyCode, type CurrencyCode } from "@/lib/money";

/**
 * CHROME v10 cho khu /user BẢN WEB (door="web") — Tín duyệt mockup
 * puni-design-v10 (mockup-user-v10.html): nền trắng, xanh ngọc gradient
 * #0CA691→#0B8BD4, sao vàng #F5A301, KHÔNG tím chủ đạo.
 *
 * File này CHỈ được render ở nhánh intent="user" && door="web"
 * trong activity-app.tsx. Mini App Discord không import nó nên
 * hành vi/giao diện Mini App giữ nguyên 100%.
 *
 * Gồm: header dính (logo + giỏ hàng + chip user + burger ở mép
 * phải nhất), drawer menu điều hướng, drawer giỏ hàng + checkout
 * tuần tự theo loại món, và CartProvider/useCart dùng chung cho
 * shop v10 (web-shop-v10.tsx).
 *
 * Ngôn ngữ + tiền tệ: drawer dùng ĐÚNG bộ chọn dùng chung với
 * trang công khai (LocaleSheet ở pub/chrome: 1 hàng gọn -> sheet
 * 2 tab [Ngôn ngữ | Tiền tệ] + tìm kiếm, 15 ngôn ngữ / 15 tiền
 * tệ) — chọn xong ghi cookie puni_lang/puni_currency như trang
 * công khai rồi shop v10 nạp lại dữ liệu theo cookie (tên sản
 * phẩm + giá quy đổi qua API catalog). Chuỗi của chrome này vẫn
 * qua useCart().t (VI/EN); các view cũ của panel (Hồ sơ / Đơn
 * hàng / ...) giữ nguyên tiếng Việt — ghi rõ ở đây để không ai
 * tưởng đã dịch toàn bộ khu /user.
 */

export type Api = (path: string, opts?: RequestInit) => Promise<any>;

export type CartItem = {
  /** Khoá duy nhất trong giỏ: kind + variantId/packageId. */
  key: string;
  kind: "catalog" | "boost" | "decor";
  name: string;
  variantId?: string | number;
  packageId?: number;
  /** ĐƠN GIÁ 1 món (VNĐ) — tổng dòng = priceVnd × qty. */
  priceVnd: number;
  /** Số lượng của dòng (mặc định 1 khi thiếu — các nút thêm
   *  giỏ cũ không truyền). Thêm trùng khoá = CỘNG dồn số lượng
   *  (trần 10 như trần tạo đơn phía server). */
  qty?: number;
};

type CartCtx = {
  items: CartItem[];
  count: number;
  total: number;
  addItem: (it: Omit<CartItem, "key"> & { key?: string }) => void;
  removeItem: (key: string) => void;
  clearCart: () => void;
  openCart: () => void;
  lang: Lang;
  currency: CurrencyCode;
  t: (vi: string, en: string) => string;
};

const Ctx = createContext<CartCtx | null>(null);

export function useCart(): CartCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart phải dùng bên trong WebUserChrome/CartProvider");
  return c;
}

const CORAL = "linear-gradient(135deg,#0CA691,#0B8BD4)";
const INK = "#0B0B0C";
const MUTED = "#8A8A91";
const LINE = "#E8E8EA";
const GOLD = "#F5A301";
const vnd = (n: number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(n) || 0))}đ`;

function Svg({ d, size = 20, fill = false }: { d: string; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const IC = {
  cart: "M6 8h15l-1.7 8.5a2 2 0 0 1-2 1.5H9.4a2 2 0 0 1-2-1.6L5 4H3M10 21h.01M17.5 21h.01",
  burger: "M4 7h16M4 12h16M4 17h10",
  x: "M6 6l12 12M18 6L6 18",
  user: "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  box: "M4 7.5L12 3l8 4.5v9L12 21l-8-4.5zM4 7.5L12 12l8-4.5M12 12v9",
  receipt: "M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21zM9.5 8h5M9.5 12h5",
  card: "M3 6h18v13H3zM3 10.5h18M7 15.5h4",
  ticket: "M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v2a2.5 2.5 0 0 0 0 5v2a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 15.5v-2a2.5 2.5 0 0 0 0-5zM13.5 7v2M13.5 11v2M13.5 15v2",
  gift: "M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z",
  briefcase: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M4 6h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM2 13h20",
  medal: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.6 13.9 7 22l5-3 5 3-1.6-8.1",
  percent: "M19 5L5 19M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM17.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  check: "M4.5 12.5l5 5 10-11",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  shield: "M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6zM9 12l2 2 4-4.5",
  search: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM20.5 20.5 16.7 16.7",
  star: "M12 3.5l2.7 5.9 6.4.6-4.8 4.3 1.4 6.3L12 17.4l-5.7 3.2 1.4-6.3L2.9 10l6.4-.6z",
};

export type WebChromeProps = {
  tab: string;
  onTab: (t: string) => void;
  shopNode: React.ReactNode;
};

type ProfileLike = { username: string; botName?: string; avatarUrl?: string | null; inviteUrl?: string; devFacebookUrl?: string; devDiscordUrl?: string };

const FB_PATH = "M14 8.5V7a1.5 1.5 0 0 1 1.5-1.5H17V2.5h-2.8C11.2 2.5 10 4.4 10 7v1.5H7.5V12H10v9.5h4V12h2.6l.4-3.5z";
const DISCORD_PATH = "M20.317 4.37a19.79 19.79 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 00.031.056 19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 01.077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.3 12.3 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.84 19.84 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z";

/** Tên nhà phát triển ở footer: bấm mở CARD NHỎ chứa các dòng
 *  liên hệ ĐÃ CÓ link (Facebook / Discord — link từ Cấu hình
 *  website ở /tinklh, truyền qua profile). Đóng bằng nút X hoặc
 *  bấm ra ngoài. Không có link nào -> tên tĩnh, không bấm được. */
function DevCredit({ facebookUrl, discordUrl }: { facebookUrl?: string; discordUrl?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open ]);
  /* POPOVER CHUẨN (Tín bắt lỗi 2026-12-02 05:59: bản absolute
     căn giữa theo tên + clamp marginLeft ở lượt 22:53 vẫn neo
     lệch phải và đè mất dòng hỗ trợ ngay trên footer): card
     position FIXED, mở LÊN PHÍA TRÊN nút bấm, toạ độ tính từ
     khung thật của nút + kẹp cứng vào viewport (mép an toàn
     12px MỌI phía — đúng ở cả 390px và 360px), kèm lớp nền mờ
     bấm ra ngoài để đóng. Card render ẩn tới khi đo xong toạ
     độ nên không bao giờ chớp sai vị trí. */
  useEffect(() => {
    if (!open) { setPos(null); return; }
    const b = btnRef.current;
    const c = cardRef.current;
    if (!b || !c) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const br = b.getBoundingClientRect();
    const w = c.offsetWidth;
    const h = c.offsetHeight;
    const left = Math.min(Math.max(br.left + br.width / 2 - w / 2, 12), Math.max(12, vw - 12 - w));
    let bottom = vh - br.top + 10;
    if (vh - bottom - h < 12) bottom = Math.max(12, vh - 12 - h);
    setPos({ left, bottom });
  }, [open ]);
  const hasLinks = !!(facebookUrl || discordUrl);
  if (!hasLinks) return <b style={{ color: "#3D3D42" }}>thanhtinz</b>;
  const row = (href: string, path: string, color: string, label: string) => (
    <a href={href} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-xl px-2 py-2 transition hover:bg-[#F4FAF9]" style={{ color: INK }}>
      <span className="grid shrink-0 place-items-center rounded-full text-white" style={{ width: 30, height: 30, background: color }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={path} /></svg>
      </span>
      <b style={{ fontSize: 13.5 }}>{label}</b>
    </a>
  );
  return (
    <span ref={ref} className="relative inline-block">
      <button ref={btnRef} type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="font-bold underline-offset-2 transition hover:underline" style={{ color: "#078A77" }}>thanhtinz</button>
      {open && (
        <>
          <button type="button" aria-label="Đóng" onClick={() => setOpen(false)} className="fixed inset-0 z-[94] h-full w-full cursor-default" style={{ background: "rgba(12,12,14,.35)" }} />
          <span ref={cardRef} className="fixed z-[95] block w-[232px] max-w-[calc(100vw-24px)] rounded-2xl bg-white p-1.5 text-left" style={{ left: pos?.left ?? 12, bottom: pos?.bottom ?? 12, visibility: pos ? "visible" : "hidden", border: `1px solid ${LINE}`, boxShadow: "0 24px 50px -12px rgba(16,16,20,.28)" }}>
          <span className="flex items-center justify-between px-2 pb-0.5 pt-1.5">
            <b style={{ fontSize: 12.5, color: MUTED, letterSpacing: ".02em" }}>LIÊN HỆ NHÀ PHÁT TRIỂN</b>
            <button type="button" aria-label="Đóng" onClick={() => setOpen(false)} className="grid place-items-center rounded-full hover:bg-[#F4F4F2]" style={{ width: 24, height: 24, color: MUTED }}><Svg d={IC.x} size={13} /></button>
          </span>
            {facebookUrl ? row(facebookUrl, FB_PATH, "#1877F2", "Facebook") : null}
            {discordUrl ? row(discordUrl, DISCORD_PATH, "#5865F2", "Discord") : null}
          </span>
        </>
      )}
    </span>
  );
}

/* PHA 4 (Tín lệnh 2026-12-02 20:04): mỗi mục là TRANG RIÊNG
 * /user/<key> — mục đang mở lấy từ ĐƯỜNG DẪN (route [tab] truyền
 * initialTab xuống), điều hướng bằng router.push sang path mới;
 * KHÔNG còn ?tab= (link cũ được middleware 301 sang path mới).
 * Danh sách key dùng chung ở lib/web-tabs. Mini App không dùng
 * chrome này nên giữ nguyên cơ chế tab trong Activity. */

/** Vòng avatar ở header + drawer: có URL avatar Discord thật
 *  (profile.avatarUrl từ identity cache phía server) thì hiện
 *  ẢNH; lỗi tải/không có (vd phiên Google) lùi về chữ cái đầu. */
function AvatarCircle({ url, initial, size, fontSize }: { url?: string | null; initial: string; size: number; fontSize: number }) {
  const [broken, setBroken] = useState(false);
  if (url && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        width={size}
        height={size}
        onError={() => setBroken(true)}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span className="grid shrink-0 place-items-center text-white" style={{ width: size, height: size, borderRadius: "50%", background: CORAL, fontWeight: 800, fontSize }}>{initial}</span>
  );
}

export default function WebUserChrome({
  token,
  profile,
  seasonalTheme,
  initialTab,
  shopDetailKey,
  checkoutCode,
  children,
}: {
  token: string;
  profile: ProfileLike;
  seasonalTheme?: "off" | "christmas";
  initialTab?: string;
  /** Key trang chi tiết sản phẩm (/user/shop/<key>) — route chi
   *  tiết truyền xuống để shopNode render TRANG CHI TIẾT thay
   *  vì lưới sản phẩm. */
  shopDetailKey?: string;
  /** Mã đơn trang CHECKOUT (/user/checkout/<mã>) — route
   *  checkout truyền xuống để shopNode render TRANG THANH TOÁN
   *  của đúng đơn đó thay vì lưới/chi tiết. */
  checkoutCode?: string;
  children: (wc: WebChromeProps) => React.ReactNode;
}) {
  const router = useRouter();
  const isXmas = seasonalTheme === "christmas";
  // api() dựng ĐÚNG pattern của ActivityApp (Bearer + no-store +
  // ném Error kèm message từ server) — chrome cần gọi shop API
  // cho checkout giỏ + đọc cấu hình cổng.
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

  const [tab, setTab] = useState<string>(isWebTabKey("user", initialTab) ? initialTab : "profile");
  /* Locale DÙNG CHUNG với trang công khai (Tín bắt lỗi 2026-12-03
   * 09:02: drawer user còn công tắc VI/EN cũ, không tiền tệ):
   * state khởi tạo VI/VND rồi đọc cookie puni_lang/puni_currency
   * ngay khi mount (drawer đang đóng nên không chớp hình); đổi
   * lựa chọn = ghi cookie đúng định dạng của pub/client + đổi
   * state, shopNode remount theo locale mới để nạp lại catalog. */
  const [lang, setLangState] = useState<Lang>("vi");
  const [currency, setCurrencyState] = useState<CurrencyCode>("VND");
  const [locOpen, setLocOpen] = useState(false);
  const [locTab, setLocTab] = useState<"lang" | "cur">("lang");
  useEffect(() => {
    try {
      const jar = document.cookie || "";
      const read = (name: string) => jar.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
      const l = read(LANG_COOKIE);
      if (isPubLang(l)) setLangState(l);
      const cu = read(CURRENCY_COOKIE);
      if (isCurrencyCode(cu)) setCurrencyState(cu);
    } catch { /* cookie bị chặn: giữ mặc định VI/VND */ }
  }, []);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`; } catch { /* như trên */ }
  }, []);
  const setCurrency = useCallback((c: CurrencyCode) => {
    setCurrencyState(c);
    try { document.cookie = `${CURRENCY_COOKIE}=${c}; path=/; max-age=31536000; samesite=lax`; } catch { /* như trên */ }
  }, []);

  // Đồng bộ mục đang mở theo route: điều hướng mềm giữa các
  // trang /user/<key> mount lại page nhưng chrome có thể còn
  // mounted — initialTab đổi thì tab đi theo.
  useEffect(() => {
    if (isWebTabKey("user", initialTab)) setTab(initialTab);
  }, [initialTab]);
  const t = useCallback((vi: string, en: string) => (lang === "en" ? en : vi), [lang]);

  const [items, setItems] = useState<CartItem[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [toast, setToast] = useState("");
  const toastRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastRef.current) clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(""), 2600);
  }, []);

  const addItem = useCallback((it: Omit<CartItem, "key"> & { key?: string }) => {
    const key = it.key || `${it.kind}:${it.variantId ?? it.packageId ?? it.name}`;
    const addQty = Math.max(1, Math.min(10, Math.floor(Number(it.qty) || 1)));
    setItems((cur) => {
      const ex = cur.find((c) => c.key === key);
      if (ex) return cur.map((c) => (c.key === key ? { ...c, qty: Math.min(10, (c.qty ?? 1) + addQty) } : c));
      return [...cur, { ...it, qty: addQty, key }];
    });
    showToast(t("Đã thêm vào giỏ hàng", "Added to cart"));
  }, [showToast, t]);
  const removeItem = useCallback((key: string) => setItems((cur) => cur.filter((c) => c.key !== key)), []);
  const clearCart = useCallback(() => setItems([]), []);
  const total = useMemo(() => items.reduce((s, i) => s + (Number(i.priceVnd) || 0) * (i.qty ?? 1), 0), [items]);

  const cartCtx: CartCtx = useMemo(
    () => ({ items, count: items.length, total, addItem, removeItem, clearCart, openCart: () => setCartOpen(true), lang, currency, t }),
    [items, total, addItem, removeItem, clearCart, lang, currency, t],
  );

  // key theo locale: đổi ngôn ngữ/tiền tệ là shop remount, gọi
  // lại API catalog (server đọc cookie mới) -> tên + giá đổi theo.
  const shopNode = useMemo(() => <WebShopV10 key={`${lang}:${currency}`} api={api} detailKey={shopDetailKey} checkoutCode={checkoutCode} />, [api, shopDetailKey, checkoutCode, lang, currency]);
  const wc: WebChromeProps = useMemo(
    () => ({
      tab,
      onTab: (x: string) => {
        setTab(x);
        setMenuOpen(false);
        // Điều hướng sang TRANG RIÊNG của mục ở ĐƯỜNG DẪN GỐC
        // (tái cấu trúc 2026-12-03: bỏ tiền tố /user trên web —
        // chrome này không còn là chrome khách chính nữa, giữ
        // ánh xạ đúng để không bề mặt nào trỏ về URL cũ).
        if (isWebTabKey("user", x)) {
          const ROOT_PATH: Record<string, string> = { profile: "/profile", shop: "/", orders: "/orders", tickets: "/tickets", recruit: "/recruit", board: "/board", coupons: "/coupons", support: "/support", faq: "/faq" };
          router.push(ROOT_PATH[x] ?? "/profile");
        }
      },
      shopNode,
    }),
    [tab, shopNode, router],
  );

  const curLangName = PUB_LANGS.find((l) => l.code === lang)?.name ?? lang;
  const botName = profile.botName || "Puni Store";
  const username = profile.username || "";
  const initial = (username.trim()[0] || "P").toUpperCase();

  const NAV: { key: string; vi: string; en: string; icon: string }[] = [
    { key: "profile", vi: "Hồ sơ", en: "Profile", icon: IC.user },
    { key: "shop", vi: "Sản phẩm", en: "Shop", icon: IC.box },
    { key: "orders", vi: "Đơn hàng", en: "Orders", icon: IC.receipt },
    { key: "tickets", vi: "Ticket của tôi", en: "My tickets", icon: IC.ticket },
    { key: "recruit", vi: "Tuyển dụng", en: "Careers", icon: IC.briefcase },
    { key: "board", vi: "Bảng xếp hạng", en: "Leaderboard", icon: IC.medal },
    { key: "coupons", vi: "Mã giảm giá", en: "Coupons", icon: IC.percent },
    // Các mục từng nằm trong "Menu mở rộng" của Hồ sơ — ở cửa web
    // đưa THẲNG vào burger, mỗi mục là một trang riêng (Tín lệnh
    // 2026-12-01 20:06). "Đánh giá nhân viên" CỐ Ý không có ở đây:
    // cửa web ẩn hẳn tính năng đó (chặn cả ở API staff-ratings).
    { key: "support", vi: "Bài viết và hướng dẫn", en: "Guides & articles", icon: IC.shield },
    { key: "faq", vi: "Câu hỏi thường gặp", en: "FAQ", icon: IC.search },
  ];

  return (
    <Ctx.Provider value={cartCtx}>
      <div style={{ background: "#fff", minHeight: "100vh", fontFamily: "var(--font-bvp), 'Be Vietnam Pro', system-ui, sans-serif", color: INK }}>
        {/* ===== Header dính ===== */}
        <header
          className="sticky top-0 z-50"
          style={{ background: "rgba(255,255,255,.88)", backdropFilter: "saturate(1.4) blur(14px)", borderBottom: "1px solid #F0F0F1" }}
        >
          <div className="mx-auto flex w-full max-w-[1200px] items-center gap-3 px-4 sm:px-6" style={{ height: 68 }}>
            <span className="flex flex-col items-start justify-center">
              {/* Logo CHÍNH THỨC dạng ảnh (Tín gửi 2026-12-01
                  21:38) thay ô chữ cái + tên chữ ở header /user —
                  đúng tỉ lệ gốc, nền trắng hoà header sáng. */}
              <img src="/brand/logo-punistore.png" alt={botName} className="h-[32px] sm:h-[38px]" style={{ width: "auto", display: "block" }} />
              <small className="hidden sm:block" style={{ fontSize: 10.5, color: MUTED, fontWeight: 500, letterSpacing: ".04em", marginTop: 1 }}>
                {t("SẢN PHẨM SỐ & DISCORD", "DIGITAL GOODS & DISCORD")}
              </small>
            </span>
            {/* Cụm phải: giỏ -> chip user -> burger Ở MÉP PHẢI NHẤT
                (margin-left:auto trên cả cụm; burger là phần tử
                cuối cùng, không gì nằm sau nó). */}
            <div className="flex items-center gap-2.5" style={{ marginLeft: "auto" }}>
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={t("Giỏ hàng", "Cart")}
                className="relative grid place-items-center bg-white transition hover:bg-[#FAFAF8]"
                style={{ width: 42, height: 42, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${LINE}`, color: INK }}
              >
                <Svg d={IC.cart} />
                {items.length > 0 && (
                  <span className="absolute grid place-items-center text-white" style={{ top: -6, right: -6, minWidth: 20, height: 20, padding: "0 5px", borderRadius: 999, background: "#0B8BD4", fontSize: 11, fontWeight: 800, border: "2px solid #fff" }}>
                    {items.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => wc.onTab("profile")}
                className="flex items-center gap-2.5 bg-white"
                style={{ padding: "5px 12px 5px 5px", border: `1px solid ${LINE}`, borderRadius: 999 }}
              >
                <AvatarCircle url={profile.avatarUrl} initial={initial} size={32} fontSize={13} />
                <span className="hidden text-left sm:block" style={{ lineHeight: 1.15 }}>
                  <b style={{ fontSize: 13.5, fontWeight: 700, display: "block", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{username}</b>
                  <small style={{ fontSize: 11, color: "#9A6A06", fontWeight: 700 }}>{t("Khách hàng", "Customer")}</small>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Menu"
                className="grid place-items-center bg-white transition hover:bg-[#FAFAF8]"
                style={{ width: 42, height: 42, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${LINE}`, color: INK, marginLeft: "auto" }}
              >
                <Svg d={IC.burger} />
              </button>
            </div>
          </div>
          {isXmas ? <ChristmasLights /> : null}
        </header>
        {isXmas ? <SeasonalSnow /> : null}
        {/* Santa pixel ĐÃ GỠ HẲN (Tín lệnh 2026-12-03 18:22). */}

        {/* ===== Nội dung (panel /user với webChrome) ===== */}
        <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6">{children(wc)}</div>

        {/* ===== Footer bản quyền — CHỈ cửa web (Tín chốt lại
            2026-12-01 21:18): "© 2026 punistore.com. All rights
            reserved. | Developed by thanhtinz" — tên thanhtinz
            bấm mở card liên hệ (Facebook/Discord từ Cấu hình
            website). Đặt ở chrome chung nên màn nào trong /user
            web cũng có. Mini App không đặt footer kiểu này. ===== */}
        <footer className="mx-auto w-full max-w-[1200px] px-4 sm:px-6" style={{ paddingTop: 30, paddingBottom: 26 }}>
          <p className="text-center" style={{ fontSize: 12, color: MUTED, lineHeight: 1.6 }}>
            © 2026 punistore.com. All rights reserved. | Developed by <DevCredit facebookUrl={profile.devFacebookUrl} discordUrl={profile.devDiscordUrl} />
          </p>
        </footer>

        {/* Nút về đầu trang VÒNG TIẾN TRÌNH TRÒN (Tín chốt
            2026-12-03): variant "user" nâng nút lên trên dải
            dính đáy của trang Thử đồ ở khổ hẹp. */}
        <BackToTop variant="user" label={t("Về đầu trang", "Back to top")} />

        {/* ===== Scrim + drawers ===== */}
        {(menuOpen || cartOpen) && (
          <button type="button" aria-label={t("Đóng", "Close")} className="fixed inset-0 z-[80] h-full w-full cursor-default" style={{ background: "rgba(12,12,14,.44)", backdropFilter: "blur(3px)" }} onClick={() => { setMenuOpen(false); setCartOpen(false); }} />
        )}

        {/* Drawer menu — mở từ cạnh TRÁI (Tín lệnh 2026-12-01
            19:59; nút burger giữ nguyên vị trí ở header, chỉ đổi
            phía trượt của panel). */}
        <aside
          className="fixed top-0 left-0 z-[90] flex flex-col bg-white shadow-2xl transition-transform duration-300"
          style={{ height: "100dvh", width: "min(360px,94vw)", transform: menuOpen ? "none" : "translateX(-102%)" }}
          aria-hidden={!menuOpen}
        >
          <div className="flex items-center justify-between gap-2.5 px-5 py-[18px]" style={{ borderBottom: "1px solid #F0F0F1" }}>
            <b style={{ fontSize: 16.5, fontWeight: 800 }}>{botName}</b>
            <button type="button" onClick={() => setMenuOpen(false)} aria-label={t("Đóng", "Close")} className="grid place-items-center bg-white" style={{ width: 42, height: 42, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
              <Svg d={IC.x} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5">
            <div className="flex items-center gap-3 rounded-[18px] p-3" style={{ border: `1px solid ${LINE}`, background: "#FAFAF8", marginBottom: 12 }}>
              <AvatarCircle url={profile.avatarUrl} initial={initial} size={46} fontSize={17} />
              <span className="min-w-0">
                <b style={{ fontSize: 15.5, fontWeight: 800, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{username}</b>
                <span className="inline-flex items-center gap-1" style={{ background: "#FBF3DF", color: "#9A6A06", fontSize: 11, fontWeight: 800, padding: "4px 9px", borderRadius: 999, marginTop: 4 }}>
                  <Svg d={IC.star} size={11} fill />{t("Khách hàng của shop", "Shop customer")}
                </span>
              </span>
            </div>
            <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".13em", textTransform: "uppercase", color: MUTED, padding: "8px 12px 6px" }}>{t("Trang của tôi", "My page")}</p>
            {NAV.map((n) => {
              const on = tab === n.key;
              return (
                <button
                  key={n.key}
                  type="button"
                  onClick={() => wc.onTab(n.key)}
                  className="flex w-full items-center gap-3 text-left transition"
                  style={{ padding: "13px 12px", borderRadius: 14, fontSize: 15, fontWeight: 600, background: on ? "#E6F7F4" : "transparent", color: on ? "#078A77" : "#3D3D42" }}
                >
                  <span style={{ color: on ? "#0B8BD4" : MUTED }}><Svg d={n.icon} size={19} /></span>
                  {t(n.vi, n.en)}
                  {on && <span style={{ marginLeft: "auto", color: "#0B8BD4" }}><Svg d={IC.check} size={18} /></span>}
                </button>
              );
            })}
            <div style={{ height: 1, background: "#F0F0F1", margin: "12px 6px" }} />
            <a
              href={profile.inviteUrl || "https://discord.com/app"}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center gap-3"
              style={{ padding: "13px 12px", borderRadius: 14, fontSize: 15, fontWeight: 600, color: "#3D3D42" }}
            >
              <span style={{ color: MUTED }}>
                <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.79 19.79 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 00.031.056 19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 01.077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.3 12.3 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.84 19.84 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" /></svg>
              </span>
              {t("Vào server Discord", "Join the Discord server")}
            </a>
            <div style={{ height: 1, background: "#F0F0F1", margin: "12px 6px" }} />
            <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".13em", textTransform: "uppercase", color: MUTED, padding: "8px 12px 6px" }}>
              {t("Ngôn ngữ & tiền tệ", "Language & currency")}
            </p>
            {/* ĐÚNG MỘT hàng chọn ngôn ngữ + tiền tệ như drawer
              * công khai (Tín lệnh mẫu 2026-12-02 19:44, áp cho
              * menu user 2026-12-03): địa cầu + tên ngôn ngữ bản
              * ngữ + gạch đứng + mã tiền tệ + chevron — bấm mở
              * LocaleSheet dùng chung. Bọc .pub10 + LOCALE_CSS
              * để dùng đúng CSS của sheet bên trang công khai. */}
            <div className="pub10">
              <style>{LOCALE_CSS}</style>
              <button type="button" className="locrow" onClick={() => { setMenuOpen(false); setLocTab("lang"); setLocOpen(true); }}>
                <span className="locrow-ic"><IGlobe size={19} /></span>
                <span className="locrow-lang">{curLangName}</span>
                <span className="locrow-div" aria-hidden="true" />
                <span className="locrow-cur">{currencyShortLabel(currency)}</span>
                <span className="chev"><IChev /></span>
              </button>
            </div>
            <p style={{ fontSize: 12, color: MUTED, lineHeight: 1.55, padding: "10px 12px 0" }}>
              {t("Đổi ngôn ngữ và tiền tệ áp dụng ngay cho mục Sản phẩm và giá hiển thị trên toàn bộ cửa hàng web.", "Language and currency changes apply right away to the Shop section and displayed prices across the web store.")}
            </p>
          </div>
        </aside>

        {/* Sheet chọn ngôn ngữ + tiền tệ DÙNG CHUNG với trang
          * công khai — chọn là ghi cookie + shop nạp lại ngay. */}
        <div className="pub10">
          <style>{LOCALE_CSS}</style>
          <LocaleSheet
            open={locOpen}
            tab={locTab}
            onTab={setLocTab}
            onClose={() => setLocOpen(false)}
            lang={lang}
            onLangChange={setLang}
            currency={currency}
            onCurrencyChange={setCurrency}
          />
        </div>

        {/* Drawer giỏ hàng */}
        <CartDrawer
          api={api}
          open={cartOpen}
          onClose={() => setCartOpen(false)}
          onGoOrders={() => { setCartOpen(false); wc.onTab("orders"); }}
        />

        {/* Toast */}
        <div
          className="fixed left-1/2 z-[120] flex items-center gap-2 text-white transition-transform duration-300"
          style={{ bottom: 26, transform: toast ? "translate(-50%,0)" : "translate(-50%,80px)", background: INK, fontSize: 14, fontWeight: 700, padding: "13px 22px", borderRadius: 999, boxShadow: "0 32px 72px -20px rgba(16,16,20,.25)", maxWidth: "92vw" }}
          role="status"
        >
          <span style={{ color: "#7BD8A4" }}><Svg d={IC.check} size={16} /></span>
          {toast}
        </div>
      </div>
    </Ctx.Provider>
  );
}

/* ---------------- Drawer giỏ hàng + checkout tuần tự ---------------- */

/* ---------------- Drawer giỏ hàng + tạo đơn -> CHECKOUT ----------------
 * LUỒNG MỚI (Tín lệnh 2026-12-02 23:27 + 23:28): giỏ KHÔNG
 * chọn cổng nữa — bấm Thanh toán = tạo lần lượt từng đơn ở
 * trạng thái CHƯA chọn phương thức (đúng như form mua lẻ), rồi
 * đưa khách tới TRANG CHECKOUT của đơn: đúng 1 đơn -> thẳng
 * /user/checkout/<mã>; nhiều đơn -> /user/orders (mỗi đơn chờ
 * thanh toán hiện nổi bật ở đó, bấm vào là vào lại checkout
 * của đơn đó tới khi hết giờ chờ). Phương thức chọn ở trang
 * checkout như đơn lẻ. Đường cũ (chốt method + mạng ngay trong
 * drawer rồi khởi tạo artefacts tại đây) ĐÃ GỠ vì mâu thuẫn
 * luồng "chọn cổng ở màn thanh toán". */

function CartDrawer({ api, open, onClose, onGoOrders }: { api: Api; open: boolean; onClose: () => void; onGoOrders: () => void }) {
  const cart = useCart();
  const { t } = cart;
  const router = useRouter();
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: { name: string; code: string }[]; failed: { name: string; error: string } | null } | null>(null);

  const hasBoost = cart.items.some((i) => i.kind === "boost");
  const inviteOk = !hasBoost || /discord\.(gg|com\/invite)\/\S+|^\S{2,}$/i.test(invite.trim()) && invite.trim().length >= 2;

  /** Đi tiếp sau khi tạo đơn xong: 1 đơn -> thẳng trang
   *  checkout của đơn; nhiều đơn -> mục Đơn hàng (dải đơn chờ
   *  thanh toán ở đầu mục đưa vào checkout từng đơn). */
  const goAfterCreate = useCallback((created: { name: string; code: string }[]) => {
    onClose();
    if (created.length === 1 && created[0].code) router.push(`/checkout/${created[0].code}`);
    else onGoOrders();
  }, [onClose, onGoOrders, router]);

  async function checkout() {
    if (busy || cart.items.length === 0) return;
    if (hasBoost && !invite.trim()) { setResult({ created: [], failed: { name: t("Gói Boost", "Boost package"), error: t("Giỏ có gói Boost — hãy nhập link invite server trước khi thanh toán.", "Cart contains a Boost package — enter the server invite link first.") } }); return; }
    setBusy(true);
    setResult(null);
    const created: { name: string; code: string }[] = [];
    let failed: { name: string; error: string } | null = null;
    for (const it of [...cart.items]) {
      try {
        let d: any;
        // KHÔNG gửi payMethod/method: đơn tạo CHƯA chọn cổng —
        // khách chọn ở trang checkout như đơn lẻ (luồng mới).
        if (it.kind === "catalog") {
          d = await api("/api/activity/user/shop/buy", { method: "POST", body: JSON.stringify({ variantId: it.variantId, quantity: it.qty ?? 1 }) });
          created.push({ name: it.name, code: String(d?.order?.orderCode || d?.order?.code || "") });
        } else if (it.kind === "boost") {
          d = await api("/api/activity/user/shop/boost-buy", { method: "POST", body: JSON.stringify({ packageId: it.packageId, invite: invite.trim(), quantity: it.qty ?? 1 }) });
          created.push({ name: it.name, code: String(d?.order?.orderCode || d?.order?.code || "") });
        } else {
          d = await api("/api/activity/user/shop/decor/buy", { method: "POST", body: JSON.stringify({ variantId: it.variantId, qty: it.qty ?? 1 }) });
          created.push({ name: it.name, code: String(d?.order?.code || d?.order?.orderCode || "") });
        }
        cart.removeItem(it.key);
      } catch (e: any) {
        failed = { name: it.name, error: String(e?.message || t("Không tạo được đơn.", "Could not create the order.")) };
        break; // dừng ở món lỗi — các món sau chưa tạo đơn
      }
    }
    setBusy(false);
    // Tạo xong HẾT (không lỗi): đi thẳng — 1 đơn vào checkout
    // của đơn, nhiều đơn về Đơn hàng. Có lỗi giữa chừng: ở lại
    // drawer hiện kết quả + nút đi tiếp tới các đơn đã tạo.
    if (!failed && created.length > 0) { goAfterCreate(created); return; }
    setResult({ created, failed });
  }

  const kindLabel = (k: CartItem["kind"]) => (k === "boost" ? "Boost" : k === "decor" ? t("Trang trí Discord", "Discord decor") : t("Gói sản phẩm", "Product package"));

  return (
    <aside
      className="fixed top-0 right-0 z-[90] flex flex-col bg-white shadow-2xl transition-transform duration-300"
      style={{ height: "100dvh", width: "min(380px,94vw)", transform: open ? "none" : "translateX(102%)" }}
      aria-hidden={!open}
    >
      <div className="flex items-center justify-between gap-2.5 px-5 py-[18px]" style={{ borderBottom: "1px solid #F0F0F1" }}>
        <b style={{ fontSize: 16.5, fontWeight: 800 }}>
          {t("Giỏ hàng", "Cart")} <span style={{ color: MUTED }}>({cart.count})</span>
        </b>
        <button type="button" onClick={onClose} aria-label={t("Đóng", "Close")} className="grid place-items-center bg-white" style={{ width: 42, height: 42, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
          <Svg d={IC.x} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-5" style={{ paddingTop: 6 }}>
        {cart.items.length === 0 && !result && (
          <p className="text-center" style={{ padding: "44px 16px", color: MUTED, fontWeight: 600, fontSize: 14.5, lineHeight: 1.6 }}>
            {t("Giỏ đang trống — xem mục Sản phẩm để chọn món nhé.", "Your cart is empty — browse the Shop to pick something.")}
          </p>
        )}
        {cart.items.map((it) => (
          <div key={it.key} className="flex items-center gap-3" style={{ padding: "15px 2px", borderBottom: "1px solid #F0F0F1" }}>
            <span className="grid shrink-0 place-items-center text-white" style={{ width: 52, height: 52, borderRadius: 14, background: it.kind === "boost" ? "linear-gradient(135deg,#1D6FF2,#00B7EB)" : it.kind === "decor" ? "linear-gradient(135deg,#F04E8C,#FF8A00)" : CORAL }}>
              <Svg d={it.kind === "boost" ? "M13.5 3.5L6 13.6h4.6l-1.2 6.9L17 10.4h-4.6z" : IC.box} size={22} />
            </span>
            <span className="min-w-0 flex-1">
              <b style={{ fontSize: 14, fontWeight: 700, display: "block", lineHeight: 1.4 }}>{it.name}</b>
              <small style={{ fontSize: 12.5, color: MUTED, fontWeight: 600 }}>{kindLabel(it.kind)}{(it.qty ?? 1) > 1 ? ` · ×${it.qty}` : ""}</small>
            </span>
            <span className="shrink-0 text-right">
              <b style={{ fontSize: 14.5, fontWeight: 800, display: "block" }}>{vnd(it.priceVnd * (it.qty ?? 1))}</b>
              <button type="button" onClick={() => cart.removeItem(it.key)} className="inline-flex items-center gap-1" style={{ fontSize: 12, color: MUTED, fontWeight: 600, marginTop: 6 }}>
                <Svg d={IC.trash} size={13} />{t("Xoá", "Remove")}
              </button>
            </span>
          </div>
        ))}

        {result && (
          <div className="my-4 rounded-2xl p-4" style={{ background: "#FAFAF8", border: `1px solid ${LINE}` }}>
            {result.created.length > 0 && (
              <>
                <p className="flex items-center gap-2" style={{ fontSize: 14, fontWeight: 800, color: "#178A4C" }}>
                  <Svg d={IC.check} size={16} />{t("Đã tạo đơn thành công:", "Orders created:")}
                </p>
                <ul className="mt-2 space-y-1">
                  {result.created.map((c, i) => (
                    <li key={i} style={{ fontSize: 13.5, fontWeight: 600 }}>{c.name}{c.code ? <> — <b>{c.code}</b></> : null}</li>
                  ))}
                </ul>
                <p style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55, marginTop: 8 }}>
                  {t("Mỗi đơn có trang thanh toán riêng — chọn phương thức và trả ở trang thanh toán của từng đơn.", "Each order has its own checkout page — pick a method and pay on each order's checkout page.")}
                </p>
                <button type="button" onClick={() => goAfterCreate(result.created)} className="mt-3 w-full text-white" style={{ background: CORAL, borderRadius: 999, padding: "12px 0", fontWeight: 700, fontSize: 14 }}>
                  {result.created.length === 1 ? t("Đi tới thanh toán", "Go to checkout") : t("Đi tới Đơn hàng", "Go to Orders")}
                </button>
              </>
            )}
            {result.failed && (
              <p style={{ fontSize: 13.5, fontWeight: 600, color: "#B3261E", lineHeight: 1.55, marginTop: result.created.length ? 12 : 0 }}>
                {t("Món", "Item")} “{result.failed.name}” {t("chưa tạo được đơn:", "could not be ordered:")} {result.failed.error}
                {result.created.length > 0 ? t(" Các món sau đó chưa được tạo — xử lý món này rồi thanh toán tiếp phần còn lại trong giỏ.", " Later items were not ordered — resolve this one, then check out the rest of the cart.") : ""}
              </p>
            )}
          </div>
        )}
      </div>

      {cart.items.length > 0 && (
        <div style={{ borderTop: "1px solid #F0F0F1", padding: "18px 20px 22px" }}>
          <div className="flex items-baseline justify-between" style={{ marginBottom: 6 }}>
            <small style={{ fontSize: 13, color: MUTED, fontWeight: 600 }}>{t("Tổng cộng", "Total")}</small>
            <b style={{ fontSize: 21, fontWeight: 900, letterSpacing: "-.02em" }}>{vnd(cart.total)}</b>
          </div>
          {hasBoost && (
            <div className="mt-3">
              <label style={{ fontSize: 12, fontWeight: 700, color: MUTED, display: "block", marginBottom: 6 }}>{t("Link invite server Discord (bắt buộc cho Boost)", "Discord server invite link (required for Boost)")}</label>
              <input
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                placeholder="https://discord.gg/..."
                className="w-full outline-none"
                style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: "11px 13px", fontSize: 14 }}
              />
              {!inviteOk && invite.length > 0 && <p style={{ fontSize: 12, color: "#B3261E", fontWeight: 600, marginTop: 5 }}>{t("Link invite chưa hợp lệ.", "Invite link looks invalid.")}</p>}
            </div>
          )}
          <div className="flex gap-2.5" style={{ fontSize: 12.5, color: "#3D3D42", lineHeight: 1.55, background: "#FAFAF8", border: "1px solid #F0F0F1", borderRadius: 13, padding: "11px 13px", margin: "12px 0 16px" }}>
            <span style={{ color: "#1D6FF2", flex: "none", marginTop: 1 }}><Svg d={IC.shield} size={16} /></span>
            <span>{t("Thanh toán trực tiếp cho từng đơn — không qua ví, không số dư. Hệ thống tạo lần lượt từng đơn trong giỏ, tạo xong bạn chọn phương thức và thanh toán ở trang thanh toán của đơn.", "Pay directly per order — no wallet, no balance. Orders are created one by one from your cart; afterwards you pick a method and pay on each order's checkout page.")}</span>
          </div>
          <button
            type="button"
            onClick={checkout}
            disabled={busy || (hasBoost && !invite.trim())}
            className="w-full text-white disabled:opacity-50"
            style={{ background: CORAL, borderRadius: 999, padding: "15px 0", fontWeight: 700, fontSize: 15.5, boxShadow: "0 10px 24px -10px rgba(11,139,212,.55)" }}
          >
            {busy ? t("Đang tạo đơn…", "Creating orders…") : t("Thanh toán", "Check out")}
          </button>
          <button type="button" onClick={onClose} className="w-full" style={{ marginTop: 8, padding: "9px 0", fontSize: 13.5, fontWeight: 700, color: "#3D3D42" }}>
            {t("Tiếp tục xem sản phẩm", "Continue shopping")}
          </button>
        </div>
      )}
    </aside>
  );
}

export { GOLD };
