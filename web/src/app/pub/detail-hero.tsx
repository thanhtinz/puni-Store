"use client";

/** CARD MÔ TẢ THU/MỞ + CARD HERO CHUẨN HOÁ cho trang chi tiết
 *  công khai (Tín lệnh 2026-12-03 18:05 + 18:08):
 *  - DescCard: thẻ mô tả dạng dropdown đúng ảnh mẫu Tín gửi —
 *    dải gradient mảnh (xanh ngọc → xanh dương → tím) ở mép
 *    trên, ô icon gradient chứa icon tài liệu, nhãn nhỏ
 *    "GIỚI THIỆU", tiêu đề "Mô tả sản phẩm", nút chevron tròn;
 *    dưới hàng đầu là đường kẻ đứt nét; MẶC ĐỊNH THU GỌN, bấm
 *    đầu thẻ mới mở phần chữ. Đặt ngay dưới card hero ở mọi
 *    trang chi tiết, thay khối mô tả cũ trong cột trái.
 *  - HeroSocialButtons: 2 nút icon ĐÈ LÊN ảnh bìa — chuông báo
 *    thay đổi giá + tim yêu thích; trạng thái lưu thật theo
 *    user × sản phẩm (API /api/activity/user/shop/social);
 *    khách chưa đăng nhập bấm -> 401 -> popup đăng nhập mở tại
 *    chỗ (đúng cơ chế api của DetailChrome).
 *  - DetailInteractive: khung client giữ state mua DÙNG CHUNG
 *    (useBuyActions) cho panel mua bên dưới, render hero chuẩn:
 *    bìa + 2 icon, tên, các dòng thông tin CÓ ICON (tình trạng,
 *    mã slug, danh mục) — card tên KHÔNG hiện giá (Tín lệnh
 *    2026-12-03 21:39: giá chỉ nằm ở panel mua). Card tên
 *    KHÔNG còn 2 nút mua —
 *    [Thêm giỏ hàng] [Thanh toán] chỉ nằm ở panel mua; card
 *    tên của decor mang nút "Thử trang trí" (Tín lệnh
 *    2026-12-03 19:17). */
import { useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useBuyActions, type BuyTarget, type PayCfg } from "../miniapp/web-shop-v10";
import { PubBuySection } from "./buy-section";
import { DetailLocaleCtx, useDetailApi } from "./detail-client";
import { IBell, IBox, IGrid, IHeart, IScrollDoc, ISparkles, ITag } from "./icons";
import { PUB_DICT, pubLocale } from "./i18n";
import { formatMoney } from "@/lib/money";

const INK = "#131A22";
const MUTED = "#5B6B7A";
const LINE = "#E7EDF2";

/* ================= Card mô tả thu/mở ================= */

export function DescCard({ text }: { text: string }) {
  const { lang } = useContext(DetailLocaleCtx);
  const t = PUB_DICT[lang];
  const [open, setOpen] = useState(false);
  if (!text || !text.trim()) return null;
  const kicker = t.descKicker ?? (lang === "en" ? "INTRODUCTION" : "GIỚI THIỆU");
  const title = t.descTitle ?? (lang === "en" ? "Product description" : "Mô tả sản phẩm");
  return (
    <section
      style={{
        marginTop: 18, background: "#fff", border: `1px solid ${LINE}`, borderRadius: 20,
        boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)", overflow: "hidden",
      }}
    >
      {/* Dải gradient mảnh ở mép trên (xanh ngọc → xanh dương → tím) */}
      <div aria-hidden="true" style={{ height: 4, background: "linear-gradient(90deg,#0CA691,#0B8BD4,#8B5CF6)" }} />
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "15px 18px",
          background: "transparent", border: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit",
        }}
      >
        <span
          aria-hidden="true"
          style={{
            flex: "none", width: 40, height: 40, borderRadius: 12, display: "grid", placeItems: "center",
            background: "linear-gradient(135deg,#0CA691,#0B8BD4)", color: "#fff",
            boxShadow: "0 6px 16px -6px rgba(11,139,212,.55)",
          }}
        >
          <IScrollDoc size={20} />
        </span>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 10.5, fontWeight: 800, letterSpacing: ".12em", color: "#0CA691" }}>{kicker}</span>
          <span style={{ display: "block", fontSize: 16.5, fontWeight: 800, color: INK, letterSpacing: "-.01em", marginTop: 1 }}>{title}</span>
        </span>
        <span
          aria-hidden="true"
          style={{
            marginLeft: "auto", flex: "none", width: 30, height: 30, borderRadius: 999, display: "grid", placeItems: "center",
            border: `1px solid ${LINE}`, color: MUTED, background: "#fff",
            transform: open ? "rotate(180deg)" : "none", transition: "transform .25s ease",
          }}
        >
          <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
        </span>
      </button>
      <div aria-hidden="true" style={{ borderTop: "1.5px dashed #D9E1E9", margin: "0 18px" }} />
      {open ? (
        <p style={{ padding: "14px 18px 18px", fontSize: 14.5, lineHeight: 1.7, color: "#3D3D42", whiteSpace: "pre-line", margin: 0 }}>{text}</p>
      ) : null}
    </section>
  );
}

