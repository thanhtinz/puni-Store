"use client";

/** MẢNH PANEL MUA DÙNG CHUNG cho MỌI trang chi tiết công khai
 *  (đồng bộ 2026-12-04 theo lệnh Tín 15:15: trang Premium web
 *  và trang chi tiết chuẩn "phải đồng bộ — chỉ khác là Premium
 *  có thêm chọn gói"). Trước đây PremiumWebBuyClient TỰ CHÉP
 *  lại toàn bộ panel mua của BuyNowPanel (pubMode) bằng tay
 *  nên hai bên trôi lệch dần (nút Áp dụng mã khác màu, trạng
 *  thái đã-áp-mã khác cấu trúc, icon giỏ khác path...). Nay
 *  các mảnh trình bày thuần (dòng đã chọn, lưới ô chọn gói,
 *  thanh số lượng, đầu hàng mã giảm, hộp tạm tính/tổng, hàng
 *  tin cậy) sống Ở ĐÂY — BuyNowPanel (web-shop-v10) và
 *  PremiumWebBuyClient cùng import, sửa một chỗ là cả hai
 *  trang đổi theo. Logic/state vẫn ở từng panel (API mua của
 *  shop vs server action của Premium web là hai luồng tiền
 *  khác nhau — chỉ VIEW dùng chung). */
import { useEffect, useRef, type ReactNode } from "react";

export const KK_INK = "#131A22";
export const KK_MUTED = "#5B6B7A";
export const KK_LINE = "#E7EDF2";
export const KK_BLUE = "#2563EB";
/** Nền NÚT CHÍNH của web khách (Tín chê 2026-12-04 19:32:
 *  xanh phẳng #2563EB "âm u" — chuyển gradient xanh DƯƠNG
 *  TƯƠI #3B82F6 -> #2563EB, chữ luôn TRẮNG; hover đậm hơn
 *  một nấc dùng KK_BTN_BG_HOVER). Mọi nút chính (Đặt hàng
 *  ngay / Đăng nhập / Áp dụng / Thanh toán / Chọn...) dùng
 *  đúng 2 hằng này — sửa một chỗ, tươi đồng loạt. */
export const KK_BTN_BG = "linear-gradient(135deg,#3B82F6,#2563EB)";
export const KK_BTN_BG_HOVER = "linear-gradient(135deg,#2E7CF6,#1D4ED8)";
/** Xanh tươi cho nút PHỤ dạng viền (viền + icon/chữ trên nền
 *  trắng) — sáng hơn KK_BLUE một nấc cho cùng hệ tươi. */
export const KK_BLUE_BRIGHT = "#2E7CF6";
export const KK_NAVY_BTN = "#35507E";
/** Nền nút Áp dụng mã giảm — gradient xanh ngọc -> xanh dương
 *  (đúng hằng CORAL của web-shop-v10). */
export const KK_CORAL = "linear-gradient(135deg,#0CA691,#0B8BD4)";

