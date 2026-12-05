"use client";

/** CHROME DÙNG CHUNG cho MỌI bề mặt web công khai (trang chủ +
 *  trang chi tiết /san-pham/* + /bo-suu-tap/*): ĐÚNG MỘT header
 *  (logo ẢNH + menu + trạng thái phiên + drawer) và ĐÚNG MỘT
 *  footer như trang chủ — Tín bắt lỗi 2026-12-02 11:36: trang
 *  chi tiết từng dùng header/footer rút gọn riêng, nhìn khác hẳn
 *  trang chủ. Wordmark ở header/footer CHỈ là ảnh logo chính thức
 *  trong suốt, không dùng chữ (cùng lệnh 2026-12-02).
 *
 *  anchorBase: "" khi ở chính trang chủ (link neo tại chỗ
 *  "#dich-vu"), "/" khi ở trang khác (link "/#dich-vu" về đúng
 *  mục của trang chủ). */
import { useEffect, useRef, useState } from "react";
import { ChristmasLights } from "@/components/seasonal-fx";
import BackToTop from "@/components/back-to-top";
import LoginPopup from "../w/login-popup";
import { PUB_DICT, PUB_LANGS, type Lang, type PubDict } from "./i18n";
import { toast } from "@/components/toast";
import { CURRENCIES, currencyShortLabel, currencySymbol, type CurrencyCode } from "@/lib/money";
import {
  IBolt, IBook, IBox, IBriefcase, IBurger, ICart, ICheck, IChev, IClose,
  IDiscord, IFacebook, IGlobe, IGrid, IHelp, IHome, ILogout, IMail, IReceipt, ISearch,
  ITag, ITrophy, IUser, IYoutube,
} from "./icons";

/** (ACCT_ICONS của drawer cũ đã GỠ 2026-12-04 cùng lượt bỏ
 *  nhóm tài khoản khỏi drawer theo lệnh Tín 13:59 — drawer nay
 *  chỉ còn danh mục + 4 mục cố định, icon khai báo tại chỗ.) */

/** Cache danh mục catalog cho mục Danh mục trong drawer —
 *  nạp 1 lần/phiên trang, dùng chung mọi PubHeader. */
let SHOP_CATS_CACHE: { slug: string; name: string; iconUrl: string | null }[] | null = null;

export type PubViewerProp = { name: string; avatarUrl?: string | null; rankName?: string | null } | null;

/** DROPDOWN USER ở header (Tín lệnh 2026-12-04 13:59): bấm vào
 *  avatar (mobile) hoặc avatar + tên (desktop) thì mở BẢNG XỔ
 *  XUỐNG — phía trên là thông tin user + RANK của họ; gạch
 *  ngang; bên dưới đúng 3 mục: Hồ sơ, Đơn hàng, BXH; thêm một
 *  gạch ngang + Đăng xuất ở cuối (giữ tối thiểu để thoát
 *  phiên). Đóng khi bấm ra ngoài, nhấn Escape hoặc chọn mục.
 *  Chưa đăng nhập KHÔNG dùng component này (giữ nút mở popup
 *  đăng nhập như hiện hành). */
export function UserMenu({ viewer, lang, withName }: { viewer: NonNullable<PubViewerProp>; lang: Lang; withName?: boolean }) {
  const t = PUB_DICT[lang];
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open ]);
  const kk = (k: keyof PubDict): string => (t[k] as string) || (PUB_DICT.en[k] as string) || (PUB_DICT.vi[k] as string) || "";
  const nav = t.acctNav ?? PUB_DICT.vi.acctNav;
  const items = [
    { href: "/profile", label: nav[0] ?? "Hồ sơ", Icon: IUser },
    { href: "/orders", label: nav[1] ?? "Đơn hàng", Icon: IReceipt },
    { href: "/board", label: nav[4] ?? "Bảng xếp hạng", Icon: ITrophy },
  ];
  const avatarInner = viewer.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={viewer.avatarUrl} alt="" />
  ) : (
    <span aria-hidden>{(viewer.name || "P").slice(0, 1).toUpperCase()}</span>
  );
  return (
    <span ref={ref} className="kk-uwrap">
      <button
        type="button"
        className={withName ? "loginlink kk-utrig" : "kk-utrig"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={viewer.name}
        title={viewer.name}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="kk-avatar" aria-hidden="true">{avatarInner}</span>
        {withName ? <span className="kk-uname">{viewer.name}</span> : null}
      </button>
      {open ? (
        <span className="kk-udd" role="menu">
          <span className="udd-head">
            <span className="kk-avatar udd-av" aria-hidden="true">{avatarInner}</span>
            <span className="udd-who">
              <b>{viewer.name}</b>
              <span className="udd-rank"><ITrophy size={13} /><span>{kk("kkRankWord")}: {viewer.rankName || kk("kkRankNone")}</span></span>
            </span>
          </span>
          <span className="udd-sep" aria-hidden="true" />
          {items.map((it) => (
            <a key={it.href} className="udd-item" role="menuitem" href={it.href} onClick={() => setOpen(false)}>
              <span className="dic"><it.Icon size={17} /></span>
              <span>{it.label}</span>
            </a>
          ))}
          <span className="udd-sep" aria-hidden="true" />
          <a className="udd-item udd-logout" role="menuitem" href="/api/web-auth/logout" onClick={() => toast.flash("success", lang === "en" ? "You have been signed out" : "Đã đăng xuất")}>
            <span className="dic"><ILogout size={17} /></span>
            <span>{t.logout}</span>
          </a>
        </span>
      ) : null}
    </span>
  );
}