/* ================= Nút tim + chuông trên ảnh bìa ================= */

export type SocialEntity = {
  entityType: "product" | "decor" | "boost" | "collection";
  entityId: string;
};

export function HeroSocialButtons({ entity, showWatch = true }: { entity: SocialEntity; showWatch?: boolean }) {
  const api = useDetailApi();
  const { lang } = useContext(DetailLocaleCtx);
  const t = PUB_DICT[lang];
  const [fav, setFav] = useState(false);
  const [watch, setWatch] = useState(false);
  const [busy, setBusy] = useState(false);

  /* Trạng thái ban đầu: đọc bằng fetch thường (khách vãng lai
   *  KHÔNG được bật popup đăng nhập khi chỉ đang xem trang). */
  useEffect(() => {
    let dead = false;
    fetch(`/api/activity/user/shop/social?type=${entity.entityType}&id=${encodeURIComponent(entity.entityId)}`, { headers: { Accept: "application/json" } })
      .then((r) => r.json())
      .then((d) => { if (!dead && d?.ok) { setFav(!!d.favorite); setWatch(!!d.watching); } })
      .catch(() => {});
    return () => { dead = true; };
  }, [entity.entityType, entity.entityId]);

  const toggle = async (kind: "favorite" | "watch") => {
    if (busy) return;
    const cur = kind === "favorite" ? fav : watch;
    setBusy(true);
    try {
      const d = await api("/api/activity/user/shop/social", {
        method: "POST",
        body: JSON.stringify({ entityType: entity.entityType, entityId: entity.entityId, kind, on: !cur }),
      });
      if (kind === "favorite") setFav(!!d.favorite);
      else setWatch(!!d.watching);
    } catch { /* 401 -> api đã mở popup đăng nhập; lỗi khác giữ nguyên trạng thái */ }
    setBusy(false);
  };

  const btnBase: React.CSSProperties = {
    width: 38, height: 38, borderRadius: 999, border: "none", cursor: "pointer",
    display: "grid", placeItems: "center", background: "rgba(255,255,255,.95)",
    boxShadow: "0 4px 14px rgba(16,24,40,.22)", backdropFilter: "blur(2px)",
  };
  return (
    <div style={{ position: "absolute", top: 10, right: 10, display: "flex", gap: 8, zIndex: 3 }}>
      {showWatch ? (
        <button
          type="button"
          onClick={() => toggle("watch")}
          disabled={busy}
          aria-pressed={watch}
          aria-label={watch ? (t.watchRemoveLabel ?? (lang === "en" ? "Turn off price-change alerts" : "Tắt báo thay đổi giá")) : (t.watchAddLabel ?? (lang === "en" ? "Notify me when the price changes" : "Báo tôi khi giá thay đổi"))}
          title={watch ? (t.watchRemoveLabel ?? (lang === "en" ? "Turn off price-change alerts" : "Tắt báo thay đổi giá")) : (t.watchAddLabel ?? (lang === "en" ? "Notify me when the price changes" : "Báo tôi khi giá thay đổi"))}
          style={{ ...btnBase, color: watch ? "#0B8BD4" : INK }}
        >
          <IBell size={19} filled={watch} />
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => toggle("favorite")}
        disabled={busy}
        aria-pressed={fav}
        aria-label={fav ? (t.favRemoveLabel ?? (lang === "en" ? "Remove from favorites" : "Bỏ yêu thích")) : (t.favAddLabel ?? (lang === "en" ? "Add to favorites" : "Thêm vào yêu thích"))}
        title={fav ? (t.favRemoveLabel ?? (lang === "en" ? "Remove from favorites" : "Bỏ yêu thích")) : (t.favAddLabel ?? (lang === "en" ? "Add to favorites" : "Thêm vào yêu thích"))}
        style={{ ...btnBase, color: fav ? "#E0245E" : INK }}
      >
        <IHeart size={19} filled={fav} />
      </button>
    </div>
  );
}

/* ================= Các hàng thông tin chuẩn của hero ================= */

/** BA TRẠNG THÁI BÁN ở dòng Tình trạng của hero (Tín lệnh
 *  2026-12-03 20:30): còn hàng XANH LÁ / hết hàng ĐỎ / tạm
 *  ngưng CAM. Nguồn phân loại: Boost = lib boost-stock
 *  (provider paused -> tạm ngưng), catalog = tồn kho StockItem
 *  của gói đang chọn, decor = còn hàng (dữ liệu không có tín
 *  hiệu kho/ngưng bán). */
export type HeroStockState = "in" | "out" | "paused";

/** Hàng TÌNH TRẠNG + MÃ + DANH MỤC dùng chung cho hero chuẩn
 *  hoá (đúng thứ tự Tín liệt kê: tình trạng -> mã -> danh mục).
 *  MỖI DÒNG CÓ ICON NHỎ đi kèm cho dễ quét (Tín lệnh 2026-12-03
 *  19:17): hộp cho tình trạng, thẻ cho mã sản phẩm, lưới cho
 *  danh mục. Dòng tình trạng: nhãn "Tình trạng:" + giá trị TÔ
 *  MÀU theo trạng thái (Tín lệnh 2026-12-03 20:30). */
export function HeroInfoRows({ state, slug, categoryLabel, categoryHref }: {
  state: HeroStockState; slug: string; categoryLabel: string; categoryHref: string;
}) {
  const { lang } = useContext(DetailLocaleCtx);
  const t = PUB_DICT[lang];
  const statusLabel = t.statusRowLabel ?? (lang === "en" ? "Status" : "Tình trạng");
  const stateValue = state === "in"
    ? (t.inStockLabel ?? (lang === "en" ? "In stock" : "Còn hàng"))
    : state === "paused"
      ? (t.pausedStockLabel ?? (lang === "en" ? "Paused" : "Tạm ngưng"))
      : t.outOfStock;
  const stateColor = state === "in" ? "#12703C" : state === "paused" ? "#B54708" : "#B3261E";
  const codeLabel = t.codeLabel ?? (lang === "en" ? "Product code" : "Mã sản phẩm");
  const catLabel = t.catRowLabel ?? (lang === "en" ? "Category" : "Danh mục");
  const iconCell = (node: ReactNode) => (
    <span aria-hidden="true" style={{ flex: "none", width: 22, display: "inline-flex", justifyContent: "center" }}>{node}</span>
  );
  return (
    <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
      <p style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13.5, margin: 0 }}>
        {iconCell(<IBox size={15} />)}
        <span style={{ color: MUTED, fontWeight: 600 }}>{statusLabel}:</span>
        <span style={{ color: stateColor, fontWeight: 700 }}>{stateValue}</span>
      </p>
      <p style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, color: MUTED, fontWeight: 600, margin: 0 }}>
        {iconCell(<ITag size={15} />)}
        <span>{codeLabel}: <span style={{ color: INK, fontWeight: 700 }}>{slug}</span></span>
      </p>
      <p style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, color: MUTED, fontWeight: 600, margin: 0 }}>
        {iconCell(<IGrid size={15} />)}
        <span>{catLabel}: <a href={categoryHref} style={{ color: "#078A77", fontWeight: 700 }}>{categoryLabel}</a></span>
      </p>
    </div>
  );
}

