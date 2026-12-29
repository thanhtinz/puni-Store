"use client";

/** PHÂN TRANG cho trang DANH SÁCH BỘ SƯU TẬP /discord/bosuutap
 *  (Tín lệnh 2026-12-03 18:24): trước đây trang liệt kê HẾT các
 *  bộ một lượt. Nay cắt 36 bộ/trang — đúng mẫu phân trang sẵn
 *  có của shop (thanh nút số trang + Trước/Sau + dòng đếm như
 *  lưới shop/decor trong web-shop-v10), đổi trang cuộn về đầu
 *  lưới. Trang này hiện KHÔNG có ô tìm kiếm/lọc riêng nên không
 *  có trạng thái lọc nào phải giữ; nếu sau này thêm lọc thì
 *  đổi lọc phải setPage(1) như lưới shop. */
import { useContext, useRef, useState } from "react";
import { DetailLocaleCtx } from "./detail-client";

export type HubCol = {
  id: number;
  name: string;
  bannerUrl: string | null;
  productCount: number;
  href: string;
};

const PER_PAGE = 36;
const LINE = "#E7EDF2";
const MUTED = "#5B6B7A";
const CORAL = "linear-gradient(135deg,#0CA691,#0B8BD4)";

export function CollectionsPager({ cols, collectionLabel, itemsSellingTpl, exploreShort, stat }: {
  cols: HubCol[];
  collectionLabel: string;
  itemsSellingTpl: string;
  exploreShort: string;
  /** Thống kê decor GỘP (pool đánh giá chung) cho dòng sao
   *  của thẻ kk — redesign 2026-12-04. */
  stat?: { avg: number | null; rated: number; sold: number } | null;
}) {
  const { lang } = useContext(DetailLocaleCtx);
  const [page, setPage] = useState(1);
  const topRef = useRef<HTMLDivElement>(null);
  const pageCount = Math.max(1, Math.ceil(cols.length / PER_PAGE));
  const safePage = Math.min(page, pageCount);
  const items = cols.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);
  const go = (p: number) => {
    setPage(Math.min(Math.max(1, p), pageCount));
    topRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
  };
  const pageNums: (number | "…")[] = [];
  if (pageCount <= 7) { for (let i = 1; i <= pageCount; i++) pageNums.push(i); }
  else {
    pageNums.push(1);
    if (safePage > 3) pageNums.push("…");
    for (let i = Math.max(2, safePage - 1); i <= Math.min(pageCount - 1, safePage + 1); i++) pageNums.push(i);
    if (safePage < pageCount - 2) pageNums.push("…");
    pageNums.push(pageCount);
  }
  const pageBtnStyle = (on: boolean): React.CSSProperties => ({
    minWidth: 40, height: 40, padding: "0 10px", borderRadius: 12,
    border: `1px solid ${on ? "transparent" : LINE}`, background: on ? "linear-gradient(135deg,#3B82F6,#2563EB)" : "#fff",
    color: on ? "#fff" : "#3D3D42", fontSize: 13.5, fontWeight: 700, cursor: "pointer",
    boxShadow: on ? "0 8px 18px -8px rgba(59,130,246,.55)" : "none",
  });
  const en = lang === "en";
  void collectionLabel;
  void exploreShort;
  return (
    <div ref={topRef} style={{ scrollMarginTop: 84 }}>
      {/* Thẻ kk cùng khuôn lưới trang chủ (redesign 2026-12-04):
          bìa + tag giao hàng tự động + thân 3 dòng: Tên -> số
          món đang bán -> ★ pool decor | Đã bán pool decor. Bấm
          cả thẻ vào trang bộ (nút Khám phá riêng đã bỏ theo
          luật thân thẻ vòng 6). */}
      <div className="kk-grid">
        {items.map((c) => (
          <a key={c.id} href={c.href} className="kk-card">
            <div className="kk-cover">
              {c.bannerUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="kk-img" src={c.bannerUrl} alt="" loading="lazy" />
              ) : (
                <span className="cover-empty" aria-hidden="true"><span>{(c.name || "?").trim().charAt(0).toUpperCase()}</span></span>
              )}
              <span className="kk-dlv">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z" /></svg>
                {en ? "Auto · 2-5 min" : "Tự động · 2-5p"}
              </span>
            </div>
            <div className="kk-cbody">
              <div className="kk-name">{c.name}</div>
              <div style={{ marginTop: 5, fontSize: 12.5, fontWeight: 600, color: "#64748B" }}>{itemsSellingTpl.replace("{n}", String(c.productCount))}</div>
              <div className="kk-rate">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="#F5A301" aria-hidden="true"><path d="M12 2.5l2.95 5.98 6.6.96-4.78 4.66 1.13 6.58L12 17.57l-5.9 3.1 1.13-6.57L2.45 9.44l6.6-.96z" /></svg>
                {stat?.avg != null ? <b style={{ color: "#1C2B4A" }}>{stat.avg.toFixed(1)}</b> : <span>{en ? "No reviews yet" : "Chưa có đánh giá"}</span>}
                <span aria-hidden="true">|</span>
                <span>{en ? "Sold" : "Đã bán"} {stat?.sold ?? 0}</span>
              </div>
            </div>
          </a>
        ))}
      </div>
      {pageCount > 1 ? (
        <>
          <div className="puni-pager mt-6 flex flex-wrap items-center justify-center gap-1.5">
            <button type="button" disabled={safePage <= 1} onClick={() => go(safePage - 1)} className="disabled:opacity-45" style={{ ...pageBtnStyle(false), padding: "0 14px" }}>
              ← {en ? "Prev" : "Trước"}
            </button>
            {pageNums.map((n, i) => n === "…" ? (
              <span key={`e${i}`} className="grid place-items-center" style={{ minWidth: 28, height: 40, color: MUTED, fontWeight: 700 }}>…</span>
            ) : (
              <button key={n} type="button" aria-current={n === safePage ? "page" : undefined} onClick={() => go(n)} style={pageBtnStyle(n === safePage)}>{n}</button>
            ))}
            <button type="button" disabled={safePage >= pageCount} onClick={() => go(safePage + 1)} className="disabled:opacity-45" style={{ ...pageBtnStyle(false), padding: "0 14px" }}>
              {en ? "Next" : "Sau"} →
            </button>
          </div>
          <p className="mt-2.5 text-center" style={{ fontSize: 12.5, color: MUTED, fontWeight: 600 }}>
            {cols.length} {en ? "collections" : "bộ sưu tập"} · {en ? "Page" : "Trang"} {safePage}/{pageCount}
          </p>
        </>
      ) : null}
    </div>
  );
}
