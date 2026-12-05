"use client";

/** HỆ THỐNG TOAST DÙNG CHUNG TOÀN WEB KHÁCH (Tín lệnh 2026-12-05
 * 03:26: "web gì mà ko có toast gì hết").
 *
 *  Trước đây mỗi thao tác xong chỉ đổi chữ nhỏ tại chỗ hoặc im
 *  lặng hẳn. Nay mọi bề mặt khách (trang chủ, chi tiết, giỏ,
 *  checkout, khu tài khoản) dùng CHUNG một lớp xác nhận nổi:
 *  thẻ trắng bo góc 16, icon SVG theo trạng thái (thành công
 *  xanh lá, lỗi đỏ, cảnh báo hổ phách, thông tin xanh dương hệ
 *  shop — KHÔNG emoji), tự tắt sau vài giây, xếp chồng tối đa
 *  3 thẻ, có nút đóng, di chuột vào là tạm dừng tự tắt.
 *
 *  VỊ TRÍ: mobile nổi PHÍA TRÊN tab bar dưới (tab bar có nút
 *  Flash Sale đỏ ở giữa — bottom offset 86px + safe-area);
 *  desktop góc phải dưới, không che panel mua (panel ở cột
 *  phải nhưng toast chỉ rộng 360px ở mép dưới màn hình).
 *
 *  API: bắn qua window CustomEvent "puni-toast" nên bất kỳ
 *  client component nào cũng gọi được mà không cần context:
 *    toast.success("Đã thêm vào giỏ hàng")
 *    toast.error("...") / toast.warning("...") / toast.info("...")
 *  Thao tác xong rồi ĐIỀU HƯỚNG sang trang khác (đặt hàng ->
 *  checkout, đăng xuất -> trang chủ) dùng toast.flash(kind,
 *  msg): ghi sessionStorage + bắn event ngay — host đang mount
 *  thì hiện liền và xoá bản lưu; chưa có host thì host ở trang
 *  đích đọc bản lưu khi mount (chỉ nhận bản < 60 giây).
 *
 *  Host (<ToastHost/>) được mount ở CartProvider (mọi trang
 *  pub + khu tài khoản) và PublicFrame (giỏ hàng + các trang
 *  khung công khai). Chỗ không có host (Mini App, dashboard)
 *  thì event là no-op an toàn. Host là SINGLETON: bản mount
 *  thứ hai tự ẩn để không bao giờ hiện trùng 2 lớp. */
import { useCallback, useEffect, useRef, useState } from "react";

export type ToastKind = "success" | "error" | "warning" | "info";

const EVENT = "puni-toast";
const FLASH_KEY = "puni:toast-flash";
const FLASH_MAX_AGE_MS = 60_000;

let seq = 0;

function emit(kind: ToastKind, message: string) {
  if (typeof window === "undefined" || !message) return;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { kind, message, id: ++seq } }));
}

export const toast = {
  show: (kind: ToastKind, message: string) => emit(kind, message),
  success: (message: string) => emit("success", message),
  error: (message: string) => emit("error", message),
  warning: (message: string) => emit("warning", message),
  info: (message: string) => emit("info", message),
  /** Hiện ngay nếu đang có host; nếu sắp điều hướng/reload thì
   *  bản lưu sessionStorage giúp host ở trang đích hiện tiếp. */
  flash: (kind: ToastKind, message: string) => {
    try {
      sessionStorage.setItem(FLASH_KEY, JSON.stringify({ kind, message, at: Date.now() }));
    } catch { /* chế độ riêng tư chặn storage — vẫn bắn event */ }
    emit(kind, message);
  },
  /** Chỉ ghi bản lưu, KHÔNG hiện ngay — dùng khi trang sắp
   *  reload tại chỗ (gửi đánh giá xong nạp lại trang): toast
   *  hiện ở bản trang sau reload, không chớp tắt trước reload. */
  flashLater: (kind: ToastKind, message: string) => {
    try {
      sessionStorage.setItem(FLASH_KEY, JSON.stringify({ kind, message, at: Date.now() }));
    } catch { /* storage bị chặn — bỏ qua */ }
  },
};