/** Nút THỬ TRANG TRÍ trên CARD TÊN (Tín lệnh 2026-12-03
 *  19:17): card tên KHÔNG còn 2 nút [Thêm giỏ hàng] [Thanh
 *  toán] nữa — 2 nút đó chỉ còn ở PANEL MUA bên dưới; thay vào
 *  đó card tên mang nút Thử ở các trang có hành động thử (chi
 *  tiết món decor + bộ sưu tập). */
export function HeroTryButton({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className="flex items-center justify-center gap-2 bg-white transition-colors"
      style={{
        marginTop: 16, width: "100%", borderRadius: 999, padding: "11px 22px", fontWeight: 700, fontSize: 14,
        color: "#078A77", boxShadow: `inset 0 0 0 1.5px ${LINE}`, textDecoration: "none",
      }}
    >
      <ISparkles size={16} />
      {label}
    </a>
  );
}

/* ================= KHUNG CHI TIẾT DÙNG CHUNG (hero + lưu ý + bảng giá) ================= */

/** KHUNG TRANG CHI TIẾT DUY NHẤT cho mọi họ công khai
 *  (đồng bộ 2026-12-04, lệnh Tín 15:15): bìa (khung tỉ lệ
 *  thiết kế + badge danh mục + watermark, hoặc bìa trần kiểu
 *  nameplate) -> tên -> hàng sao/đã bán + pill trạng thái ->
 *  meta -> hàng giá (tuỳ họ) -> PANEL MUA (children, mỗi họ
 *  một luồng tiền riêng); DescCard mô tả + khối LƯU Ý nền
 *  kem ở CỘT TRÁI trên desktop (dưới bìa, xem bố cục ở
 *  cuối comment này), mobile theo thứ tự DOM ở cuối
 *  comment. (Khối BẢNG GIÁ dưới panel ĐÃ GỠ
 *  hẳn 2026-12-04 15:42 — giá đã có trong panel mua.) Cả
 *  DetailInteractive (catalog/Boost/Decor) và
 *  PremiumWebBuyClient (Premium web) đều render qua khung
 *  này — KHÔNG chép tay lại markup hero/lưu ý/bảng giá ở nơi
 *  khác nữa, tránh trôi lệch thiết kế giữa các họ.
 *  BỐ CỤC DESKTOP (Tín lệnh 2026-12-04 21:18 + 21:34):
 *  hai CỘT ĐỘC LẬP bọc trong .kk-dcol-left / .kk-dcol-right
 *  — cột trái = bìa -> DescCard GIỚI THIỆU -> Lưu ý; cột
 *  phải = khối tên -> panel mua CHẢY LIỀN, panel SÁT
 *  ngay dưới khối tên (~20px). KHÔNG dùng lưới dùng chung
 *  hàng nữa: lưới cũ ghim đỉnh panel theo đáy bìa, để
 *  khoảng trống 126–240px dưới khối tên ở các họ không
 *  gói (Tín bắt 21:34). Mobile: 2 wrapper display:contents
 *  + order, giữ thứ tự bìa -> khối tên -> giới thiệu ->
 *  panel mua -> lưu ý. */
