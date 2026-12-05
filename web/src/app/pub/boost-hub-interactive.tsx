"use client";

/** KHUNG TƯƠNG TÁC TRANG BOOST DUY NHẤT /discord/boost.
 *
 * BÌA ĐỔI THEO LỰA CHỌN: bìa + form cấu hình dùng CHUNG một
 * state — bìa là bìa PubCover THẬT của đúng gói đang chọn, đổi
 * tháng/kéo số boost là bìa + giá đổi ngay tại client, không
 * reload. Panel mua dùng CHUNG MỘT state mua (useBuyActions
 * tạo tại đây, truyền xuống BoostHubForm).
 *
 * BỐ CỤC THEO MẪU khotaikhoan (redesign 2026-12-04): lưới
 * kk-detail — bìa (badge Discord + watermark, KHÔNG nút
 * chuông/tim đè bìa) + tên + hàng sao/đã bán + pill trạng
 * thái theo TỔ HỢP đang chọn + form cấu hình (tháng + thanh
 * kéo + panel pubMode; hàng tóm tắt giá + pill tổ hợp đã gỡ
 * 2026-12-04 13:54). Dưới lưới: khối
 * LƯU Ý + mô tả + hộp PHẠM VI DỊCH VỤ như trang chi tiết. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BoostHubForm, type BoostHubPkg } from "./boost-hub-form";
import { DescCard } from "./detail-hero";
import { PubCover } from "./icons";
import { useDetailApi } from "./detail-client";
import { useBuyActions, type PayCfg } from "../miniapp/web-shop-v10";
import { PUB_DICT, type Lang, type PubDict } from "./i18n";

export type HubCrumb = { label: string; href?: string };

export function BoostHubInteractive({
  pkgs,
  pay,
  initialPkgId,
  desc,
  catLabel,
  title,
  metaLine,
  feats,
  lang,
  crumbs,
  rating,
  reviewsWord,
  sold = 0,
}: {
  pkgs: BoostHubPkg[];
  pay: PayCfg;
  initialPkgId?: number | null;
  desc: string;
  catLabel: string;
  title: string;
  metaLine: string;
  feats: string[];
  lang: Lang;
  crumbs: HubCrumb[];
  rating: { average: number; ratedTotal: number } | null;
  reviewsWord: string;
  /** Đơn Boost ĐÃ GIAO thật (FULFILLED) cho hàng sao. */
  sold?: number;
}) {
  const api = useDetailApi();
  const router = useRouter();
  const t = PUB_DICT[lang];
  const kk = (k: keyof PubDict): string => (t[k] as string) || (PUB_DICT.en[k] as string) || (PUB_DICT.vi[k] as string) || "";
  const initial = pkgs.find((p) => p.id === initialPkgId) ?? pkgs[0];
  const [pkg, setPkg] = useState<BoostHubPkg | null>(initial ?? null);
  const effPkg: BoostHubPkg = pkg ?? initial ?? { id: 0, name: title, boosts: 2, months: 1, priceVnd: 0, outOfStock: true };
  /* State mua DÙNG CHUNG hero + panel (gói đích = tổ hợp đang
   * chọn; hook chạy lại mỗi render nên submit/addToCart luôn
   * dùng pkg hiện tại, invite/qty giữ nguyên khi đổi gói). */
  const actions = useBuyActions(api, { type: "boost", pkg: effPkg }, pay, (p) => router.push(`/checkout/${p.code}`));
  const state = effPkg.stockState ?? (effPkg.outOfStock ? "out" : "in");
  const stateLabel = state === "in" ? t.inStockLabel : state === "paused" ? t.pausedStockLabel : t.tempOutOfStock;
  void feats;

  return (
    <div style={{ display: "contents" }}>
      {/* Breadcrumb NGOÀI card hero: nằm trên nền trang. */}
      <nav className="dt-crumbs" aria-label="breadcrumb">
        {crumbs.map((c, i) => (
          <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {i > 0 && <span className="sep">›</span>}
            {c.href ? <a href={c.href}>{c.label}</a> : <b>{c.label}</b>}
          </span>
        ))}
      </nav>
      <section className={`kk-detail kk-framed${desc ? "" : " kk-nodesc"}`}>
       <div className="kk-dcol-left">
        <div className="kk-dcol-cover">
          {/* Khung theo TỈ LỆ THIẾT KẾ 400/215 của bìa
              PubCover (Tín lệnh 2026-12-04 14:05 — khung 4/3
              cũ ép slice crop mất tia sét + dấu ×N 2 bên). */}
          <div className="kk-dcover" style={{ aspectRatio: "400 / 215" }}>
            <PubCover kind="boost" title={title} uid="boost-hub" boosts={effPkg.boosts} months={effPkg.months} lang={lang} />
            <span className="badge">{catLabel}</span>
            <span className="wm" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/logo-punistore.png" alt="" />
            </span>
          </div>
        </div>
        {/* GIỚI THIỆU / MÔ TẢ: CỘT TRÁI ngay dưới bìa như
            khung chung (Tín lệnh 2026-12-04 21:18); mobile
            display:contents + order: sau khối tên, trước
            form mua (giữ chốt 14:50). */}
        {desc ? (
          <div className="kk-dcol-desc">
            <DescCard text={desc} />
          </div>
        ) : null}
        {/* LƯU Ý: CỘT TRÁI dưới card giới thiệu; mobile
            xếp sau form mua nhờ order (xem styles.ts). */}
        <div className="kk-notes">
          <h3>{kk("kkNotesT")}</h3>
          <ul>
            <li>{kk("kkNoteDlvAuto")}</li>
            <li>{kk("kkNoteWarranty")}</li>
            <li>{kk("kkNoteTrack")}</li>
          </ul>
        </div>
       </div>
       <div className="kk-dcol-right">
        <div className="kk-dcol-head">
          <h1 className="kk-dtitle">{title}</h1>
          <div className="kk-drate">
            {rating && rating.ratedTotal > 0 ? (
              <>
                <span className="hstars" aria-hidden="true">★★★★★<i style={{ width: `${(rating.average / 5) * 100}%` }}>★★★★★</i></span>
                <b>{rating.average.toFixed(1)}</b>
                <span aria-hidden="true">·</span>
                <span>{lang === "en" ? "Customer reviews" : "Đánh giá của khách hàng"}</span>
              </>
            ) : (
              <span>{kk("kkNoRating")}</span>
            )}
            {sold > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{kk("kkSoldWord")} {sold}</span>
              </>
            ) : null}
            <span className={`pillst ${state}`}>{stateLabel}</span>
          </div>
          <div className="dt-herometa"><span>{metaLine}</span></div>
        </div>
        <div className="kk-dcol-buy">
          {/* Hàng tóm tắt giá + pill "X boost · Y months"
              (kk-pricerow) ĐÃ GỠ (Tín lệnh 2026-12-04 13:54):
              Boost không có "gói" kiểu catalog nên thẻ tóm
              tắt này là thừa — giá đã hiện ở khối cấu hình
              (số boost + giá tổ hợp) và hộp Tạm tính/Tổng
              trong panel mua. */}
          <BoostHubForm pkgs={pkgs} pay={pay} initialPkgId={initialPkgId} onPkgChange={setPkg} actions={actions} />
        </div>
       </div>
      </section>

      {/* DescCard mô tả: desktop ở CỘT TRÁI ngay dưới bìa
          (Tín lệnh 2026-12-04 21:18; trước đó 14:50 nằm
          dưới khối tên trên form); khối "Mục lục" kk-toc
          ĐÃ GỠ (2026-12-04 14:02) và khối "Phạm vi dịch
          vụ" kk-scope ĐÃ GỠ hẳn (Tín lệnh 2026-12-04
          14:50). */}
    </div>
  );
}