export function PubLogo({ shopName, sub, href = "/" }: { shopName: string; sub?: string; href?: string }) {
  /* Logo CHÍNH THỨC dạng ảnh trong suốt (thay ô chữ cái +
   * wordmark chữ cũ ở header, drawer và footer — Tín chốt có
   * logo rồi thì không dùng chữ). KHÔNG vẽ lại/sửa hình; giữ
   * đúng tỉ lệ gốc. */
  return (
    <a className="logo" href={href} aria-label={shopName}>
      <span className="logocol">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo-punistore.png" alt={shopName} className="logoimg" />
        {sub ? <small className="logosub">{sub}</small> : null}
      </span>
    </a>
  );
}

/** Tên nhà phát triển ở footer — bấm mở card nhỏ chứa các dòng
 *  liên hệ ĐÃ CÓ link (Facebook/Discord từ Cấu hình website);
 *  đóng bằng nút X hoặc bấm ra ngoài. Card position FIXED mở lên
 *  phía trên nút, toạ độ kẹp cứng vào viewport (mép an toàn 12px
 *  mọi phía — đúng ở cả 390px và 360px), render ẩn tới khi đo
 *  xong. Cùng cơ chế với DevCredit ở footer /user. */
export function DevCreditPub({ facebookUrl, discordUrl, lang = "vi" }: { facebookUrl: string; discordUrl: string; lang?: Lang }) {
  const t = PUB_DICT[lang];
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
  if (!facebookUrl && !discordUrl) return <b>thanhtinz</b>;
  return (
    <span ref={ref} className="devwrap">
      <button ref={btnRef} type="button" className="devname" aria-expanded={open} onClick={() => setOpen((v) => !v)}>thanhtinz</button>
      {open && (
        <>
          <button type="button" aria-label={t.closeLabel} onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 94, background: "rgba(12,12,14,.35)", border: 0, padding: 0, cursor: "default" }} />
          <span className="devcard" ref={cardRef} style={{ position: "fixed", left: pos?.left ?? 12, bottom: pos?.bottom ?? 12, transform: "none", visibility: pos ? "visible" : "hidden" }}>
          <span className="devhead"><span>{t.devContact}</span><button type="button" aria-label={t.closeLabel} onClick={() => setOpen(false)}>✕</button></span>
          {facebookUrl ? (<a className="devrow" href={facebookUrl} target="_blank" rel="noreferrer"><span className="devic" style={{ background: "#1877F2" }}><IFacebook size={15} /></span><b>Facebook</b></a>) : null}
          {discordUrl ? (<a className="devrow" href={discordUrl} target="_blank" rel="noreferrer"><span className="devic" style={{ background: "#5865F2" }}><IDiscord size={16} /></span><b>Discord</b></a>) : null}
          </span>
        </>
      )}
    </span>
  );
}

export type PubHeaderProps = {
  shopName: string;
  viewer: PubViewerProp;
  googleConfigured: boolean;
  googlePending?: boolean;
  autoLogin?: boolean;
  inviteHref: string;
  seasonalTheme: "off" | "christmas";
  lang: Lang;
  onLangChange: (l: Lang) => void;
  currency: CurrencyCode;
  onCurrencyChange: (c: CurrencyCode) => void;
  showReviews: boolean;
  showFaq: boolean;
  anchorBase: "" | "/";
  logoHref?: string;
  /** Nút GIỎ HÀNG ở header (tái cấu trúc 2026-12-03: một chrome
   *  duy nhất cho mọi trang khách — giỏ sống trong CartProvider
   *  bọc ngoài, header chỉ nhận số lượng + hàm mở drawer giỏ).
   *  Không truyền -> không hiện nút giỏ. */
  cart?: { count: number; onOpen: () => void };
  /** (Lịch sử) Mục tài khoản trong drawer — TỪ 2026-12-04
   *  drawer KHÔNG còn nhóm tài khoản (Tín lệnh 13:59) nên prop
   *  này không còn được PubHeader render; giữ trong type để
   *  các nơi gọi cũ không phải sửa, điều hướng tài khoản nay
   *  qua UserMenu (dropdown trên header). */
  accountNav?: { href: string; label: string }[];
  /** THANH TÌM KIẾM ở header (redesign A 2026-12-03): truyền
   *  searchValue + onSearchChange thì ô tìm KIỂM SOÁT trực tiếp
   *  lưới shop của trang (trang chủ); truyền searchNav thì ô tìm
   *  là form độc lập — Enter/submit điều hướng về trang chủ kèm
   *  ?s=<từ khoá> để lưới lọc tiếp. Không truyền cả hai -> header
   *  không có hàng tìm kiếm. */
  searchValue?: string;
  onSearchChange?: (q: string) => void;
  searchNav?: boolean;
  /** Bấm danh mục Premium/Boost trong drawer khi đang ở trang
   *  chủ: bật lọc tại chỗ thay vì chỉ neo tới mục Dịch vụ (cùng
   *  cơ chế onSelectCategory của footer). */
  onSelectCategory?: (c: "premium" | "boost") => void;
};