const KIND_STYLE: Record<ToastKind, { color: string; chipBg: string; label: string }> = {
  success: { color: "#16A34A", chipBg: "rgba(22,163,74,.12)", label: "Thành công" },
  error: { color: "#DC2626", chipBg: "rgba(220,38,38,.12)", label: "Lỗi" },
  warning: { color: "#D97706", chipBg: "rgba(217,119,6,.15)", label: "Lưu ý" },
  info: { color: "#2563EB", chipBg: "rgba(37,99,235,.12)", label: "Thông tin" },
};

const DURATION: Record<ToastKind, number> = { success: 3200, info: 3200, warning: 4200, error: 5000 };

function KindIcon({ kind }: { kind: ToastKind }) {
  const c = KIND_STYLE[kind].color;
  const common = {
    width: 20, height: 20, viewBox: "0 0 24 24", fill: "none",
    stroke: c, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (kind === "success") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="m8.3 12.3 2.5 2.5 4.9-5.3" />
      </svg>
    );
  }
  if (kind === "error") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6" />
      </svg>
    );
  }
  if (kind === "warning") {
    return (
      <svg {...common}>
        <path d="M12 4.2 3 19.5h18L12 4.2Z" />
        <path d="M12 10v4.2" />
        <circle cx="12" cy="16.9" r="0.6" fill={c} stroke="none" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <circle cx="12" cy="7.9" r="0.6" fill={c} stroke="none" />
    </svg>
  );
}

type ToastItem = { id: number; kind: ToastKind; message: string; leaving: boolean };

