"use client";

/** FORM MUA THẬT trên trang chi tiết CÔNG KHAI /san-pham/<slug>
 *  (tái cấu trúc 2026-12-03: trang chi tiết công khai là nhà
 *  DUY NHẤT của chi tiết sản phẩm ở cửa web — thay hộp mua rút
 *  gọn cũ chỉ-để-xem + nút nhảy sang /user/shop). Dùng ĐÚNG
 *  BuyNowPanel pageMode của shop (chọn gói/số lượng, thêm giỏ,
 *  tạo đơn -> đi thẳng /checkout/<mã>) với API cookie-only của
 *  DetailChrome: khách chưa đăng nhập bấm mua -> popup đăng
 *  nhập mở tại chỗ. Đánh giá do khối ReviewsSection phía server
 *  của trang đảm nhiệm nên panel tắt ReviewsBlock của nó
 *  (noReviews) để không trùng + không gọi API gated khi khách
 *  chưa đăng nhập. */
import { useContext } from "react";
import { useRouter } from "next/navigation";
import { BuyNowPanel, type BuyActions, type BuyTarget, type PayCfg } from "../miniapp/web-shop-v10";
import { DetailLocaleCtx, useDetailApi } from "./detail-client";
import { PubCover } from "./icons";
import type { PubCoverKind } from "./types";
import { PUB_DICT, pubLocale, type PubDict } from "./i18n";
import { formatMoney } from "@/lib/money";

export function PubBuySection({ target, pay, actions }: {
  target: BuyTarget;
  pay: PayCfg;
  /** State mua DÙNG CHUNG với card hero phía trên (Tín lệnh
   *  2026-12-03 18:08) — có thì panel dùng đúng actions này,
   *  không tự tạo luồng riêng. */
  actions?: BuyActions;
}) {
  const api = useDetailApi();
  const router = useRouter();
  return (
    <BuyNowPanel
      api={api}
      target={target}
      pay={pay}
      pageMode
      noReviews
      pubMode
      actions={actions}
      onPay={(p) => router.push(`/checkout/${p.code}`)}
      onClose={() => router.push("/")}
    />
  );
}

export type PubRelatedItem = {
  href: string;
  title: string;
  sub?: string;
  priceVnd: number | null;
  imageUrl?: string | null;
  cat: string;
  /** Bìa vẽ PubCover khi không có ảnh thật (Premium/Boost). */
  cover?: { kind: PubCoverKind; uid: string; boosts?: number | null; months?: number | null };
  /** Kiểu giao hàng cho tag trên bìa thẻ kk: auto = tự động
   *  2–5 phút, manual = thủ công tối đa 24h (redesign
   *  2026-12-04). Thiếu -> không gắn tag. */
  delivery?: "auto" | "manual";
  /** Thống kê THẬT cho dòng sao của thẻ kk (thiếu -> 0). */
  stat?: { avg: number | null; rated: number; sold: number } | null;
  outOfStock?: boolean;
};

/** MỤC SẢN PHẨM LIÊN QUAN ở cuối trang chi tiết công khai —
 *  thẻ kk CÙNG KHUÔN với lưới trang chủ (redesign 2026-12-04):
 *  bìa flush + tag giao hàng dưới-trái + thân 3 dòng (Tên ->
 *  Giá từ -> ★ | Đã bán), bấm cả thẻ vào chi tiết, lưới 3 cột
 *  desktop / 2 cột mobile, mọi thẻ ngay hàng thẳng lối. */
export function PubRelatedRow({ title, items }: { title: string; items: PubRelatedItem[] }) {
  const { lang, currency, rates } = useContext(DetailLocaleCtx);
  if (!items.length) return null;
  const fmt = (n: number) => formatMoney(n, currency, rates, pubLocale(lang));
  const d = PUB_DICT[lang];
  const kk = (k: keyof PubDict): string => (d[k] as string) || (PUB_DICT.en[k] as string) || (PUB_DICT.vi[k] as string) || "";
  return (
    <section style={{ marginTop: 36 }}>
      <div className="kk-sec-head" style={{ marginTop: 0 }}><h2>{title}</h2><span className="line" /></div>
      <div className="kk-grid c3">
        {items.map((it) => (
          <a key={it.href} href={it.href} className="kk-card">
            <div className="kk-cover">
              {it.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="kk-img" src={it.imageUrl} alt="" loading="lazy" />
              ) : it.cover ? (
                <PubCover kind={it.cover.kind} title={it.title} uid={it.cover.uid} boosts={it.cover.boosts} months={it.cover.months} lang={lang} />
              ) : (
                <span className="cover-empty" aria-hidden="true"><span>{(it.title || "?").trim().charAt(0).toUpperCase()}</span></span>
              )}
              {it.outOfStock ? <span className="kk-oos">{d.tempOutOfStock ?? "TẠM HẾT HÀNG"}</span> : null}
              {/* Sản phẩm Premium CHƯA CÓ GÓI (priceVnd null): chưa
                  có kiểu giao -> KHÔNG gắn pill giao hàng (Tín lệnh
                  2026-12-05 11:02); dòng giá của nó chỉ hiện "Liên hệ". */}
              {it.delivery && !(it.cat === "premium" && it.priceVnd == null) ? (
                <span className="kk-dlv">
                  {it.delivery === "manual" ? (
                    <><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5zM4 7.5 12 12l8-4.5M12 12v9" /></svg>{kk("kkDlvManual")}</>
                  ) : (
                    <><svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z" /></svg>{kk("kkDlvAuto")}</>
                  )}
                </span>
              ) : null}
            </div>
            <div className="kk-cbody">
              <div className="kk-name">{it.title}</div>
              <div className="kk-price">
                {it.priceVnd != null ? <><span className="from">{kk("kkFrom")}</span><b>{fmt(it.priceVnd)}</b></> : <b style={{ fontSize: 13.5, color: "#64748B" }}>{kk("kkContact")}</b>}
              </div>
              <div className="kk-rate">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="#F5A301" aria-hidden="true"><path d="M12 2.5l2.95 5.98 6.6.96-4.78 4.66 1.13 6.58L12 17.57l-5.9 3.1 1.13-6.57L2.45 9.44l6.6-.96z" /></svg>
                {it.stat?.avg != null ? <b style={{ color: "#1C2B4A" }}>{it.stat.avg.toFixed(1)}</b> : <span>{kk("kkNoRating")}</span>}
                <span aria-hidden="true">|</span>
                <span>{kk("kkSoldWord")} {it.stat?.sold ?? 0}</span>
              </div>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