export function KkDetailFrame(props: {
  cover: ReactNode;
  /** Bìa TRẦN không khung (decor NAMEPLATE: thanh artwork tự
   *  nó là hero đúng tỉ lệ gốc — không bọc kk-dcover, không
   *  badge/watermark đè). */
  coverBare?: boolean;
  /** Tỉ lệ khung bìa (mặc định 400/215 của artwork vẽ;
   *  decor dùng 16/9). */
  coverAspect?: string;
  categoryLabel: string;
  tryOnHref?: string;
  title: string;
  /** Thống kê THẬT cho hàng sao (sao TB + số lượt + đã bán);
   *  thiếu -> hiện "Chưa có đánh giá" trung thực. */
  stats?: { average: number; ratedTotal: number; sold: number } | null;
  stateLabel: ReactNode;
  stateClass: string;
  /** Node phụ cuối hàng sao (vd badge -% flash của Premium
   *  web — dữ kiện riêng của họ đó). */
  rateExtra?: ReactNode;
  metaNode?: ReactNode;
  /** Hàng giá đỏ lớn dưới khối tên (chỉ họ có gói kiểu
   *  catalog; Boost/Trang trí đã gỡ theo lệnh 2026-12-04
   *  13:54). */
  priceRow?: ReactNode;
  desc?: string | null;
  children: ReactNode;
  afterBuy?: ReactNode;
  /** Giao THỦ CÔNG — đổi câu lưu ý giao hàng. */
  manual?: boolean;
}) {
  const { lang } = useContext(DetailLocaleCtx);
  const t = PUB_DICT[lang];
  const kk = (k: keyof typeof t): string => (t[k] as string) || (PUB_DICT.en[k] as string) || (PUB_DICT.vi[k] as string) || "";
  return (
    <section className={`kk-detail kk-framed${props.desc ? "" : " kk-nodesc"}`}>
      <div className="kk-dcol-left">
        <div className="kk-dcol-cover">
          {props.coverBare ? (
            /* Bìa trần (nameplate): artwork đúng tỉ lệ gốc,
               không khung ép — hết khối đen thừa. */
            props.cover
          ) : (
            /* Khung bìa theo TỈ LỆ THIẾT KẾ của artwork (Tín
               lệnh 2026-12-04 14:05 — khung 4/3 / 1/1 cũ ép
               bìa vẽ bị slice crop mất 2 bên). */
            <div className="kk-dcover" style={{ aspectRatio: props.coverAspect || "400 / 215" }}>
              {props.cover}
              <span className="badge">{props.categoryLabel}</span>
              <span className="wm" aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/logo-punistore.png" alt="" />
              </span>
            </div>
          )}
          {props.tryOnHref ? <HeroTryButton href={props.tryOnHref} label={t.tryOn} /> : null}
        </div>
        {/* GIỚI THIỆU / MÔ TẢ: CỘT TRÁI ngay dưới bìa
            (Tín lệnh 2026-12-04 21:18: dưới ảnh phải là
            giới thiệu sản phẩm). Mobile: wrapper trái là
            display:contents + order nên vẫn hiện sau khối
            tên, trước panel mua (giữ chốt 14:50). */}
        {props.desc ? (
          <div className="kk-dcol-desc">
            <DescCard text={props.desc} />
          </div>
        ) : null}
        {/* LƯU Ý: CỘT TRÁI, dưới card GIỚI THIỆU; mobile
            xếp sau panel mua nhờ order (xem styles.ts). */}
        <div className="kk-notes">
          <h3>{kk("kkNotesT")}</h3>
          <ul>
            <li>{props.manual ? kk("kkNoteDlvManual") : kk("kkNoteDlvAuto")}</li>
            <li>{kk("kkNoteWarranty")}</li>
            <li>{kk("kkNoteTrack")}</li>
          </ul>
        </div>
      </div>
      <div className="kk-dcol-right">
        <div className="kk-dcol-head">
          <h1 className="kk-dtitle">{props.title}</h1>
          <div className="kk-drate">
            {props.stats && props.stats.ratedTotal > 0 ? (
              <>
                <span className="hstars" aria-hidden="true">★★★★★<i style={{ width: `${(props.stats.average / 5) * 100}%` }}>★★★★★</i></span>
                <b>{props.stats.average.toFixed(1)}</b>
                <span aria-hidden="true">·</span>
                <span>{lang === "en" ? "Customer reviews" : "Đánh giá của khách hàng"}</span>
              </>
            ) : (
              <span>{kk("kkNoRating")}</span>
            )}
            {props.stats && props.stats.sold > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{kk("kkSoldWord")} {props.stats.sold}</span>
              </>
            ) : null}
            <span className={`pillst ${props.stateClass}`}>{props.stateLabel}</span>
            {props.rateExtra ?? null}
          </div>
          {props.metaNode ? <div className="dt-herometa">{props.metaNode}</div> : null}
          {props.priceRow ?? null}
        </div>
        <div className="kk-dcol-buy">
          {props.children}
          {props.afterBuy ?? null}
        </div>
      </div>
    </section>
  );
}