export function KkSvg({ d, size = 18, fill = false }: { d: string; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** Bộ path icon CHUẨN (lấy từ IC của web-shop-v10 — bề mặt
 *  chi tiết chuẩn; Premium trước đây tự vẽ lệch vài path). */
export const KK_IC = {
  minus: "M5 12h14",
  plus: "M12 5v14M5 12h14",
  check: "M4.5 12.5l5 5 10-11",
  chevD: "M6 9l6 6 6-6",
  cart: "M6 8h15l-1.7 8.5a2 2 0 0 1-2 1.5H9.4a2 2 0 0 1-2-1.6L5 4H3M10 21h.01M17.5 21h.01",
  cartPlus: "M6 8h15l-1.7 8.5a2 2 0 0 1-2 1.5H9.4a2 2 0 0 1-2-1.6L5 4H3M10 21h.01M17.5 21h.01M12.5 9.5v5M10 12h5",
  /* Tia sét (Lucide "zap") — icon RIÊNG của nút ĐẶT HÀNG
   * (Tín lệnh 2026-12-04 21:17: nút mua phải CÓ icon nhưng
   * là icon đặt hàng riêng, KHÁC hẳn icon giỏ ở nút thêm
   * giỏ bên cạnh). */
  zap: "M13 2 3 14h7l-1 8 10-12h-7l1-8z",
  ticket: "M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2.5 2.5 0 0 0 0 5v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2.5 2.5 0 0 0 0-5ZM13 5v2M13 11v2M13 17v2",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2",
  spark: "M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z",
  box: "M4 7.5 12 3l8 4.5v9L12 21l-8-4.5zM4 7.5 12 12l8-4.5M12 12v9",
};

/* ============ Dòng tóm tắt gói đã chọn (đầu panel) ============ */

export function KkSelectedRow({ line, selectedLabel, priceNode }: {
  line: string; selectedLabel: string; priceNode: ReactNode;
}) {
  return (
    /* Không margin-top: hàng này luôn là khối ĐẦU panel (p-5
       của section đã đủ đệm trên) — mt-3 cũ cộng dồn thành
       32px trống ở đầu panel (Tín bắt khoảng trống 2026-12-04
       20:29). */
    <div style={{ display: "flex", alignItems: "center", gap: 12, paddingBottom: 14, borderBottom: "1px solid #E2EAF6", marginBottom: 14 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14.5, fontWeight: 800, color: KK_INK, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{line}</div>
        <div style={{ fontSize: 12, color: KK_MUTED, marginTop: 2 }}>{selectedLabel}</div>
      </div>
      <b style={{ fontSize: 17, fontWeight: 900, color: "#E8262E", whiteSpace: "nowrap" }}>{priceNode}</b>
    </div>
  );
}

/* ============ Danh sách chọn gói: HÀNG MỎNG + cuộn trong khung ============ */

/** Chiều cao 1 hàng gói + số hàng hiện cùng lúc trong khung
 *  danh sách (Tín lệnh 2026-12-04 18:53: lưới Ô GÓI LỚN kiểu
 *  vòng 5 cũ quá to — sản phẩm nhiều gói không đủ chỗ). Nay
 *  mỗi gói là 1 HÀNG MỎNG ~48px trong 1 khung có viền rõ;
 *  quá ~5 hàng thì CUỘN BÊN TRONG khung, panel mua không
 *  dài ra theo số gói. */
const KK_PLAN_ROW_H = 48;
const KK_PLAN_MAX_ROWS = 5;

export function KkPlanGrid({ label, children }: { label: string; children: ReactNode }) {
  const listRef = useRef<HTMLDivElement>(null);
  /* Lúc mở trang: nếu gói đang chọn nằm dưới khung cuộn (gói
   * mặc định ở cuối danh sách dài) thì cuộn nhẹ TRONG KHUNG
   * để hàng chọn thấy được ngay — chỉ chạy 1 lần khi mount,
   * không giành cuộn khi khách đang bấm chọn. Khung cuộn
   * PHẢI có position:relative (ở style bên dưới) để
   * sel.offsetTop tính theo đúng khung — thiếu nó offsetTop
   * tính theo tổ tiên xa, danh sách bị cuộn tuột xuống cuối
   * và hàng chọn khuất hẳn (bắt được khi chụp nghiệm thu ca
   * 9 gói 2026-12-04). */
  useEffect(() => {
    const box = listRef.current;
    const sel = box?.querySelector<HTMLElement>('[data-kk-selected="true"]');
    if (box && sel && sel.offsetTop + KK_PLAN_ROW_H > box.clientHeight) {
      box.scrollTop = Math.max(0, sel.offsetTop - box.clientHeight / 2 + KK_PLAN_ROW_H / 2);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div>
      <div style={{ fontSize: 14.5, fontWeight: 800, color: KK_INK, marginBottom: 10 }}>{label}</div>
      <div
        ref={listRef}
        className="kk-planlist"
        style={{
          position: "relative",
          border: "1px solid #D8E3F5", borderRadius: 12, overflowY: "auto",
          /* Trần ~5 hàng + ló 8px của hàng kế tiếp để khách
             thấy còn cuộn được; ít gói thì khung co đúng
             theo số hàng, không thừa khung cuộn. */
          maxHeight: KK_PLAN_ROW_H * KK_PLAN_MAX_ROWS + 8,
          background: "#fff",
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function KkPlanCell({ name, outLabel, priceNode, subNode, selected, disabled, onClick }: {
  name: string;
  /** Nhãn phụ sau tên khi gói hết hàng (vd " · Hết hàng"). */
  outLabel?: string | null;
  priceNode: ReactNode;
  /** Dòng phụ nhỏ dưới tên (chỉ Premium web có dữ liệu thật:
   *  bảo hành + kiểu giao của gói — trường riêng của họ
   *  Premium). */
  subNode?: ReactNode;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      data-kk-selected={selected ? "true" : undefined}
      aria-pressed={selected}
      style={{
        display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: KK_PLAN_ROW_H,
        padding: "5px 12px", textAlign: "left",
        border: "none", borderBottom: "1px solid #E7EDF2",
        background: selected ? "#EEF4FF" : "#fff",
        boxShadow: selected ? `inset 0 0 0 1.5px ${KK_BLUE}` : "none",
        cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.55 : 1, fontFamily: "inherit",
      }}
    >
      <span style={{ flex: "1 1 0", minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 13.5, fontWeight: 700, color: KK_INK, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {name}
          {outLabel ? <span style={{ color: "#B3261E" }}>{outLabel}</span> : null}
        </span>
        {subNode ? <span style={{ display: "block", fontSize: 11, color: KK_MUTED, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 1 }}>{subNode}</span> : null}
      </span>
      <b style={{ fontSize: 14.5, fontWeight: 800, color: selected ? "#1D4ED8" : "#0F2A6B", whiteSpace: "nowrap" }}>{priceNode}</b>
      {selected ? (
        <span aria-hidden="true" style={{ flex: "none", width: 18, height: 18, borderRadius: "50%", background: KK_BLUE, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <KkSvg d={KK_IC.check} size={11} />
        </span>
      ) : null}
    </button>
  );
}

/* ============ Thanh chọn số lượng ngang rộng ============ */

export function KkQtyBar({ label, minusLabel, plusLabel, minusDisabled, plusDisabled, onMinus, onPlus, center }: {
  label: string; minusLabel: string; plusLabel: string;
  minusDisabled?: boolean; plusDisabled?: boolean;
  onMinus: () => void; onPlus: () => void;
  /** Ô giữa: panel chuẩn hiện số tĩnh <b>, Premium web là
   *  <input name="quantity"> của form — khung ngoài dùng chung. */
  center: ReactNode;
}) {
  const btn: React.CSSProperties = { width: 58, background: "#F0F4F8", border: "none", cursor: "pointer", color: KK_INK };
  return (
    <div className="mt-4 flex items-center gap-3">
      <span style={{ fontSize: 14.5, fontWeight: 700, whiteSpace: "nowrap" }}>{label}</span>
      <div className="flex items-stretch overflow-hidden" style={{ flex: "1 1 0", minWidth: 0, height: 46, border: `1px solid ${KK_LINE}`, borderRadius: 12, background: "#fff" }}>
        <button type="button" aria-label={minusLabel} disabled={minusDisabled} onClick={onMinus} className="grid shrink-0 place-items-center disabled:opacity-40" style={btn}>
          <KkSvg d={KK_IC.minus} size={16} />
        </button>
        {center}
        <button type="button" aria-label={plusLabel} disabled={plusDisabled} onClick={onPlus} className="grid shrink-0 place-items-center disabled:opacity-40" style={btn}>
          <KkSvg d={KK_IC.plus} size={16} />
        </button>
      </div>
    </div>
  );
}

/* ============ Đầu hàng mã giảm giá (thu/mở) ============ */

export function KkCouponHeader({ open, onToggle, label, discountNode }: {
  open: boolean; onToggle: () => void; label: ReactNode; discountNode?: ReactNode;
}) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2.5 text-left" style={{ border: `1px solid ${KK_LINE}`, borderRadius: 12, padding: "12px 14px", background: "#F8FAFC", fontSize: 14, fontWeight: 700, color: KK_INK, cursor: "pointer", fontFamily: "inherit" }}>
      <span style={{ color: "#0B8BD4", display: "inline-flex" }}><KkSvg d={KK_IC.ticket} size={19} /></span>
      <span style={{ flex: "1 1 0", minWidth: 0 }}>{label}</span>
      {discountNode}
      <span aria-hidden="true" style={{ color: KK_MUTED, display: "inline-flex", transform: open ? "rotate(180deg)" : "none", transition: "transform .25s ease" }}><KkSvg d={KK_IC.chevD} size={16} /></span>
    </button>
  );
}

/** Hàng XANH khi mã đã áp (icon tích + câu chữ + nút Bỏ mã) —
 *  cấu trúc chuẩn của panel shop; Premium web nay dùng đúng
 *  hàng này thay đoạn <p> tự chế trước đây. */
export function KkCouponAppliedRow({ text, removeLabel, onRemove }: {
  text: ReactNode; removeLabel: string; onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-2.5" style={{ border: "1px solid #CFEAE2", background: "#F4FBF9", borderRadius: 12, padding: "10px 12px" }}>
      <span style={{ color: "#12703C", display: "inline-flex" }}><KkSvg d={KK_IC.check} size={16} /></span>
      <span style={{ flex: "1 1 0", minWidth: 0, fontSize: 13.5, fontWeight: 700, color: "#12703C" }}>{text}</span>
      <button type="button" onClick={onRemove} style={{ border: "none", background: "transparent", color: "#B3261E", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", padding: 2 }}>
        {removeLabel}
      </button>
    </div>
  );
}

/* ============ Hộp Tạm tính / Tổng cộng ============ */

export function KkSummaryBox({ rows, totalLabel, totalNode }: {
  rows: { label: ReactNode; value: ReactNode; green?: boolean }[];
  totalLabel: string; totalNode: ReactNode;
}) {
  return (
    <div className="mt-4" style={{ background: "#F5F8FA", borderRadius: 16, padding: "14px 16px" }}>
      {rows.map((r, i) => (
        <div key={i} className="flex items-baseline justify-between gap-3" style={i > 0 ? { marginTop: 6 } : undefined}>
          <span style={{ fontSize: 14, color: r.green ? "#12703C" : KK_MUTED, fontWeight: 600 }}>{r.label}</span>
          <b style={{ fontSize: 14.5, ...(r.green ? { color: "#12703C" } : {}) }}>{r.value}</b>
        </div>
      ))}
      <div aria-hidden="true" style={{ borderTop: "1.5px dashed #D9E1E9", margin: "11px 0" }} />
      <div className="flex items-baseline justify-between gap-3">
        <span style={{ fontSize: 15.5, fontWeight: 800 }}>{totalLabel}</span>
        <b style={{ fontSize: 19, fontWeight: 800, color: "#D92D20", letterSpacing: "-.01em" }}>{totalNode}</b>
      </div>
    </div>
  );
}

/* ============ Hàng tin cậy 3 ô cuối panel ============ */

export function KkTrustRow({ cells }: { cells: { icon: ReactNode; text: string }[] }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 7, marginTop: 10 }}>
      {cells.map((c, i) => (
        <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, textAlign: "center", background: "#F8FAFF", border: "1px solid #E2EAF6", borderRadius: 9, padding: "6px 5px", fontSize: 10.5, lineHeight: 1.25, fontWeight: 600, color: "#35507E" }}>
          <span style={{ color: KK_BLUE, display: "inline-flex" }}>{c.icon}</span>{c.text}
        </div>
      ))}
    </div>
  );
}