const HOST_FLAG = "__puniToastHost";

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [active, setActive] = useState(false);
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const recentRef = useRef<Map<string, number>>(new Map());
  const itemsRef = useRef<ToastItem[]>([]);
  itemsRef.current = items;

  const dismiss = useCallback((id: number) => {
    const tm = timers.current.get(id);
    if (tm) { clearTimeout(tm); timers.current.delete(id); }
    setItems((cur) => cur.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => {
      setItems((cur) => cur.filter((x) => x.id !== id));
    }, 240);
  }, []);

  const schedule = useCallback((id: number, kind: ToastKind) => {
    const old = timers.current.get(id);
    if (old) clearTimeout(old);
    timers.current.set(id, setTimeout(() => dismiss(id), DURATION[kind]));
  }, [dismiss]);

  const push = useCallback((kind: ToastKind, message: string, id: number) => {
    // Chặn trùng TỨC THÌ theo (loại + nội dung) trong 900ms:
    // một thao tác có thể đi qua 2 lớp cùng bắn toast một câu
    // (vd panel Premium gọi toast riêng + addItem của giỏ chung
    // cũng bắn) — state React cập nhật bất đồng bộ nên phải
    // chặn bằng ref đồng bộ, không thì khách thấy 2 thẻ giống hệt.
    const key = `${kind}:${message}`;
    const now = Date.now();
    if (now - (recentRef.current.get(key) || 0) < 900) return;
    recentRef.current.set(key, now);
    // Trùng nguyên văn + cùng loại đang hiện -> chỉ gia hạn giờ tắt.
    const dup = itemsRef.current.find((x) => x.kind === kind && x.message === message && !x.leaving);
    if (dup) { schedule(dup.id, kind); return; }
    setItems((cur) => {
      const alive = cur.filter((x) => !x.leaving);
      const trimmed = alive.length >= 3 ? alive.slice(alive.length - 2) : alive;
      return [...trimmed, { id, kind, message, leaving: false }];
    });
    schedule(id, kind);
  }, [schedule]);

  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    if (w[HOST_FLAG]) return; // đã có host khác — bản này đứng ngoài
    w[HOST_FLAG] = true;
    setActive(true);

    // Đọc toast "flash" còn tươi do trang trước ghi (đặt hàng ->
    // checkout, đăng xuất -> trang chủ, gửi đánh giá -> reload).
    try {
      const raw = sessionStorage.getItem(FLASH_KEY);
      if (raw) {
        sessionStorage.removeItem(FLASH_KEY);
        const f = JSON.parse(raw) as { kind: ToastKind; message: string; at: number };
        if (f && f.message && Date.now() - (f.at || 0) < FLASH_MAX_AGE_MS) {
          push(f.kind in KIND_STYLE ? f.kind : "info", f.message, ++seq);
        }
      }
    } catch { /* storage bị chặn — bỏ qua */ }

    const onEvent = (e: Event) => {
      const d = (e as CustomEvent).detail as { kind: ToastKind; message: string; id: number } | undefined;
      if (!d || !d.message) return;
      // Event do toast.flash bắn: host đã hiện ngay thì xoá bản
      // lưu để host ở trang đích không hiện lại lần hai.
      try { sessionStorage.removeItem(FLASH_KEY); } catch { /* bỏ qua */ }
      push(d.kind in KIND_STYLE ? d.kind : "info", d.message, typeof d.id === "number" ? d.id : ++seq);
    };
    window.addEventListener(EVENT, onEvent);
    const timersMap = timers.current;
    return () => {
      window.removeEventListener(EVENT, onEvent);
      timersMap.forEach((tm) => clearTimeout(tm));
      timersMap.clear();
      if (w[HOST_FLAG]) w[HOST_FLAG] = false;
      setActive(false);
    };
  }, [push]);

  if (!active || items.length === 0) return null;

  return (
    <div className="puni-toast-stack" role="presentation">
      <style>{`
        .puni-toast-stack{position:fixed;left:12px;right:12px;bottom:calc(86px + env(safe-area-inset-bottom,0px));z-index:300;display:flex;flex-direction:column;gap:10px;pointer-events:none}
        @media (min-width:768px){.puni-toast-stack{left:auto;right:24px;bottom:24px;width:360px}}
        .puni-toast{pointer-events:auto;display:flex;align-items:flex-start;gap:10px;background:#fff;border:1px solid #E8EDF4;border-radius:16px;padding:12px 12px 12px 14px;box-shadow:0 18px 44px -12px rgba(15,23,42,.28),0 4px 12px rgba(15,23,42,.08);animation:puni-toast-in .28s cubic-bezier(.21,1.02,.55,1.15)}
        .puni-toast.leaving{animation:puni-toast-out .24s ease-in forwards}
        @keyframes puni-toast-in{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
        @keyframes puni-toast-out{to{opacity:0;transform:translateY(8px) scale(.97)}}
      `}</style>
      {items.map((it) => {
        const ks = KIND_STYLE[it.kind];
        return (
          <div
            key={it.id}
            className={`puni-toast${it.leaving ? " leaving" : ""}`}
            role={it.kind === "error" ? "alert" : "status"}
            aria-live={it.kind === "error" ? "assertive" : "polite"}
            onMouseEnter={() => { const tm = timers.current.get(it.id); if (tm) { clearTimeout(tm); timers.current.delete(it.id); } }}
            onMouseLeave={() => schedule(it.id, it.kind)}
          >
            <span
              aria-hidden="true"
              style={{ flex: "0 0 auto", width: 36, height: 36, borderRadius: 999, background: ks.chipBg, display: "flex", alignItems: "center", justifyContent: "center" }}
            >
              <KindIcon kind={it.kind} />
            </span>
            <span style={{ flex: "1 1 auto", minWidth: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.45, color: "#0F172A", paddingTop: 7, wordBreak: "break-word" }}>
              {it.message}
            </span>
            <button
              type="button"
              aria-label="Đóng thông báo"
              onClick={() => dismiss(it.id)}
              style={{ flex: "0 0 auto", width: 26, height: 26, marginTop: 4, border: "none", borderRadius: 999, background: "transparent", color: "#94A3B8", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