/* ================= Khung chi tiết tương tác (hero + mua + mô tả) ================= */

/** BỐ CỤC CHI TIẾT THEO MẪU khotaikhoan (redesign 2026-12-04 —
 * thay hero/panel cũ): lưới 2 cột desktop (bìa 460px + thông
 * tin), mobile xếp dọc: ĐÚNG 1 ảnh bìa (badge pill danh mục
 * góc trái + watermark logo góc phải; KHÔNG còn 2 nút
 * chuông/tim đè bìa theo vòng 6) -> tên -> hàng sao + "Đánh
 * giá của khách hàng" + đã bán + pill trạng thái 3 màu -> GIÁ
 * ĐỎ LỚN của gói đang chọn (dùng chung state mua với panel;
 * CHỈ Premium catalog — Boost/Trang trí đã gỡ hàng này theo
 * lệnh 2026-12-04 13:54) -> DescCard GIỚI THIỆU/MÔ TẢ (Tín
 * lệnh 2026-12-04 14:50: ngay dưới khối tên, TRÊN panel mua)
 * -> KHUNG MUA pubMode. Dưới lưới: khối LƯU Ý nền kem ->
 * BẢNG GIÁ đầu bảng navy, nút Chọn nối lên khung mua. Khối
 * PHẠM VI DỊCH VỤ (kk-scope) ĐÃ GỠ hẳn (Tín lệnh 2026-12-04
 * 14:50).
 * Thanh Flash Sale KHÔNG render ở đây: cơ chế flash hiện hành
 * chỉ áp cho họ PremiumProduct ở tầng tạo đơn (lib/flash),
 * trang chi tiết công khai mua qua createPuniWebOrder (catalog
 * bot) không có ánh xạ sale trung thực cho từng sản phẩm —
 * không dựng thanh sale giả.
 * Từ 2026-12-04 15:15 (đồng bộ Premium web): hero + DescCard
 * + Lưu ý render qua KkDetailFrame dùng chung ở trên;
 * component này chỉ còn tính state mua
 * (useBuyActions) rồi truyền panel mua vào khung. */