/** SHEET CHỌN NGÔN NGỮ + TIỀN TỆ (Tín lệnh thiết kế 2026-12-02
 *  19:44): bottom sheet ở mobile / hộp popover ở desktop, 2 tab
 *  [Ngôn ngữ | Tiền tệ]. Tab Ngôn ngữ có ô tìm kiếm + danh sách
 *  tên BẢN NGỮ; tab Tiền tệ liệt kê mã + ký hiệu + tên. Chọn là
 *  ÁP DỤNG NGAY + đóng sheet. Dấu tick ở mục đang chọn. */
export function LocaleSheet(p: {
  open: boolean;
  tab: "lang" | "cur";
  onTab: (t: "lang" | "cur") => void;
  onClose: () => void;
  lang: Lang;
  onLangChange: (l: Lang) => void;
  currency: CurrencyCode;
  onCurrencyChange: (c: CurrencyCode) => void;
}) {
  const t = PUB_DICT[p.lang];
  const [query, setQuery] = useState("");
  useEffect(() => { if (p.open) setQuery(""); }, [p.open, p.tab]);
  if (!p.open) return null;
  const q = query.trim().toLowerCase();
  const langs = PUB_LANGS.filter((l) => !q || l.name.toLowerCase().includes(q) || l.code.includes(q));
  const pickLang = (l: Lang) => { p.onLangChange(l); p.onClose(); };
  const pickCur = (c: CurrencyCode) => { p.onCurrencyChange(c); p.onClose(); };
  return (
    <>
      <div className="locscrim" onClick={p.onClose} />
      <div className="locsheet" role="dialog" aria-modal="true">
        <div className="locgrab" aria-hidden="true" />
        <div className="loctabs">
          <button type="button" className={p.tab === "lang" ? "on" : ""} onClick={() => p.onTab("lang")}>{t.locLangTab}</button>
          <button type="button" className={p.tab === "cur" ? "on" : ""} onClick={() => p.onTab("cur")}>{t.locCurTab}</button>
          <button type="button" className="locx" aria-label="Close" onClick={p.onClose}><IClose /></button>
        </div>
        {p.tab === "lang" ? (
          <>
            <div className="locsearch">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.locSearch}
                aria-label={t.locSearch}
              />
            </div>
            <div className="loclist">
              {langs.map((l) => (
                <button key={l.code} type="button" className={`locitem${p.lang === l.code ? " on" : ""}`} onClick={() => pickLang(l.code)}>
                  <span className="locname">{l.name}</span>
                  {p.lang === l.code ? <span className="loccheck"><ICheck size={17} /></span> : null}
                </button>
              ))}
              {langs.length === 0 ? <p className="locempty">—</p> : null}
            </div>
          </>
        ) : (
          <div className="loclist">
            {CURRENCIES.map((c) => (
              <button key={c.code} type="button" className={`locitem${p.currency === c.code ? " on" : ""}`} onClick={() => pickCur(c.code)}>
                <span className="locsym">{currencySymbol(c.code)}</span>
                <span className="locname">{c.code} · {c.name}</span>
                {p.currency === c.code ? <span className="loccheck"><ICheck size={17} /></span> : null}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/** HEADER + DRAWER dùng chung — nguyên trạng header trang chủ:
 *  logo ảnh, menu neo các mục, avatar + tên khi ĐÃ có phiên
 *  web (bấm mở DROPDOWN user: thông tin + rank, Hồ sơ / Đơn
 *  hàng / BXH, Đăng xuất — Tín lệnh 2026-12-04 13:59); khi
 *  CHƯA có phiên thì bấm icon user mở POPUP đăng nhập. Burger
 *  mở drawer trái (CHỈ danh mục + Tuyển dụng / Mã giảm giá /
 *  Bài viết / Câu hỏi — cùng lệnh 2026-12-04). */
export function PubHeader(p: PubHeaderProps) {
  const [drawer, setDrawer] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(!!p.autoLogin);
  /* TOAST ĐĂNG NHẬP THÀNH CÔNG: popup đăng nhập ghi cờ
   * "puni:login-pending" ngay khi khách bấm nút OAuth; OAuth
   * quay về trang có header này — CHỈ khi phiên đã có thật
   * (viewer != null) và cờ còn tươi (< 10 phút) mới chào, nên
   * OAuth hỏng/huỷ thì không bắn nhầm. Chạy 1 lần khi mount. */
  const viewerName = p.viewer?.name || "";
  useEffect(() => {
    if (!viewerName) return;
    try {
      const at = Number(sessionStorage.getItem("puni:login-pending") || 0);
      if (at && Date.now() - at < 10 * 60_000) {
        sessionStorage.removeItem("puni:login-pending");
        toast.success(p.lang === "en" ? "Signed in successfully" : "Đăng nhập thành công");
      }
    } catch { /* storage bị chặn — bỏ qua */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [locOpen, setLocOpen] = useState(false);
  const [locTab, setLocTab] = useState<"lang" | "cur">("lang");
  /* Danh sách DANH MỤC THẬT của catalog cho drawer (Tín lệnh
   * 2026-12-04 13:59: drawer mở ra là thấy thẳng danh sách,
   * không còn mục thu/mở): nạp từ API catalog công khai, cache
   * ở module SHOP_CATS_CACHE dùng chung với PubFooter (footer
   * thường nạp TRƯỚC ngay khi trang tải) — mỗi lần mở drawer
   * effect ĐỒNG BỘ state từ cache, thiếu mới tự fetch (mọi
   * trang dùng chung chrome đều có drawer giống nhau). */
  const [shopCats, setShopCats] = useState<{ slug: string; name: string; iconUrl: string | null }[] | null>(SHOP_CATS_CACHE);
  useEffect(() => {
    if (!drawer) return;
    /* CACHE CÓ SẴN thì ĐỒNG BỘ vào state rồi thôi (đúng mẫu
     * PubFooter): footer nạp catalog ngay khi trang tải và
     * ghi SHOP_CATS_CACHE TRƯỚC khi khách mở drawer — state
     * của header lúc mount vẫn null, nếu effect thấy cache
     * rồi return luôn như trước thì drawer mất sạch danh mục
     * (chỉ còn "Tất cả sản phẩm" — lỗi Tín báo 2026-12-04
     * 20:09 sau build H8lfP0). */
    if (SHOP_CATS_CACHE) { setShopCats(SHOP_CATS_CACHE); return; }
    let dead = false;
    fetch("/api/activity/user/shop/catalog", { headers: { Accept: "application/json" } })
      .then((r) => r.json())
      .then((d) => {
        const cats = Array.isArray(d?.categories)
          ? d.categories.filter((c: any) => c?.slug && c?.name).map((c: any) => ({ slug: String(c.slug), name: String(c.name), iconUrl: c?.iconUrl ? String(c.iconUrl) : null }))
          : [];
        SHOP_CATS_CACHE = cats;
        if (!dead) setShopCats(cats);
      })
      .catch(() => {});
    return () => { dead = true; };
  }, [drawer]);
  const t = PUB_DICT[p.lang];
  const lang = p.lang;
  const isXmas = p.seasonalTheme === "christmas";
  const a = p.anchorBase;
  /* Nhãn các mục cố định của drawer (Tuyển dụng / Mã giảm giá /
   * Bài viết / Câu hỏi) lấy từ ĐÚNG bộ nhãn acctNav dùng cho
   * điều hướng tài khoản — cùng thứ tự ACCOUNT_NAV_HREFS. */
  const acctLabels = t.acctNav ?? PUB_DICT.vi.acctNav;
  /* Nhãn rút gọn cho 4 link header desktop (xem kk-navlinks). */
  const NAV_SHORT: Partial<Record<Lang, [string, string, string, string]>> = {
    vi: ["Tuyển dụng", "Mã giảm giá", "Bài viết", "Câu hỏi"],
    en: ["Careers", "Coupons", "Articles", "FAQ"],
  };
  const navShort = NAV_SHORT[lang];
  const openLocale = (tab: "lang" | "cur") => { setLocTab(tab); setLocOpen(true); };

  useEffect(() => {
    document.body.style.overflow = drawer ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [drawer]);

  const closeAndGo = () => setDrawer(false);

  const searchPh = t.searchPh ?? PUB_DICT.en.searchPh;
  const searchGo = t.searchGo ?? PUB_DICT.en.searchGo;
  const kk = (k: keyof PubDict): string => (t[k] as string) || (PUB_DICT.en[k] as string) || (PUB_DICT.vi[k] as string) || "";

  /* Form tìm kiếm DÙNG CHUNG cho ô pill desktop + lớp phủ
   * mobile: ở trang chủ ô tìm kiểm soát trực tiếp lưới (gõ là
   * lọc, Enter cuộn tới lưới); ở trang khác submit -> về trang
   * chủ kèm ?s= để lưới lọc tiếp (đúng cơ chế cũ). */
  const searchForm = (cls: string, autoFocus = false) => (
    <form
      className={cls}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (p.searchValue === undefined) {
          const q = new FormData(e.currentTarget).get("q");
          window.location.href = `/?s=${encodeURIComponent(String(q || ""))}#dich-vu`;
        } else {
          setSearchOpen(false);
          document.getElementById("dich-vu")?.scrollIntoView({ behavior: "smooth" });
        }
      }}
    >
      <ISearch size={19} />
      {p.searchValue !== undefined ? (
        <input value={p.searchValue} onChange={(e) => p.onSearchChange?.(e.target.value)} placeholder={searchPh} aria-label={searchPh} autoFocus={autoFocus} />
      ) : (
        <input name="q" placeholder={searchPh} aria-label={searchPh} autoFocus={autoFocus} />
      )}
      {cls.includes("kk-search") ? <button type="submit" className="kk-go">{searchGo}</button> : null}
    </form>
  );

  return (
    <>
      {/* HEADER theo PHƯƠNG ÁN A đã duyệt (Tín chốt 2026-12-04
        * 15:50 — mockup header-pc-mockup/option-a): DESKTOP 1
        * HÀNG ~72px: logo → nút Danh mục nền xanh nhạt (mở
        * drawer) → ô tìm giữa → 4 link Tuyển dụng / Mã giảm
        * giá / Bài viết / Câu hỏi → pill bộ chọn "VI · VND" →
        * icon giỏ có badge → nút Đăng nhập (đã login thì
        * UserMenu dropdown như cũ). ĐÃ GỠ khỏi header:
        * promobar teal, hàng nav kk-cats riêng, 2 khối thông
        * tin 2 dòng kk-sup (Hỗ trợ Discord / Tra cứu đơn) và
        * mọi gradient teal — thống nhất xanh #2563EB + navy.
        * MOBILE giữ cấu trúc hiện hành: burger · logo · cụm
        * [locale gọn][tìm][user]; bấm icon tìm mở lớp phủ ĐÈ
        * KÍN header (ô nhập + nút ✕). */}
      <header>
        <div className="wrap kk-hrow">
          <button className="kk-iconbtn kk-burger" type="button" aria-label="Menu" onClick={() => setDrawer(true)}><IBurger size={20} /></button>
          <PubLogo shopName={p.shopName} sub={t.logoSub} href={p.logoHref ?? "/"} />
          <button type="button" className="kk-catbtn" onClick={() => setDrawer(true)}>
            <IGrid size={18} /><span>{kk("kkTabCats")}</span><span className="kk-chevd"><IChev size={14} /></span>
          </button>
          {searchForm("kk-search")}
          <nav className="kk-navlinks" aria-label={kk("kkTabCats")}>
            {/* Nhãn NGẮN đúng mockup A đã duyệt (Tín liệt kê:
              * Tuyển dụng / Mã giảm giá / Bài viết / Câu hỏi) —
              * nhãn acctNav đầy đủ ("Bài viết và hướng dẫn"…)
              * làm hàng 1 dòng tràn ở 1440px, ô tìm bị bóp;
              * vi/en dùng bản ngắn, ngôn ngữ khác giữ acctNav. */}
            <a href="/recruit">{navShort?.[0] ?? acctLabels[3] ?? "Tuyển dụng"}</a>
            <a href="/coupons">{navShort?.[1] ?? acctLabels[5] ?? "Mã giảm giá"}</a>
            <a href="/support">{navShort?.[2] ?? acctLabels[6] ?? "Bài viết"}</a>
            <a href="/faq">{navShort?.[3] ?? acctLabels[7] ?? "Câu hỏi"}</a>
          </nav>
          <div className="kk-hright">
            <button type="button" className="kk-langbtn" onClick={() => openLocale("lang")} aria-label={t.langLabel}>
              <IGlobe size={17} /><span>{lang.toUpperCase()} · {p.currency}</span><span className="kk-chevd"><IChev size={13} /></span>
            </button>
            {p.cart ? (
              <>
                <span className="kk-hsep" aria-hidden="true" />
                <button type="button" className="kk-cartbtn" onClick={p.cart.onOpen} aria-label={kk("kkTabCart")}>
                  <ICart size={21} />{p.cart.count > 0 ? <span className="cbadge">{p.cart.count}</span> : null}
                </button>
              </>
            ) : null}
            {p.viewer ? (
              <UserMenu viewer={p.viewer} lang={lang} withName />
            ) : (
              <button type="button" className="kk-loginbtn" onClick={() => setLoginOpen(true)}><IUser size={16} />{kk("kkLogin")}</button>
            )}
          </div>
          <div className="kk-macts">
            {/* NÚT CHỌN NGÔN NGỮ & TIỀN TỆ ở header mobile
              * (Tín lệnh 2026-12-04 15:44: đưa từ footer lên
              * header) — dạng THẬT GỌN: globe + mã ngôn ngữ +
              * nhãn tiền tệ, bấm mở sheet dùng chung với
              * desktop. Cụm phải mobile: [locale][tìm][user],
              * vẫn chừa đủ chỗ cho burger + logo ở trái.
              * Làm đẹp lại 2026-12-04 22:23 (Tín gửi ảnh chê
              * pill to/viền nặng/glyph ₫ xấu): tiền tệ dùng
              * currencyShortLabel ("VNĐ" thay glyph ₫, tiền
              * khác hiện mã ISO) + nền tint/viền mảnh ở CSS
              * .kk-macts .locpill. */}
            <button type="button" className="locpill kk-locm" onClick={() => openLocale("lang")} aria-label={t.langLabel}>
              <IGlobe size={15} /><span>{lang.toUpperCase()} · {currencyShortLabel(p.currency)}</span>
            </button>
            <button className="kk-iconbtn" type="button" aria-label={searchPh} onClick={() => setSearchOpen(true)}><ISearch size={20} /></button>
            {/* NÚT GIỎ ở header mobile (Tín bắt lỗi 2026-12-05
              * 03:26: header mobile thiếu giỏ — desktop đã có từ
              * chốt 2026-12-03 "header có nút giỏ mọi trang").
              * Cùng nguồn p.cart với nút desktop: icon + badge
              * số lượng (trống thì ẩn badge), bấm mở drawer giỏ.
              * Cụm mobile thành [locale][tìm][giỏ][user]. */}
            {p.cart ? (
              <button type="button" className="kk-iconbtn kk-mcart" onClick={p.cart.onOpen} aria-label={kk("kkTabCart")}>
                <ICart size={20} />{p.cart.count > 0 ? <span className="cbadge">{p.cart.count}</span> : null}
              </button>
            ) : null}
            {p.viewer ? (
              <UserMenu viewer={p.viewer} lang={lang} />
            ) : (
              <button className="kk-iconbtn" type="button" aria-label={kk("kkLogin")} onClick={() => setLoginOpen(true)}><IUser size={20} /></button>
            )}
          </div>
          {/* LỚP TÌM KIẾM ĐÈ KÍN HEADER (mobile) */}
          <div className={`kk-soverlay${searchOpen ? " open" : ""}`}>
            {searchForm("sfield", true)}
            <button className="kk-iconbtn" type="button" aria-label={t.closeLabel} onClick={() => setSearchOpen(false)}><IClose size={20} /></button>
          </div>
        </div>
        {isXmas ? <ChristmasLights /> : null}
      </header>

      {/* ======= DRAWER (Tín lệnh 2026-12-04 13:59): đầu
        * avatar + tên khi đã đăng nhập (hoặc logo khi chưa);
        * thân CHỈ gồm danh sách DANH MỤC thật + Tuyển dụng +
        * Mã giảm giá + Bài viết + Câu hỏi — xem dbody. ======= */}
      <div className={`scrim${drawer ? " open" : ""}`} onClick={() => setDrawer(false)} />
      <aside className={`drawer${drawer ? " open" : ""}`} aria-hidden={!drawer}>
        <div className="dhead">
          {p.viewer ? (
            <span className="dwho">
              <span className="davatar">
                {p.viewer.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.viewer.avatarUrl} alt="" />
                ) : (
                  <span aria-hidden>{(p.viewer.name || "P").slice(0, 1).toUpperCase()}</span>
                )}
              </span>
              <b>{p.viewer.name}</b>
            </span>
          ) : (
            <PubLogo shopName={p.shopName} />
          )}
          <button className="iconbtn dclose" type="button" aria-label="Close" onClick={() => setDrawer(false)}><IClose size={17} /></button>
        </div>
        <div className="dbody">
          {/* DRAWER RÚT GỌN (Tín lệnh 2026-12-04 13:59): mở ra
            * CHỈ CÓ các DANH MỤC thật của catalog + Tuyển dụng +
            * Mã giảm giá + Bài viết + Câu hỏi. Nhóm tài khoản 9
            * mục, lối tắt Trang chủ, nút Đăng nhập/Đăng xuất
            * đều ĐÃ GỠ khỏi drawer — việc tài khoản đi qua
            * dropdown user trên header; chọn Ngôn ngữ & Tiền
            * tệ cũng nằm trên HEADER (nút gọn cạnh cụm phải —
            * Tín lệnh 2026-12-04 15:44, trước đó từng ở
            * footer). */}
          <div className="dlabel">{t.catRowLabel ?? PUB_DICT.en.catRowLabel ?? "Categories"}</div>
          {/* TẤT CẢ + DANH MỤC CÓ ICON (Tín lệnh 2026-12-04
            * 15:40): "Tất cả" mở trang /allproduct với icon
            * lưới riêng; mỗi danh mục hiện icon do chủ shop tải
            * lên ở /tinklh/danhmuc (Category.iconUrl qua API
            * catalog), chưa có icon thì dùng icon hộp vẽ sẵn. */}
          <a className="ditem dcat" href="/allproduct" onClick={closeAndGo}>
            <span className="dic"><IGrid size={18} /></span>
            <span className="dtxt"><b>{t.chipAll}</b></span>
            <span className="dchev"><IChev size={15} /></span>
          </a>
          {(shopCats ?? []).map((c) => (
            <a key={c.slug} className="ditem dcat" href={`/?cat=${encodeURIComponent(c.slug)}#dich-vu`} onClick={closeAndGo}>
              <span className="dic">
                {c.iconUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.iconUrl} alt="" />
                ) : (
                  <IBox size={18} />
                )}
              </span>
              <span className="dtxt"><b>{c.name}</b></span>
              <span className="dchev"><IChev size={15} /></span>
            </a>
          ))}
          <div className="dsep" />
          {[
            { href: "/recruit", label: acctLabels[3], Icon: IBriefcase },
            { href: "/coupons", label: acctLabels[5], Icon: ITag },
            { href: "/support", label: acctLabels[6], Icon: IBook },
            { href: "/faq", label: acctLabels[7], Icon: IHelp },
          ].map((it) => (
            <a key={it.href} className="ditem" href={it.href} onClick={closeAndGo}>
              <span className="dic"><it.Icon /></span>
              <span className="dtxt"><b>{it.label}</b></span>
              <span className="dchev"><IChev size={15} /></span>
            </a>
          ))}
        </div>
      </aside>

      <LocaleSheet
        open={locOpen}
        tab={locTab}
        onTab={setLocTab}
        onClose={() => setLocOpen(false)}
        lang={lang}
        onLangChange={p.onLangChange}
        currency={p.currency}
        onCurrencyChange={p.onCurrencyChange}
      />

      {loginOpen && (
        <LoginPopup
          surface="user"
          googleConfigured={p.googleConfigured}
          googlePending={!!p.googlePending}
          onClose={() => setLoginOpen(false)}
          lang={lang}
        />
      )}

      {/* TAB BAR MOBILE 5 MỤC (redesign 2026-12-04): nút TRÒN
        * ĐỎ-CAM nổi ở giữa = Flash Sale -> /flash-sale; Danh
        * mục mở drawer dùng chung; Giỏ mở drawer giỏ. Ẩn ở
        * desktop (>=1024px qua CSS). */}
      <nav className="kk-tabbar" aria-label="Mobile">
        <a href={a === "" ? "#top" : "/"}><IHome size={22} />{kk("kkTabHome")}</a>
        <button type="button" onClick={() => setDrawer(true)}><IGrid size={22} />{kk("kkTabCats")}</button>
        <a className="mid" href="/flash-sale"><span className="fab"><IBolt size={25} /></span><span className="flabel">{kk("kkFlash")}</span></a>
        <a href="/orders"><IReceipt size={22} />{kk("kkTabOrders")}</a>
        {p.cart ? (
          <button type="button" onClick={p.cart.onOpen}><ICart size={22} />{p.cart.count > 0 ? <span className="cbadge">{p.cart.count}</span> : null}{kk("kkTabCart")}</button>
        ) : (
          <a href="/orders"><ICart size={22} />{kk("kkTabCart")}</a>
        )}
      </nav>

      {/* NÚT HỖ TRỢ DISCORD NỔI ở desktop (góc dưới-phải) */}
      <a className="kk-fab" href={p.inviteHref} target="_blank" rel="noreferrer noopener"><IDiscord size={20} />{kk("kkSupport")}</a>

      {/* Nút về đầu trang VÒNG TIẾN TRÌNH TRÒN (Tín chốt
        * 2026-12-03): gắn ở header dùng chung nên mọi trang
        * công khai có chrome đều có; vòng đầy theo tiến độ
        * cuộn, hiện sau 1 màn hình. */}
      <BackToTop label={lang === "vi" ? "Về đầu trang" : "Back to top"} />
    </>
  );
}

export type PubFooterProps = {
  shopName: string;
  tagline: string;
  footerText: string;
  inviteHref: string;
  supportEmail: string;
  devFacebookUrl: string;
  devDiscordUrl: string;
  lang: Lang;
  showReviews: boolean;
  showFaq: boolean;
  anchorBase: "" | "/";
  /** (Lịch sử) onSelectCategory từng cho footer lọc TYPE tại
   *  chỗ ở trang chủ — ĐÃ GỠ 2026-12-04 19:42: cột Dịch vụ
   *  nay hiện DANH MỤC THẬT, bấm là đi link lọc chuẩn
   *  /?cat=<slug>#dich-vu như drawer, không lọc tại chỗ nữa. */
  /** (Lịch sử) Bộ chọn NGÔN NGỮ & TIỀN TỆ từng ở hàng dưới
   *  cùng của footer (2026-12-04 13:59) — Tín lệnh 15:44
   *  cùng ngày: ĐƯA LÊN HEADER (cả mobile + desktop), footer
   *  KHÔNG còn pill chọn nữa nên props currency/onLangChange/
   *  onCurrencyChange đã GỠ khỏi type này. */
};

/** FOOTER NAVY dùng chung (redesign 2026-12-04 theo mockup):
 *  nền #0A1730, 4 cột — brand (logo ảnh + mô tả + mạng xã hội),
 *  DỊCH VỤ = "Tất cả sản phẩm" + DANH MỤC THẬT động theo dữ
 *  liệu Category (Tín lệnh 2026-12-04 19:42: Premium/Boost/
 *  Trang trí là TYPE không phải danh mục — 3 mục cố định cũ
 *  ĐÃ GỠ; chủ shop tạo danh mục ở /tinklh/danhmuc là footer
 *  tự có thêm dòng, bấm vào đi link lọc /?cat=<slug>#dich-vu
 *  như drawer), HỖ TRỢ (FAQ · Vào server Discord ·
 *  email hỗ trợ · Điều khoản · Quyền riêng tư — link Ticket
 *  ĐÃ GỠ 2026-12-04; 2 link pháp lý chuyển từ dòng bản quyền
 *  lên đây theo lệnh Tín 15:45), THANH TOÁN = 3 pill nhãn
 *  theo PHƯƠNG THỨC (QR thanh toán · Crypto · Visa /
 *  Mastercard — thay dải marquee logo cổng cũ); bottom bar
 *  CHỈ còn dòng © + Developed by thanhtinz (DevCreditPub giữ
 *  nguyên cơ chế) — bộ chọn Ngôn ngữ & Tiền tệ ĐÃ LÊN HEADER
 *  (Tín lệnh 2026-12-04 15:44). */
export function PubFooter(p: PubFooterProps) {
  const t = PUB_DICT[p.lang];
  const lang = p.lang;
  const a = p.anchorBase;
  const kk = (k: keyof PubDict): string => (t[k] as string) || (PUB_DICT.en[k] as string) || (PUB_DICT.vi[k] as string) || "";
  /* DANH MỤC THẬT cho cột Dịch vụ (Tín lệnh 2026-12-04
   * 19:42): cùng nguồn API catalog công khai + cùng cache
   * module SHOP_CATS_CACHE với drawer của header — footer
   * hiện ngay khi trang tải xong (không chờ mở drawer). */
  const [footCats, setFootCats] = useState<{ slug: string; name: string; iconUrl: string | null }[] | null>(SHOP_CATS_CACHE);
  useEffect(() => {
    if (SHOP_CATS_CACHE) { setFootCats(SHOP_CATS_CACHE); return; }
    let dead = false;
    fetch("/api/activity/user/shop/catalog", { headers: { Accept: "application/json" } })
      .then((r) => r.json())
      .then((d) => {
        const cats = Array.isArray(d?.categories)
          ? d.categories.filter((c: any) => c?.slug && c?.name).map((c: any) => ({ slug: String(c.slug), name: String(c.name), iconUrl: c?.iconUrl ? String(c.iconUrl) : null }))
          : [];
        SHOP_CATS_CACHE = cats;
        if (!dead) setFootCats(cats);
      })
      .catch(() => {});
    return () => { dead = true; };
  }, []);
  return (
    <footer className="kk-footer">
      <div className="wrap">
        <div className="kk-fgrid">
          <div className="kk-fbrand">
            <PubLogo shopName={p.shopName} />
            <p>{p.tagline || t.fDesc}</p>
            <div className="socials">
              <a href={p.inviteHref} aria-label="Discord"><IDiscord size={17} /></a>
              <a href={p.inviteHref} aria-label="Facebook"><IFacebook /></a>
              <a href={p.inviteHref} aria-label="YouTube"><IYoutube /></a>
              <a href={p.supportEmail ? `mailto:${p.supportEmail}` : p.inviteHref} aria-label="Email"><IMail /></a>
            </div>
          </div>
          <div className="fcol">
            <h4>{t.fColSvc}</h4>
            {/* Cột DỊCH VỤ = DANH MỤC THẬT (Tín lệnh 2026-12-04
              * 19:42): dòng đầu "Tất cả sản phẩm" -> /allproduct,
              * dưới là từng danh mục Category thật của shop,
              * bấm mở trang chủ đã lọc theo danh mục đó — đúng
              * scheme /?cat=<slug>#dich-vu của drawer. Premium/
              * Boost/Trang trí là TYPE, không phải danh mục nên
              * KHÔNG còn dòng cố định ở đây. */}
            <a href="/allproduct">{lang === "en" ? "All products" : "Tất cả sản phẩm"}</a>
            {(footCats ?? []).map((c) => (
              <a key={c.slug} href={`/?cat=${encodeURIComponent(c.slug)}#dich-vu`}>{c.name}</a>
            ))}
          </div>
          <div className="fcol">
            <h4>{t.fColSup}</h4>
            {p.showFaq ? <a href="/faq">FAQ</a> : null}
            {/* Link "Ticket của tôi" ĐÃ GỠ khỏi điều hướng
              * khách (Tín lệnh 2026-12-04 13:59): hỗ trợ đi qua
              * email + server Discord bên dưới; trang /tickets
              * và hệ thống ticket vẫn nguyên, chỉ bỏ mục dẫn. */}
            <a href={p.inviteHref} target="_blank" rel="noreferrer noopener">{t.joinServer}</a>
            {p.supportEmail ? <a href={`mailto:${p.supportEmail}`}>{p.supportEmail}</a> : null}
            {/* PHÁP LÝ thành mục đàng hoàng trong cột Hỗ trợ
              * (Tín lệnh 2026-12-04 15:45): Điều khoản + Quyền
              * riêng tư từng bị nhồi vào dòng bản quyền cuối
              * footer — nay mỗi link 1 dòng như các link khác.
              * Trang đích giữ nguyên; link ở checkbox mua hàng
              * không liên quan, không đổi. */}
            <a href="/dieu-khoan">{t.fTerms}</a>
            <a href="/chinh-sach-bao-mat">{t.fPrivacy}</a>
          </div>
          <div className="fcol">
            <h4>{kk("kkPayCol")}</h4>
            <div className="kk-payrow">
              <span>{t.qrPay}</span>
              <span>{kk("kkCrypto")}</span>
              <span>{kk("kkCardPay")}</span>
            </div>
          </div>
        </div>
        {p.footerText ? <p style={{ fontSize: 12.5, color: "#8FA5CC", paddingBottom: 14 }}>{p.footerText}</p> : null}
        {/* DÒNG HỖ TRỢ ở footer công khai (Tín lệnh 2026-12-04
          * 14:18 — chuyển từ cuối lưới shop lên đây): khách cần
          * hỗ trợ đơn hàng thì email cho shop hoặc vào server
          * Discord; link đều là đích thật từ cấu hình. */}
        <p className="kk-fsupport">
          {kk("kkFootSupport")}{" "}
          {p.supportEmail ? <>{kk("kkFootMail")} <a href={`mailto:${p.supportEmail}`}>{p.supportEmail}</a>{" "}</> : null}
          {kk("kkFootOr")} <a href={p.inviteHref} target="_blank" rel="noreferrer noopener">{kk("kkFootDiscord")}</a>
        </p>
      </div>
      <div className="kk-fbot">
        <div>
          © 2026 punistore.com · Developed by <DevCreditPub facebookUrl={p.devFacebookUrl} discordUrl={p.devDiscordUrl} lang={lang} />
        </div>
      </div>
    </footer>
  );
}