export function DetailInteractive(props: {
  entity: SocialEntity;
  cover: ReactNode;
  /** Bìa TRẦN không khung (decor NAMEPLATE: thanh artwork tự
   *  nó là hero đúng tỉ lệ gốc — không bọc kk-dcover, không
   *  badge/watermark đè). */
  coverBare?: boolean;
  title: string;
  slug: string;
  categoryLabel: string;
  categoryHref: string;
  metaNode?: ReactNode;
  desc?: string | null;
  target: BuyTarget;
  pay: PayCfg;
  aside?: ReactNode;
  afterBuy?: ReactNode;
  tryOnHref?: string;
  /** Thống kê THẬT cho hàng sao (sao TB + số lượt + đã bán);
   *  thiếu -> hiện "Chưa có đánh giá" trung thực. */
  stats?: { average: number; ratedTotal: number; sold: number } | null;
  /** Giao THỦ CÔNG (Capcut) — đổi câu lưu ý giao hàng. */
  manual?: boolean;
}) {
  const api = useDetailApi();
  const router = useRouter();
  const { lang, currency, rates } = useContext(DetailLocaleCtx);
  const t = PUB_DICT[lang];
  const kk = (k: keyof typeof t): string => (t[k] as string) || (PUB_DICT.en[k] as string) || (PUB_DICT.vi[k] as string) || "";
  const fmt = (n: number) => formatMoney(n, currency, rates, pubLocale(lang));
  const a = useBuyActions(api, props.target, props.pay, (p) => router.push(`/checkout/${p.code}`));

  /* Trạng thái 3 mức (luật 2026-12-03 20:30 giữ nguyên):
   * Boost theo phân loại nguồn cung; catalog theo tồn kho
   * thật của biến thể đang chọn; decor còn hàng. */
  const stockState: HeroStockState = props.target.type === "boost"
    ? (props.target.pkg.stockState ?? (props.target.pkg.outOfStock ? "out" : "in"))
    : props.target.type === "catalog"
      ? (typeof a.selVariant?.stockAvailable === "number" && a.selVariant.stockAvailable <= 0 ? "out" : "in")
      : "in";
  const stateLabel = stockState === "in" ? t.inStockLabel : stockState === "paused" ? t.pausedStockLabel : t.tempOutOfStock;
  /* Render qua KHUNG DÙNG CHUNG KkDetailFrame (đồng bộ
   * 2026-12-04): hero + DescCard + Lưu ý + bảng giá là một
   * bộ component với trang Premium web — điểm khác duy nhất
   * giữa các họ nằm ở PANEL MUA (children) và dữ kiện riêng.
   * Hàng giá hero CHỈ còn ở Premium catalog (Boost/Trang trí
   * đã gỡ theo lệnh 2026-12-04 13:54); class giá là ".p"
   * (trước đây ghi ".pr" — CSS kk-pricerow không có rule cho
   * ".pr" nên giá hero catalog bị mất style lớn đỏ). */
  return (
    <KkDetailFrame
      cover={props.cover}
      coverBare={props.coverBare}
      coverAspect={props.target.type === "decor" ? "16 / 9" : "400 / 215"}
      categoryLabel={props.categoryLabel}
      tryOnHref={props.tryOnHref}
      title={props.title}
      stats={props.stats}
      stateLabel={stateLabel}
      stateClass={stockState}
      metaNode={props.metaNode}
      priceRow={props.target.type === "catalog" ? (
        /* Giá hero = CHỮ ĐỎ trong khối tên (Tín lệnh
           2026-12-04 18:54, áp đồng bộ từ Premium): CARD
           GIÁ RỜI (ô trắng bo góc) + pill tên gói ĐÃ GỠ —
           tên gói + giá đã có ở hàng "Đã chọn" trong panel
           mua, hero chỉ giữ giá dạng chữ của gói đang chọn. */
        <div className="kk-pricerow">
          <span className="p">{fmt(a.price)}</span>
        </div>
      ) : null}
      desc={props.desc}
      afterBuy={props.afterBuy}
      manual={props.manual}
    >
      <PubBuySection target={props.target} pay={props.pay} actions={a} />
    </KkDetailFrame>
  );
}
