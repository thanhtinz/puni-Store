"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ChannelSelect as DirChannelSelect, RoleSelect as DirRoleSelect, ChannelMultiPicker as DirChannelMulti, RoleMultiPicker as DirRoleMulti } from "@/components/discord-selects";
import type { GuildDirectory } from "@/lib/discord-directory";
import RecruitmentTab from "./recruitment-admin";
import SupportTab from "./support-admin";
import StaffRatingsTab from "./staff-rating-admin";
import SupportContentTab from "./support-content-admin";

/**
 * Khu ADMIN trong Mini App Discord (Phase A — 2026-11-28): Tổng
 * quan (thống kê) • Sản phẩm (Premium tay | Trang trí Discord +
 * danh mục) • Đơn hàng (giao tay/đổi trạng thái — KHÔNG huỷ/hoàn)
 * • Thanh toán (chỉ xem). Chỉ hiện khi /api/activity/me trả
 * isAdmin=true; quyền thật do server kiểm ở từng endpoint
 * /api/activity/admin/* (403 khi ngoài allowlist).
 *
 * Điều hướng (Phase H — Tín lệnh 2026-11-28 12:33): footer còn 4
 * tab nội dung (Thống kê · Sản phẩm · Đơn hàng · Thanh toán) +
 * ICON MENU ở cuối. Bấm Menu mở danh sách các mục quản lý/cấu
 * hình; mỗi mục là MỘT TRANG RIÊNG có đúng 2 tab ở đầu trang
 * (Cấu hình | Danh sách, hoặc Danh sách | Lịch sử). Không còn tab
 * "Quản lý" / "Cấu hình" gộp. Cấu hình bot (vận hành bot, vận
 * hành nâng cao) KHÔNG ở đây — nhà của nó là web
 * store.puni.bot (Tín chốt 2026-11-28 12:31).
 *
 * Thiết kế theo mẫu BẢN SÁNG đã duyệt (Tín duyệt 13:37 EST
 * 2026-11-28, mẫu golden screen mockup-miniapp-pro): nền
 * #F3F5F9, thẻ trắng bo 16px ring #E7ECF3 + bóng rất nhẹ, màu
 * chủ đạo rgb(56,102,204) + slate, icon SVG nét 2px kiểu Lucide
 * trong ô vuông bo 11px nền màu nhạt riêng theo mục, nhãn mục
 * chữ hoa xám nhỏ, số liệu font Baloo 2, chữ Be Vietnam Pro
 * (font nạp ở page.tsx). Form dọc nút to cho điện thoại.
 * Tiền lưu dạng VNĐ nguyên — hiển thị qua vnd() (GĐ3).
 */

const BRAND = "var(--puni-action, rgb(56,102,204))";

/* ===== Design tokens bản sáng đã duyệt ===== */
const INK = "var(--puni-text, #16233B)";
const SLATE_TXT = "#5B6B84";
const MUTED = "var(--puni-muted, #8A97AC)";
const LINE = "#E7ECF3";
/** Font số liệu Baloo 2 (biến do page.tsx nạp). */
const NUM = { fontFamily: "var(--font-baloo), 'Baloo 2', sans-serif" } as const;

type Tone = "blue" | "violet" | "green" | "amber" | "pink" | "teal" | "rose" | "slate";
const TILE: Record<Tone, { bg: string; fg: string }> = {
  blue: { bg: "#E4ECFC", fg: "rgb(56,102,204)" },
  violet: { bg: "#EEE8FC", fg: "#7C5CD6" },
  green: { bg: "#DFF5E8", fg: "#1D9D5F" },
  amber: { bg: "#FDF0D3", fg: "#D98A06" },
  pink: { bg: "#FBE7EF", fg: "#D6537F" },
  teal: { bg: "#DDF3F3", fg: "#0E9594" },
  rose: { bg: "#FDE7E4", fg: "#D92D20" },
  slate: { bg: "#EDF1F7", fg: "#5B6B84" },
};

/** Ô icon vuông bo 11px nền màu nhạt riêng theo mục — thành
 *  phần nhận diện chính của mẫu đã duyệt, dùng nhất quán ở
 *  header trang con, thẻ KPI, hàng đơn, mục Menu, lối tắt. */
function Tile({ d, tone, size = 40, icon = 20 }: { d: string; tone: Tone; size?: number; icon?: number }) {
  const t = TILE[tone];
  return (
    <span className="flex shrink-0 items-center justify-center rounded-[11px]" style={{ width: size, height: size, background: t.bg, color: t.fg }}>
      <Ic d={d} size={icon} />
    </span>
  );
}

/** Pill trạng thái có chấm màu phía trước (theo mẫu). */
function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  const t = TILE[tone];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[10.5px] font-bold leading-4" style={{ background: t.bg, color: t.fg }}>
      <span className="block h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: "currentColor" }} />
      {children}
    </span>
  );
}

/** Tiêu đề mục kiểu mẫu: chữ hoa 11px xám, giãn chữ 1.1px,
 *  có thể kèm nút/link ở mép phải. */
function SecTitle({ children, right, className = "" }: { children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={`mb-3 flex items-baseline justify-between px-0.5 ${className}`}>
      <p className="text-[11px] font-bold uppercase tracking-[1.1px]" style={{ color: MUTED }}>{children}</p>
      {right}
    </div>
  );
}

type Api = (path: string, opts?: RequestInit) => Promise<any>;

const vnd = (n: number | null | undefined) =>
  `${new Intl.NumberFormat("vi-VN").format(Math.round(n || 0))}đ`;
const dt = (d: string) => new Date(d).toLocaleString("vi-VN", { hour12: false, timeZone: "Asia/Ho_Chi_Minh" });

function Ic({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={d} />
    </svg>
  );
}
const IC = {
  chart: "M3 3v18h18M8 17v-6M13 17V7M18 17v-9",
  box: "M21 8 12 3 3 8v8l9 5 9-5V8ZM3 8l9 5 9-5M12 13v8",
  receipt: "M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z",
  wallet: "M21 12V7H5a2 2 0 0 1 0-4h14v4M3 5v14a2 2 0 0 0 2 2h16v-5M21 12h-5a2 2 0 0 0 0 4h5v-4Z",
  check: "M20 6 9 17l-5-5",
  alert: "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h16.4a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01",
  refresh: "M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
  chevL: "M15 18l-6-6 6-6",
  chevR: "M9 18l6-6-6-6",
  x: "M18 6 6 18M6 6l12 12",
  shield: "M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z",
  ticket: "M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6Z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  medal: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.6 13.9 7 22l5-3 5 3-1.6-8.1",
  cashback: "M20 12a8 8 0 1 1-2.34-5.66M20 3v5h-5",
  zap: "M13 2 3 14h7l-1 8 10-12h-7l1-8z",
  tag: "M12 2H2v10l9.3 9.3a1 1 0 0 0 1.4 0l8.6-8.6a1 1 0 0 0 0-1.4L12 2ZM7 7h.01",
  /* Icon của mẫu bản sáng đã duyệt (path Lucide, gộp nhiều
   * nét vào một chuỗi path cho Ic dùng chung): */
  banknote: "M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM12 9.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4ZM6 12h.01M18 12h.01",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM12 6v6l4 2",
  card: "M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM2 10h20",
  bot: "M4 8h16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 8V4M12 3h.01M9 13.5h.01M15 13.5h.01M9.5 16.5h5",
  share2: "M18 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM6 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 16a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM8.6 10.5l6.8-4M8.6 13.5l6.8 4",
  percent: "M19 5 5 19M6.5 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM17.5 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z",
  pin: "M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.8a2 2 0 0 0-1.1-1.7l-1.8-.9A2 2 0 0 1 15 10.8V5h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v5.8Z",
  gift: "M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z",
  broom: "M13 3l4 4L9.5 14.5a2.1 2.1 0 0 1-3 0L5 13l7.5-7.5L13 3zM5 13l-2 8 8-2M14 6l4 4",
  chart2: "M3 3v16a2 2 0 0 0 2 2h16M7 15v3M12 10v8M17 6v12",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.24.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.65 0-1.27.4-1.51 1z",
};

const inputCls = "w-full rounded-xl border border-[#DFE5EE] bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-[rgb(56,102,204)]";
const labelCls = "mb-1 block text-[11px] font-bold uppercase tracking-[0.8px] text-[#8A97AC]";

/* ── Dropdown kênh/role Discord (thay ô nhập ID tay — lệnh Tín
 * 2026-11-29): danh sách lấy 1 lần qua /api/activity/admin/
 * discord-directory (server cache 60s), dùng chung cho mọi mục.
 * Tải lỗi thì dir.ok=false — các select vẫn giữ giá trị đã lưu. ── */
const EMPTY_DIR: GuildDirectory = { ok: false, error: "Đang tải danh sách kênh/role…", groups: [], categories: [], roles: [] };
let dirPromise: Promise<GuildDirectory> | null = null;
function useDiscordDirectory(api: Api): GuildDirectory {
  const [dir, setDir] = useState<GuildDirectory>(EMPTY_DIR);
  useEffect(() => {
    let alive = true;
    if (!dirPromise) {
      dirPromise = api("/api/activity/admin/discord-directory")
        .then((d: any) => {
          const dir = (d && Array.isArray(d.groups) ? (d as GuildDirectory) : { ...EMPTY_DIR, error: "Không tải được danh sách kênh/role." });
          // Lần tải LỖI không được cache vĩnh viễn trong phiên SPA
          // (audit 2026-11-29, D1): xoá promise để lần mở mục sau
          // thử tải lại — trước đây một lần chớp mạng là cả phiên
          // kẹt trạng thái lỗi tới khi tải lại trang.
          if (!dir.ok) dirPromise = null;
          return dir;
        })
        .catch(() => { dirPromise = null; return { ...EMPTY_DIR, error: "Không tải được danh sách kênh/role." }; });
    }
    void dirPromise.then((d) => { if (alive) setDir(d); });
    return () => { alive = false; };
  }, [api]);
  return dir;
}
const btnCls = "w-full rounded-xl py-3 text-[15px] font-extrabold text-white disabled:opacity-50";
const cardCls = "rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.05),0_10px_28px_rgba(16,24,40,0.05)] ring-1 ring-[#E7ECF3]";

const ORDER_STATUS_LABEL: Record<string, string> = {
  AWAITING_PAYMENT: "Chờ thanh toán", PENDING: "Chờ giao", PAID: "Đã thanh toán",
  DELIVERED: "Đã giao", COMPLETED: "Hoàn thành",
  WARRANTY: "Đang bảo hành", CANCELED: "Đã huỷ", REFUNDED: "Đã hoàn tiền",
};
const MANUAL_STATUSES = ["PENDING", "PAID", "DELIVERED", "COMPLETED", "WARRANTY"];

/** Màu + icon theo trạng thái đơn (mẫu đã duyệt: chờ giao hổ
 *  phách, đã thanh toán xanh dương, đã giao xanh lá, huỷ/hoàn
 *  đỏ, bảo hành teal, chờ thanh toán xám). */
const ORDER_TONE: Record<string, Tone> = {
  AWAITING_PAYMENT: "slate", PENDING: "amber", PAID: "blue",
  DELIVERED: "green", COMPLETED: "green", WARRANTY: "teal", CANCELED: "rose", REFUNDED: "rose",
};
const ORDER_ICON: Record<string, string> = {
  AWAITING_PAYMENT: IC.wallet, PENDING: IC.clock, PAID: IC.card,
  DELIVERED: IC.box, COMPLETED: IC.check, WARRANTY: IC.shield, CANCELED: IC.x, REFUNDED: IC.refresh,
};

function StatusPill({ status }: { status: string }) {
  return <Pill tone={ORDER_TONE[status] || "slate"}>{ORDER_STATUS_LABEL[status] || status}</Pill>;
}

/** Nút bật/tắt mang hình pill trạng thái (chấm + nhãn): xanh
 *  lá khi đang bật, xám khi đã tắt — dùng cho sản phẩm/gói. */
function TogglePill({ active, onClick, onLabel = "Đang bán", offLabel = "Đã tắt" }: {
  active: boolean; onClick: () => void; onLabel?: string; offLabel?: string;
}) {
  const t = TILE[active ? "green" : "slate"];
  return (
    <button
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-[3px] text-[10.5px] font-bold leading-4"
      style={{ background: t.bg, color: t.fg }}
    >
      <span className="block h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: "currentColor" }} />
      {active ? onLabel : offLabel}
    </button>
  );
}

/** Hàng đơn kiểu mẫu đã duyệt: ô icon theo trạng thái + mã/sản
 *  phẩm + cột phải tiền (Baloo 2) và pill trạng thái. Dùng cho
 *  cả danh sách Đơn hàng lẫn mục đơn mới nhất ở Thống kê. */
function OrderRowInner({ o, timeText, sub2 }: { o: any; timeText?: string; sub2?: string }) {
  return (
    <>
      <Tile d={ORDER_ICON[o.status] || IC.box} tone={ORDER_TONE[o.status] || "slate"} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-bold" style={{ color: INK }}>{o.code}</span>
        <span className="mt-0.5 block truncate text-xs" style={{ color: SLATE_TXT }}>
          {o.productName} · {o.variantName}{timeText ? ` · ${timeText}` : ""}
        </span>
        {sub2 && <span className="mt-0.5 block truncate text-[11.5px]" style={{ color: MUTED }}>{sub2}</span>}
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-[15px] font-bold leading-5" style={{ ...NUM, color: INK }}>{vnd(o.total)}</span>
        <span className="mt-1 block"><StatusPill status={o.status} /></span>
      </span>
    </>
  );
}

const timeHM = (d: string) =>
  new Date(d).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Ho_Chi_Minh" });

function Notice({ msg, err }: { msg: string; err?: boolean }) {
  if (!msg) return null;
  return (
    <p className={`mb-3 flex items-start gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold ring-1 ${err ? "bg-rose-50 text-rose-700 ring-rose-200" : "bg-emerald-50 text-emerald-700 ring-emerald-200"}`}>
      <Ic d={err ? IC.alert : IC.check} size={15} />{msg}
    </p>
  );
}

/* ---------------- TOAST chuẩn (Tín lệnh 2026-11-28) ----------------
 * Cùng chuẩn trình bày Tín đã duyệt cho web (flash.tsx ở
 * dashboard): toast nổi TRÊN CÙNG giữa màn hình, nền đặc
 * emerald-600 (thành công) / red-600 (lỗi), chữ trắng, nút X,
 * và THANH DƯỚI ĐÁY CHÍNH LÀ ĐỒNG HỒ 4 giây — một hằng số
 * TOAST_MS duy nhất, một vòng rAF vừa vẽ thanh vừa đóng toast.
 * Khác web ở vị trí: toast đặt DƯỚI vùng an toàn trên của Mini
 * App (safe-area-inset + 48px như MINIAPP_TOP_SAFE ở
 * activity-app.tsx — chép hằng số tại đây vì activity-app
 * import file này, import ngược là vòng tròn) để không bị các
 * nút nổi của Discord che.
 * Mọi thao tác GHI trong SPA gọi notify qua context này thay
 * cho banner Notice tại chỗ trước đây; Notice chỉ còn dùng cho
 * màn lỗi tải dữ liệu toàn trang (thông báo cần đứng yên). */
const TOAST_MS = 4000;
const TOAST_TOP = "calc(env(safe-area-inset-top, 0px) + 48px)";

type NotifyFn = (m: string, err?: boolean) => void;
const NotifyCtx = createContext<NotifyFn>(() => {});
const useNotify = () => useContext(NotifyCtx);

type SpaToastState = { id: number; text: string; err: boolean };

function SpaToastHost({ toast, onClose }: { toast: SpaToastState | null; onClose: () => void }) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  useEffect(() => {
    if (!toast) return;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const remain = Math.max(0, 1 - elapsed / TOAST_MS);
      if (barRef.current) barRef.current.style.transform = `scaleX(${remain})`;
      if (elapsed >= TOAST_MS) { onClose(); return; }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    };
  }, [toast, onClose]);
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[70] flex justify-center px-3" style={{ top: TOAST_TOP }}>
      <div
        key={toast.id}
        role="status"
        className={`animate-dash-toast-in pointer-events-auto relative w-full max-w-md overflow-hidden rounded-xl text-white shadow-2xl ${toast.err ? "bg-red-600" : "bg-emerald-600"}`}
      >
        <div className="flex items-start gap-2.5 px-4 py-3 pb-4">
          <span className="mt-px shrink-0" aria-hidden="true"><Ic d={toast.err ? IC.alert : IC.check} size={20} /></span>
          <p className="min-w-0 flex-1 text-sm font-medium leading-5">{toast.text}</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thông báo"
            className="shrink-0 rounded-md p-0.5 text-white/80 transition hover:bg-white/15 hover:text-white"
          >
            <Ic d={IC.x} size={18} />
          </button>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
          <div ref={barRef} className="h-full w-full origin-left bg-white" style={{ transform: "scaleX(1)" }} />
        </div>
      </div>
    </div>
  );
}

type Tab = "stats" | "orders" | "payments";

/** Các TRANG RIÊNG mở từ Menu (Phase H): mỗi trang có đúng 2 tab
 *  ở đầu (Cấu hình | Danh sách hoặc Danh sách | Lịch sử). */
type PageKey = "products" | "rank" | "reseller" | "promo" | "sticky" | "giveaway" | "modclean" | "autoresponder" | "recruit" | "aisupport" | "staffratings" | "supportcontent";

/** Menu ĐÁY (footer tab bar) của khu quản trị — Tín lệnh
 * 2026-11-28: không burger menu thì dùng footer menu. Thanh cố
 * định dưới màn hình, icon SVG + nhãn, mục đang mở tô màu chủ
 * đạo, vùng chạm ≥ 56px cho điện thoại. Thanh LUÔN đúng 1 hàng.
 * Phase H (12:33): footer còn 4 tab nội dung + ICON MENU ở cuối
 * thay tab Cấu hình/Quản lý gộp; bấm Menu mở danh sách các mục
 * quản lý/cấu hình. Tín lệnh 13:12 2026-11-28: 5 mục TRẢI ĐỀU —
 * mỗi mục flex-1 chiếm phần rộng bằng nhau phủ kín chiều ngang,
 * không cuộn ngang, không min-width. */
const FOOTER_TABS: { key: Tab | "menu"; label: string; icon: string }[] = [
  { key: "stats", label: "Thống kê", icon: IC.chart2 },
  { key: "orders", label: "Đơn hàng", icon: IC.receipt },
  { key: "payments", label: "Thanh toán", icon: IC.wallet },
  { key: "menu", label: "Menu", icon: IC.grid },
];

/** Danh sách mục trong Menu: mỗi mục một dòng icon + tên + mô tả
 *  ngắn. CHỈ còn các mục quản lý NGHIỆP VỤ (Tín chốt 2026-11-28
 *  12:38): toàn bộ CẤU HÌNH (nhà cung cấp, cổng thanh toán,
 *  quyền truy cập, vận hành bot, kênh) nằm ở web
 *  store.puni.bot — Mini App không có trang cấu hình nào. */
const MENU_ITEMS: { key: PageKey; label: string; desc: string; icon: string; tone: Tone }[] = [
  { key: "products", label: "Sản phẩm", desc: "Danh sách chỉ xem · giá · tồn kho · trạng thái bán", icon: IC.box, tone: "blue" },
  { key: "rank", label: "Cấp bậc", desc: "Bậc rank chi tiêu · khách theo bậc", icon: IC.medal, tone: "amber" },
  { key: "reseller", label: "Reseller", desc: "Cấp discount · lịch sử cấp/thu hồi", icon: IC.share2, tone: "teal" },
  { key: "promo", label: "Mã giảm giá", desc: "Mã của shop · lượt đã dùng", icon: IC.tag, tone: "violet" },
  { key: "sticky", label: "Sticky", desc: "Tin ghim cuối kênh · tạo/sửa/xoá", icon: IC.pin, tone: "slate" },
  { key: "giveaway", label: "Giveaway", desc: "Tạo · kết thúc · quay lại · người thắng", icon: IC.gift, tone: "rose" },
  { key: "modclean", label: "Dọn kênh", desc: "Clean / Nuke qua bot · lịch sử chạy", icon: IC.broom, tone: "amber" },
  { key: "autoresponder", label: "Autoresponder", desc: "Tự động phản hồi theo từ khoá · thống kê", icon: IC.zap, tone: "teal" },
  // DÀN PHẲNG (Tín lệnh 2026-12-01 20:14): các mục từng nằm SÂU
  // trong phần "Bot Puni Store" (trang gộp có tab con) nay là mục
  // TRỰC TIẾP trong Menu mở rộng của admin — bấm là vào thẳng
  // trang riêng, không chui qua lớp trung gian nào nữa.
  { key: "recruit", label: "Tuyển dụng", desc: "Bài tuyển dụng · đơn ứng tuyển của bot Puni Store", icon: IC.users, tone: "violet" },
  { key: "aisupport", label: "Góp ý & AI", desc: "Góp ý của khách · cấu hình Chat AI của bot", icon: IC.bot, tone: "violet" },
  { key: "staffratings", label: "Đánh giá NV", desc: "Đánh giá nhân viên từ khách hàng", icon: IC.medal, tone: "violet" },
  { key: "supportcontent", label: "Hỗ trợ", desc: "Nội dung hỗ trợ · bài viết & FAQ cho khách", icon: IC.ticket, tone: "violet" },
];

export default function ActivityAdminPanel({ api, isSuper, botName, webChrome }: { api: Api; isSuper: boolean; botName: string; webChrome?: { tab: string; onTab: (k: string) => void } }) {
  const [localTab, setLocalTab] = useState<Tab>("stats");
  const [localPage, setLocalPage] = useState<PageKey | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<SpaToastState | null>(null);
  const toastSeq = useRef(0);
  const notify = useCallback<NotifyFn>((m, err = false) => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, text: m, err });
  }, []);
  const closeToast = useCallback(() => setToast(null), []);
  // Cửa WEB (Tín lệnh 2026-12-01 20:14): điều hướng bằng BURGER
  // MENU của chrome web (thống nhất với /user) — trạng thái mục
  // đang mở do chrome giữ (webChrome.tab là key của tab footer
  // hoặc của trang Menu), panel ẩn footer + MenuSheet + header
  // nội bộ. Mini App: trạng thái nội bộ như cũ, không đổi.
  const isTabKey = (k: string): k is Tab => k === "stats" || k === "orders" || k === "payments";
  const tab: Tab = webChrome ? (isTabKey(webChrome.tab) ? webChrome.tab : "stats") : localTab;
  const page: PageKey | null = webChrome ? (isTabKey(webChrome.tab) ? null : (webChrome.tab as PageKey)) : localPage;
  const activeNav = page || menuOpen ? "menu" : tab;
  const goTab = (t: Tab) => { if (webChrome) { webChrome.onTab(t); return; } setLocalPage(null); setMenuOpen(false); setLocalTab(t); };
  const openPage = (p: PageKey) => { if (webChrome) { webChrome.onTab(p); return; } setMenuOpen(false); setLocalPage(p); };
  return (
    <NotifyCtx.Provider value={notify}>
    <section className={webChrome ? "" : "pb-24"}>
      {/* Header theo mẫu đã duyệt: avatar bot gradient + tên
          bot (động) + huy hiệu ADMIN + dòng vai trò. Cửa web ẩn
          (chrome web đã có header riêng). */}
      {!webChrome && (
      <header className="flex items-center gap-3">
        <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_6px_14px_rgba(56,102,204,0.35)]" style={{ background: "linear-gradient(135deg,#4A7DE0,#2F5BC0)" }}>
          <Ic d={IC.bot} size={26} />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-[17px] font-bold tracking-[-0.2px]" style={{ color: INK }}>{botName}</h2>
            <span className="shrink-0 rounded-full px-2 py-[3px] text-[10px] font-bold uppercase tracking-[0.6px]" style={{ background: "#E4ECFC", color: BRAND }}>Admin</span>
          </div>
          <p className="mt-0.5 truncate text-xs" style={{ color: MUTED }}>{isSuper ? "Super-admin · Quản trị shop" : "Admin · Quản trị shop"}</p>
        </div>
      </header>
      )}
      <div className={webChrome ? "" : "mt-5"}>
        {page === "rank" && <RankPage api={api} />}
        {page === "reseller" && <ResellerPage api={api} />}
        {page === "promo" && <PromoPage api={api} />}
        {page === "sticky" && <StickyPage api={api} />}
        {page === "giveaway" && <GiveawayPage api={api} />}
        {page === "modclean" && <ModCleanPage api={api} />}
        {page === "autoresponder" && <AutoresponderPage api={api} />}
        {page === "recruit" && <><OnShiftBlock api={api} /><RecruitmentTab api={api} notify={notify} /></>}
        {page === "aisupport" && <><OnShiftBlock api={api} /><SupportTab api={api} notify={notify} /></>}
        {page === "staffratings" && <><OnShiftBlock api={api} /><StaffRatingsTab api={api} notify={notify} /></>}
        {page === "supportcontent" && <><OnShiftBlock api={api} /><SupportContentTab api={api} notify={notify} /></>}
        {page === "products" && <ProductsReadonlyPage api={api} />}
        {!page && tab === "stats" && <StatsView api={api} onGoOrders={() => goTab("orders")} onOpenPage={openPage} />}
        {/* Sản phẩm ở admin thường = CHỈ XEM (Tín chốt lại
            2026-12-01 19:13): trang "Sản phẩm" trong Menu là danh
            sách chỉ đọc (ProductsReadonlyPage); cấu hình + cấu
            giá Premium/Boost/Decor chỉ còn ở dash chủ shop
            /tinklh -> Sản phẩm & Giá (/san-pham), và mọi API ghi
            sản phẩm ở bề mặt này đã chặn 403 ở tầng server.
            ProductsView cũ bên dưới giữ lại trong file (không
            còn bề mặt nào render) cho tới lượt dọn code chết. */}
        {!page && tab === "orders" && <OrdersView api={api} />}
        {!page && tab === "payments" && <PaymentsView api={api} />}
      </div>
      {!webChrome && (
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E7ECF3] bg-white shadow-[0_-6px_20px_rgba(16,24,40,0.05)]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Menu quản trị"
      >
        <div className="mx-auto flex w-full max-w-md px-2 pt-2">
          {FOOTER_TABS.map((t) => {
            const active = activeNav === t.key;
            return (
              <button
                key={t.key}
                onClick={() => (t.key === "menu" ? setMenuOpen(true) : goTab(t.key as Tab))}
                aria-current={active ? "page" : undefined}
                className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-[3px] px-1 pb-1.5"
              >
                <span
                  className="flex h-[30px] w-[54px] items-center justify-center rounded-full"
                  style={{ background: active ? "#E4ECFC" : "transparent", color: active ? BRAND : "#8494AC" }}
                >
                  <Ic d={t.icon} size={21} />
                </span>
                <span
                  className="whitespace-nowrap text-[10.5px] leading-3"
                  style={{ color: active ? BRAND : "#8494AC", fontWeight: active ? 700 : 600 }}
                >
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
      )}
      {menuOpen && !webChrome && <MenuSheet items={MENU_ITEMS} onPick={openPage} onClose={() => setMenuOpen(false)} />}
    </section>
    <SpaToastHost toast={toast} onClose={closeToast} />
    </NotifyCtx.Provider>
  );
}

/** Khối "Đang trong ca" (app nhân viên): staff đang có ca mở
 *  trong DB bot (StaffShift) + giờ vào ca. Trước đây nằm trong
 *  trang gộp "Bot Puni Store"; khi dàn phẳng các mục ra Menu
 *  (2026-12-01) khối này đi kèm ở đầu cả 4 trang Tuyển dụng /
 *  Góp ý & AI / Đánh giá NV / Hỗ trợ như hành vi cũ. Chưa ai
 *  trong ca -> dòng báo rõ. Lỗi tải -> ẩn khối. */
function OnShiftBlock({ api }: { api: Api }) {
  const [rows, setRows] = useState<{ staffDiscordId: string; staffName: string; onAt: string }[] | null>(null);
  useEffect(() => {
    let alive = true;
    api("/api/activity/admin/puni-store/shifts")
      .then((r) => { if (alive) setRows(r.onShift || []); })
      .catch(() => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [api]);
  if (rows === null) return null;
  const fmtTime = (iso: string): string => {
    try { return new Date(iso).toLocaleString("vi-VN", { hour12: false }); } catch { return iso; }
  };
  return (
    <div className="mb-4 rounded-2xl border border-[#E7ECF3] bg-white p-4 shadow-[0_2px_10px_rgba(16,24,40,0.04)]">
      <p className="text-sm font-bold text-slate-800">Đang trong ca</p>
      {rows.length === 0 ? (
        <p className="mt-1 text-[13px] text-slate-500">Chưa có nhân viên nào trong ca.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {rows.map((s) => (
            <li key={s.staffDiscordId} className="flex items-center justify-between gap-2 text-[13px]">
              <span className="font-semibold text-slate-700">{s.staffName || s.staffDiscordId}</span>
              <span className="text-slate-500">vào ca {fmtTime(s.onAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Danh sách Menu phủ đáy màn hình (bottom sheet): mỗi mục quản
 *  lý/cấu hình một dòng icon + tên + mô tả; bấm vào mở TRANG
 *  RIÊNG của mục đó. */
function MenuSheet({ items, onPick, onClose }: { items: typeof MENU_ITEMS; onPick: (p: PageKey) => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-label="Menu quản lý">
      <button aria-label="Đóng menu" onClick={onClose} className="absolute inset-0 h-full w-full cursor-default bg-slate-900/40" />
      <div
        className="absolute inset-x-0 bottom-0 max-h-[84vh] overflow-y-auto rounded-t-3xl bg-white px-4 pt-4 shadow-xl"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 20px)" }}
      >
        <div className="mb-1 flex items-center justify-between">
          <p className="text-base font-extrabold text-slate-900">Menu quản lý</p>
          <button onClick={onClose} aria-label="Đóng" className="rounded-full bg-slate-100 p-2 text-slate-500">
            <Ic d={IC.x} size={15} />
          </button>
        </div>
        <div className="divide-y divide-[#E7ECF3]">
          {items.map((m) => (
            <button key={m.key} onClick={() => onPick(m.key)} className="flex w-full items-center gap-3 py-3 text-left">
              <Tile d={m.icon} tone={m.tone} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold" style={{ color: INK }}>{m.label}</span>
                <span className="mt-px block truncate text-[11.5px]" style={{ color: MUTED }}>{m.desc}</span>
              </span>
              <span className="shrink-0" style={{ color: "#C3CEDD" }}><Ic d={IC.chevR} size={18} /></span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-400">Mọi cấu hình hệ thống (nhà cung cấp, cổng thanh toán, quyền truy cập, vận hành bot, kênh) nằm ở trang web store.puni.bot — chỉ chủ shop đăng nhập được.</p>
      </div>
    </div>
  );
}

/** Hàng 2 TAB ở đầu mỗi trang riêng — chuẩn nút gọn 1 dòng (Tín
 *  chốt ở Phase G: cao ~35px, chữ 13px không rớt dòng, tràn thì
 *  kéo ngang ẩn thanh cuộn). */
function TwoTabs({ tabs, active, onChange }: { tabs: { key: string; label: string }[]; active: string; onChange: (k: string) => void }) {
  return (
    <div className="flex flex-nowrap gap-1.5 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={`flex h-[35px] flex-none items-center whitespace-nowrap rounded-full px-3.5 text-[13px] font-bold ${active === t.key ? "text-white" : "bg-white ring-1 ring-[#E7ECF3]"}`}
          style={active === t.key ? { background: BRAND } : { color: SLATE_TXT }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Khung TRANG RIÊNG mở từ Menu: tiêu đề + hàng 2 tab + nội
 *  dung tab. Tín lệnh 13:12 2026-11-28: BỎ nút quay lại Menu —
 *  người dùng quay lại bằng footer/Menu như bình thường. */
function PageShell({ title, icon, tone = "blue", tabs, active, onTab, children }: {
  title: string;
  /** Ô icon đầu trang — cùng icon/tông màu với dòng của mục
   *  trong Menu sheet (nhất quán với mẫu đã duyệt). */
  icon?: string;
  tone?: Tone;
  tabs: { key: string; label: string }[];
  active: string;
  onTab: (k: string) => void;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-3 flex items-center gap-2.5">
        {icon && <Tile d={icon} tone={tone} size={34} icon={18} />}
        <h3 className="min-w-0 truncate text-[17px] font-bold tracking-[-0.2px]" style={{ color: INK }}>{title}</h3>
      </div>
      <TwoTabs tabs={tabs} active={active} onChange={onTab} />
      <div className="mt-4">{children}</div>
    </div>
  );
}

/* ---------------- Sản phẩm — CHỈ XEM ---------------- */

/** Chip trạng thái bán cho trang Sản phẩm chỉ xem. */
function SellChip({ on }: { on: boolean }) {
  return (
    <span
      className="shrink-0 rounded-full px-2 py-[3px] text-[10.5px] font-bold"
      style={on ? { background: "#E5F6EC", color: "#12805C" } : { background: "#EEF1F5", color: "#8494AC" }}
    >
      {on ? "Đang bán" : "Đã tắt"}
    </span>
  );
}

/** Trang SẢN PHẨM — CHỈ XEM (Tín chốt lại 2026-12-01 19:13):
 *  danh sách 3 họ Premium · Boost · Decor với giá, tồn kho và
 *  trạng thái bán. KHÔNG có bất kỳ nút ghi nào — cấu hình sản
 *  phẩm chỉ còn ở dash chủ shop /tinklh → Sản phẩm & Giá, và
 *  API ghi sản phẩm ở bề mặt này đã chặn 403 ở tầng server. */
function ProductsReadonlyPage({ api }: { api: Api }) {
  const [sub, setSub] = useState("premium");
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/products-overview");
      setData(d);
    } catch (e: any) {
      setError(String(e?.message || e));
    }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  const tabs = [
    { key: "premium", label: "Premium" },
    { key: "boost", label: "Boost" },
    { key: "decor", label: "Trang trí Discord" },
  ];
  return (
    <PageShell title="Sản phẩm" icon={IC.box} tone="blue" tabs={tabs} active={sub} onTab={setSub}>
      <p className="mb-4 rounded-xl px-3 py-2 text-[12.5px] leading-5" style={{ background: "#F2F6FD", color: SLATE_TXT }}>
        Danh sách <b>chỉ xem</b> — tạo, sửa, đổi giá hay nhập kho làm ở trang <b>Sản phẩm &amp; Giá</b> của chủ shop.
      </p>
      {error && <Notice msg={error} err />}
      {!data && !error && <p className="text-sm text-slate-500">Đang tải danh sách…</p>}
      {data && sub === "premium" && <ProductsPremiumTab premium={data.premium} />}
      {data && sub === "boost" && <ProductsBoostTab rows={data.boost || []} />}
      {data && sub === "decor" && <ProductsDecorTab api={api} decor={data.decor} />}
    </PageShell>
  );
}

function ProductsPremiumTab({ premium }: { premium: any }) {
  const bot = premium?.bot;
  const web: any[] = premium?.web || [];
  return (
    <div className="space-y-6">
      <div>
        <SecTitle>Catalog bot — bán qua Discord + web</SecTitle>
        {!bot && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
            Không đọc được DB của bot lúc này — thử tải lại sau.
          </p>
        )}
        {bot && bot.products.length === 0 && <p className="text-sm text-slate-500">Chưa có sản phẩm nào trong catalog bot.</p>}
        <div className="space-y-3">
          {(bot?.products || []).map((p: any) => (
            <div key={p.id} className={cardCls}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold" style={{ color: INK }}>{p.name}</p>
                  <p className="text-xs" style={{ color: MUTED }}>{p.categoryName || "Chưa phân loại"}</p>
                </div>
                <SellChip on={p.active} />
              </div>
              <div className="mt-1 divide-y divide-[#F0F3F8]">
                {p.variants.map((v: any) => (
                  <div key={v.id} className="flex items-center gap-2 py-1.5 text-[13px]">
                    <span className="min-w-0 flex-1 truncate" style={{ color: SLATE_TXT }}>{v.name}</span>
                    <span className="font-bold" style={{ color: INK }}>{vnd(v.priceVnd)}</span>
                    <span className="hidden sm:inline" style={{ color: MUTED }}>Kho {v.stockAvailable} · đã bán {v.stockSold}</span>
                    <SellChip on={v.active} />
                  </div>
                ))}
                {p.variants.length === 0 && (
                  <p className="py-1.5 text-[13px]" style={{ color: MUTED }}>Chưa có gói nào.</p>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      {web.length > 0 && (
        <div>
          <SecTitle>Catalog web Premium</SecTitle>
          <div className="space-y-3">
            {web.map((p: any) => (
              <div key={p.id} className={cardCls}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold" style={{ color: INK }}>{p.name}</p>
                    <p className="text-xs" style={{ color: MUTED }}>{p.categoryName || "Chưa phân loại"}</p>
                  </div>
                  <SellChip on={p.active} />
                </div>
                <div className="mt-1 divide-y divide-[#F0F3F8]">
                  {p.variants.map((v: any) => (
                    <div key={v.id} className="flex items-center gap-2 py-1.5 text-[13px]">
                      <span className="min-w-0 flex-1 truncate" style={{ color: SLATE_TXT }}>{v.name}</span>
                      <span className="font-bold" style={{ color: INK }}>{vnd(v.price)}</span>
                      <span className="hidden sm:inline" style={{ color: MUTED }}>
                        {v.outOfStock ? "Đang chặn bán (hết hàng)" : v.stockQty != null ? `Nắp kho ${v.stockQty}` : ""}
                      </span>
                      <SellChip on={v.active} />
                    </div>
                  ))}
                  {p.variants.length === 0 && (
                    <p className="py-1.5 text-[13px]" style={{ color: MUTED }}>Chưa có gói nào.</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ProductsBoostTab({ rows }: { rows: any[] }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">Chưa có gói Boost nào.</p>;
  return (
    <div className="space-y-3">
      {rows.map((b: any) => (
        <div key={b.id} className={`${cardCls} flex items-center gap-2`}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold" style={{ color: INK }}>{b.name}</p>
            <p className="text-xs" style={{ color: MUTED }}>{b.boosts} boost · token {b.months} tháng · fulfil qua Veyra</p>
          </div>
          <span className="font-bold" style={{ color: INK }}>{vnd(b.priceVnd)}</span>
          <SellChip on={b.active} />
        </div>
      ))}
    </div>
  );
}

function ProductsDecorTab({ api, decor }: { api: Api; decor: any }) {
  const [col, setCol] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<Record<number, any>>({});
  const [openId, setOpenId] = useState<number | null>(null);

  const loadCol = useCallback(async (c: any, pg: number) => {
    setLoading(true);
    try {
      const d = await api(`/api/activity/admin/products?scope=decor&collectionId=${c.id}&page=${pg}&pageSize=20`);
      setRows((prev) => (pg === 1 ? d.rows || [] : [...prev, ...(d.rows || [])]));
      setPage(d.page || pg);
      setPages(d.pages || 1);
    } catch { /* giữ danh sách hiện tại */ }
    setLoading(false);
  }, [api]);

  const openProduct = useCallback(async (id: number) => {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    if (!detail[id]) {
      try {
        const d = await api(`/api/activity/admin/product/${id}`);
        setDetail((prev) => ({ ...prev, [id]: d.product }));
      } catch { /* không mở được chi tiết thì thôi */ }
    }
  }, [api, detail, openId]);

  if (!col) {
    return (
      <div>
        <p className="mb-3 text-[13px] leading-5" style={{ color: SLATE_TXT }}>
          Giá bán đã tính theo markup{decor?.markupPercent ? ` ${decor.markupPercent}%` : ""} trên giá nguồn ·{" "}
          {(decor?.collections || []).length} bộ sưu tập · {decor?.totalProducts ?? 0} món. Bấm vào một bộ để xem sản phẩm.
        </p>
        <div className="space-y-2">
          {(decor?.collections || []).map((c: any) => (
            <button
              key={c.id}
              onClick={() => { setCol(c); setRows([]); setOpenId(null); void loadCol(c, 1); }}
              className={`${cardCls} flex w-full items-center gap-2 text-left`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold" style={{ color: INK }}>{c.name}</span>
                <span className="block text-xs" style={{ color: MUTED }}>{c.productCount} sản phẩm</span>
              </span>
              <SellChip on={c.active} />
              <Ic d={IC.chevR} size={16} />
            </button>
          ))}
          {(decor?.collections || []).length === 0 && (
            <p className="text-sm text-slate-500">Chưa có bộ sưu tập nào.</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <button onClick={() => setCol(null)} className="mb-3 flex items-center gap-1 text-[13px] font-bold" style={{ color: BRAND }}>
        <Ic d={IC.chevL} size={15} /> Tất cả bộ sưu tập
      </button>
      <SecTitle>{col.name} — {col.productCount} sản phẩm</SecTitle>
      <div className="space-y-2">
        {rows.map((p: any) => (
          <div key={p.id} className={cardCls}>
            <button onClick={() => void openProduct(p.id)} className="flex w-full items-center gap-2 text-left">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold" style={{ color: INK }}>{p.name}</span>
                <span className="block text-xs" style={{ color: MUTED }}>
                  {p.variantCount} gói · {p.activeVariantCount} đang bán
                </span>
              </span>
              {p.minPrice != null && <span className="font-bold" style={{ color: INK }}>từ {vnd(p.minPrice)}</span>}
              <SellChip on={p.active} />
            </button>
            {openId === p.id && detail[p.id] && (
              <div className="mt-1 divide-y divide-[#F0F3F8]">
                {detail[p.id].variants.map((v: any) => (
                  <div key={v.id} className="flex items-center gap-2 py-1.5 text-[13px]">
                    <span className="min-w-0 flex-1 truncate" style={{ color: SLATE_TXT }}>{v.name}</span>
                    <span className="font-bold" style={{ color: INK }}>{vnd(v.price)}</span>
                    <SellChip on={v.active} />
                  </div>
                ))}
                {detail[p.id].variants.length === 0 && (
                  <p className="py-1.5 text-[13px]" style={{ color: MUTED }}>Chưa có gói nào.</p>
                )}
              </div>
            )}
            {openId === p.id && !detail[p.id] && (
              <p className="mt-1 text-[13px]" style={{ color: MUTED }}>Đang tải gói…</p>
            )}
          </div>
        ))}
        {rows.length === 0 && !loading && <p className="text-sm text-slate-500">Bộ này chưa có sản phẩm nào.</p>}
        {loading && <p className="text-sm text-slate-500">Đang tải…</p>}
        {page < pages && !loading && (
          <button
            onClick={() => void loadCol(col, page + 1)}
            className="w-full rounded-full bg-white py-2.5 text-[13px] font-bold ring-1 ring-[#E7ECF3]"
            style={{ color: BRAND }}
          >
            Xem thêm
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------- Tổng quan ---------------- */

/** Thẻ KPI kiểu mẫu đã duyệt: ô icon màu riêng + nhãn hoa nhỏ
 *  + số Baloo 2 + dòng phụ bằng SỐ THẬT từ API thống kê.
 *  LƯU Ý SỐ LIỆU: API /stats hiện chỉ trả hôm nay + 7 ngày,
 *  KHÔNG có số hôm qua nên mẫu có "% tăng so với hôm qua"
 *  KHÔNG hiển thị ở đây (không bịa delta) — dòng phụ dùng các
 *  số thật khác (doanh thu 7 ngày, số đơn chờ giao…). */
function KpiCard({ icon, tone, label, value, unit, sub }: {
  icon: string; tone: Tone; label: string; value: string; unit?: string; sub?: ReactNode;
}) {
  return (
    <div className={cardCls}>
      <Tile d={icon} tone={tone} size={38} icon={20} />
      <p className="mt-3 text-[10.5px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>{label}</p>
      <p className="mt-0.5 text-[25px] font-extrabold leading-[1.1] tracking-[-0.3px]" style={{ ...NUM, color: INK }}>
        {value}
        {unit && <small className="ml-1 text-sm font-bold" style={{ color: SLATE_TXT }}>{unit}</small>}
      </p>
      {sub && <div className="mt-1 flex items-center gap-1.5 text-[11.5px] leading-4" style={{ color: SLATE_TXT }}>{sub}</div>}
    </div>
  );
}

function StatsView({ api, onGoOrders, onOpenPage }: { api: Api; onGoOrders: () => void; onOpenPage: (p: PageKey) => void }) {
  const [stats, setStats] = useState<any>(null);
  const [recent, setRecent] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const d = await api("/api/activity/admin/stats");
      setStats(d.stats);
    } catch (e: any) {
      setError(String(e.message || e));
    }
    try {
      const o = await api("/api/activity/admin/orders?page=1&pageSize=3");
      setRecent(o.rows || []);
    } catch { setRecent([]); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <Notice msg={error} err />;
  if (!stats) return <p className="text-sm text-slate-500">Đang tải thống kê…</p>;
  return (
    <div>
      <SecTitle>Tổng quan</SecTitle>
      <div className="grid grid-cols-2 gap-3">
        <KpiCard icon={IC.banknote} tone="blue" label="Doanh thu hôm nay" value={vnd(stats.revenueToday)}
          sub={<>7 ngày: <b className="font-bold" style={{ color: INK }}>{vnd(stats.revenue7d)}</b></>} />
        <KpiCard icon={IC.receipt} tone="violet" label="Đơn hàng hôm nay" value={String(stats.ordersToday)} unit="đơn"
          sub={<><span style={{ color: MUTED }}><Ic d={IC.clock} size={13} /></span><span><b className="font-bold" style={{ color: "#D98A06" }}>{stats.pendingManual} đơn</b> đang chờ giao tay</span></>} />
        <KpiCard icon={IC.chart2} tone="teal" label="Đơn 7 ngày" value={String(stats.orders7d)} unit="đơn"
          sub={<>Doanh thu <b className="font-bold" style={{ color: INK }}>{vnd(stats.revenue7d)}</b></>} />
        <KpiCard icon={IC.users} tone="amber" label="Khách Discord" value={String(stats.discordCustomers)} unit="khách"
          sub="Tài khoản dc_ đã liên kết" />
        <KpiCard icon={IC.box} tone="green" label="Premium đang bán" value={String(stats.premiumActive)} unit="sản phẩm"
          sub="Sản phẩm giao tay đang bật" />
        <KpiCard icon={IC.box} tone="pink" label="Trang trí đang bán" value={String(stats.decorActive)} unit="sản phẩm"
          sub="Sản phẩm trang trí đang mở bán" />
      </div>

      <SecTitle
        className="mt-6"
        right={
          <button onClick={onGoOrders} className="flex items-center gap-0.5 text-xs font-semibold" style={{ color: BRAND }}>
            Xem tất cả <Ic d={IC.chevR} size={14} />
          </button>
        }
      >
        Đơn hàng mới nhất
      </SecTitle>
      <div className={`${cardCls} !p-0 overflow-hidden`}>
        {recent === null && <p className="px-4 py-3 text-sm text-slate-500">Đang tải đơn…</p>}
        {recent !== null && recent.length === 0 && <p className="px-4 py-3 text-sm text-slate-500">Chưa có đơn nào.</p>}
        <div className="divide-y divide-[#E7ECF3]">
          {(recent || []).map((o: any) => (
            <button key={o.id} onClick={onGoOrders} className="flex w-full items-center gap-3 px-3.5 py-3 text-left">
              <OrderRowInner o={o} timeText={timeHM(o.createdAt)} />
            </button>
          ))}
        </div>
      </div>

      <SecTitle className="mt-6">Quản lý</SecTitle>
      <div className={`${cardCls} !p-0 overflow-hidden`}>
        <div className="divide-y divide-[#E7ECF3]">
          {MENU_ITEMS.map((m) => (
            <button key={m.key} onClick={() => onOpenPage(m.key)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left">
              <Tile d={m.icon} tone={m.tone} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold" style={{ color: INK }}>{m.label}</span>
                <span className="mt-px block truncate text-[11.5px]" style={{ color: MUTED }}>{m.desc}</span>
              </span>
              <span className="shrink-0" style={{ color: "#C3CEDD" }}><Ic d={IC.chevR} size={18} /></span>
            </button>
          ))}
        </div>
      </div>

      <button onClick={() => void load()} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-sm font-bold ring-1 ring-[#E7ECF3]" style={{ color: BRAND }}>
        <Ic d={IC.refresh} size={15} />Tải lại
      </button>
    </div>
  );
}

/* ---------------- Sản phẩm ---------------- */

type Category = { id: number; name: string; slug: string; sort: number; active: boolean; productCount: number };

function ProductsView({ api, isSuper }: { api: Api; isSuper: boolean }) {
  const [scope, setScope] = useState<"premium" | "decor">("premium");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showCatMgr, setShowCatMgr] = useState(false);
  const [showNew, setShowNew] = useState(false);
  // Khu Trang trí (làm lại 2026-11-30): dữ liệu GỘP theo bộ sưu
  // tập từ /decor-catalog (bộ sưu tập mới nhất trước, có ảnh bìa
  // + ảnh sản phẩm) thay cho danh sách phẳng + bộ lọc cũ.
  const [decorData, setDecorData] = useState<any>(null);
  const [decorJump, setDecorJump] = useState<number | null>(null);
  const [decorExpanded, setDecorExpanded] = useState<Record<number, boolean>>({});

  const notify = useNotify();

  const loadCats = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/categories");
      setCategories(d.categories);
    } catch { /* danh mục trống vẫn dùng được */ }
  }, [api]);

  const load = useCallback(async () => {
    if (scope !== "premium") return;
    try {
      const d = await api(`/api/activity/admin/products?scope=premium&page=${page}&pageSize=20${q ? `&q=${encodeURIComponent(q)}` : ""}${categoryId ? `&categoryId=${categoryId}` : ""}`);
      setData(d);
    } catch (e: any) {
      notify(String(e.message || e), true);
    }
  }, [api, scope, page, q, categoryId]);

  const loadDecor = useCallback(async () => {
    try {
      const d = await api(`/api/activity/admin/decor-catalog${q ? `?q=${encodeURIComponent(q)}` : ""}`);
      setDecorData(d);
    } catch (e: any) {
      notify(String(e.message || e), true);
    }
  }, [api, q]);

  useEffect(() => { void loadCats(); }, [loadCats]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (scope === "decor") void loadDecor(); }, [scope, loadDecor]);

  const reloadCurrent = useCallback(() => {
    if (scope === "decor") void loadDecor(); else void load();
  }, [scope, load, loadDecor]);

  const toggleProduct = async (id: number, active: boolean) => {
    try {
      await api(`/api/activity/admin/product/${id}/toggle`, { method: "POST", body: JSON.stringify({ active: !active }) });
      notify(active ? "Đã tắt bán sản phẩm." : "Đã mở bán sản phẩm.");
      reloadCurrent();
    } catch (e: any) { notify(String(e.message || e), true); }
  };

  if (selectedId !== null) {
    return (
      <ProductDetailView
        api={api}
        productId={selectedId}
        scope={scope}
        categories={categories}
        onBack={() => { setSelectedId(null); reloadCurrent(); }}
        notify={notify}
      />
    );
  }

  return (
    <div>
      <div className="flex gap-1 rounded-full bg-white p-1 shadow-[0_1px_2px_rgba(16,24,40,0.05)] ring-1 ring-[#E7ECF3]">
        {(["premium", "decor"] as const).map((s) => (
          <button
            key={s}
            onClick={() => { setScope(s); setPage(1); setCategoryId(null); setDecorJump(null); }}
            className={`flex-1 rounded-full px-3 py-2 text-sm font-bold ${scope === s ? "text-white" : ""}`}
            style={scope === s ? { background: BRAND } : { color: SLATE_TXT }}
          >
            {s === "premium" ? "Premium" : "Trang trí Discord"}
          </button>
        ))}
      </div>

      <div className="mt-3 flex gap-2">
        <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Tìm theo tên sản phẩm…" className={inputCls} />
      </div>

      {scope === "premium" && (
        <div className="mt-3 space-y-2">
          <div className="flex gap-2">
            <button onClick={() => setShowNew((v) => !v)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold text-white" style={{ background: BRAND }}>
              <Ic d={IC.plus} size={15} />Thêm sản phẩm
            </button>
            <button onClick={() => setShowCatMgr((v) => !v)} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-bold text-slate-700 ring-1 ring-[#E7ECF3]">
              Danh mục ({categories.length})
            </button>
          </div>
          <select
            value={categoryId ?? ""}
            onChange={(e) => { setCategoryId(e.target.value ? Number(e.target.value) : null); setPage(1); }}
            className={inputCls}
            aria-label="Lọc theo danh mục shop"
          >
            <option value="">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      )}
      {scope === "decor" && (
        <div className="mt-3 space-y-2">
          <select
            value={decorJump ?? ""}
            onChange={(e) => setDecorJump(e.target.value ? Number(e.target.value) : null)}
            className={inputCls}
            aria-label="Tới bộ sưu tập"
          >
            <option value="">Tất cả bộ sưu tập ({decorData?.collections?.length ?? 0})</option>
            {(decorData?.collections || []).map((c: any) => (
              <option key={c.id} value={c.id}>{c.name} ({c.activeProductCount} đang bán)</option>
            ))}
          </select>
        </div>
      )}

      {showCatMgr && scope === "premium" && <CategoryManager api={api} categories={categories} reload={loadCats} notify={notify} />}
      {showNew && scope === "premium" && (
        <ProductForm api={api} categories={categories} onDone={() => { setShowNew(false); notify("Đã tạo sản phẩm."); void load(); }} notify={notify} />
      )}

      {scope === "premium" && !data && <p className="mt-3 text-sm text-slate-500">Đang tải sản phẩm…</p>}
      {scope === "premium" && data && data.rows.length === 0 && <p className="mt-3 text-sm text-slate-500">Không có sản phẩm nào khớp.</p>}
      {scope === "premium" && data && data.rows.length > 0 && (
        <div className={`${cardCls} mt-3 !p-0 overflow-hidden`}>
          <div className="divide-y divide-[#E7ECF3]">
            {data.rows.map((p: any) => (
              <div key={p.id} className="flex items-center gap-3 px-3.5 py-3">
                <Tile d={IC.box} tone="green" />
                <button onClick={() => setSelectedId(p.id)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm font-semibold" style={{ color: INK }}>{p.name}</span>
                  <span className="mt-px block truncate text-[11.5px]" style={{ color: MUTED }}>
                    {p.categoryName} · {p.variantCount} gói{p.minPrice !== null ? ` · từ ${vnd(p.minPrice)}` : ""}
                  </span>
                </button>
                <TogglePill active={p.active} onClick={() => void toggleProduct(p.id, p.active)} />
              </div>
            ))}
          </div>
        </div>
      )}

      {scope === "premium" && data && data.pages > 1 && (
        <div className="mt-3 flex items-center justify-between text-sm font-bold text-slate-600">
          <button disabled={page <= 1} onClick={() => setPage((v) => v - 1)} className="rounded-lg bg-white px-3 py-2 ring-1 ring-[#E7ECF3] disabled:opacity-40">Trước</button>
          <span>Trang {data.page}/{data.pages} · {data.total} sản phẩm</span>
          <button disabled={page >= data.pages} onClick={() => setPage((v) => v + 1)} className="rounded-lg bg-white px-3 py-2 ring-1 ring-[#E7ECF3] disabled:opacity-40">Sau</button>
        </div>
      )}

      {scope === "decor" && !decorData && <p className="mt-3 text-sm text-slate-500">Đang tải bộ sưu tập…</p>}
      {scope === "decor" && decorData && decorData.collections.length === 0 && (
        <p className="mt-3 text-sm text-slate-500">Chưa có bộ sưu tập nào — đồng bộ để kéo catalog Trang trí về.</p>
      )}
      {scope === "decor" && decorData && (decorData.collections as any[])
        .filter((c: any) => decorJump === null || c.id === decorJump)
        .map((c: any) => (
          <DecorCollectionSection
            key={c.id}
            collection={c}
            expanded={!!decorExpanded[c.id]}
            onToggleExpand={() => setDecorExpanded((m) => ({ ...m, [c.id]: !m[c.id] }))}
            onOpenProduct={(id) => setSelectedId(id)}
            onToggleProduct={(id, active) => void toggleProduct(id, active)}
          />
        ))}
    </div>
  );
}

/** Ảnh bìa BỘ SƯU TẬP: có bannerUrl thì hiện ảnh (lỗi tải -> lùi
 *  về nền gradient + tên), chưa có ảnh thì khung giữ chỗ gọn cùng
 *  kích thước — không vỡ layout (luật ảnh của Tín cho khu này). */
function CollectionBanner({ name, bannerUrl }: { name: string; bannerUrl: string | null }) {
  const [bad, setBad] = useState(false);
  if (bannerUrl && !bad) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={bannerUrl} alt={name} loading="lazy" onError={() => setBad(true)} className="h-24 w-full object-cover" />
    );
  }
  return (
    <div className="flex h-24 w-full items-end bg-gradient-to-br from-violet-500 via-purple-500 to-fuchsia-500 p-3">
      <span className="text-sm font-extrabold text-white drop-shadow">{name}</span>
    </div>
  );
}

/** Ảnh SẢN PHẨM trong khu Trang trí: có imageUrl thì hiện ảnh
 *  vuông bo góc; thiếu/lỗi -> ô giữ chỗ icon hộp cùng kích thước. */
function ProductThumb({ name, imageUrl }: { name: string; imageUrl: string | null }) {
  const [bad, setBad] = useState(false);
  if (imageUrl && !bad) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={imageUrl} alt={name} loading="lazy" onError={() => setBad(true)} className="h-11 w-11 shrink-0 rounded-xl bg-[#E7ECF3] object-cover" />
    );
  }
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-400">
      <Ic d={IC.box} size={20} />
    </span>
  );
}

const DECOR_PAGE_SIZE = 60;

/** Một BỘ SƯU TẬP trong khu Trang trí: banner + tên + số lượng,
 *  dưới là sản phẩm của bộ (ảnh + tên + giá từ + số gói + công
 *  tắc bán). Hiện tối đa DECOR_PAGE_SIZE sản phẩm, bấm "Hiện
 *  thêm" mới bung hết — catalog nghìn sản phẩm không treo máy. */
function DecorCollectionSection({ collection: c, expanded, onToggleExpand, onOpenProduct, onToggleProduct }: {
  collection: any; expanded: boolean;
  onToggleExpand: () => void;
  onOpenProduct: (id: number) => void;
  onToggleProduct: (id: number, active: boolean) => void;
}) {
  const products: any[] = c.products || [];
  const shown = expanded ? products : products.slice(0, DECOR_PAGE_SIZE);
  return (
    <div className={`${cardCls} mt-3 !p-0 overflow-hidden`}>
      <div className="relative">
        <CollectionBanner name={c.name} bannerUrl={c.bannerUrl} />
        {c.bannerUrl && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent p-3 pt-8">
            <span className="text-sm font-extrabold text-white drop-shadow">{c.name}</span>
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 px-3.5 py-2 text-[11.5px]" style={{ color: MUTED }}>
        <span>{c.productCount} sản phẩm · {c.activeProductCount} đang bán</span>
      </div>
      <div className="divide-y divide-[#E7ECF3] border-t border-[#E7ECF3]">
        {shown.map((p: any) => (
          <div key={p.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <ProductThumb name={p.name} imageUrl={p.imageUrl} />
            <button onClick={() => onOpenProduct(p.id)} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-semibold" style={{ color: INK }}>{p.name}</span>
              <span className="mt-px block truncate text-[11.5px]" style={{ color: MUTED }}>
                {p.variantCount} gói{p.minPrice !== null ? ` · từ ${vnd(p.minPrice)}` : ""}
              </span>
            </button>
            <TogglePill active={p.active} onClick={() => onToggleProduct(p.id, p.active)} />
          </div>
        ))}
        {!products.length && <p className="px-3.5 py-3 text-sm text-slate-500">Bộ sưu tập chưa có sản phẩm nào khớp.</p>}
      </div>
      {products.length > DECOR_PAGE_SIZE && (
        <button onClick={onToggleExpand} className="w-full border-t border-[#E7ECF3] py-2.5 text-sm font-bold" style={{ color: BRAND }}>
          {expanded ? "Thu gọn" : `Hiện thêm ${products.length - DECOR_PAGE_SIZE} sản phẩm`}
        </button>
      )}
    </div>
  );
}

function CategoryManager({ api, categories, reload, notify }: {
  api: Api; categories: Category[]; reload: () => void; notify: (m: string, err?: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [sort, setSort] = useState("0");
  const [busy, setBusy] = useState(false);
  // Sửa tên tại chỗ: id danh mục đang sửa + tên đang gõ.
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  // Xoá: id danh mục đang chờ xác nhận (hiện khối cảnh báo tại chỗ).
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      await api("/api/activity/admin/categories", { method: "POST", body: JSON.stringify({ name, slug, sort: parseInt(sort) || 0, active: true }) });
      setName(""); setSlug("");
      notify("Đã lưu danh mục.");
      reload();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const toggle = async (c: Category) => {
    try {
      await api("/api/activity/admin/category/toggle", { method: "POST", body: JSON.stringify({ id: c.id, active: !c.active }) });
      reload();
    } catch (e: any) { notify(String(e.message || e), true); }
  };
  const rename = async (c: Category) => {
    setBusy(true);
    try {
      await api("/api/activity/admin/category/rename", { method: "POST", body: JSON.stringify({ id: c.id, name: editName }) });
      setEditId(null);
      notify("Đã đổi tên danh mục.");
      reload();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const remove = async (c: Category) => {
    setBusy(true);
    try {
      const r = await api("/api/activity/admin/category/delete", { method: "POST", body: JSON.stringify({ id: c.id }) });
      setConfirmId(null);
      notify(r?.detached ? `Đã xoá danh mục — ${r.detached} sản phẩm thành chưa phân loại (không xoá sản phẩm).` : "Đã xoá danh mục.");
      reload();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const smallBtn = "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1";
  return (
    <div className={`${cardCls} mt-3`}>
      <p className="text-sm font-extrabold text-slate-800">Danh mục</p>
      <p className="mt-0.5 text-xs leading-5 text-slate-400">Danh mục shop của khu Premium, do admin quản. Bộ sưu tập không nằm ở đây — xem ở tab Trang trí Discord.</p>
      <div className="mt-2 space-y-1.5">
        {categories.map((c) => (
          <div key={c.id} className="text-sm">
            {editId === c.id ? (
              <div className="flex items-center gap-2">
                <input value={editName} onChange={(e) => setEditName(e.target.value)} className={`${inputCls} min-w-0 flex-1`} maxLength={100} autoFocus />
                <button disabled={busy} onClick={() => void rename(c)} className={`${smallBtn} bg-blue-600 text-white ring-blue-600 disabled:opacity-50`}>Lưu</button>
                <button disabled={busy} onClick={() => setEditId(null)} className={`${smallBtn} bg-slate-100 text-slate-500 ring-[#E7ECF3]`}>Huỷ</button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-semibold text-slate-700">{c.name} <span className="font-normal text-slate-400">({c.productCount} SP)</span></span>
                <button onClick={() => { setConfirmId(null); setEditName(c.name); setEditId(c.id); }} className={`${smallBtn} bg-white text-slate-600 ring-slate-300`}>Sửa</button>
                <button onClick={() => { setEditId(null); setConfirmId(c.id); }} className={`${smallBtn} bg-red-50 text-red-600 ring-red-200`}>Xoá</button>
                <button onClick={() => void toggle(c)} className={`${smallBtn} ${c.active ? "bg-emerald-50 text-emerald-600 ring-emerald-200" : "bg-slate-100 text-slate-500 ring-[#E7ECF3]"}`}>
                  {c.active ? "Đang bật" : "Đã tắt"}
                </button>
              </div>
            )}
            {confirmId === c.id && (
              <div className="mt-1.5 rounded-xl bg-red-50 p-3 ring-1 ring-red-200">
                <p className="text-xs leading-5 text-red-700">
                  Xoá danh mục <b>“{c.name}”</b>? {c.productCount > 0
                    ? <>Danh mục đang có <b>{c.productCount} sản phẩm</b> — xoá danh mục sẽ bỏ gắn danh mục của {c.productCount === 1 ? "sản phẩm này" : "các sản phẩm này"} (thành chưa phân loại), <b>KHÔNG xoá sản phẩm</b>.</>
                    : "Danh mục chưa có sản phẩm nào."}
                </p>
                <div className="mt-2 flex gap-2">
                  <button disabled={busy} onClick={() => void remove(c)} className="rounded-full bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">Xoá hẳn</button>
                  <button disabled={busy} onClick={() => setConfirmId(null)} className="rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-300">Huỷ</button>
                </div>
              </div>
            )}
          </div>
        ))}
        {!categories.length && <p className="text-sm text-slate-500">Chưa có danh mục.</p>}
      </div>
      <div className="mt-3 space-y-2 border-t border-[#E7ECF3] pt-3">
        <div><label className={labelCls}>Tên danh mục mới</label><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></div>
        <div><label className={labelCls}>Slug</label><input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="vd: giai-tri" className={inputCls} /></div>
        <div><label className={labelCls}>Thứ tự</label><input value={sort} onChange={(e) => setSort(e.target.value)} inputMode="numeric" className={inputCls} /></div>
        <button disabled={busy} onClick={() => void save()} className={btnCls} style={{ background: BRAND }}>Lưu danh mục</button>
      </div>
    </div>
  );
}

function ProductForm({ api, categories, initial, onDone, notify }: {
  api: Api; categories: Category[]; initial?: any; onDone: () => void; notify: (m: string, err?: boolean) => void;
}) {
  const [f, setF] = useState({
    name: initial?.name ?? "", slug: initial?.slug ?? "",
    categoryId: initial?.categoryId ?? (categories[0]?.id ?? ""),
    tagline: initial?.tagline ?? "", description: initial?.description ?? "",
    // Ảnh sản phẩm — CHỈ 1 ẢNH (Tín lệnh 2026-11-28 17:53): giữ
    // ảnh đầu tiên đang có (ảnh bìa) làm ảnh hiện tại; sản phẩm cũ
    // có ảnh dạng link ngoài vẫn hiện bình thường ở đây.
    imageUrl: (() => {
      const raw = initial?.images;
      if (Array.isArray(raw)) return raw[0] ?? "";
      if (typeof raw === "string" && raw.trim()) {
        try { const arr = JSON.parse(raw); if (Array.isArray(arr) && arr.length) return String(arr[0]); } catch { /* không phải JSON — coi như 1 URL */ return raw; }
      }
      return initial?.imageUrl ?? "";
    })(),
    sort: String(initial?.sort ?? 0), active: initial?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: string, v: any) => setF((s) => ({ ...s, [k]: v }));
  const pickImage = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api("/api/activity/admin/product/image", { method: "POST", body: fd });
      set("imageUrl", r.url);
      notify("Đã tải ảnh lên — nhớ bấm Lưu sản phẩm.");
    } catch (e: any) { notify(String(e.message || e), true); }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };
  const save = async () => {
    setBusy(true);
    try {
      await api("/api/activity/admin/products", {
        method: "POST",
        body: JSON.stringify({
          ...(initial ? { id: initial.id } : {}),
          name: f.name, slug: f.slug, categoryId: Number(f.categoryId),
          // Premium luôn GIAO TAY (luật 2026-11-28) — form không còn
          // lựa chọn hình thức giao; server cũng ép MANUAL.
          fulfillment: "MANUAL", tagline: f.tagline || null,
          description: f.description || null,
          imageUrl: f.imageUrl || null,
          sort: parseInt(f.sort) || 0, active: f.active,
        }),
      });
      onDone();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  return (
    <div className={`${cardCls} mt-3 space-y-2`}>
      <p className="text-sm font-extrabold text-slate-800">{initial ? "Sửa sản phẩm" : "Sản phẩm Premium mới"}</p>
      <div><label className={labelCls}>Tên</label><input value={f.name} onChange={(e) => set("name", e.target.value)} className={inputCls} /></div>
      <div><label className={labelCls}>Slug</label><input value={f.slug} onChange={(e) => set("slug", e.target.value)} className={inputCls} /></div>
      <div>
        <label className={labelCls}>Danh mục</label>
        <select value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)} className={inputCls}>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div>
        <label className={labelCls}>Hình thức giao</label>
        <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-600 ring-1 ring-[#E7ECF3]">
          Giao tay — đơn Premium chờ admin giao. Giao tự động chỉ có ở khu Trang trí Discord.
        </p>
      </div>
      <div><label className={labelCls}>Dòng giới thiệu</label><input value={f.tagline} onChange={(e) => set("tagline", e.target.value)} className={inputCls} /></div>
      <div><label className={labelCls}>Mô tả</label><textarea value={f.description} onChange={(e) => set("description", e.target.value)} rows={3} className={inputCls} /></div>
      <div>
        <label className={labelCls}>Ảnh sản phẩm (chỉ 1 ảnh — tải lên từ máy)</label>
        {f.imageUrl ? (
          <div>
            <img src={f.imageUrl} alt="Ảnh sản phẩm" className="max-h-44 w-full rounded-xl object-cover ring-1 ring-[#E7ECF3]" />
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={busy || uploading} onClick={() => fileRef.current?.click()} className="rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-300 disabled:opacity-50">{uploading ? "Đang tải…" : "Đổi ảnh"}</button>
              <button type="button" disabled={busy || uploading} onClick={() => set("imageUrl", "")} className="rounded-full bg-red-50 px-3 py-1.5 text-[11px] font-bold text-red-600 ring-1 ring-red-200 disabled:opacity-50">Xoá ảnh</button>
            </div>
          </div>
        ) : (
          <button type="button" disabled={busy || uploading} onClick={() => fileRef.current?.click()} className="flex w-full items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-5 text-sm font-bold text-slate-500 disabled:opacity-50">
            {uploading ? "Đang tải ảnh…" : "Tải ảnh lên"}
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pickImage(e.target.files?.[0] ?? null)} />
        <p className="mt-1 text-[11px] leading-4 text-slate-400">PNG, JPG hoặc WebP — tối đa 1MB.</p>
      </div>
      <div><label className={labelCls}>Thứ tự</label><input value={f.sort} onChange={(e) => set("sort", e.target.value)} inputMode="numeric" className={inputCls} /></div>
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
        <input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} className="h-4 w-4" /> Đang bán
      </label>
      <button disabled={busy} onClick={() => void save()} className={btnCls} style={{ background: BRAND }}>Lưu sản phẩm</button>
    </div>
  );
}

function ProductDetailView({ api, productId, scope, categories, onBack, notify }: {
  api: Api; productId: number; scope: "premium" | "decor"; categories: Category[];
  onBack: () => void; notify: (m: string, err?: boolean) => void;
}) {
  const [p, setP] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const [delStep, setDelStep] = useState(0);
  const [delBusy, setDelBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const d = await api(`/api/activity/admin/product/${productId}`);
      setP(d.product);
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api, productId, notify]);
  useEffect(() => { void load(); }, [load]);

  if (!p) return <div><button onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm font-bold" style={{ color: BRAND }}><Ic d={IC.chevL} size={15} />Quay lại danh sách</button><p className="text-sm text-slate-500">Đang tải…</p></div>;
  return (
    <div>
      <button onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm font-bold" style={{ color: BRAND }}>
        <Ic d={IC.chevL} size={15} />Quay lại danh sách
      </button>
      <div className={cardCls}>
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 text-base font-extrabold" style={{ color: INK }}>{p.name}</p>
          <Pill tone={p.active ? "green" : "slate"}>{p.active ? "Đang bán" : "Đã tắt"}</Pill>
        </div>
        <p className="mt-0.5 text-xs text-slate-400">
          {scope === "decor" ? `Bộ sưu tập: ${p.collectionName ?? "—"}` : `Danh mục: ${p.categoryName}`} · {p.fulfillment}{scope === "premium" && !p.providerName ? " · Sản phẩm tay" : ""}
        </p>
        {p.description && <p className="mt-2 whitespace-pre-wrap text-[13px] leading-5 text-slate-600">{p.description}</p>}
      </div>

      {scope === "premium" && !editing && (
        <button onClick={() => setEditing(true)} className="mt-3 w-full rounded-xl bg-white py-2.5 text-sm font-bold text-slate-700 ring-1 ring-[#E7ECF3]">Sửa thông tin sản phẩm</button>
      )}
      {scope === "premium" && editing && (
        <ProductForm api={api} categories={categories} initial={p} onDone={() => { setEditing(false); notify("Đã lưu sản phẩm."); void load(); }} notify={notify} />
      )}
      {scope === "decor" && <DecorOverrideForm api={api} product={p} onDone={() => { notify("Đã lưu tên/mô tả."); void load(); }} notify={notify} />}

      <h3 className="mt-4 text-sm font-extrabold text-slate-800">Gói bán ({p.variants.length})</h3>
      <div className="mt-2 space-y-2">
        {p.variants.map((v: any) => (
          <VariantRow key={v.id} api={api} product={p} variant={v} scope={scope} reload={load} notify={notify} />
        ))}
        {!p.variants.length && <p className="text-sm text-slate-500">Chưa có gói nào.</p>}
      </div>
      {scope === "premium" && <VariantForm api={api} productId={p.id} onDone={() => { notify("Đã lưu gói."); void load(); }} notify={notify} />}

      <div className={`${cardCls} mt-4`}>
        <p className="text-sm font-extrabold text-slate-800">Thao tác khác</p>
        {scope === "premium" && (
          <button
            disabled={delBusy}
            onClick={async () => {
              setDelBusy(true);
              try {
                const d = await api("/api/activity/admin/product/duplicate", { method: "POST", body: JSON.stringify({ id: p.id }) });
                notify(`Đã nhân bản thành "${p.name} (bản sao)" (slug ${d.slug}) — bản sao đang tắt bán, xem ở danh sách.`);
              } catch (e: any) { notify(String(e.message || e), true); }
              setDelBusy(false);
            }}
            className="mt-2 w-full rounded-xl bg-white py-2.5 text-sm font-bold text-slate-700 ring-1 ring-[#E7ECF3] disabled:opacity-50"
          >
            Nhân bản sản phẩm (kèm mọi gói)
          </button>
        )}
        {delStep === 0 && (
          <button disabled={delBusy} onClick={() => setDelStep(1)} className="mt-2 w-full rounded-xl bg-rose-50 py-2.5 text-sm font-bold text-rose-600 ring-1 ring-rose-200 disabled:opacity-50">
            Xoá sản phẩm
          </button>
        )}
        {delStep === 1 && (
          <div className="mt-2 rounded-xl bg-rose-50 p-3 ring-1 ring-rose-200">
            <p className="text-[13px] leading-5 text-rose-700">
              Xoá sản phẩm <b>“{p.name}”</b> cùng <b>{p.variants.length} gói</b>?
              {scope === "decor"
                ? <> Đây là sản phẩm được đồng bộ tự động: xoá = <b>tắt bán + tắt đồng bộ</b> — sản phẩm sẽ không tự quay lại ở các lần đồng bộ sau.</>
                : <> Sản phẩm đã có đơn hàng sẽ bị chặn xoá — khi đó hãy dùng Tắt bán để giữ lịch sử đơn.</>}
            </p>
            <div className="mt-2 flex gap-2">
              <button disabled={delBusy} onClick={() => setDelStep(0)} className="flex-1 rounded-lg bg-white py-2 text-xs font-bold text-slate-600 ring-1 ring-slate-200 disabled:opacity-50">Huỷ</button>
              <button disabled={delBusy} onClick={() => setDelStep(2)} className="flex-1 rounded-lg bg-rose-600 py-2 text-xs font-bold text-white disabled:opacity-50">Tiếp tục xoá</button>
            </div>
          </div>
        )}
        {delStep === 2 && (
          <div className="mt-2 rounded-xl bg-rose-50 p-3 ring-1 ring-rose-200">
            <p className="text-[13px] leading-5 text-rose-700"><b>Xác nhận lần cuối:</b> xoá hẳn <b>“{p.name}”</b>? Thao tác này không khôi phục được từ Mini App.</p>
            <div className="mt-2 flex gap-2">
              <button disabled={delBusy} onClick={() => setDelStep(0)} className="flex-1 rounded-lg bg-white py-2 text-xs font-bold text-slate-600 ring-1 ring-slate-200 disabled:opacity-50">Huỷ</button>
              <button
                disabled={delBusy}
                onClick={async () => {
                  setDelBusy(true);
                  try {
                    const d = await api("/api/activity/admin/product/delete", { method: "POST", body: JSON.stringify({ id: p.id }) });
                    notify(d.mode === "sync-detached"
                      ? `Đã xoá "${p.name}" — đã tắt bán + tắt đồng bộ, đồng bộ sẽ không tạo lại.`
                      : `Đã xoá hẳn sản phẩm "${p.name}" cùng ${d.variantCount} gói.`);
                    onBack();
                    return;
                  } catch (e: any) { notify(String(e.message || e), true); setDelStep(0); }
                  setDelBusy(false);
                }}
                className="flex-1 rounded-lg bg-rose-600 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Xoá hẳn
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DecorOverrideForm({ api, product, onDone, notify }: {
  api: Api; product: any; onDone: () => void; notify: (m: string, err?: boolean) => void;
}) {
  const [name, setName] = useState(product.name);
  const [description, setDescription] = useState(product.description ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/activity/admin/product/${product.id}/decor`, { method: "POST", body: JSON.stringify({ name, description }) });
      onDone();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  return (
    <div className={`${cardCls} mt-3 space-y-2`}>
      <p className="text-sm font-extrabold text-slate-800">Sửa tên / mô tả</p>
      <p className="text-xs leading-5 text-slate-400">Tên/mô tả đặt ở đây được giữ riêng cho shop — các lần đồng bộ không ghi đè. Giá gói của sản phẩm chưa sửa được ở khu này.</p>
      <div><label className={labelCls}>Tên</label><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></div>
      <div><label className={labelCls}>Mô tả</label><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={inputCls} /></div>
      <button disabled={busy} onClick={() => void save()} className={btnCls} style={{ background: BRAND }}>Lưu tên / mô tả</button>
    </div>
  );
}

function VariantRow({ api, product, variant, scope, reload, notify }: {
  api: Api; product: any; variant: any; scope: "premium" | "decor";
  reload: () => void; notify: (m: string, err?: boolean) => void;
}) {
  const [showStock, setShowStock] = useState(false);
  const [bulk, setBulk] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await api("/api/activity/admin/variant/delete", { method: "POST", body: JSON.stringify({ id: variant.id }) });
      notify(`Đã xoá hẳn gói "${variant.name}".`);
      reload();
    } catch (e: any) { notify(String(e.message || e), true); setConfirmDel(false); }
    setBusy(false);
  };
  const duplicate = async () => {
    setBusy(true);
    try {
      await api("/api/activity/admin/variant/duplicate", { method: "POST", body: JSON.stringify({ id: variant.id }) });
      notify(`Đã nhân bản gói "${variant.name}" — bản sao đang tắt bán.`);
      reload();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const toggle = async () => {
    try {
      await api(`/api/activity/admin/variant/${variant.id}/toggle`, { method: "POST", body: JSON.stringify({ active: !variant.active }) });
      notify(variant.active ? "Đã tắt gói." : "Đã mở bán gói.");
      reload();
    } catch (e: any) { notify(String(e.message || e), true); }
  };
  const importStock = async () => {
    setBusy(true);
    try {
      const d = await api("/api/activity/admin/stock", { method: "POST", body: JSON.stringify({ variantId: variant.id, bulk }) });
      notify(`Đã nhập ${d.created} dòng kho, bỏ qua ${d.skipped} dòng trùng.`);
      setBulk("");
      reload();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const stockText = product.fulfillment === "AUTO_STOCK"
    ? `Kho còn: ${variant.stockAvailable}`
    : variant.providerStock !== null && variant.providerStock !== undefined
      ? `Tồn kho: ${variant.providerStock}`
      : variant.stockQty !== null && variant.stockQty !== undefined
        ? `Giới hạn kho: ${variant.stockQty}`
        : "Không giới hạn kho";
  return (
    <div className={`${cardCls} !p-3`}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-slate-800">{variant.name}</p>
          <p className="text-xs text-slate-400"><span className="text-[13px] font-bold" style={{ ...NUM, color: INK }}>{vnd(variant.price)}</span> · {stockText}</p>
        </div>
        <TogglePill active={variant.active} onClick={() => void toggle()} />
      </div>
      {scope === "premium" && <VariantForm api={api} productId={product.id} initial={variant} onDone={() => { notify("Đã lưu gói."); reload(); }} notify={notify} compact />}
      {scope === "premium" && (
        <div className="mt-2 border-t border-[#E7ECF3] pt-2">
          {!confirmDel ? (
            <div className="flex gap-3">
              <button disabled={busy} onClick={() => void duplicate()} className="text-[13px] font-bold disabled:opacity-50" style={{ color: BRAND }}>Nhân bản gói</button>
              <button disabled={busy} onClick={() => setConfirmDel(true)} className="text-[13px] font-bold text-rose-600 disabled:opacity-50">Xoá gói</button>
            </div>
          ) : (
            <div className="rounded-xl bg-rose-50 p-3 ring-1 ring-rose-200">
              <p className="text-[13px] leading-5 text-rose-700">
                Xoá hẳn gói <b>“{variant.name}”</b> ({vnd(variant.price)})? Gói đã có đơn sẽ bị chặn — khi đó chỉ tắt được.
              </p>
              <div className="mt-2 flex gap-2">
                <button disabled={busy} onClick={() => setConfirmDel(false)} className="flex-1 rounded-lg bg-white py-2 text-xs font-bold text-slate-600 ring-1 ring-slate-200 disabled:opacity-50">Huỷ</button>
                <button disabled={busy} onClick={() => void remove()} className="flex-1 rounded-lg bg-rose-600 py-2 text-xs font-bold text-white disabled:opacity-50">Xác nhận xoá</button>
              </div>
            </div>
          )}
        </div>
      )}
      {product.fulfillment === "AUTO_STOCK" && (
        <div className="mt-2 border-t border-[#E7ECF3] pt-2">
          <button onClick={() => setShowStock((v) => !v)} className="text-[13px] font-bold" style={{ color: BRAND }}>
            {showStock ? "Đóng nhập kho" : "Nhập kho (dán nhiều dòng)"}
          </button>
          {showStock && (
            <div className="mt-2 space-y-2">
              <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={4} placeholder="Mỗi dòng 1 mục kho…" className={inputCls} />
              <button disabled={busy} onClick={() => void importStock()} className={btnCls} style={{ background: BRAND }}>Nhập kho</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function VariantForm({ api, productId, initial, onDone, notify, compact }: {
  api: Api; productId: number; initial?: any; onDone: () => void; notify: (m: string, err?: boolean) => void; compact?: boolean;
}) {
  const [open, setOpen] = useState(!compact);
  const [f, setF] = useState({
    name: initial?.name ?? "",
    price: initial ? new Intl.NumberFormat("vi-VN").format(initial.price || 0) : "",
    warrantyDays: String(initial?.warrantyDays ?? 0),
    stockQty: initial?.stockQty === null || initial?.stockQty === undefined ? "" : String(initial.stockQty),
    sort: String(initial?.sort ?? 0),
    active: initial?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      await api("/api/activity/admin/variant", {
        method: "POST",
        body: JSON.stringify({
          ...(initial ? { id: initial.id } : {}),
          productId, name: f.name, price: f.price,
          warrantyDays: parseInt(f.warrantyDays) || 0,
          stockQty: f.stockQty === "" ? null : parseInt(f.stockQty),
          sort: parseInt(f.sort) || 0,
          active: f.active,
        }),
      });
      if (!initial) setF({ name: "", price: "", warrantyDays: "0", stockQty: "", sort: "0", active: true });
      onDone();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  if (compact && !open) {
    return <button onClick={() => setOpen(true)} className="mt-2 text-[13px] font-bold" style={{ color: BRAND }}>Sửa gói</button>;
  }
  return (
    <div className={`${compact ? "mt-2 border-t border-[#E7ECF3] pt-2" : `${cardCls} mt-3`} space-y-2`}>
      <p className="text-sm font-extrabold text-slate-800">{initial ? "Sửa gói" : "Thêm gói mới"}</p>
      <div><label className={labelCls}>Tên gói</label><input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="vd: 1 tháng" className={inputCls} /></div>
      <div><label className={labelCls}>Giá bán (VNĐ)</label><input value={f.price} onChange={(e) => set("price", e.target.value)} inputMode="numeric" placeholder="15.080" className={inputCls} /></div>
      <div><label className={labelCls}>Bảo hành (ngày)</label><input value={f.warrantyDays} onChange={(e) => set("warrantyDays", e.target.value)} inputMode="numeric" className={inputCls} /></div>
      <div><label className={labelCls}>Giới hạn kho (trống = không giới hạn)</label><input value={f.stockQty} onChange={(e) => set("stockQty", e.target.value)} inputMode="numeric" className={inputCls} /></div>
      <div><label className={labelCls}>Thứ tự gói (số nhỏ hiện trước)</label><input value={f.sort} onChange={(e) => set("sort", e.target.value)} inputMode="numeric" className={inputCls} /></div>
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
        <input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} className="h-4 w-4" /> Đang bán
      </label>
      <button disabled={busy} onClick={() => void save()} className={btnCls} style={{ background: BRAND }}>Lưu gói</button>
    </div>
  );
}

/* ---------------- Đơn hàng ---------------- */

function OrdersView({ api }: { api: Api }) {
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [selected, setSelected] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const notify = useNotify();

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (status) params.set("status", status);
      if (source) params.set("source", source);
      if (q) params.set("q", q);
      const d = await api(`/api/activity/admin/orders?${params.toString()}`);
      setData(d);
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api, status, source, q, page]);
  useEffect(() => { void load(); }, [load]);

  const openOrder = async (code: string) => {
    try {
      const d = await api(`/api/activity/admin/order/${encodeURIComponent(code)}`);
      setSelected(d.order);
    } catch (e: any) { notify(String(e.message || e), true); }
  };

  if (selected) {
    return (
      <OrderDetailView
        api={api}
        order={selected}
        onBack={() => { setSelected(null); void load(); }}
        refresh={async () => { await openOrder(selected.code); void load(); }}
        notify={notify}
      />
    );
  }

  if (creating) {
    return (
      <CreateOrderForm
        api={api}
        notify={notify}
        onCancel={() => setCreating(false)}
        onDone={(code) => { setCreating(false); void openOrder(code); }}
      />
    );
  }

  return (
    <div>
      <button
        onClick={() => setCreating(true)}
        className={`${btnCls} mb-3 flex items-center justify-center gap-2`}
        style={{ background: BRAND }}
      >
        <Ic d={IC.plus} size={18} /> Tạo đơn mới
      </button>
      <div className="grid grid-cols-2 gap-2">
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={inputCls}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(ORDER_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }} className={inputCls}>
          <option value="">Mọi nguồn</option>
          <option value="DISCORD">Discord</option>
          <option value="WEB">Web</option>
        </select>
      </div>
      <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Tìm theo mã đơn (PUNI…)" className={`${inputCls} mt-2`} />
      {!data && <p className="mt-3 text-sm text-slate-500">Đang tải đơn…</p>}
      {data && data.rows.length === 0 && <p className="mt-3 text-sm text-slate-500">Không có đơn nào khớp.</p>}
      {data && data.rows.length > 0 && (
        <div className={`${cardCls} mt-3 !p-0 overflow-hidden`}>
          <div className="divide-y divide-[#E7ECF3]">
            {data.rows.map((o: any) => (
              <button key={o.id} onClick={() => void openOrder(o.code)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left">
                <OrderRowInner o={o} timeText={timeHM(o.createdAt)} sub2={`${o.customer} · ${o.source}`} />
              </button>
            ))}
          </div>
        </div>
      )}
      {data && data.pages > 1 && (
        <div className="mt-3 flex items-center justify-between text-sm font-bold text-slate-600">
          <button disabled={page <= 1} onClick={() => setPage((v) => v - 1)} className="rounded-lg bg-white px-3 py-2 ring-1 ring-[#E7ECF3] disabled:opacity-40">Trước</button>
          <span>Trang {data.page}/{data.pages} · {data.total} đơn</span>
          <button disabled={page >= data.pages} onClick={() => setPage((v) => v + 1)} className="rounded-lg bg-white px-3 py-2 ring-1 ring-[#E7ECF3] disabled:opacity-40">Sau</button>
        </div>
      )}
    </div>
  );
}

/** Avatar khách Discord: ảnh CDN của Discord; lỗi tải thì lùi về
 *  vòng tròn chữ cái đầu (không để ô trống vỡ giao diện). */
function CustomerAvatar({ name, url, size = 38 }: { name: string; url: string; size?: number }) {
  const [bad, setBad] = useState(false);
  if (bad || !url) {
    return (
      <span className="flex shrink-0 items-center justify-center rounded-full font-extrabold text-white" style={{ width: size, height: size, background: "#8494AC", fontSize: size * 0.42 }}>
        {(name || "?").slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={size} height={size} onError={() => setBad(true)} className="shrink-0 rounded-full bg-[#E7ECF3] object-cover" style={{ width: size, height: size }} />
  );
}

type PickedCustomer = { discordId: string; username: string; displayName: string; avatarUrl: string; inGuild?: boolean };

/** Chip tình trạng kho trên hàng gói của form tạo đơn (bố cục
 *  mới 2026-12-04): gói bị chặn bán tay (outOfStock) → "Tạm hết
 *  hàng"; gói AUTO_STOCK → số kho PremiumStock còn khả dụng
 *  (listActivitySellableProducts trả kèm); giao tay không theo
 *  dõi kho → không chip. */
function VariantStockChip({ product, v }: { product: any; v: any }) {
  if (v.outOfStock) return <span className="shrink-0 rounded-full bg-[#FDE3E3] px-2 py-[3px] text-[11px] font-bold text-[#B3261E]">Tạm hết hàng</span>;
  if (product?.fulfillment === "AUTO_STOCK") {
    return (v.stockAvailable ?? 0) > 0
      ? <span className="shrink-0 rounded-full bg-[#DCF5E7] px-2 py-[3px] text-[11px] font-bold text-[#12703C]">Còn {v.stockAvailable}</span>
      : <span className="shrink-0 rounded-full bg-[#FDE3E3] px-2 py-[3px] text-[11px] font-bold text-[#B3261E]">Hết hàng</span>;
  }
  return null;
}

/** Style hàng chọn (sản phẩm/gói/bộ sưu tập/gói Boost) trong
 *  form tạo đơn: đang chọn = nền xanh nhạt + viền tím; chưa
 *  chọn = nền xám rất nhạt + viền mảnh. */
const pickRowStyle = (selected: boolean): React.CSSProperties => selected
  ? { background: "#E4ECFC", boxShadow: `inset 0 0 0 1.5px ${BRAND}` }
  : { background: "#F8FAFC", boxShadow: "inset 0 0 0 1px #E7ECF3" };

/** FORM TẠO ĐƠN (Tín lệnh 2026-11-28 16:56): chọn khách bằng ô
 *  TÌM trong toàn bộ thành viên server (Discord REST phía server)
 *  hoặc NHẬP ID trực tiếp — cả hai cùng dẫn về một khách đã chọn
 *  hiện rõ ở khối "Khách đã chọn" trước khi tạo. Đơn tạo xong mở
 *  thẳng chi tiết đơn. Giá/tổng do server tính (lõi bot). */
export function CreateOrderForm({ api, notify, onCancel, onDone }: {
  api: Api;
  notify: (m: string, err?: boolean) => void;
  onCancel: () => void;
  onDone: (code: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickedCustomer[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [idInput, setIdInput] = useState("");
  const [resolving, setResolving] = useState(false);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [catalog, setCatalog] = useState<any[] | null>(null);
  const [prodQuery, setProdQuery] = useState("");
  const [productId, setProductId] = useState(0);
  const [variantId, setVariantId] = useState(0);
  const [qty, setQty] = useState("1");
  const [busy, setBusy] = useState(false);
  // LOẠI ĐƠN (Tín lệnh 2026-11-30 22:33): form chia loại —
  // "regular" = đơn thường như cũ; "decor" = đơn Trang trí
  // Discord: chọn BỘ SƯU TẬP -> SẢN PHẨM thuộc bộ -> SỐ LƯỢNG;
  // "boost" = đơn Boost BST (Tín lệnh 2026-12-03 19:31): chọn
  // TỔ HỢP gói (tháng × số boost) + link invite của khách.
  const [kind, setKind] = useState<"regular" | "decor" | "boost">("regular");
  const [decorSell, setDecorSell] = useState<any>(null);
  const [decorCollectionId, setDecorCollectionId] = useState(0);
  const [decorProductId, setDecorProductId] = useState(0);
  const [decorVariantId, setDecorVariantId] = useState(0);
  const [decorCollectionQ, setDecorCollectionQ] = useState("");
  const [decorProductQ, setDecorProductQ] = useState("");
  const [boostSell, setBoostSell] = useState<any>(null);
  const [boostMonths, setBoostMonths] = useState(1);
  const [boostCount, setBoostCount] = useState(0);
  const [boostInvite, setBoostInvite] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const d = await api("/api/activity/admin/order/sellable");
        setCatalog(d.rows || []);
      } catch (e: any) { notify(String(e.message || e), true); }
    })();
  }, [api, notify]);

  // Dữ liệu bán của khu Trang trí: tải lười khi chuyển sang loại
  // đơn decor (bộ sưu tập mới nhất trước + sản phẩm kèm gói).
  useEffect(() => {
    if (kind !== "decor" || decorSell) return;
    void (async () => {
      try {
        const d = await api("/api/activity/admin/decor-sellable");
        setDecorSell(d);
      } catch (e: any) { notify(String(e.message || e), true); }
    })();
  }, [api, kind, decorSell, notify]);

  // Dữ liệu bán Boost: tải lười khi chuyển sang loại đơn boost
  // (bảng 200 gói hiện hành kèm cờ tạm hết hàng theo tổ hợp).
  useEffect(() => {
    if (kind !== "boost" || boostSell) return;
    void (async () => {
      try {
        const d = await api("/api/activity/admin/order/boost-sellable");
        setBoostSell(d);
        const first = (d.packages || []).filter((p: any) => p.months === 1).sort((a: any, b: any) => a.boosts - b.boosts)[0];
        if (first) setBoostCount(first.boosts);
      } catch (e: any) { notify(String(e.message || e), true); }
    })();
  }, [api, kind, boostSell, notify]);

  const boostPackages: any[] = boostSell?.packages || [];
  const boostPkgsOfMonths = boostPackages.filter((p: any) => p.months === boostMonths).sort((a: any, b: any) => a.boosts - b.boosts);
  const boostPkg = boostPkgsOfMonths.find((p: any) => p.boosts === boostCount) || null;

  const switchKind = (k: "regular" | "decor" | "boost") => {
    setKind(k);
    setProductId(0); setVariantId(0); setProdQuery("");
    setDecorCollectionId(0); setDecorProductId(0); setDecorVariantId(0);
    setDecorCollectionQ(""); setDecorProductQ("");
  };

  const decorCollections: any[] = decorSell?.collections || [];
  const decorProducts: any[] = (decorSell?.products || []).filter((p: any) => p.collectionId === decorCollectionId);
  const decorProduct = decorProducts.find((p: any) => p.id === decorProductId) || null;
  const decorVariant = decorProduct?.variants.find((v: any) => v.id === decorVariantId) || null;
  const decorPreviewTotal = decorVariant ? decorVariant.price * Math.max(0, parseInt(qty) || 0) : 0;

  // Chọn sản phẩm decor: sản phẩm chỉ có ĐÚNG 1 gói đang bán thì
  // gói đó là gói của đơn (hiện rõ ở dòng "Gói" bên dưới, không
  // phải chọn lén); nhiều gói thì admin tự chọn như đơn thường.
  const pickDecorProduct = (id: number) => {
    setDecorProductId(id);
    const p = decorProducts.find((x: any) => x.id === id);
    const vs: any[] = p?.variants || [];
    setDecorVariantId(vs.length === 1 ? vs[0].id : 0);
  };

  // Tìm thành viên guild: debounce 400ms, tối thiểu 2 ký tự.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults(null); setSearching(false); return; }
    setSearching(true);
    const t = setTimeout(() => {
      void (async () => {
        try {
          const d = await api(`/api/activity/admin/members/search?q=${encodeURIComponent(q)}`);
          setResults(d.rows || []);
        } catch (e: any) {
          setResults([]);
          notify(String(e.message || e), true);
        } finally { setSearching(false); }
      })();
    }, 400);
    return () => clearTimeout(t);
  }, [api, query, notify]);

  const product = (catalog || []).find((p) => p.id === productId) || null;
  // Tìm sản phẩm theo tên trên danh sách đang bán ĐÃ TẢI (Tín lệnh
  // 2026-11-28 17:51: chỗ chọn sản phẩm phải có ô tìm): gõ là lọc
  // ngay, bỏ dấu tiếng Việt khi so (idiom NFD của codebase) để gõ
  // "capcut" vẫn ra "CapCut". Lọc phía client vì endpoint sellable
  // vốn trả TOÀN BỘ danh sách đang bán — không dựng cơ chế thứ hai.
  const foldName = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  const prodMatches = (catalog || []).filter((p) => {
    const q = foldName(prodQuery.trim());
    return !q || foldName(p.name).includes(q);
  });
  // Ô TÌM ở bước chọn bộ + chọn món decor (Tín góp ý 2026-12-04
  // 10:03: hơn 96 bộ, lưới chip liệt kê hết thì cuộn tìm bằng tay
  // không nổi): gõ là lọc ngay, khớp KHÔNG DẤU qua foldName như ô
  // tìm Premium ở trên. Lưới chip bộ chỉ render tối đa
  // DECOR_CHIP_CAP chip (chip đang chọn luôn được ghim vào nếu
  // nằm ngoài phần cắt) — muốn tới bộ ngoài phần cắt thì gõ tìm.
  const DECOR_CHIP_CAP = 24;
  const decorCollectionsFiltered = decorCollections.filter((c: any) => {
    const q = foldName(decorCollectionQ.trim());
    return !q || foldName(c.name).includes(q);
  });
  const decorCollectionsShown = (() => {
    const base = decorCollectionsFiltered.slice(0, DECOR_CHIP_CAP);
    const sel = decorCollectionsFiltered.find((c: any) => c.id === decorCollectionId);
    return sel && !base.some((c: any) => c.id === sel.id) ? [sel, ...base] : base;
  })();
  const decorProductsFiltered = decorProducts.filter((p: any) => {
    const q = foldName(decorProductQ.trim());
    return !q || foldName(p.name).includes(q);
  });
  const variant = product?.variants.find((v: any) => v.id === variantId) || null;
  const qtyNum = Math.max(0, parseInt(qty) || 0);
  const previewTotal = variant ? variant.price * qtyNum : 0;
  // Stepper − / + (Tín lệnh 2026-11-28 18:17): biên bám ĐÚNG
  // validate của lõi tạo đơn phía server (lib/activity-admin:
  // số lượng phải từ 1 tới 999) — nút ở biên thì khoá, gõ tay
  // vượt biên vẫn bị server chặn như cũ, không nới lỏng gì.
  const QTY_MIN = 1;
  const QTY_MAX = 999;
  const stepQty = (delta: number) => {
    setQty(String(Math.min(QTY_MAX, Math.max(QTY_MIN, qtyNum + delta))));
  };

  // Chọn sản phẩm: KHÔNG tự chọn gói đầu tiên nữa (Tín lệnh
  // 2026-11-30 20:36 — đồng nhất form staff): gói reset về 0,
  // admin phải tự chọn gói trong ô gói vừa mở khoá.
  const pickProduct = (id: number) => {
    setProductId(id);
    setVariantId(0);
  };

  const resolveById = async () => {
    const id = idInput.replace(/\D/g, "");
    if (!id) { notify("Chưa nhập Discord ID.", true); return; }
    setResolving(true);
    try {
      const d = await api("/api/activity/admin/members/resolve", {
        method: "POST",
        body: JSON.stringify({ discordId: id }),
      });
      setCustomer(d.customer);
      notify(`Đã chọn khách ${d.customer.displayName}.`);
    } catch (e: any) { notify(String(e.message || e), true); }
    finally { setResolving(false); }
  };

  const submit = async () => {
    if (!customer) { notify("Chưa chọn khách.", true); return; }
    if (kind === "boost") {
      if (!boostPkg) { notify("Chưa chọn gói Boost.", true); return; }
      if (boostPkg.outOfStock) { notify("Tổ hợp gói này đang tạm hết hàng — chọn tổ hợp khác.", true); return; }
      if (!boostInvite.trim()) { notify("Chưa nhập link invite server của khách.", true); return; }
      setBusy(true);
      try {
        const d = await api("/api/activity/admin/order/create", {
          method: "POST",
          body: JSON.stringify({
            discordId: customer.discordId,
            discordName: customer.displayName,
            orderKind: "boost",
            packageId: boostPkg.id,
            invite: boostInvite.trim(),
          }),
        });
        // Đơn BST không nằm trong danh sách đơn Premium của
        // trang này (mở chi tiết theo mã sẽ không thấy) — báo
        // mã đơn rõ ràng rồi quay lại danh sách thay vì mở
        // trang chi tiết đơn thường.
        notify(`Đã tạo đơn Boost ${d.code} — khách thanh toán ở trang thanh toán như đơn boost mua trên web.`);
        onCancel();
      } catch (e: any) { notify(String(e.message || e), true); }
      finally { setBusy(false); }
      return;
    }
    if (kind === "decor") {
      if (!decorCollectionId) { notify("Chưa chọn bộ sưu tập.", true); return; }
      if (!decorProduct || !decorVariant) { notify("Chưa chọn sản phẩm.", true); return; }
    } else if (!product || !variant) { notify("Chưa chọn gói.", true); return; }
    setBusy(true);
    try {
      const d = await api("/api/activity/admin/order/create", {
        method: "POST",
        body: JSON.stringify(kind === "decor"
          ? {
              discordId: customer.discordId,
              discordName: customer.displayName,
              orderKind: "decor",
              collectionId: decorCollectionId,
              productId: decorProduct.id,
              variantId: decorVariant.id,
              qty: qtyNum,
            }
          : {
              discordId: customer.discordId,
              discordName: customer.displayName,
              productId: product.id,
              variantId: variant.id,
              qty: qtyNum,
            }),
      });
      notify(`Đã tạo đơn ${d.code} — bot sẽ gửi hướng dẫn thanh toán vào ticket Mua hàng của khách (không có ticket thì qua DM).`);
      onDone(d.code);
    } catch (e: any) { notify(String(e.message || e), true); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <button onClick={onCancel} className="rounded-lg bg-white p-2 ring-1 ring-[#E7ECF3]" aria-label="Quay lại danh sách đơn">
          <Ic d={IC.chevL} size={16} />
        </button>
        <h3 className="text-[17px] font-bold tracking-[-0.2px]" style={{ color: INK }}>Tạo đơn mới</h3>
      </div>

      {/* Chọn LOẠI ĐƠN (bố cục mới — Tín lệnh 2026-12-04): 3
          loại đơn tách bạch Premium / Trang trí / Boost, mỗi tab
          chỉ hiện đúng sản phẩm của loại đó — tầng API đã lọc
          riêng (sellable theo scope premium, decor-sellable chỉ
          sản phẩm có nguồn thuộc bộ sưu tập, boost-sellable chỉ
          bảng gói Boost). */}
      <div className="mb-3 flex gap-1 rounded-full bg-white p-1 shadow-[0_1px_2px_rgba(16,24,40,0.05)] ring-1 ring-[#E7ECF3]">
        {([
          { k: "regular" as const, label: "Premium", icon: IC.medal },
          { k: "decor" as const, label: "Trang trí", icon: IC.gift },
          { k: "boost" as const, label: "Boost", icon: IC.zap },
        ]).map((t) => (
          <button
            key={t.k}
            onClick={() => switchKind(t.k)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-sm font-bold ${kind === t.k ? "text-white" : ""}`}
            style={kind === t.k ? { background: BRAND } : { color: SLATE_TXT }}
          >
            <Ic d={t.icon} size={15} />
            {t.label}
          </button>
        ))}
      </div>

      <div className={cardCls}>
        <p className={labelCls}>1 · Chọn khách trong server</p>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Gõ tên thành viên của server…"
          className={inputCls}
        />
        {searching && <p className="mt-2 text-xs text-slate-400">Đang tìm…</p>}
        {results && !searching && results.length === 0 && query.trim().length >= 2 && (
          <p className="mt-2 text-xs text-slate-400">Không thấy thành viên nào khớp — thử nhập ID trực tiếp bên dưới.</p>
        )}
        {results && results.length > 0 && (
          <div className="mt-2 divide-y divide-[#E7ECF3] overflow-hidden rounded-xl ring-1 ring-[#E7ECF3]">
            {results.map((m) => (
              <button key={m.discordId} onClick={() => { setCustomer(m); setResults(null); setQuery(""); }} className="flex w-full items-center gap-2.5 bg-white px-3 py-2.5 text-left">
                <CustomerAvatar name={m.displayName} url={m.avatarUrl} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold" style={{ color: INK }}>{m.displayName}</span>
                  <span className="block truncate text-[11.5px]" style={{ color: MUTED }}>@{m.username || "—"} · ID {m.discordId}</span>
                </span>
                <span style={{ color: "#C3CEDD" }}><Ic d={IC.chevR} size={16} /></span>
              </button>
            ))}
          </div>
        )}

        <p className={`${labelCls} mt-4`}>Hoặc nhập ID khách</p>
        <div className="flex gap-2">
          <input
            value={idInput}
            onChange={(e) => setIdInput(e.target.value)}
            placeholder="Dán Discord ID (dãy số)"
            inputMode="numeric"
            className={inputCls}
          />
          <button onClick={() => void resolveById()} disabled={resolving} className="shrink-0 rounded-xl px-4 text-sm font-extrabold text-white disabled:opacity-50" style={{ background: BRAND }}>
            {resolving ? "Đang tra…" : "Chọn"}
          </button>
        </div>

        {customer && (
          <div className="mt-4 flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: "#E4ECFC" }}>
            <CustomerAvatar name={customer.displayName} url={customer.avatarUrl} size={40} />
            <span className="min-w-0 flex-1">
              <span className="block text-[10.5px] font-bold uppercase tracking-wide" style={{ color: BRAND }}>Khách đã chọn</span>
              <span className="block truncate text-sm font-bold" style={{ color: INK }}>{customer.displayName}</span>
              <span className="block truncate text-[11.5px]" style={{ color: SLATE_TXT }}>
                @{customer.username || "—"} · ID {customer.discordId}{customer.inGuild === false ? " · chưa thấy trong server" : ""}
              </span>
            </span>
            <button onClick={() => setCustomer(null)} className="shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 ring-1 ring-[#E7ECF3]">Đổi khách</button>
          </div>
        )}
      </div>

      {kind === "regular" && (
      <div className={`${cardCls} mt-3`}>
        <p className={labelCls}>2 · Sản phẩm Premium + gói</p>
        {!catalog && <p className="text-sm text-slate-500">Đang tải sản phẩm đang bán…</p>}
        {catalog && catalog.length === 0 && <p className="text-sm text-slate-500">Chưa có sản phẩm Premium nào đang bán.</p>}
        {catalog && catalog.length > 0 && (
          <>
            {!product ? (
              <>
                <input
                  value={prodQuery}
                  onChange={(e) => setProdQuery(e.target.value)}
                  placeholder="Tìm sản phẩm theo tên…"
                  className={inputCls}
                />
                {prodMatches.length === 0 && (
                  <p className="mt-2 text-xs text-slate-400">Không thấy sản phẩm nào khớp — thử từ khoá khác.</p>
                )}
                {prodMatches.length > 0 && (
                  <div className="mt-2 max-h-60 divide-y divide-[#E7ECF3] overflow-y-auto rounded-xl ring-1 ring-[#E7ECF3]">
                    {prodMatches.slice(0, 50).map((p) => (
                      <button key={p.id} onClick={() => pickProduct(p.id)} className="flex w-full items-center gap-2.5 bg-white px-3 py-2.5 text-left">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold" style={{ color: INK }}>{p.name}</span>
                          <span className="block truncate text-[11.5px]" style={{ color: MUTED }}>{p.variants.length} gói · từ {vnd(Math.min(...p.variants.map((v: any) => v.price)))}</span>
                        </span>
                        <span style={{ color: "#C3CEDD" }}><Ic d={IC.chevR} size={16} /></span>
                      </button>
                    ))}
                    {prodMatches.length > 50 && (
                      <p className="bg-white px-3 py-2 text-[11.5px]" style={{ color: MUTED }}>Còn {prodMatches.length - 50} sản phẩm nữa — gõ tiếp để lọc.</p>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: "#E4ECFC" }}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[10.5px] font-bold uppercase tracking-wide" style={{ color: BRAND }}>Sản phẩm đã chọn</span>
                    <span className="block truncate text-sm font-bold" style={{ color: INK }}>{product.name}</span>
                    <span className="block truncate text-[11.5px]" style={{ color: SLATE_TXT }}>{product.variants.length} gói đang bán</span>
                  </span>
                  <button onClick={() => { setProductId(0); setVariantId(0); setProdQuery(""); }} className="shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 ring-1 ring-[#E7ECF3]">Đổi sản phẩm</button>
                </div>
              </>
            )}
            {/* Hàng GÓI (bố cục mới 2026-12-04 — thay ô select):
                mỗi gói một hàng bấm chọn, hiện giá + tình trạng
                kho; chỉ liệt gói của sản phẩm đã chọn. */}
            {product ? (
              <div className="mt-2 space-y-1.5">
                {(product.variants || []).map((v: any) => {
                  const sel = v.id === variantId;
                  return (
                    <button key={v.id} onClick={() => setVariantId(v.id)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left" style={pickRowStyle(sel)}>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold" style={{ color: INK }}>{v.name}</span>
                      <VariantStockChip product={product} v={v} />
                      <span className="shrink-0 text-sm font-extrabold" style={{ ...NUM, color: INK }}>{vnd(v.price)}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="mt-2 text-[11.5px]" style={{ color: MUTED }}>Chọn sản phẩm ở trên trước, gói thuộc sản phẩm đó mới chọn được.</p>
            )}
            <div className="mt-2 flex items-center gap-2">
              <div className="flex-1">
                <p className={labelCls}>Số lượng</p>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label="Giảm số lượng" disabled={qtyNum <= QTY_MIN} onClick={() => stepQty(-1)} className="flex h-[42px] w-11 shrink-0 items-center justify-center rounded-xl border border-[#DFE5EE] bg-white text-slate-600 disabled:opacity-40">
                    <Ic d={IC.minus} size={18} />
                  </button>
                  <input value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" aria-label="Số lượng" className={`${inputCls} text-center`} />
                  <button type="button" aria-label="Tăng số lượng" disabled={qtyNum >= QTY_MAX} onClick={() => stepQty(1)} className="flex h-[42px] w-11 shrink-0 items-center justify-center rounded-xl border border-[#DFE5EE] bg-white text-slate-600 disabled:opacity-40">
                    <Ic d={IC.plus} size={18} />
                  </button>
                </div>
              </div>
              <div className="flex-1 pt-4 text-right">
                <p className="text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Tạm tính</p>
                <p className="text-lg font-extrabold" style={{ ...NUM, color: INK }}>{variant ? vnd(previewTotal) : "—"}</p>
              </div>
            </div>
            <p className="mt-1 text-[11.5px] leading-4" style={{ color: MUTED }}>Tổng chính thức do server tính (flash sale nếu đang chạy). Đơn ở trạng thái chờ thanh toán — khách trả qua nút QR ngân hàng / Crypto trong Discord.</p>
          </>
        )}
      </div>
      )}

      {kind === "decor" && (
      <div className={`${cardCls} mt-3`}>
        <p className={labelCls}>2 · Bộ sưu tập + sản phẩm</p>
        {!decorSell && <p className="text-sm text-slate-500">Đang tải bộ sưu tập…</p>}
        {decorSell && decorCollections.length === 0 && <p className="text-sm text-slate-500">Chưa có bộ sưu tập nào đang bán.</p>}
        {decorSell && decorCollections.length > 0 && (
          <>
            {/* Hàng BỘ SƯU TẬP (bố cục mới 2026-12-04 — thay ô
                select): thẻ bấm chọn, hiện số sản phẩm đang bán.
                Ô TÌM ở trên lưới (Tín góp ý 2026-12-04 10:03):
                hơn 96 bộ nên gõ là lọc ngay, lưới chỉ render
                phần đã lọc (tối đa DECOR_CHIP_CAP chip). */}
            <input
              value={decorCollectionQ}
              onChange={(e) => setDecorCollectionQ(e.target.value)}
              placeholder="Tìm bộ sưu tập theo tên…"
              className={inputCls}
            />
            <p className="mt-1.5 text-[11.5px]" style={{ color: MUTED }}>
              {decorCollectionQ.trim()
                ? `Tìm thấy ${decorCollectionsFiltered.length} bộ khớp`
                : `${decorCollections.length} bộ sưu tập`}
            </p>
            {decorCollectionsFiltered.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">Không thấy bộ nào khớp với “{decorCollectionQ.trim()}” — thử từ khoá khác.</p>
            ) : (<>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {decorCollectionsShown.map((c: any) => {
                  const sel = c.id === decorCollectionId;
                  return (
                    <button key={c.id} onClick={() => { setDecorCollectionId(c.id); setDecorProductId(0); setDecorVariantId(0); setDecorProductQ(""); }} className="rounded-xl px-3 py-2.5 text-left" style={pickRowStyle(sel)}>
                      <span className="block truncate text-[13px] font-bold" style={{ color: INK }}>{c.name}</span>
                      <span className="block text-[11.5px]" style={{ color: MUTED }}>{c.activeProductCount} đang bán</span>
                    </button>
                  );
                })}
              </div>
              {decorCollectionsFiltered.length > decorCollectionsShown.length && (
                <p className="mt-1.5 text-[11.5px]" style={{ color: MUTED }}>Còn {decorCollectionsFiltered.length - decorCollectionsShown.length} bộ nữa — gõ tìm ở trên để lọc gọn.</p>
              )}
            </>)}

            {/* Hàng SẢN PHẨM thuộc bộ đã chọn (thay ô select):
                ảnh bìa + tên + giá từ; sản phẩm thuộc bộ khác
                không hiện ở đây (server kiểm lại khi tạo đơn). */}
            <p className={`${labelCls} mt-3`}>Sản phẩm</p>
            {!decorCollectionId ? (
              <p className="text-[11.5px]" style={{ color: MUTED }}>Chọn bộ sưu tập ở trên trước, sản phẩm thuộc bộ đó mới chọn được.</p>
            ) : (<>
              <input
                value={decorProductQ}
                onChange={(e) => setDecorProductQ(e.target.value)}
                placeholder="Tìm sản phẩm trong bộ…"
                className={inputCls}
              />
              {decorProductQ.trim() && (
                <p className="mt-1.5 text-[11.5px]" style={{ color: MUTED }}>Tìm thấy {decorProductsFiltered.length} sản phẩm khớp</p>
              )}
              {decorProductsFiltered.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">Không thấy sản phẩm nào khớp — thử từ khoá khác.</p>
              ) : (
                <div className="mt-2 max-h-60 space-y-1.5 overflow-y-auto">
                  {decorProductsFiltered.map((p: any) => {
                    const sel = p.id === decorProductId;
                    return (
                      <button key={p.id} onClick={() => pickDecorProduct(p.id)} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left" style={pickRowStyle(sel)}>
                        <ProductThumb name={p.name} imageUrl={p.imageUrl} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold" style={{ color: INK }}>{p.name}</span>
                          <span className="block text-[11.5px]" style={{ color: MUTED }}>từ {vnd(Math.min(...p.variants.map((v: any) => v.price)))}</span>
                        </span>
                        {sel && <span className="shrink-0" style={{ color: BRAND }}><Ic d={IC.check} size={17} /></span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </>)}

            {decorProduct && decorProduct.variants.length > 1 && (
              <>
                <p className={`${labelCls} mt-3`}>Gói</p>
                <div className="space-y-1.5">
                  {decorProduct.variants.map((v: any) => {
                    const sel = v.id === decorVariantId;
                    return (
                      <button key={v.id} onClick={() => setDecorVariantId(v.id)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left" style={pickRowStyle(sel)}>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold" style={{ color: INK }}>{v.name}</span>
                        <span className="shrink-0 text-sm font-extrabold" style={{ ...NUM, color: INK }}>{vnd(v.price)}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            {decorProduct && decorProduct.variants.length === 1 && decorVariant && (
              <p className="mt-2 text-[13px] text-slate-600">Gói: <b style={{ color: INK }}>{decorVariant.name}</b> — {vnd(decorVariant.price)}</p>
            )}

            <div className="mt-2 flex items-center gap-2">
              <div className="flex-1">
                <p className={labelCls}>Số lượng</p>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label="Giảm số lượng" disabled={qtyNum <= QTY_MIN} onClick={() => stepQty(-1)} className="flex h-[42px] w-11 shrink-0 items-center justify-center rounded-xl border border-[#DFE5EE] bg-white text-slate-600 disabled:opacity-40">
                    <Ic d={IC.minus} size={18} />
                  </button>
                  <input value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" aria-label="Số lượng" className={`${inputCls} text-center`} />
                  <button type="button" aria-label="Tăng số lượng" disabled={qtyNum >= QTY_MAX} onClick={() => stepQty(1)} className="flex h-[42px] w-11 shrink-0 items-center justify-center rounded-xl border border-[#DFE5EE] bg-white text-slate-600 disabled:opacity-40">
                    <Ic d={IC.plus} size={18} />
                  </button>
                </div>
              </div>
              <div className="flex-1 pt-4 text-right">
                <p className="text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Tạm tính</p>
                <p className="text-lg font-extrabold" style={{ ...NUM, color: INK }}>{decorVariant ? vnd(decorPreviewTotal) : "—"}</p>
              </div>
            </div>
            <p className="mt-1 text-[11.5px] leading-4" style={{ color: MUTED }}>Tổng chính thức do server tính. Đơn ở trạng thái chờ thanh toán — khách trả qua nút QR ngân hàng / Crypto trong Discord.</p>
          </>
        )}
      </div>
      )}

      {kind === "boost" && (
      <div className={`${cardCls} mt-3`}>
        <p className={labelCls}>2 · Gói Boost + invite</p>
        {!boostSell && <p className="text-sm text-slate-500">Đang tải bảng gói Boost…</p>}
        {boostSell && (
          <>
            <div className="flex gap-1 rounded-full bg-slate-100 p-1">
              {[1, 3].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setBoostMonths(m);
                    const first = boostPackages.filter((p: any) => p.months === m).sort((a: any, b: any) => a.boosts - b.boosts)[0];
                    if (first) setBoostCount(first.boosts);
                  }}
                  className={`flex-1 rounded-full px-3 py-2 text-[13px] font-bold ${boostMonths === m ? "text-white" : "text-slate-600"}`}
                  style={boostMonths === m ? { background: BRAND } : undefined}
                >
                  {m} tháng
                </button>
              ))}
            </div>
            {/* Lưới GÓI BOOST (bố cục mới 2026-12-04 — thay ô
                select 100 dòng): mỗi tổ hợp 1 thẻ bấm chọn, gói
                tạm hết hàng khoá chọn + ghi rõ. */}
            <div className="mt-2 grid max-h-72 grid-cols-2 gap-1.5 overflow-y-auto">
              {boostPkgsOfMonths.map((p: any) => {
                const sel = p.boosts === boostCount;
                return (
                  <button key={p.id} type="button" disabled={!!p.outOfStock} onClick={() => setBoostCount(p.boosts)} className="rounded-xl px-3 py-2.5 text-left disabled:opacity-45" style={pickRowStyle(sel)}>
                    <span className="block text-sm font-extrabold" style={{ color: INK }}>{p.boosts} boost</span>
                    <span className="block text-[12px] font-semibold" style={{ color: p.outOfStock ? "#B3261E" : MUTED }}>{p.outOfStock ? "Tạm hết hàng" : vnd(p.priceVnd)}</span>
                  </button>
                );
              })}
            </div>
            <p className={labelCls} style={{ marginTop: 12 }}>Link invite server của khách (bắt buộc)</p>
            <input
              value={boostInvite}
              onChange={(e) => setBoostInvite(e.target.value)}
              placeholder="https://discord.gg/..."
              className={inputCls}
            />
            <p className="mt-1 text-[11.5px] leading-4" style={{ color: MUTED }}>Boost áp vào server của link invite này sau khi khách thanh toán — nhập đúng link khách gửi.</p>
            <div className="mt-2 flex items-center gap-2">
              <div className="flex-1 pt-4 text-right">
                <p className="text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Tạm tính</p>
                <p className="text-lg font-extrabold" style={{ ...NUM, color: INK }}>{boostPkg ? vnd(boostPkg.priceVnd) : "—"}</p>
              </div>
            </div>
            <p className="mt-1 text-[11.5px] leading-4" style={{ color: MUTED }}>Tổng chính thức do server tính. Đơn BST ở trạng thái chờ thanh toán — khách trả ở trang thanh toán như đơn boost mua trên web.</p>
          </>
        )}
      </div>
      )}

      <button onClick={() => void submit()} disabled={busy || !customer || (kind === "boost" ? (!boostPkg || !!boostPkg.outOfStock || !boostInvite.trim()) : kind === "regular" ? !variant : !decorVariant)} className={`${btnCls} mt-3`} style={{ background: BRAND }}>
        {busy ? "Đang tạo đơn…" : "Tạo đơn"}
      </button>
      <button onClick={onCancel} className="mt-2 w-full rounded-xl py-2.5 text-sm font-bold text-slate-500">Huỷ bỏ</button>
    </div>
  );
}

function OrderDetailView({ api, order, onBack, refresh, notify }: {
  api: Api; order: any; onBack: () => void; refresh: () => Promise<void>;
  notify: (m: string, err?: boolean) => void;
}) {
  const [content, setContent] = useState("");
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelArming, setCancelArming] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const canDeliver = order.manual && order.status === "PAID";
  // Huỷ đơn (Tín lệnh 2026-11-28 16:58): chỉ đơn CHƯA GIAO mới
  // huỷ được — chờ thanh toán (chưa tiền) hoặc PAID (đã
  // nhận tiền, huỷ kèm ghi dấu hoàn thủ công, không tự hoàn).
  const canCancel = ["PENDING", "AWAITING_PAYMENT", "PAID"].includes(order.status);
  const cancelWasPaid = order.status === "PAID";
  const doCancel = async () => {
    setBusy(true);
    try {
      const d = await api("/api/activity/admin/order/cancel", { method: "POST", body: JSON.stringify({ code: order.code, reason: cancelReason }) });
      notify(d.wasPaid
        ? `Đã huỷ đơn ${order.code}. Tiền đã nhận KHÔNG tự hoàn — đơn đã vào mục Chờ đối soát để hoàn thủ công.`
        : `Đã huỷ đơn ${order.code}${d.sessionCanceled ? " + huỷ phiên thanh toán đang mở" : ""}.`);
      setCancelArming(false);
      await refresh();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const deliver = async () => {
    setBusy(true);
    try {
      await api("/api/activity/admin/order/deliver", { method: "POST", body: JSON.stringify({ orderId: order.id, content }) });
      notify(`Đã giao đơn ${order.code}.`);
      setContent("");
      await refresh();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const changeStatus = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api("/api/activity/admin/order/status", {
        method: "POST",
        body: JSON.stringify({ orderId: order.id, status: target, deliveryData: content || undefined, adminNote: note || undefined }),
      });
      notify(`Đã đổi trạng thái đơn ${order.code} → ${ORDER_STATUS_LABEL[target] || target}.`);
      await refresh();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const row = (label: string, value: any) => (
    <div className="flex justify-between gap-3 py-1 text-[13px]">
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className="min-w-0 text-right font-semibold text-slate-800">{value}</span>
    </div>
  );
  return (
    <div>
      <button onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm font-bold" style={{ color: BRAND }}>
        <Ic d={IC.chevL} size={15} />Quay lại danh sách đơn
      </button>
      <div className={cardCls}>
        <div className="mb-1 flex items-center justify-between gap-2">
          <p className="min-w-0 truncate font-mono text-base font-extrabold" style={{ color: INK }}>{order.code}</p>
          <StatusPill status={order.status} />
        </div>
        {row("Sản phẩm", `${order.productName} — ${order.variantName}`)}
        {row("Số lượng", String(order.quantity))}
        {row("Tổng tiền", vnd(order.total))}
        {row("Khách", order.customer)}
        {row("Nguồn", order.source)}
        {row("Tạo lúc", dt(order.createdAt))}
        {order.promoCode ? row("Mã giảm", `${order.promoCode} (−${vnd(order.promoDiscount)})`) : null}
      </div>
      {order.payManualReview && (
        <div className="mt-3 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
          <p className="text-xs font-bold uppercase tracking-wide text-amber-600">Chờ đối soát tiền</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-amber-800">{order.payManualReview}</p>
          <p className="mt-1 text-xs leading-5 text-amber-600">Khoản tiền này CHƯA được tính là đã thanh toán — xử lý tay (hoàn khách ngoài hệ thống hoặc áp tay) trước khi giao hàng.</p>
        </div>
      )}
      {order.buyerInfo && (
        <div className={`${cardCls} mt-3`}>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Thông tin khách điền</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-slate-700">{order.buyerInfo}</p>
        </div>
      )}
      {order.deliveryData && (
        <div className={`${cardCls} mt-3`}>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Nội dung đã giao</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-slate-700">{order.deliveryData}</p>
        </div>
      )}
      {order.manual && (
        <div className={`${cardCls} mt-3 space-y-2`}>
          <p className="text-sm font-extrabold text-slate-800">Xử lý đơn giao tay</p>
          <div>
            <label className={labelCls}>Nội dung giao</label>
            <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={4} placeholder="Tài khoản / mã / hướng dẫn giao cho khách…" className={inputCls} />
          </div>
          {canDeliver && (
            <button disabled={busy} onClick={() => void deliver()} className={`${btnCls} inline-flex items-center justify-center gap-2`} style={{ background: BRAND }}>
              <Ic d={IC.send} size={16} />Giao đơn này
            </button>
          )}
          <div>
            <label className={labelCls}>Đổi trạng thái</label>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className={inputCls}>
              <option value="">Chọn trạng thái đích…</option>
              {MANUAL_STATUSES.filter((s) => s !== order.status).map((s) => <option key={s} value={s}>{ORDER_STATUS_LABEL[s]}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Ghi chú admin</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
          </div>
          <button disabled={busy || !target} onClick={() => void changeStatus()} className={btnCls} style={{ background: BRAND }}>Đổi trạng thái</button>
          <p className="text-xs leading-5 text-slate-400">Hoàn tiền không làm ở đây. Huỷ đơn dùng khối Huỷ đơn bên dưới — tiền đã nhận không tự hoàn khi huỷ.</p>
        </div>
      )}
      {!order.manual && <p className="mt-3 text-[13px] text-slate-500">Đơn giao bằng kho (AUTO_STOCK) — không giao tay tại đây.</p>}
      {canCancel && (
        <div className={`${cardCls} mt-3`}>
          <p className="text-sm font-extrabold text-red-600">Huỷ đơn</p>
          {!cancelArming ? (
            <>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                {cancelWasPaid
                  ? "Đơn này ĐÃ NHẬN TIỀN. Huỷ đơn sẽ không tự hoàn tiền — đơn được ghi dấu cần hoàn thủ công ở mục Chờ đối soát."
                  : "Đơn chưa thanh toán: huỷ ngay và vô hiệu phiên thanh toán đang mở của đơn. Tiền đến sau khi huỷ sẽ vào mục Chờ đối soát, không tự giao hàng."}
              </p>
              <button onClick={() => setCancelArming(true)} className="mt-2.5 w-full rounded-xl bg-white py-2.5 text-sm font-extrabold text-red-600 ring-1 ring-red-200">Huỷ đơn này</button>
            </>
          ) : (
            <div className="rounded-xl bg-red-50 p-3 ring-1 ring-red-100">
              <p className="text-[13px] font-extrabold text-red-700">Xác nhận huỷ đơn {order.code}?</p>
              <p className="mt-0.5 text-xs leading-5 text-red-500">
                {cancelWasPaid
                  ? "Tiền khách đã trả sẽ KHÔNG được tự hoàn và KHÔNG cộng ví — bạn phải hoàn thủ công cho khách. Đơn sẽ mang ghi dấu đối soát."
                  : "Phiên thanh toán đang mở của đơn bị huỷ theo. Thao tác không hoàn tác được."}
              </p>
              <div className="mt-2">
                <label className={labelCls}>Lý do huỷ (không bắt buộc)</label>
                <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={500} className={inputCls} placeholder="VD: khách đổi ý, hết hàng…" />
              </div>
              <div className="mt-2.5 flex gap-2">
                <button disabled={busy} onClick={() => void doCancel()} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-extrabold text-white disabled:opacity-50">{busy ? "Đang huỷ…" : "Xác nhận huỷ đơn"}</button>
                <button onClick={() => setCancelArming(false)} className="flex-1 rounded-lg bg-white py-2 text-sm font-bold text-slate-600 ring-1 ring-[#E7ECF3]">Giữ đơn</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Thanh toán (chỉ xem) ---------------- */

function PaymentsView({ api }: { api: Api }) {
  const [data, setData] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const d = await api(`/api/activity/admin/payments?page=${page}&pageSize=20`);
      setData(d);
    } catch (e: any) { setError(String(e.message || e)); }
  }, [api, page]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <Notice msg={error} err />;
  if (!data) return <p className="text-sm text-slate-500">Đang tải lịch sử thanh toán…</p>;
  const depLabel: Record<string, string> = { PENDING: "Chờ duyệt", APPROVED: "Đã chốt", REJECTED: "Đã từ chối" };
  const reviews: any[] = [
    ...(data.reviews?.orders || []),
    ...(data.reviews?.sessions || []),
    ...(data.reviews?.deposits || []),
  ];
  return (
    <div>
      {reviews.length > 0 && (
        <>
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-amber-700">
            <Tile d={IC.alert} tone="amber" size={30} icon={16} />Chờ đối soát ({reviews.length})
          </h3>
          <p className="text-xs text-slate-400">Tiền đã về nhưng không tự xử lý (về cổng không được chọn, sai số tiền, hoặc phiếu nạp ví cũ sau khi shop bỏ ví) — không cộng ví, không giao hàng; admin xử lý tay.</p>
          <div className="mt-2 space-y-2">
            {reviews.map((r: any, i: number) => (
              <div key={`${r.kind}-${r.code}-${i}`} className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] font-bold text-amber-900">{r.code}</span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">{r.kind === "order" ? "Đơn hàng" : r.kind === "session" ? "Phiên thanh toán" : "Phiếu tiền"} · {r.status}</span>
                </div>
                <p className="mt-0.5 text-xs text-amber-700">{r.customer} · {dt(r.at)} · <span className="font-bold">{vnd(r.total)}</span></p>
                {r.note && <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-amber-800">{r.note}</p>}
              </div>
            ))}
          </div>
        </>
      )}
      <SecTitle className={reviews.length ? "mt-6" : ""}>Phiếu tiền qua cổng Discord ({data.deposits.total})</SecTitle>
      <p className="text-xs text-slate-400">Lịch sử phiếu nạp ví cũ — chỉ xem, xử lý tay ở Admin Shop khi cần.</p>
      <div className="mt-2 space-y-2">
        {data.deposits.rows.map((d: any) => (
          <div key={d.id} className={`${cardCls} !p-3 ${d.needsReview ? "ring-1 ring-amber-300" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[13px] font-bold text-slate-800">{d.code}</span>
              <Pill tone={d.needsReview || d.status === "PENDING" ? "amber" : d.status === "APPROVED" ? "green" : d.status === "REJECTED" ? "rose" : "slate"}>
                {d.needsReview ? "Chờ đối soát" : depLabel[d.status] || d.status}
              </Pill>
            </div>
            <p className="mt-0.5 flex justify-between text-xs text-slate-400">
              <span>{d.customer} · {d.method}{d.auto ? " · tự động" : ""} · {dt(d.createdAt)}</span>
              <span className="text-sm font-bold" style={{ ...NUM, color: INK }}>{vnd(d.amount)}</span>
            </p>
            {d.adminNote && <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-slate-500">{d.adminNote}</p>}
          </div>
        ))}
        {!data.deposits.rows.length && <p className="text-sm text-slate-500">Chưa có phiếu nào.</p>}
      </div>
      {data.deposits.pages > 1 && (
        <div className="mt-3 flex items-center justify-between text-sm font-bold text-slate-600">
          <button disabled={page <= 1} onClick={() => setPage((v) => v - 1)} className="rounded-lg bg-white px-3 py-2 ring-1 ring-[#E7ECF3] disabled:opacity-40">Trước</button>
          <span>Trang {data.deposits.page}/{data.deposits.pages}</span>
          <button disabled={page >= data.deposits.pages} onClick={() => setPage((v) => v + 1)} className="rounded-lg bg-white px-3 py-2 ring-1 ring-[#E7ECF3] disabled:opacity-40">Sau</button>
        </div>
      )}
      <SecTitle className="mt-6">Biến động ví gần nhất (khách Discord — lịch sử, ví đã ngừng)</SecTitle>
      <div className="mt-2 space-y-2">
        {data.transactions.map((t: any) => (
          <div key={t.id} className={`${cardCls} flex items-center gap-3 !p-3`}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-slate-700">{t.customer} · {t.type}{t.ref ? ` · ${t.ref}` : ""}</p>
              <p className="truncate text-xs text-slate-400">{t.note || ""} · {dt(t.createdAt)}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className={`text-[15px] font-bold ${t.amount >= 0 ? "text-emerald-600" : "text-rose-600"}`} style={NUM}>{t.amount >= 0 ? "+" : ""}{vnd(t.amount)}</p>
              <p className="text-[11px] text-slate-400">Số dư sau: {vnd(t.balanceAfter)}</p>
            </div>
          </div>
        ))}
        {!data.transactions.length && <p className="text-sm text-slate-500">Chưa có biến động ví nào.</p>}
      </div>
    </div>
  );
}

/* ---------------- Cấu hình (CHỈ super-admin — Phase B1) ----------------
 * Các màn con: Quyền truy cập (allowlist) • Vận hành bot (công tắc +
 * kênh + gửi lại board) • Cổng thanh toán (SePay + Boltcoin của kênh
 * Discord) • SubSavr (nhà cung cấp). Mục "Vận hành nâng cao" (kênh
 * thống kê / chống raid / token bot / khởi động lại bot) ĐÃ GỠ khỏi
 * Mini App theo lệnh Tín 2026-11-28 — cấu hình bot nhà ở WEB
 * (store.puni.bot); các setting keys giữ nguyên cho web dùng.
 * UI chỉ hiện khi isSuper; quyền thật do server kiểm ở
 * /api/activity/admin/config/* (requireActivitySuper + lib kiểm lại
 * isSuper). Ô secret để trống = giữ nguyên; trạng thái từng cổng
 * hiện Đã cấu hình / Chưa cấu hình. */

function ResellerPage({ api }: { api: Api }) {
  const [sub, setSub] = useState("list");
  const tabs = [{ key: "list", label: "Danh sách" }, { key: "history", label: "Lịch sử" }];
  return (
    <PageShell title="Reseller" icon={IC.share2} tone="teal" tabs={tabs} active={sub} onTab={setSub}>
      {sub === "list" ? <ManageResellersView api={api} /> : <ResellerHistoryTab api={api} />}
    </PageShell>
  );
}

const RESELLER_ACTION_LABEL: Record<string, string> = {
  "activity.reseller.create": "Cấp reseller",
  "activity.reseller.update": "Sửa % toàn cục",
  "activity.reseller.mode": "Đổi kiểu giảm",
  "activity.reseller.lock": "Khoá / mở khoá",
  "activity.reseller.remove": "Thu hồi reseller",
  "activity.reseller.discount": "Đặt % riêng theo sản phẩm",
  "activity.reseller.discount.remove": "Xoá % riêng",
};

const RESELLER_MODE_LABEL: Record<string, string> = {
  GLOBAL: "Giảm toàn bộ",
  PER_PRODUCT: "Giảm từng sản phẩm",
};

/** Tab Lịch sử trang Reseller: các lần cấp/sửa/khoá/thu hồi đọc
 *  từ AuditLog (chỉ xem). */
function ResellerHistoryTab({ api }: { api: Api }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    api("/api/activity/admin/resellers/history")
      .then((d) => { if (alive) setRows(d.rows); })
      .catch((e: any) => { if (alive) setErr(String(e.message || e)); });
    return () => { alive = false; };
  }, [api]);
  if (err) return <Notice msg={err} err />;
  if (!rows) return <p className="text-sm text-slate-500">Đang tải lịch sử…</p>;
  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-5 text-slate-500">Lịch sử cấp / sửa / khoá / thu hồi reseller (bản ghi kiểm toán, chỉ xem).</p>
      {rows.map((r) => (
        <div key={r.id} className={cardCls}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-extrabold text-slate-800">{RESELLER_ACTION_LABEL[r.action] || r.action}</p>
            <p className="shrink-0 text-xs text-slate-400">{dt(r.createdAt)}</p>
          </div>
          <p className="mt-1 text-[13px] leading-5 text-slate-500">{r.summary}</p>
          <p className="mt-1 font-mono text-xs text-slate-400">{r.actorName}</p>
        </div>
      ))}
      {!rows.length && <p className="text-sm text-slate-500">Chưa có thao tác reseller nào được ghi lại.</p>}
    </div>
  );
}

function ManageResellersView({ api }: { api: Api }) {
  const [data, setData] = useState<any>(null);
  const [newId, setNewId] = useState("");
  const [newPct, setNewPct] = useState("");
  const [newMode, setNewMode] = useState("GLOBAL");
  const [busy, setBusy] = useState(false);
  const notify = useNotify();
  const load = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/resellers");
      setData(d);
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = { discordId: newId, mode: newMode };
      if (newMode === "GLOBAL") body.percent = Number(newPct);
      const d = await api("/api/activity/admin/resellers/save", { method: "POST", body: JSON.stringify(body) });
      notify(d.created
        ? `Đã cấp reseller cho ${d.discordId} — kiểu ${RESELLER_MODE_LABEL[d.mode] || d.mode}${d.mode === "GLOBAL" ? ` (${d.globalPercent}%)` : ""}.`
        : `Đã cập nhật reseller ${d.discordId}.`);
      setNewId(""); setNewPct(""); setNewMode("GLOBAL");
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  if (!data) return <p className="text-sm text-slate-500">Đang tải danh sách reseller…</p>;
  return (
    <div>
      <p className="mb-3 text-[13px] leading-5 text-slate-500">
        Reseller mua hàng kênh Discord theo MỘT TRONG HAI kiểu giảm: <b>Giảm toàn bộ</b> — một % áp mọi sản phẩm; <b>Giảm từng sản phẩm</b> — chỉ các sản phẩm
        được đặt % riêng mới giảm (sản phẩm không có % riêng = không giảm, % toàn cục không áp). Trang trí Discord tính là MỘT sản phẩm.
        Đơn đã ăn giảm reseller thì không áp thêm mã giảm giá.
      </p>
      <div className="space-y-3">
        {data.resellers.map((r: any) => (
          <ResellerCard key={r.id} api={api} r={r} products={data.products} notify={notify} reload={load} />
        ))}
        {!data.resellers.length && <p className="text-sm text-slate-500">Chưa có reseller nào.</p>}
      </div>
      <div className={`${cardCls} mt-3`}>
        <p className="text-sm font-extrabold text-slate-800">Cấp reseller mới</p>
        <div className="mt-2 space-y-2">
          <div>
            <label className={labelCls}>Discord ID của khách</label>
            <input value={newId} onChange={(e) => setNewId(e.target.value)} inputMode="numeric" placeholder="ID số Discord (5–25 ký tự)" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Kiểu giảm</label>
            <select value={newMode} onChange={(e) => setNewMode(e.target.value)} className={inputCls}>
              <option value="GLOBAL">Giảm toàn bộ</option>
              <option value="PER_PRODUCT">Giảm từng sản phẩm</option>
            </select>
          </div>
          {newMode === "GLOBAL" ? (
            <div>
              <label className={labelCls}>% giảm toàn cục (0–90)</label>
              <input value={newPct} onChange={(e) => setNewPct(e.target.value)} inputMode="numeric" placeholder="vd: 20" className={inputCls} />
            </div>
          ) : (
            <p className="text-xs leading-5 text-slate-400">Kiểu Giảm từng sản phẩm: cấp xong, mở thẻ reseller bên trên để đặt % riêng cho từng sản phẩm.</p>
          )}
          <button disabled={busy || !newId.trim() || (newMode === "GLOBAL" && !newPct.trim())} onClick={() => void add()} className={btnCls} style={{ background: BRAND }}>Lưu reseller</button>
          <p className="text-xs leading-5 text-slate-400">ID đã là reseller thì dùng thẻ của họ bên trên để sửa % / đổi kiểu giảm.</p>
        </div>
      </div>
    </div>
  );
}

function ResellerCard({ api, r, products, notify, reload }: { api: Api; r: any; products: any[]; notify: (m: string, err?: boolean) => void; reload: () => void }) {
  const mode: string = r.mode === "PER_PRODUCT" ? "PER_PRODUCT" : "GLOBAL";
  const [pct, setPct] = useState(String(r.globalPercent));
  const [ovKey, setOvKey] = useState("");
  const [ovPct, setOvPct] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e: any) { notify(String(e.message || e), true); } setBusy(false); };
  const saveGlobal = () => void run(async () => {
    await api("/api/activity/admin/resellers/save", { method: "POST", body: JSON.stringify({ discordId: r.discordId, percent: Number(pct) }) });
    notify(`Đã đặt % toàn cục của ${r.discordId} = ${pct}%.`);
    reload();
  });
  const changeMode = (next: string) => void run(async () => {
    if (next === mode) return;
    // Gửi kèm % toàn cục đang hiển thị để server giữ nguyên track
    // còn lại — đổi kiểu chỉ lật track đang áp, không xoá dữ liệu.
    await api("/api/activity/admin/resellers/save", { method: "POST", body: JSON.stringify({ discordId: r.discordId, percent: Number(pct) || 0, mode: next }) });
    notify(`Đã đổi kiểu giảm của ${r.discordId} sang ${RESELLER_MODE_LABEL[next] || next}.`);
    reload();
  });
  const toggleLock = () => void run(async () => {
    await api("/api/activity/admin/resellers/locked", { method: "POST", body: JSON.stringify({ resellerId: r.id, locked: !r.locked }) });
    notify(r.locked ? `Đã mở khoá reseller ${r.discordId}.` : `Đã khoá reseller ${r.discordId} — không còn được giảm giá.`);
    reload();
  });
  const remove = () => void run(async () => {
    await api("/api/activity/admin/resellers/remove", { method: "POST", body: JSON.stringify({ resellerId: r.id }) });
    notify(`Đã thu hồi reseller ${r.discordId}.`);
    reload();
  });
  const addOverride = () => void run(async () => {
    const p = products.find((x: any) => `${x.scope}:${x.productId ?? ""}` === ovKey);
    if (!p) { notify("Chưa chọn sản phẩm cho % riêng.", true); return; }
    await api("/api/activity/admin/resellers/discount", { method: "POST", body: JSON.stringify({ resellerId: r.id, scope: p.scope, productId: p.productId, percent: Number(ovPct) }) });
    notify(`Đã đặt % riêng ${ovPct}% cho "${p.name}".`);
    setOvKey(""); setOvPct("");
    reload();
  });
  const removeOverride = (discountId: number) => void run(async () => {
    await api("/api/activity/admin/resellers/discount/remove", { method: "POST", body: JSON.stringify({ discountId }) });
    notify("Đã xoá % riêng của phạm vi đó.");
    reload();
  });
  return (
    <div className={cardCls}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-extrabold text-slate-800">{r.username}</p>
          <p className="font-mono text-xs text-slate-400">{r.discordId}</p>
        </div>
        <Pill tone={mode === "PER_PRODUCT" ? "amber" : "blue"}>{RESELLER_MODE_LABEL[mode]}</Pill>
        <Pill tone={r.locked ? "rose" : "green"}>{r.locked ? "Đã khoá" : "Đang hoạt động"}</Pill>
      </div>
      <div className="mt-3">
        <label className={labelCls}>Kiểu giảm</label>
        <select value={mode} disabled={busy} onChange={(e) => changeMode(e.target.value)} className={inputCls}>
          <option value="GLOBAL">Giảm toàn bộ</option>
          <option value="PER_PRODUCT">Giảm từng sản phẩm</option>
        </select>
      </div>
      {mode === "GLOBAL" ? (
        <div className="mt-3 flex items-end gap-2">
          <div className="flex-1">
            <label className={labelCls}>% giảm toàn cục</label>
            <input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="numeric" className={inputCls} />
          </div>
          <button disabled={busy} onClick={saveGlobal} className="shrink-0 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50" style={{ background: BRAND }}>Lưu</button>
        </div>
      ) : (
        <p className="mt-3 text-xs leading-5 text-slate-400">
          Đang ở kiểu Giảm từng sản phẩm — % toàn cục{r.globalPercent > 0 ? ` (đang lưu ${r.globalPercent}%)` : ""} không được áp; chỉ các % riêng dưới đây có hiệu lực.
        </p>
      )}
      {r.overrides.length > 0 && (
        <div className="mt-3 space-y-1.5 border-t border-[#E7ECF3] pt-3">
          {mode === "GLOBAL" && <p className="text-xs leading-5 text-slate-400">% riêng đã đặt (đang KHÔNG áp dụng ở kiểu Giảm toàn bộ — chuyển kiểu để dùng):</p>}
          {r.overrides.map((o: any) => (
            <div key={o.id} className="flex items-center gap-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate text-slate-600">{o.productName}</span>
              <span className="shrink-0 font-extrabold text-slate-800">−{o.percent}%</span>
              <button disabled={busy} onClick={() => removeOverride(o.id)} className="shrink-0 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-600 ring-1 ring-rose-200 disabled:opacity-50">Xoá</button>
            </div>
          ))}
        </div>
      )}
      {mode === "PER_PRODUCT" && (
      <div className="mt-3 flex items-end gap-2 border-t border-[#E7ECF3] pt-3">
        <div className="flex-1">
          <label className={labelCls}>% riêng theo sản phẩm</label>
          <select value={ovKey} onChange={(e) => setOvKey(e.target.value)} className={inputCls}>
            <option value="">— Chọn sản phẩm —</option>
            {products.map((p: any) => (
              <option key={`${p.scope}:${p.productId ?? ""}`} value={`${p.scope}:${p.productId ?? ""}`}>{p.name}{p.scope === "PRODUCT" && !p.active ? " (đang tắt bán)" : ""}</option>
            ))}
          </select>
        </div>
        <input value={ovPct} onChange={(e) => setOvPct(e.target.value)} inputMode="numeric" placeholder="%" className="w-20 shrink-0 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-400" />
        <button disabled={busy || !ovKey || !ovPct.trim()} onClick={addOverride} className="shrink-0 rounded-xl bg-slate-700 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50">Đặt</button>
      </div>
      )}
      <div className="mt-3 flex gap-2">
        <button disabled={busy} onClick={toggleLock} className="flex-1 rounded-xl bg-white py-2 text-[13px] font-bold text-slate-600 ring-1 ring-slate-300 disabled:opacity-50">
          {r.locked ? "Mở khoá" : "Khoá reseller"}
        </button>
        {!confirming ? (
          <button disabled={busy} onClick={() => setConfirming(true)} className="flex-1 rounded-xl bg-rose-50 py-2 text-[13px] font-bold text-rose-600 ring-1 ring-rose-200 disabled:opacity-50">Thu hồi</button>
        ) : (
          <button disabled={busy} onClick={remove} className="flex-1 rounded-xl bg-rose-600 py-2 text-[13px] font-bold text-white disabled:opacity-50">Xác nhận thu hồi</button>
        )}
      </div>
    </div>
  );
}

/* ----- Cấp bậc (rank chi tiêu) ----- */

type RankRow = { name: string; minVnd: string; roleId: string };

function RankPage({ api }: { api: Api }) {
  const [sub, setSub] = useState("config");
  const tabs = [{ key: "config", label: "Cấu hình" }, { key: "list", label: "Danh sách" }];
  return (
    <PageShell title="Cấp bậc" icon={IC.medal} tone="amber" tabs={tabs} active={sub} onTab={setSub}>
      {sub === "config" ? <RankConfigTab api={api} /> : <RankUsersTab api={api} />}
    </PageShell>
  );
}

function RankConfigTab({ api }: { api: Api }) {
  const [rows, setRows] = useState<RankRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const notify = useNotify();
  const dir = useDiscordDirectory(api);
  const load = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/rank");
      setRows(d.tiers.map((t: any) => ({ name: t.name, minVnd: String(t.minVnd), roleId: t.roleId })));
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  const set = (i: number, patch: Partial<RankRow>) => setRows((rs) => (rs ? rs.map((r, j) => (j === i ? { ...r, ...patch } : r)) : rs));
  const save = async () => {
    if (!rows) return;
    setBusy(true);
    try {
      const d = await api("/api/activity/admin/rank", { method: "POST", body: JSON.stringify({ tiers: rows }) });
      notify(`Đã lưu ${d.count} bậc rank.`);
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  if (!rows) return <p className="text-sm text-slate-500">Đang tải bậc rank…</p>;
  return (
    <div>
      <p className="mb-3 text-[13px] leading-5 text-slate-500">
        Rank chi tiêu Discord chỉ là <b>danh hiệu + role</b> — không giảm giá (giảm giá chỉ qua mã giảm giá và giảm Reseller).
        Để trống tất cả rồi lưu = tắt hệ thống rank. Tối đa 50 bậc.
      </p>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className={cardCls}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[13px] font-semibold text-slate-600">Bậc {i + 1}</span>
              <button onClick={() => setRows((rs) => (rs ? rs.filter((_, j) => j !== i) : rs))} className="rounded-lg px-2.5 py-1 text-xs font-bold text-rose-600 ring-1 ring-rose-200">Xoá bậc</button>
            </div>
            <div className="space-y-2">
              <input value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Tên rank (vd: Vàng)" maxLength={40} className={inputCls} aria-label={`Tên rank bậc ${i + 1}`} />
              <input value={r.minVnd} onChange={(e) => set(i, { minVnd: e.target.value })} type="number" min={0} step="1000" inputMode="numeric" placeholder="Chi tiêu tối thiểu (VNĐ)" className={inputCls} aria-label={`Chi tiêu tối thiểu bậc ${i + 1}`} />
              <DirRoleSelect dir={dir} value={r.roleId} onChange={(v) => set(i, { roleId: v })} className={inputCls} ariaLabel={`Role bậc ${i + 1}`} emptyLabel="— Không gắn role —" />
            </div>
          </div>
        ))}
        {!rows.length && <p className="text-sm text-slate-500">Chưa có bậc rank nào — hệ thống rank đang tắt.</p>}
      </div>
      <div className="mt-3 flex gap-2">
        <button disabled={rows.length >= 50} onClick={() => setRows((rs) => (rs ? [...rs, { name: "", minVnd: "", roleId: "" }] : rs))} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-bold ring-1 ring-slate-300 disabled:opacity-40" style={{ color: BRAND }}>+ Thêm rank</button>
        <button disabled={busy} onClick={() => void save()} className="flex-1 rounded-xl py-2.5 text-sm font-extrabold text-white disabled:opacity-50" style={{ background: BRAND }}>Lưu bậc rank</button>
      </div>
    </div>
  );
}

/** Tab Danh sách trang Cấp bậc: người dùng Discord + bậc hiện
 *  tại + tổng chi tiêu (chỉ xem — dữ liệu từ logic rank sẵn có). */
function RankUsersTab({ api }: { api: Api }) {
  const [users, setUsers] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    api("/api/activity/admin/rank/users")
      .then((d) => { if (alive) setUsers(d.rows); })
      .catch((e: any) => { if (alive) setErr(String(e.message || e)); });
    return () => { alive = false; };
  }, [api]);
  if (err) return <Notice msg={err} err />;
  if (!users) return <p className="text-sm text-slate-500">Đang tải danh sách…</p>;
  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-5 text-slate-500">Khách Discord theo tổng chi tiêu (đơn đã giao) — bậc hiện tại tính theo cấu hình ở tab Cấu hình. Chỉ xem.</p>
      {users.map((u) => (
        <div key={u.discordId} className={cardCls}>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-extrabold text-slate-800">{u.name}</p>
              <p className="font-mono text-xs text-slate-400">{u.discordId}</p>
              <p className="mt-1 text-[13px] text-slate-500">Tổng chi tiêu: <b className="text-slate-700">{vnd(u.spendVnd)}</b> · {u.orders} đơn</p>
            </div>
            {u.tierName
              ? <Pill tone="amber">{u.tierName}</Pill>
              : <Pill tone="slate">Chưa có bậc</Pill>}
          </div>
        </div>
      ))}
      {!users.length && <p className="text-sm text-slate-500">Chưa có khách Discord nào có đơn đã giao.</p>}
    </div>
  );
}

/* ----- Autoresponder (Tín lệnh + đặc tả 2026-11-29) — tự động
 * phản hồi tin nhắn Discord theo từ khoá. Cấu hình TOÀN BỘ ở đây
 * (Mini App admin), KHÔNG có slash/prefix command quản lý. Engine
 * chạy trong bot shop; lõi: lib/autoresponder.ts qua
 * /api/activity/admin/autoresponder. ----- */

const AR_MATCH_LABEL: Record<string, string> = {
  EXACT: "Trùng khớp hoàn toàn",
  CONTAINS: "Chứa từ khoá",
  STARTS_WITH: "Bắt đầu bằng",
  ENDS_WITH: "Kết thúc bằng",
  REGEX: "Regex",
  ANY: "Mọi tin nhắn",
};

type ArRespForm = {
  kind: "TEXT" | "EMBED";
  content: string;
  embedTitle: string; embedDescription: string; embedColor: string;
  embedImageUrl: string; embedThumbnailUrl: string; embedFooter: string;
  buttons: { label: string; url: string }[];
  selectOn: boolean; selectPlaceholder: string;
  selectOptions: { label: string; responseIndex: number }[];
  mentionUser: boolean;
  mentionRoleIds: string[];
};
type ArForm = {
  id?: number;
  name: string; enabled: boolean; priority: number;
  matchType: string; triggers: string[]; caseSensitive: boolean;
  randomResponse: boolean;
  responses: ArRespForm[];
  channelIds: string[]; roleIds: string[];
  ticketOnly: boolean; ignoreStaff: boolean; ignoreBots: boolean;
  perUserLimit: number; cooldownSec: number;
  activeFrom: string; activeTo: string;
  maxTriggers: number; delaySec: number;
  deleteTrigger: boolean; replyMode: boolean; dmMode: boolean;
};

function arEmptyResponse(): ArRespForm {
  return {
    kind: "TEXT", content: "",
    embedTitle: "", embedDescription: "", embedColor: "#3666CC",
    embedImageUrl: "", embedThumbnailUrl: "", embedFooter: "",
    buttons: [], selectOn: false, selectPlaceholder: "", selectOptions: [],
    mentionUser: false, mentionRoleIds: [],
  };
}
function arEmptyForm(): ArForm {
  return {
    name: "", enabled: true, priority: 0,
    matchType: "CONTAINS", triggers: [""], caseSensitive: false,
    randomResponse: false, responses: [arEmptyResponse()],
    channelIds: [], roleIds: [],
    ticketOnly: false, ignoreStaff: false, ignoreBots: true,
    perUserLimit: 0, cooldownSec: 0, activeFrom: "", activeTo: "",
    maxTriggers: 0, delaySec: 0, deleteTrigger: false, replyMode: false, dmMode: false,
  };
}
function arConfigToForm(c: any): ArForm {
  const f = arEmptyForm();
  f.id = c.id; f.name = c.name || ""; f.enabled = !!c.enabled; f.priority = c.priority || 0;
  f.matchType = c.matchType || "CONTAINS";
  f.triggers = Array.isArray(c.triggers) && c.triggers.length ? [...c.triggers] : [""];
  f.caseSensitive = !!c.caseSensitive; f.randomResponse = !!c.randomResponse;
  f.responses = (Array.isArray(c.responses) && c.responses.length ? c.responses : [null]).map((r: any) => {
    const base = arEmptyResponse();
    if (!r) return base;
    base.kind = r.kind === "EMBED" ? "EMBED" : "TEXT";
    base.content = r.content || "";
    if (r.embed) {
      base.embedTitle = r.embed.title || ""; base.embedDescription = r.embed.description || "";
      base.embedColor = r.embed.color || "#3666CC"; base.embedImageUrl = r.embed.imageUrl || "";
      base.embedThumbnailUrl = r.embed.thumbnailUrl || ""; base.embedFooter = r.embed.footer || "";
    }
    base.buttons = Array.isArray(r.buttons) ? r.buttons.map((b: any) => ({ label: b.label || "", url: b.url || "" })) : [];
    if (r.select) {
      base.selectOn = true; base.selectPlaceholder = r.select.placeholder || "";
      base.selectOptions = Array.isArray(r.select.options) ? r.select.options.map((o: any) => ({ label: o.label || "", responseIndex: o.responseIndex || 0 })) : [];
    }
    base.mentionUser = !!r.mentionUser;
    base.mentionRoleIds = Array.isArray(r.mentionRoleIds) ? r.mentionRoleIds.map(String) : [];
    return base;
  });
  f.channelIds = Array.isArray(c.channelIds) ? c.channelIds.map(String) : [];
  f.roleIds = Array.isArray(c.roleIds) ? c.roleIds.map(String) : [];
  f.ticketOnly = !!c.ticketOnly; f.ignoreStaff = !!c.ignoreStaff; f.ignoreBots = c.ignoreBots !== false;
  f.perUserLimit = c.perUserLimit || 0; f.cooldownSec = c.cooldownSec || 0;
  f.activeFrom = c.activeFrom || ""; f.activeTo = c.activeTo || "";
  f.maxTriggers = c.maxTriggers || 0; f.delaySec = c.delaySec || 0;
  f.deleteTrigger = !!c.deleteTrigger; f.replyMode = !!c.replyMode; f.dmMode = !!c.dmMode;
  return f;
}
function arFormToPayload(f: ArForm): Record<string, unknown> {
  return {
    id: f.id,
    name: f.name.trim(),
    enabled: f.enabled,
    priority: Number(f.priority) || 0,
    matchType: f.matchType,
    triggers: f.triggers.map((t) => t.trim()).filter(Boolean),
    caseSensitive: f.caseSensitive,
    randomResponse: f.randomResponse,
    responses: f.responses.map((r) => {
      const out: Record<string, unknown> = { kind: r.kind };
      if (r.content.trim()) out.content = r.content.trim();
      if (r.kind === "EMBED") {
        const embed: Record<string, unknown> = {};
        if (r.embedTitle.trim()) embed.title = r.embedTitle.trim();
        if (r.embedDescription.trim()) embed.description = r.embedDescription.trim();
        if (r.embedColor.trim()) embed.color = r.embedColor.trim();
        if (r.embedImageUrl.trim()) embed.imageUrl = r.embedImageUrl.trim();
        if (r.embedThumbnailUrl.trim()) embed.thumbnailUrl = r.embedThumbnailUrl.trim();
        if (r.embedFooter.trim()) embed.footer = r.embedFooter.trim();
        out.embed = embed;
      }
      const buttons = r.buttons.filter((b) => b.label.trim() || b.url.trim()).map((b) => ({ label: b.label.trim(), url: b.url.trim() }));
      if (buttons.length) out.buttons = buttons;
      if (r.selectOn) {
        out.select = {
          placeholder: r.selectPlaceholder.trim() || undefined,
          options: r.selectOptions.filter((o) => o.label.trim()).map((o) => ({ label: o.label.trim(), responseIndex: Number(o.responseIndex) || 0 })),
        };
      }
      if (r.mentionUser) out.mentionUser = true;
      const mids = [...new Set(r.mentionRoleIds.filter(Boolean))];
      if (mids.length) out.mentionRoleIds = mids;
      return out;
    }),
    channelIds: [...new Set(f.channelIds.filter(Boolean))],
    ticketOnly: f.ticketOnly,
    roleIds: [...new Set(f.roleIds.filter(Boolean))],
    ignoreStaff: f.ignoreStaff,
    ignoreBots: f.ignoreBots,
    perUserLimit: Number(f.perUserLimit) || 0,
    cooldownSec: Number(f.cooldownSec) || 0,
    activeFrom: f.activeFrom || null,
    activeTo: f.activeTo || null,
    maxTriggers: Number(f.maxTriggers) || 0,
    delaySec: Number(f.delaySec) || 0,
    deleteTrigger: f.deleteTrigger,
    replyMode: f.replyMode,
    dmMode: f.dmMode,
  };
}
function arFmtDt(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { hour12: false });
}

function ArCheck({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-blue-600" />
      {children}
    </label>
  );
}

/** Nút TẢI ẢNH LÊN dùng chung cho các trường ảnh trong form
 *  admin Mini App (Tín lệnh 2026-12-01 23:03 — trường ảnh là
 *  TẢI LÊN file, không bắt dán link): POST
 *  /api/activity/admin/image -> onUrl(url /media/...). */
function ImgUpBtn({ api, onUrl }: { api: Api; onUrl: (url: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | null) => {
    if (!file || busy) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api("/api/activity/admin/image", { method: "POST", body: fd });
      onUrl(String(r.url));
    } catch { /* giữ nguyên giá trị cũ khi tải lỗi */ }
    setBusy(false);
    if (ref.current) ref.current.value = "";
  };
  return (
    <span className="shrink-0">
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => void pick(e.target.files?.[0] ?? null)} />
      <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="rounded-lg bg-slate-100 px-3 py-2 text-[12.5px] font-bold text-slate-700 disabled:opacity-50">
        {busy ? "Đang tải…" : "Tải ảnh lên"}
      </button>
    </span>
  );
}

function AutoresponderPage({ api }: { api: Api }) {
  const [sub, setSub] = useState("list");
  const [editing, setEditing] = useState<any>(null);
  const tabs = [
    { key: "list", label: "Danh sách" },
    { key: "create", label: editing ? "Sửa" : "Tạo mới" },
    { key: "stats", label: "Thống kê" },
  ];
  return (
    <PageShell title="Autoresponder" icon={IC.zap} tone="teal" tabs={tabs} active={sub}
      onTab={(k) => { setSub(k); if (k === "list") setEditing(null); }}>
      {sub === "list" && <ArListTab api={api} onEdit={(row) => { setEditing(row); setSub("create"); }} />}
      {sub === "create" && (
        <ArFormTab api={api} initial={editing} onDone={() => { setEditing(null); setSub("list"); }} />
      )}
      {sub === "stats" && <ArStatsTab api={api} />}
    </PageShell>
  );
}

function ArListTab({ api, onEdit }: { api: Api; onEdit: (row: any) => void }) {
  const notify = useNotify();
  const [rows, setRows] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/autoresponder");
      setRows(d.responders || []);
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api, notify]);
  useEffect(() => { void load(); }, [load]);

  const act = async (path: string, body: Record<string, unknown>, msg: string) => {
    setBusy(true);
    try {
      await api(path, { method: "POST", body: JSON.stringify(body) });
      notify(msg);
      setConfirmDel(null);
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };

  if (!rows) return <p className="text-sm text-slate-500">Đang tải Autoresponder…</p>;
  return (
    <div>
      <p className="mb-3 text-[13px] leading-5 text-slate-500">
        Bot tự phản hồi khi tin nhắn khách khớp từ khoá. Một tin chỉ bắn một Autoresponder — độ ưu tiên cao nhất thắng.
        Tin @mention bot vẫn do Chat AI trả lời, Autoresponder không chen vào.
      </p>
      {rows.length === 0 && <p className="text-sm text-slate-500">Chưa có Autoresponder nào. Sang tab Tạo mới để tạo.</p>}
      <div className="space-y-2.5">
        {rows.map((row) => (
          <div key={row.id} className={cardCls}>
            <div className="flex items-start gap-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px] font-bold" style={{ color: INK }}>{row.name}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Pill tone={row.enabled ? "green" : "slate"}>{row.enabled ? "Đang bật" : "Đã tắt"}</Pill>
                  <Pill tone="blue">{AR_MATCH_LABEL[row.matchType] || row.matchType}</Pill>
                  <Pill tone="violet">Ưu tiên {row.priority}</Pill>
                  <Pill tone="amber">Đã bắn {row.triggerCount} lượt</Pill>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-5 text-slate-500">
                  {row.matchType === "ANY"
                    ? "Kích hoạt với mọi tin nhắn."
                    : `Từ khoá: ${(row.triggers || []).join(" · ") || "—"}`}
                </p>
                {row.lastTriggeredAt && (
                  <p className="mt-0.5 text-[11.5px] text-slate-400">Lần gần nhất: {arFmtDt(row.lastTriggeredAt)}</p>
                )}
              </div>
              <button
                disabled={busy}
                onClick={() => void act("/api/activity/admin/autoresponder/toggle", { id: row.id, enabled: !row.enabled }, row.enabled ? `Đã tắt "${row.name}".` : `Đã bật "${row.name}".`)}
                aria-label={row.enabled ? "Tắt" : "Bật"}
                className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50"
                style={{ background: row.enabled ? "#22C55E" : "#CBD5E1" }}
              >
                <span className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all" style={{ left: row.enabled ? 22 : 2 }} />
              </button>
            </div>
            {confirmDel === row.id ? (
              <div className="mt-3 rounded-xl bg-red-50 p-3 ring-1 ring-red-100">
                <p className="text-[13px] font-bold text-red-700">Xoá Autoresponder "{row.name}"?</p>
                <p className="mt-0.5 text-xs leading-5 text-red-500">Toàn bộ lịch sử kích hoạt của mục này cũng bị xoá. Không hoàn tác được.</p>
                <div className="mt-2 flex gap-2">
                  <button disabled={busy} onClick={() => void act("/api/activity/admin/autoresponder/remove", { id: row.id }, `Đã xoá "${row.name}".`)} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-extrabold text-white disabled:opacity-50">Xoá hẳn</button>
                  <button disabled={busy} onClick={() => setConfirmDel(null)} className="flex-1 rounded-lg bg-white py-2 text-sm font-bold text-slate-600 ring-1 ring-slate-200">Huỷ</button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                <button disabled={busy} onClick={() => onEdit(row)} className="flex-1 rounded-lg bg-slate-100 py-2 text-[13px] font-bold text-slate-700 disabled:opacity-50">Sửa</button>
                <button disabled={busy} onClick={() => void act("/api/activity/admin/autoresponder/duplicate", { id: row.id }, `Đã nhân bản "${row.name}" (bản sao đang tắt).`)} className="flex-1 rounded-lg bg-slate-100 py-2 text-[13px] font-bold text-slate-700 disabled:opacity-50">Nhân bản</button>
                <button disabled={busy} onClick={() => setConfirmDel(row.id)} className="flex-1 rounded-lg bg-red-50 py-2 text-[13px] font-bold text-red-600 disabled:opacity-50">Xoá</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function ArFormTab({ api, initial, onDone }: { api: Api; initial: any; onDone: () => void }) {
  const notify = useNotify();
  const dir = useDiscordDirectory(api);
  const [f, setF] = useState<ArForm>(() => (initial ? arConfigToForm(initial) : arEmptyForm()));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ArForm>(k: K, v: ArForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const setResp = (i: number, patch: Partial<ArRespForm>) =>
    setF((p) => ({ ...p, responses: p.responses.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));

  const save = async () => {
    setBusy(true);
    try {
      await api("/api/activity/admin/autoresponder/save", { method: "POST", body: JSON.stringify(arFormToPayload(f)) });
      notify(initial ? `Đã lưu Autoresponder "${f.name}".` : `Đã tạo Autoresponder "${f.name}".`);
      onDone();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      {/* ---- Khối 1: Trigger ---- */}
      <div className={cardCls}>
        <SecTitle>1 · Điều kiện kích hoạt (Trigger)</SecTitle>
        <div className="mt-3 space-y-3">
          <div>
            <label className={labelCls}>Tên Autoresponder</label>
            <input className={inputCls} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="vd: Hỏi giá CapCut" maxLength={120} />
          </div>
          <div>
            <label className={labelCls}>Loại khớp</label>
            <select className={inputCls} value={f.matchType} onChange={(e) => set("matchType", e.target.value)}>
              {Object.entries(AR_MATCH_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          {f.matchType !== "ANY" && (
            <div>
              <label className={labelCls}>Từ khoá kích hoạt (tối đa 20)</label>
              <div className="space-y-2">
                {f.triggers.map((t, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      className={inputCls}
                      value={t}
                      onChange={(e) => set("triggers", f.triggers.map((x, j) => (j === i ? e.target.value : x)))}
                      placeholder={f.matchType === "REGEX" ? "vd: giá\\s+capcut" : "vd: giá capcut"}
                    />
                    <button
                      onClick={() => set("triggers", f.triggers.length > 1 ? f.triggers.filter((_, j) => j !== i) : [""])}
                      className="shrink-0 rounded-xl bg-red-50 px-3 text-sm font-bold text-red-600"
                      aria-label="Xoá từ khoá"
                    >✕</button>
                  </div>
                ))}
              </div>
              <button
                onClick={() => f.triggers.length < 20 && set("triggers", [...f.triggers, ""])}
                className="mt-2 rounded-lg bg-slate-100 px-3 py-1.5 text-[12.5px] font-bold text-slate-700"
              >+ Thêm từ khoá</button>
              {f.matchType === "REGEX" && <p className="mt-1.5 text-[11.5px] leading-4 text-slate-400">Mỗi dòng là một biểu thức chính quy; biểu thức sai sẽ bị chặn khi lưu.</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Độ ưu tiên (cao thắng)</label>
              <input type="number" className={inputCls} value={f.priority} onChange={(e) => set("priority", Number(e.target.value))} />
            </div>
            <div className="flex flex-col justify-end gap-2 pb-1">
              <ArCheck checked={f.caseSensitive} onChange={(v) => set("caseSensitive", v)}>Phân biệt hoa / thường</ArCheck>
              <ArCheck checked={f.enabled} onChange={(v) => set("enabled", v)}>Đang bật</ArCheck>
            </div>
          </div>
        </div>
      </div>

      {/* ---- Khối 2: Response ---- */}
      <div className={cardCls}>
        <SecTitle>2 · Nội dung phản hồi</SecTitle>
        <p className="mt-1.5 text-[12px] leading-5 text-slate-400">
          Token động trong nội dung: {"{user}"} = mention người gửi · {"{channel}"} = mention kênh · {"{server}"} = tên server.
          Tuỳ chọn menu chọn sẽ gửi phản hồi tương ứng khi khách chọn.
        </p>
        <div className="mt-2">
          <ArCheck checked={f.randomResponse} onChange={(v) => set("randomResponse", v)}>Trả lời ngẫu nhiên 1 trong các phản hồi (tắt = luôn dùng phản hồi đầu tiên)</ArCheck>
        </div>
        <div className="mt-3 space-y-3">
          {f.responses.map((r, i) => (
            <div key={i} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-extrabold uppercase tracking-wide text-slate-500">Phản hồi #{i + 1}</p>
                {f.responses.length > 1 && (
                  <button onClick={() => set("responses", f.responses.filter((_, j) => j !== i))} className="rounded-lg bg-red-50 px-2.5 py-1 text-[12px] font-bold text-red-600">Xoá</button>
                )}
              </div>
              <div className="mt-2 space-y-2.5">
                <select className={inputCls} value={r.kind} onChange={(e) => setResp(i, { kind: e.target.value as "TEXT" | "EMBED" })}>
                  <option value="TEXT">Văn bản thường</option>
                  <option value="EMBED">Embed</option>
                </select>
                <div>
                  <label className={labelCls}>{r.kind === "EMBED" ? "Nội dung kèm (tuỳ chọn)" : "Nội dung"}</label>
                  <textarea className={inputCls} rows={3} value={r.content} onChange={(e) => setResp(i, { content: e.target.value })} placeholder="vd: Chào {user}, giá CapCut Pro hiện là 15.080đ…" maxLength={2000} />
                </div>
                {r.kind === "EMBED" && (
                  <div className="space-y-2.5">
                    <input className={inputCls} value={r.embedTitle} onChange={(e) => setResp(i, { embedTitle: e.target.value })} placeholder="Tiêu đề Embed" maxLength={256} />
                    <textarea className={inputCls} rows={3} value={r.embedDescription} onChange={(e) => setResp(i, { embedDescription: e.target.value })} placeholder="Mô tả Embed" maxLength={4000} />
                    <div className="flex items-center gap-2">
                      <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(r.embedColor) ? r.embedColor : "#3666CC"} onChange={(e) => setResp(i, { embedColor: e.target.value })} className="h-10 w-12 shrink-0 rounded-lg ring-1 ring-slate-200" />
                      <input className={inputCls} value={r.embedColor} onChange={(e) => setResp(i, { embedColor: e.target.value })} placeholder="#3666CC" maxLength={16} />
                    </div>
                    <div className="flex items-center gap-2">
                      <input className={inputCls} value={r.embedImageUrl} onChange={(e) => setResp(i, { embedImageUrl: e.target.value })} placeholder="Ảnh lớn — bấm Tải ảnh lên" />
                      <ImgUpBtn api={api} onUrl={(u) => setResp(i, { embedImageUrl: u })} />
                    </div>
                    <div className="flex items-center gap-2">
                      <input className={inputCls} value={r.embedThumbnailUrl} onChange={(e) => setResp(i, { embedThumbnailUrl: e.target.value })} placeholder="Thumbnail — bấm Tải ảnh lên" />
                      <ImgUpBtn api={api} onUrl={(u) => setResp(i, { embedThumbnailUrl: u })} />
                    </div>
                    <input className={inputCls} value={r.embedFooter} onChange={(e) => setResp(i, { embedFooter: e.target.value })} placeholder="Footer Embed" maxLength={2048} />
                  </div>
                )}
                <div>
                  <label className={labelCls}>Nút liên kết URL (tối đa 5)</label>
                  <div className="space-y-2">
                    {r.buttons.map((b, bi) => (
                      <div key={bi} className="flex gap-2">
                        <input className={inputCls} value={b.label} onChange={(e) => setResp(i, { buttons: r.buttons.map((x, j) => (j === bi ? { ...x, label: e.target.value } : x)) })} placeholder="Nhãn nút" maxLength={80} />
                        <input className={inputCls} value={b.url} onChange={(e) => setResp(i, { buttons: r.buttons.map((x, j) => (j === bi ? { ...x, url: e.target.value } : x)) })} placeholder="https://…" />
                        <button onClick={() => setResp(i, { buttons: r.buttons.filter((_, j) => j !== bi) })} className="shrink-0 rounded-xl bg-red-50 px-3 text-sm font-bold text-red-600" aria-label="Xoá nút">✕</button>
                      </div>
                    ))}
                  </div>
                  {r.buttons.length < 5 && (
                    <button onClick={() => setResp(i, { buttons: [...r.buttons, { label: "", url: "" }] })} className="mt-2 rounded-lg bg-slate-100 px-3 py-1.5 text-[12.5px] font-bold text-slate-700">+ Thêm nút</button>
                  )}
                </div>
                <div>
                  <ArCheck checked={r.selectOn} onChange={(v) => setResp(i, { selectOn: v })}>Kèm menu chọn (khách chọn → bot gửi phản hồi tương ứng)</ArCheck>
                  {r.selectOn && (
                    <div className="mt-2 space-y-2">
                      <input className={inputCls} value={r.selectPlaceholder} onChange={(e) => setResp(i, { selectPlaceholder: e.target.value })} placeholder="Chữ gợi ý trên menu (tuỳ chọn)" maxLength={150} />
                      {r.selectOptions.map((o, oi) => (
                        <div key={oi} className="flex gap-2">
                          <input className={inputCls} value={o.label} onChange={(e) => setResp(i, { selectOptions: r.selectOptions.map((x, j) => (j === oi ? { ...x, label: e.target.value } : x)) })} placeholder="Nhãn mục chọn" maxLength={100} />
                          <select className="w-[118px] shrink-0 rounded-xl border border-[#DFE5EE] bg-white px-2 py-2.5 text-sm text-slate-800 outline-none" value={o.responseIndex} onChange={(e) => setResp(i, { selectOptions: r.selectOptions.map((x, j) => (j === oi ? { ...x, responseIndex: Number(e.target.value) } : x)) })}>
                            {f.responses.map((_, ri) => <option key={ri} value={ri}>Phản hồi #{ri + 1}</option>)}
                          </select>
                          <button onClick={() => setResp(i, { selectOptions: r.selectOptions.filter((_, j) => j !== oi) })} className="shrink-0 rounded-xl bg-red-50 px-3 text-sm font-bold text-red-600" aria-label="Xoá mục chọn">✕</button>
                        </div>
                      ))}
                      {r.selectOptions.length < 25 && (
                        <button onClick={() => setResp(i, { selectOptions: [...r.selectOptions, { label: "", responseIndex: 0 }] })} className="rounded-lg bg-slate-100 px-3 py-1.5 text-[12.5px] font-bold text-slate-700">+ Thêm mục chọn</button>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <ArCheck checked={r.mentionUser} onChange={(v) => setResp(i, { mentionUser: v })}>Mention (ping) người gửi</ArCheck>
                  <div>
                    <label className={labelCls}>Mention role (chọn từ danh sách)</label>
                    <DirRoleMulti dir={dir} values={r.mentionRoleIds} onChange={(v) => setResp(i, { mentionRoleIds: v })} ariaLabel="Role được mention" emptyHint="Để trống = không mention role nào." />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
        {f.responses.length < 10 && (
          <button onClick={() => set("responses", [...f.responses, arEmptyResponse()])} className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-[13px] font-bold text-slate-700">+ Thêm phản hồi</button>
        )}
      </div>

      {/* ---- Khối 3: Điều kiện nâng cao ---- */}
      <div className={cardCls}>
        <SecTitle>3 · Điều kiện nâng cao</SecTitle>
        <div className="mt-3 space-y-3">
          <div>
            <label className={labelCls}>Chỉ hoạt động ở kênh (chọn từ danh sách)</label>
            <DirChannelMulti dir={dir} values={f.channelIds} onChange={(v) => set("channelIds", v)} ariaLabel="Kênh áp dụng" />
          </div>
          <div>
            <label className={labelCls}>Chỉ với role (chọn từ danh sách)</label>
            <DirRoleMulti dir={dir} values={f.roleIds} onChange={(v) => set("roleIds", v)} ariaLabel="Role áp dụng" emptyHint="Để trống = mọi người." />
          </div>
          <div className="flex flex-col gap-2">
            <ArCheck checked={f.ticketOnly} onChange={(v) => set("ticketOnly", v)}>Chỉ hoạt động trong kênh ticket</ArCheck>
            <ArCheck checked={f.ignoreStaff} onChange={(v) => set("ignoreStaff", v)}>Bỏ qua Admin / Staff</ArCheck>
            <ArCheck checked={f.ignoreBots} onChange={(v) => set("ignoreBots", v)}>Bỏ qua tin nhắn từ bot khác</ArCheck>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Giới hạn / người (0 = ∞)</label>
              <input type="number" min={0} className={inputCls} value={f.perUserLimit} onChange={(e) => set("perUserLimit", Number(e.target.value))} />
            </div>
            <div>
              <label className={labelCls}>Cooldown (giây)</label>
              <input type="number" min={0} className={inputCls} value={f.cooldownSec} onChange={(e) => set("cooldownSec", Number(e.target.value))} />
            </div>
            <div>
              <label className={labelCls}>Trần tổng lượt (0 = ∞)</label>
              <input type="number" min={0} className={inputCls} value={f.maxTriggers} onChange={(e) => set("maxTriggers", Number(e.target.value))} />
            </div>
            <div>
              <label className={labelCls}>Chờ trước khi gửi (giây, ≤60)</label>
              <input type="number" min={0} max={60} className={inputCls} value={f.delaySec} onChange={(e) => set("delaySec", Number(e.target.value))} />
            </div>
            <div>
              <label className={labelCls}>Hoạt động từ (giờ VN)</label>
              <input type="time" className={inputCls} value={f.activeFrom} onChange={(e) => set("activeFrom", e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Đến (để trống cả hai = cả ngày)</label>
              <input type="time" className={inputCls} value={f.activeTo} onChange={(e) => set("activeTo", e.target.value)} />
            </div>
          </div>
        </div>
      </div>

      {/* ---- Khối 4: Nâng cao ---- */}
      <div className={cardCls}>
        <SecTitle>4 · Cách gửi</SecTitle>
        <div className="mt-3 flex flex-col gap-2">
          <ArCheck checked={f.replyMode} onChange={(v) => set("replyMode", v)}>Reply trực tiếp vào tin của khách</ArCheck>
          <ArCheck checked={f.dmMode} onChange={(v) => set("dmMode", v)}>Gửi qua DM thay vì tại kênh (thắng reply)</ArCheck>
          <ArCheck checked={f.deleteTrigger} onChange={(v) => set("deleteTrigger", v)}>Xoá tin kích hoạt sau khi phản hồi</ArCheck>
        </div>
      </div>

      <button disabled={busy || !f.name.trim()} onClick={() => void save()} className={btnCls} style={{ background: BRAND }}>
        {busy ? "Đang lưu…" : initial ? "Lưu Autoresponder" : "Tạo Autoresponder"}
      </button>
    </div>
  );
}

function ArStatsTab({ api }: { api: Api }) {
  const notify = useNotify();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api("/api/activity/admin/autoresponder/analytics")
      .then(setData)
      .catch((e: any) => notify(String(e.message || e), true));
  }, [api, notify]);

  if (!data) return <p className="text-sm text-slate-500">Đang tải thống kê…</p>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        <div className={cardCls}>
          <p className="text-[10.5px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Lượt đã gửi</p>
          <p className="mt-1 text-[24px] font-extrabold" style={{ color: INK }}>{data.totalSent ?? 0}</p>
        </div>
        <div className={cardCls}>
          <p className="text-[10.5px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Lượt gửi lỗi</p>
          <p className="mt-1 text-[24px] font-extrabold" style={{ color: INK }}>{data.totalFailed ?? 0}</p>
        </div>
      </div>

      <div className={cardCls}>
        <SecTitle>Theo từng Autoresponder</SecTitle>
        <div className="mt-2 space-y-2">
          {(data.perResponder || []).length === 0 && <p className="text-sm text-slate-500">Chưa có dữ liệu.</p>}
          {(data.perResponder || []).map((r: any) => (
            <div key={r.id} className="flex items-center justify-between gap-2 border-b border-slate-50 pb-2 last:border-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-bold" style={{ color: INK }}>{r.name}</p>
                <p className="text-[11.5px] text-slate-400">{r.enabled ? "Đang bật" : "Đã tắt"}{r.lastTriggeredAt ? ` · gần nhất ${arFmtDt(r.lastTriggeredAt)}` : ""}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[14px] font-extrabold" style={{ color: INK }}>{r.sent} gửi</p>
                {r.failed > 0 && <p className="text-[11.5px] font-bold text-red-500">{r.failed} lỗi</p>}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        <div className={cardCls}>
          <SecTitle>Người kích hoạt nhiều nhất</SecTitle>
          <div className="mt-2 space-y-1.5">
            {(data.topUsers || []).length === 0 && <p className="text-sm text-slate-500">Chưa có lượt nào.</p>}
            {(data.topUsers || []).map((u: any) => (
              <div key={u.userId} className="flex items-center justify-between">
                <span className="font-mono text-[12px] text-slate-600">{u.userId}</span>
                <span className="text-[13px] font-extrabold" style={{ color: INK }}>{u.count}</span>
              </div>
            ))}
          </div>
        </div>
        <div className={cardCls}>
          <SecTitle>Kênh dùng nhiều nhất</SecTitle>
          <div className="mt-2 space-y-1.5">
            {(data.topChannels || []).length === 0 && <p className="text-sm text-slate-500">Chưa có lượt nào.</p>}
            {(data.topChannels || []).map((c: any) => (
              <div key={c.channelId} className="flex items-center justify-between">
                <span className="font-mono text-[12px] text-slate-600">#{c.channelId}</span>
                <span className="text-[13px] font-extrabold" style={{ color: INK }}>{c.count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={cardCls}>
        <SecTitle>Lịch sử kích hoạt gần nhất</SecTitle>
        <div className="mt-2 space-y-2.5">
          {(data.recent || []).length === 0 && <p className="text-sm text-slate-500">Chưa có lượt kích hoạt nào.</p>}
          {(data.recent || []).map((l: any) => (
            <div key={l.id} className="border-b border-slate-50 pb-2 last:border-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-[13px] font-bold" style={{ color: INK }}>{l.responderName}</p>
                <Pill tone={l.status === "SENT" ? "green" : "rose"}>{l.status === "SENT" ? "Đã gửi" : "Lỗi"}</Pill>
              </div>
              <p className="mt-0.5 line-clamp-2 text-[12px] leading-4 text-slate-500">{l.triggerText}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {arFmtDt(l.createdAt)} · user {l.userId} · kênh #{l.channelId}
              </p>
              {l.error && <p className="mt-0.5 line-clamp-2 text-[11.5px] font-semibold text-red-500">{l.error}</p>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ----- Mã giảm giá (Phase H) — mã của shop, khách nhập khi đặt
 * hàng qua Discord. Dữ liệu qua lõi channel-promo dùng chung với
 * bot /coupon — tạo ở đây thì đơn Discord áp được ngay. ----- */

function PromoPage({ api }: { api: Api }) {
  const [sub, setSub] = useState("list");
  const tabs = [{ key: "list", label: "Danh sách" }, { key: "history", label: "Lịch sử" }];
  return (
    <PageShell title="Mã giảm giá" icon={IC.tag} tone="violet" tabs={tabs} active={sub} onTab={setSub}>
      {sub === "list" ? <PromoListTab api={api} /> : <PromoUsageTab api={api} />}
    </PageShell>
  );
}

function PromoListTab({ api }: { api: Api }) {
  const [codes, setCodes] = useState<any[] | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [originalCode, setOriginalCode] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [type, setType] = useState<"PERCENT" | "FIXED">("PERCENT");
  const [value, setValue] = useState("10");
  const [minOrder, setMinOrder] = useState("");
  const [maxDiscount, setMaxDiscount] = useState("");
  const [usageLimit, setUsageLimit] = useState("");
  const [days, setDays] = useState("");
  const [scope, setScope] = useState("PREMIUM");
  const [isPublic, setIsPublic] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const notify = useNotify();
  const load = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/promo");
      setCodes(d.codes);
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  const resetForm = () => {
    setOriginalCode(null); setCode(""); setType("PERCENT"); setValue("10");
    setMinOrder(""); setMaxDiscount(""); setUsageLimit(""); setDays(""); setScope("PREMIUM"); setIsPublic(false); setShowForm(false);
  };
  const startEdit = (c: any) => {
    setOriginalCode(c.code); setCode(c.code); setType(c.type);
    setValue(String(c.value));
    setMinOrder(c.minOrder ? String(c.minOrder) : "");
    setMaxDiscount(c.maxDiscount ? String(c.maxDiscount) : "");
    setUsageLimit(c.usageLimit ? String(c.usageLimit) : "");
    setDays(""); setScope(c.scope || "PREMIUM"); setIsPublic(!!c.isPublic); setShowForm(true);
  };
  const save = async () => {
    setBusy(true);
    try {
      await api("/api/activity/admin/promo/save", {
        method: "POST",
        body: JSON.stringify({
          originalCode: originalCode ?? undefined, code, type, value: Number(value),
          minOrder: minOrder === "" ? undefined : Number(minOrder),
          maxDiscount: maxDiscount === "" ? undefined : Number(maxDiscount),
          usageLimit: usageLimit === "" ? null : Number(usageLimit),
          days: days === "" ? undefined : Number(days),
          scope,
          isPublic,
        }),
      });
      notify(originalCode ? `Đã lưu mã ${code.toUpperCase()}.` : `Đã tạo mã ${code.toUpperCase()} — khách đặt qua Discord dùng được ngay.`);
      resetForm();
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const toggle = async (c: any) => {
    setBusy(true);
    try {
      await api("/api/activity/admin/promo/toggle", { method: "POST", body: JSON.stringify({ code: c.code, kind: c.active ? "disable" : "enable" }) });
      notify(c.active ? `Đã tắt mã ${c.code}.` : `Đã bật mã ${c.code}.`);
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const del = async (codeStr: string) => {
    setBusy(true);
    try {
      await api("/api/activity/admin/promo/delete", { method: "POST", body: JSON.stringify({ code: codeStr }) });
      notify(`Đã xoá mã ${codeStr}.`);
      setConfirmDel(null);
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  if (!codes) return <p className="text-sm text-slate-500">Đang tải mã giảm giá…</p>;
  return (
    <div>
      <p className="mb-3 text-[13px] leading-5 text-slate-500">Mã giảm giá của shop — khách nhập mã khi đặt hàng qua Discord để được giảm. Tạo ở đây là dùng được ngay.</p>
      {!showForm && (
        <button onClick={() => { resetForm(); setShowForm(true); }} className={btnCls} style={{ background: BRAND }}>+ Tạo mã giảm giá</button>
      )}
      {showForm && (
        <div className={cardCls}>
          <p className="text-sm font-extrabold text-slate-800">{originalCode ? `Sửa mã ${originalCode}` : "Tạo mã giảm giá"}</p>
          <div className="mt-2 space-y-2">
            <div>
              <label className={labelCls}>Mã (chữ/số, tự viết hoa)</label>
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={32} placeholder="vd: SALE10" className={inputCls} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Kiểu giảm</label>
                <div className="flex gap-2">
                  <button onClick={() => setType("PERCENT")} className={`flex-1 rounded-xl py-2.5 text-[13px] font-bold ${type === "PERCENT" ? "text-white" : "bg-white text-slate-600 ring-1 ring-[#E7ECF3]"}`} style={type === "PERCENT" ? { background: BRAND } : undefined}>% giảm</button>
                  <button onClick={() => setType("FIXED")} className={`flex-1 rounded-xl py-2.5 text-[13px] font-bold ${type === "FIXED" ? "text-white" : "bg-white text-slate-600 ring-1 ring-[#E7ECF3]"}`} style={type === "FIXED" ? { background: BRAND } : undefined}>Số tiền</button>
                </div>
              </div>
              <div>
                <label className={labelCls}>{type === "PERCENT" ? "Giá trị % (1–100)" : "Số tiền giảm (VNĐ)"}</label>
                <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" className={inputCls} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Đơn tối thiểu (VNĐ, trống = 0)</label>
                <input value={minOrder} onChange={(e) => setMinOrder(e.target.value)} inputMode="decimal" className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Giảm tối đa (VNĐ, chỉ %)</label>
                <input value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} inputMode="decimal" className={inputCls} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Giới hạn lượt dùng (trống = không hạn)</label>
                <input value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} inputMode="numeric" className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>{originalCode ? "Hạn dùng: số ngày từ hôm nay (trống = giữ nguyên, 0 = bỏ hạn)" : "Hạn dùng: số ngày (trống = không hạn)"}</label>
                <input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" className={inputCls} />
              </div>
            </div>
            <div>
              <label className={labelCls}>Áp dụng cho</label>
              <div className="flex gap-2">
                {([["ALL", "Mọi đơn"], ["PREMIUM", "Premium"], ["DECOR", "Trang trí"]] as const).map(([val, lab]) => (
                  <button key={val} onClick={() => setScope(val)} className={`flex-1 rounded-xl py-2.5 text-[13px] font-bold ${scope === val ? "text-white" : "bg-white text-slate-600 ring-1 ring-[#E7ECF3]"}`} style={scope === val ? { background: BRAND } : undefined}>{lab}</button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600">
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="h-4 w-4 accent-blue-600" />
              Mã công khai (khách tự thấy được)
            </label>
            <div className="flex gap-2">
              <button disabled={busy} onClick={() => void save()} className="flex-1 rounded-xl py-3 text-[15px] font-extrabold text-white disabled:opacity-50" style={{ background: BRAND }}>{originalCode ? "Lưu thay đổi" : "Tạo mã"}</button>
              <button disabled={busy} onClick={resetForm} className="rounded-xl bg-white px-4 py-3 text-[15px] font-bold text-slate-600 ring-1 ring-slate-300 disabled:opacity-50">Huỷ</button>
            </div>
          </div>
        </div>
      )}
      <div className="mt-3 space-y-3">
        {codes.map((c) => (
          <div key={c.id} className={cardCls}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-sm font-extrabold tracking-wide text-slate-800">{c.code}</p>
                <p className="mt-1 text-[13px] text-slate-500">
                  {c.type === "PERCENT" ? <>Giảm <b className="text-rose-600">{c.value}%</b>{c.maxDiscount ? <> (tối đa {vnd(c.maxDiscount)})</> : ""}</> : <>Giảm <b className="text-rose-600">{vnd(c.value)}</b></>}
                  {c.minOrder ? <> · đơn từ {vnd(c.minOrder)}</> : ""}
                </p>
                <p className="mt-0.5 text-[13px] text-slate-500">
                  Đã dùng {c.usedCount}{c.usageLimit ? `/${c.usageLimit}` : ""} lượt{c.endsAt ? ` · hết hạn ${dt(c.endsAt)}` : " · không hết hạn"}{c.isPublic ? " · công khai" : ""} · {c.scope === "DECOR" ? "chỉ Trang trí" : c.scope === "ALL" ? "mọi đơn" : c.scope === "BOOST" ? "chỉ Boost" : "chỉ Premium"}
                </p>
              </div>
              <Pill tone={c.active ? "green" : "slate"}>{c.active ? "Đang bật" : "Đang tắt"}</Pill>
            </div>
            <div className="mt-2 flex gap-2">
              <button disabled={busy} onClick={() => startEdit(c)} className="flex-1 rounded-lg bg-white py-2 text-xs font-bold ring-1 ring-slate-300 disabled:opacity-50" style={{ color: BRAND }}>Sửa</button>
              <button disabled={busy} onClick={() => void toggle(c)} className="flex-1 rounded-lg bg-white py-2 text-xs font-bold text-slate-600 ring-1 ring-slate-300 disabled:opacity-50">{c.active ? "Tắt" : "Bật"}</button>
              {confirmDel !== c.code ? (
                <button disabled={busy} onClick={() => setConfirmDel(c.code)} className="flex-1 rounded-lg bg-rose-50 py-2 text-xs font-bold text-rose-600 ring-1 ring-rose-200 disabled:opacity-50">Xoá</button>
              ) : (
                <button disabled={busy} onClick={() => void del(c.code)} className="flex-1 rounded-lg bg-rose-600 py-2 text-xs font-bold text-white disabled:opacity-50">Xác nhận xoá</button>
              )}
            </div>
          </div>
        ))}
        {!codes.length && <p className="text-sm text-slate-500">Chưa có mã giảm giá nào.</p>}
      </div>
    </div>
  );
}

/** Tab Lịch sử trang Mã giảm giá: các đơn Discord đã dùng mã. */
function PromoUsageTab({ api }: { api: Api }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    api("/api/activity/admin/promo/usage")
      .then((d) => { if (alive) setRows(d.rows); })
      .catch((e: any) => { if (alive) setErr(String(e.message || e)); });
    return () => { alive = false; };
  }, [api]);
  if (err) return <Notice msg={err} err />;
  if (!rows) return <p className="text-sm text-slate-500">Đang tải lịch sử…</p>;
  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-5 text-slate-500">Các đơn đặt qua Discord đã dùng mã giảm giá gần đây (chỉ xem).</p>
      {rows.map((r) => (
        <div key={r.id} className={cardCls}>
          <div className="flex items-start justify-between gap-2">
            <p className="font-mono text-sm font-extrabold text-slate-800">{r.orderCode}</p>
            <p className="shrink-0 text-xs text-slate-400">{dt(r.createdAt)}</p>
          </div>
          <p className="mt-1 text-[13px] text-slate-500">
            Mã <b className="font-mono text-slate-700">{r.promoCode}</b> · giảm <b className="text-rose-600">{vnd(r.discount)}</b> · tổng đơn {vnd(r.total)} · {ORDER_STATUS_LABEL[r.status] || r.status}
          </p>
          <p className="mt-0.5 text-[13px] text-slate-500">{r.customer}{r.discordUserId ? <> · <span className="font-mono text-xs">{r.discordUserId}</span></> : ""}</p>
        </div>
      ))}
      {!rows.length && <p className="text-sm text-slate-500">Chưa có đơn nào dùng mã giảm giá.</p>}
    </div>
  );
}

/* ---------------- Sticky (Tín lệnh 2026-11-28) ----------------
 * Trang riêng 2 tab: Danh sách (mọi sticky: kênh, loại, tóm tắt,
 * bật/tắt tạm, sửa, xoá) | Tạo mới (form theo loại như dashboard).
 * Dữ liệu là setting discord_stickies DÙNG CHUNG với bot +
 * dashboard — sửa ở đây bot áp dụng ở lần ghim kế tiếp. */

function StickyPage({ api }: { api: Api }) {
  const [sub, setSub] = useState("list");
  const [editing, setEditing] = useState<any>(null);
  const tabs = [{ key: "list", label: "Danh sách" }, { key: "create", label: editing ? "Sửa sticky" : "Tạo mới" }];
  return (
    <PageShell title="Sticky" icon={IC.pin} tone="slate" tabs={tabs} active={sub} onTab={(k) => { setSub(k); if (k === "list") setEditing(null); }}>
      {sub === "list" ? (
        <StickyListTab api={api} onEdit={(row) => { setEditing(row); setSub("create"); }} />
      ) : (
        <StickyFormTab
          api={api}
          initial={editing}
          onDone={() => { setEditing(null); setSub("list"); }}
        />
      )}
    </PageShell>
  );
}

function StickyListTab({ api, onEdit }: { api: Api; onEdit: (row: any) => void }) {
  const notify = useNotify();
  const [rows, setRows] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/stickies");
      setRows(d.rows || []);
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api, notify]);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (row: any) => {
    setBusy(true);
    try {
      await api("/api/activity/admin/sticky/toggle", { method: "POST", body: JSON.stringify({ channelId: row.channelId, off: !row.off }) });
      notify(row.off ? `Đã bật lại sticky kênh ${row.channelId}.` : `Đã tắt tạm sticky kênh ${row.channelId} — bot sẽ ngừng ghim lại.`);
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const del = async (channelId: string) => {
    setBusy(true);
    try {
      await api("/api/activity/admin/sticky/delete", { method: "POST", body: JSON.stringify({ channelId }) });
      notify(`Đã xoá sticky của kênh ${channelId}.`);
      setConfirmDel(null);
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };

  if (!rows) return <p className="text-sm text-slate-500">Đang tải sticky…</p>;
  return (
    <div>
      <p className="mb-3 text-[13px] leading-5 text-slate-500">Tin ghim ở cuối kênh — bot tự đăng lại khi có tin nhắn mới chen vào. Xoá sticky thì bot ngừng ghim; tin cũ đã đăng trong kênh không tự biến mất.</p>
      {rows.length === 0 && <p className="text-sm text-slate-500">Chưa có kênh nào có sticky. Sang tab Tạo mới để tạo.</p>}
      <div className="space-y-2.5">
        {rows.map((row) => (
          <div key={row.channelId} className={cardCls}>
            <div className="flex items-start gap-2.5">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[12.5px] font-bold" style={{ color: INK }}>#{row.channelId}</p>
                <p className="mt-0.5 line-clamp-2 text-[13px] leading-5 text-slate-600">{row.summary || "(trống)"}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Pill tone={row.kind === "embed" ? "blue" : "slate"}>{row.kind === "embed" ? "Embed" : "Tin nhắn"}</Pill>
                  {row.off
                    ? <Pill tone="rose">Đã tắt tạm</Pill>
                    : <Pill tone="green">Đang ghim</Pill>}
                  {!row.hasPosted && <Pill tone="amber">Chưa đăng lần nào</Pill>}
                </div>
              </div>
            </div>
            {confirmDel === row.channelId ? (
              <div className="mt-3 rounded-xl bg-red-50 p-3 ring-1 ring-red-100">
                <p className="text-[13px] font-bold text-red-700">Xoá sticky của kênh này?</p>
                <p className="mt-0.5 text-xs leading-5 text-red-500">Bot sẽ ngừng ghim lại. Tin sticky cũ trong kênh vẫn còn — xoá tay trong Discord nếu cần.</p>
                <div className="mt-2 flex gap-2">
                  <button disabled={busy} onClick={() => void del(row.channelId)} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-extrabold text-white disabled:opacity-50">Xoá hẳn</button>
                  <button onClick={() => setConfirmDel(null)} className="flex-1 rounded-lg bg-white py-2 text-sm font-bold text-slate-600 ring-1 ring-[#E7ECF3]">Huỷ</button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                <button disabled={busy} onClick={() => void toggle(row)} className="flex-1 rounded-lg bg-white py-2 text-[13px] font-bold text-slate-700 ring-1 ring-[#E7ECF3] disabled:opacity-50">{row.off ? "Bật lại" : "Tắt tạm"}</button>
                <button onClick={() => onEdit(row)} className="flex-1 rounded-lg bg-white py-2 text-[13px] font-bold ring-1 ring-[#E7ECF3]" style={{ color: BRAND }}>Sửa</button>
                <button onClick={() => setConfirmDel(row.channelId)} className="flex-1 rounded-lg bg-white py-2 text-[13px] font-bold text-red-600 ring-1 ring-red-100">Xoá</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function StickyFormTab({ api, initial, onDone }: { api: Api; initial: any; onDone: () => void }) {
  const notify = useNotify();
  const dir = useDiscordDirectory(api);
  const editing = !!initial;
  const [channelId, setChannelId] = useState(initial?.channelId || "");
  const [kind, setKind] = useState<"message" | "embed">(initial?.kind === "embed" ? "embed" : "message");
  const [content, setContent] = useState(initial?.content || "");
  const [embedTitle, setEmbedTitle] = useState(initial?.embed?.title || "");
  const [embedDescription, setEmbedDescription] = useState(initial?.embed?.description || "");
  const [embedColor, setEmbedColor] = useState(initial?.embed?.color !== undefined && initial?.embed?.color !== null ? `#${Number(initial.embed.color).toString(16).padStart(6, "0")}` : "");
  const [embedImage, setEmbedImage] = useState(initial?.embed?.image || "");
  const [embedFooter, setEmbedFooter] = useState(initial?.embed?.footer || "");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const d = await api("/api/activity/admin/sticky/save", {
        method: "POST",
        body: JSON.stringify({ channelId, kind, content, embedTitle, embedDescription, embedColor, embedImage, embedFooter }),
      });
      notify(d.created ? `Đã tạo sticky cho kênh ${d.channelId} — bot sẽ ghim khi có tin nhắn mới trong kênh.` : `Đã lưu sticky kênh ${d.channelId}.`);
      onDone();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };

  return (
    <div className={cardCls}>
      <p className="text-sm font-extrabold text-slate-800">{editing ? `Sửa sticky — kênh ${initial.channelId}` : "Tạo sticky mới"}</p>
      <div className="mt-3 space-y-2.5">
        <div>
          <p className={labelCls}>Kênh Discord</p>
          <DirChannelSelect dir={dir} value={channelId} onChange={setChannelId} disabled={editing} className={`${inputCls} disabled:bg-slate-50 disabled:text-slate-400`} ariaLabel="Kênh sticky" emptyLabel="— Chọn kênh —" />
        </div>
        <div>
          <p className={labelCls}>Thể loại</p>
          <div className="grid grid-cols-2 gap-2">
            {(["message", "embed"] as const).map((k) => (
              <button key={k} onClick={() => setKind(k)} className={`rounded-xl py-2.5 text-sm font-bold ring-1 ${kind === k ? "text-white" : "bg-white text-slate-600 ring-[#E7ECF3]"}`} style={kind === k ? { background: BRAND } : undefined}>
                {k === "message" ? "Tin nhắn" : "Embed"}
              </button>
            ))}
          </div>
        </div>
        {kind === "message" ? (
          <div>
            <p className={labelCls}>Nội dung (tối đa 1000 ký tự)</p>
            <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={4} maxLength={1000} className={inputCls} placeholder="Nội dung tin ghim…" />
          </div>
        ) : (
          <>
            <div>
              <p className={labelCls}>Tiêu đề embed</p>
              <input value={embedTitle} onChange={(e) => setEmbedTitle(e.target.value)} maxLength={256} className={inputCls} />
            </div>
            <div>
              <p className={labelCls}>Nội dung embed</p>
              <textarea value={embedDescription} onChange={(e) => setEmbedDescription(e.target.value)} rows={5} maxLength={4000} className={inputCls} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className={labelCls}>Màu viền (#rrggbb)</p>
                <input value={embedColor} onChange={(e) => setEmbedColor(e.target.value)} placeholder="#3866cc" className={`${inputCls} font-mono`} />
              </div>
              <div>
                <p className={labelCls}>Dòng cuối (footer)</p>
                <input value={embedFooter} onChange={(e) => setEmbedFooter(e.target.value)} maxLength={200} className={inputCls} />
              </div>
            </div>
            <div>
              <p className={labelCls}>Ảnh lớn (không bắt buộc)</p>
              <div className="flex items-center gap-2">
                <input value={embedImage} onChange={(e) => setEmbedImage(e.target.value)} placeholder="Bấm Tải ảnh lên" className={inputCls} />
                <ImgUpBtn api={api} onUrl={(u) => setEmbedImage(u)} />
              </div>
            </div>
          </>
        )}
      </div>
      <button onClick={() => void save()} disabled={busy} className={`${btnCls} mt-4`} style={{ background: BRAND }}>
        {busy ? "Đang lưu…" : editing ? "Lưu sticky" : "Tạo sticky"}
      </button>
      <p className="mt-2.5 text-xs leading-5 text-slate-400">Bot áp dụng khi có tin nhắn mới trong kênh (tự ghim lại ở cuối kênh).</p>
    </div>
  );
}

/* ---------------- Giveaway (Tín lệnh 2026-11-28) ----------------
 * Trang riêng 2 tab: Danh sách (đang chạy + form tạo mới + kết
 * thúc sớm + xem người tham gia) | Lịch sử (đã kết thúc + người
 * thắng + quay lại). Tạo mới đi qua hàng đợi
 * discord_giveaway_requests cho bot đăng — cùng cơ chế dashboard. */

function gaWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
}

function GiveawayPage({ api }: { api: Api }) {
  const [sub, setSub] = useState("list");
  const tabs = [{ key: "list", label: "Danh sách" }, { key: "history", label: "Lịch sử" }];
  return (
    <PageShell title="Giveaway" icon={IC.gift} tone="rose" tabs={tabs} active={sub} onTab={setSub}>
      {sub === "list" ? <GiveawayListTab api={api} /> : <GiveawayHistoryTab api={api} />}
    </PageShell>
  );
}

function GiveawayListTab({ api }: { api: Api }) {
  const notify = useNotify();
  const dir = useDiscordDirectory(api);
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState<number | null>(null);
  const [participants, setParticipants] = useState<Record<number, any[]>>({});
  const [prize, setPrize] = useState("");
  const [channelId, setChannelId] = useState("");
  const [duration, setDuration] = useState("1d");
  const [winnerCount, setWinnerCount] = useState("1");
  const [roleId, setRoleId] = useState("");
  const [requirement, setRequirement] = useState("");
  const [sponsor, setSponsor] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api("/api/activity/admin/giveaways"));
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api, notify]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    setBusy(true);
    try {
      const d = await api("/api/activity/admin/giveaway/create", {
        method: "POST",
        body: JSON.stringify({ prize, channelId, duration, winnerCount: Number(winnerCount) || 1, roleId, requirement, sponsor }),
      });
      notify(`Đã gửi yêu cầu giveaway "${d.prize}" — bot sẽ đăng tin trong ít giây.`);
      setPrize(""); setChannelId(""); setRoleId(""); setRequirement(""); setSponsor(""); setShowForm(false);
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const endEarly = async (g: any) => {
    setBusy(true);
    try {
      await api("/api/activity/admin/giveaway/end", { method: "POST", body: JSON.stringify({ id: g.id }) });
      notify(`Đã kết thúc sớm giveaway "${g.prize}" — bot sẽ rút thăm và công bố ngay.`);
      setConfirmEnd(null);
      void load();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };
  const viewParticipants = async (g: any) => {
    if (participants[g.id]) { setParticipants((p) => { const n = { ...p }; delete n[g.id]; return n; }); return; }
    try {
      const d = await api(`/api/activity/admin/giveaway/participants?id=${g.id}`);
      setParticipants((p) => ({ ...p, [g.id]: d.rows || [] }));
    } catch (e: any) { notify(String(e.message || e), true); }
  };

  if (!data) return <p className="text-sm text-slate-500">Đang tải giveaway…</p>;
  return (
    <div>
      <p className="mb-3 text-[13px] leading-5 text-slate-500">Khách bấm emoji bên dưới tin giveaway để tham gia. Bot tự rút thăm khi tới giờ — tạo ở đây bot đăng ngay như tạo ở dashboard.</p>
      {(data.pending || []).map((p: any, i: number) => (
        <div key={i} className="mb-2.5 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-100">
          <p className="text-[13px] font-bold text-amber-700">Đang chờ bot đăng: {p.prize}</p>
          <p className="text-xs text-amber-500">Kênh #{p.channelId} · {p.winnerCount} người thắng — tải lại sau vài giây để xem.</p>
        </div>
      ))}
      {!showForm && (
        <button onClick={() => setShowForm(true)} className={btnCls} style={{ background: BRAND }}>+ Tạo giveaway</button>
      )}
      {showForm && (
        <div className={cardCls}>
          <p className="text-sm font-extrabold text-slate-800">Tạo giveaway mới</p>
          <div className="mt-2.5 space-y-2.5">
            <div>
              <p className={labelCls}>Giải thưởng</p>
              <input value={prize} onChange={(e) => setPrize(e.target.value)} maxLength={200} className={inputCls} placeholder="VD: CapCut Pro 1 tháng" />
            </div>
            <div>
              <p className={labelCls}>Kênh đăng</p>
              <DirChannelSelect dir={dir} value={channelId} onChange={setChannelId} className={inputCls} ariaLabel="Kênh đăng giveaway" emptyLabel="— Chọn kênh —" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className={labelCls}>Thời lượng</p>
                <input value={duration} onChange={(e) => setDuration(e.target.value)} className={inputCls} placeholder="30m · 2h · 1d · 1d12h" />
              </div>
              <div>
                <p className={labelCls}>Số người thắng</p>
                <input value={winnerCount} onChange={(e) => setWinnerCount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={inputCls} />
              </div>
            </div>
            <div>
              <p className={labelCls}>Role bắt buộc (không bắt buộc)</p>
              <DirRoleSelect dir={dir} value={roleId} onChange={setRoleId} className={inputCls} ariaLabel="Role bắt buộc giveaway" emptyLabel="— Ai cũng tham gia được —" />
            </div>
            <div>
              <p className={labelCls}>Yêu cầu tham gia (không bắt buộc)</p>
              <input value={requirement} onChange={(e) => setRequirement(e.target.value)} maxLength={300} className={inputCls} placeholder="VD: Có role VIP, theo dõi kênh…" />
            </div>
            <div>
              <p className={labelCls}>Nhà tài trợ (không bắt buộc)</p>
              <input value={sponsor} onChange={(e) => setSponsor(e.target.value)} maxLength={200} className={inputCls} placeholder="Trống = người tạo giveaway" />
            </div>
          </div>
          <div className="mt-3.5 flex gap-2">
            <button onClick={() => void create()} disabled={busy} className="flex-1 rounded-xl py-2.5 text-sm font-extrabold text-white disabled:opacity-50" style={{ background: BRAND }}>{busy ? "Đang gửi…" : "Tạo giveaway"}</button>
            <button onClick={() => setShowForm(false)} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-bold text-slate-600 ring-1 ring-[#E7ECF3]">Huỷ</button>
          </div>
        </div>
      )}
      <div className="mt-3 space-y-2.5">
        {(data.running || []).length === 0 && <p className="text-sm text-slate-500">Chưa có giveaway nào đang chạy.</p>}
        {(data.running || []).map((g: any) => (
          <div key={g.id} className={cardCls}>
            <div className="flex items-start gap-2.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-500"><Ic d={IC.gift} size={20} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold leading-5" style={{ color: INK }}>{g.prize}</p>
                <p className="mt-0.5 text-xs leading-5 text-slate-500">
                  Kênh <span className="font-mono">#{g.channelId}</span> · {g.winnerCount} người thắng
                </p>
                <p className="text-xs text-slate-400">Kết thúc: {gaWhen(g.endsAt)}{g.hostName ? ` · Chủ trì: ${g.hostName}` : ""}</p>
              </div>
              <Pill tone="green">Đang chạy</Pill>
            </div>
            {confirmEnd === g.id ? (
              <div className="mt-3 rounded-xl bg-red-50 p-3 ring-1 ring-red-100">
                <p className="text-[13px] font-bold text-red-700">Kết thúc giveaway này ngay?</p>
                <p className="mt-0.5 text-xs leading-5 text-red-500">Bot sẽ rút thăm từ những người đã tham gia và công bố người thắng.</p>
                <div className="mt-2 flex gap-2">
                  <button disabled={busy} onClick={() => void endEarly(g)} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-extrabold text-white disabled:opacity-50">Kết thúc ngay</button>
                  <button onClick={() => setConfirmEnd(null)} className="flex-1 rounded-lg bg-white py-2 text-sm font-bold text-slate-600 ring-1 ring-[#E7ECF3]">Để chạy tiếp</button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                <button onClick={() => void viewParticipants(g)} className="flex-1 rounded-lg bg-white py-2 text-[13px] font-bold ring-1 ring-[#E7ECF3]" style={{ color: BRAND }}>{participants[g.id] ? "Ẩn người tham gia" : "Người tham gia"}</button>
                <button onClick={() => setConfirmEnd(g.id)} className="flex-1 rounded-lg bg-white py-2 text-[13px] font-bold text-red-600 ring-1 ring-red-100">Kết thúc sớm</button>
              </div>
            )}
            {participants[g.id] && (
              <div className="mt-3 border-t border-[#EEF2F7] pt-2.5">
                {participants[g.id].length === 0
                  ? <p className="text-xs text-slate-400">Chưa có ai tham gia.</p>
                  : participants[g.id].map((u: any) => (
                    <div key={u.discordId} className="flex items-center gap-2 py-1">
                      <CustomerAvatar url={u.avatarUrl} name={u.displayName} size={24} />
                      <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-700">{u.displayName} <span className="font-normal text-slate-400">@{u.username}</span></p>
                      <p className="font-mono text-[10.5px] text-slate-400">{u.discordId}</p>
                    </div>
                  ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function GiveawayHistoryTab({ api }: { api: Api }) {
  const notify = useNotify();
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [rerollFor, setRerollFor] = useState<number | null>(null);
  const [rerollCount, setRerollCount] = useState("1");

  const load = useCallback(async () => {
    try {
      setData(await api("/api/activity/admin/giveaways"));
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api, notify]);
  useEffect(() => { void load(); }, [load]);

  const reroll = async (g: any) => {
    setBusy(true);
    try {
      const d = await api("/api/activity/admin/giveaway/reroll", { method: "POST", body: JSON.stringify({ id: g.id, count: Number(rerollCount) || 1 }) });
      notify(`Đã gửi yêu cầu quay lại ${d.count} người cho "${g.prize}" — bot sẽ công bố người thắng mới.`);
      setRerollFor(null);
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };

  if (!data) return <p className="text-sm text-slate-500">Đang tải lịch sử…</p>;
  const ended = data.ended || [];
  return (
    <div>
      {ended.length === 0 && <p className="text-sm text-slate-500">Chưa có giveaway nào đã kết thúc.</p>}
      <div className="space-y-2.5">
        {ended.map((g: any) => (
          <div key={g.id} className={cardCls}>
            <div className="flex items-start gap-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold leading-5" style={{ color: INK }}>{g.prize}</p>
                <p className="mt-0.5 text-xs leading-5 text-slate-500">
                  Kênh <span className="font-mono">#{g.channelId}</span> · kết thúc {gaWhen(g.endsAt)}
                </p>
              </div>
              <Pill tone="slate">Đã kết thúc</Pill>
            </div>
            <div className="mt-2.5 rounded-xl bg-slate-50 p-2.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Người thắng</p>
              {(!g.winners || g.winners.length === 0)
                ? <p className="mt-1 text-[13px] text-slate-500">Không có người thắng (chưa ai tham gia hoặc chưa rút).</p>
                : g.winners.map((wid: string) => (
                  <p key={wid} className="mt-1 text-[13px] font-semibold text-slate-700"><span className="font-mono text-[12px]">{wid}</span></p>
                ))}
            </div>
            {rerollFor === g.id ? (
              <div className="mt-3 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-100">
                <p className="text-[13px] font-bold text-amber-700">Quay lại người thắng mới</p>
                <p className="mt-0.5 text-xs leading-5 text-amber-600">Bot chọn ngẫu nhiên người thắng khác từ danh sách đã tham gia và công bố lại.</p>
                <div className="mt-2 flex items-center gap-2">
                  <input value={rerollCount} onChange={(e) => setRerollCount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={`${inputCls} w-20 text-center`} />
                  <button disabled={busy} onClick={() => void reroll(g)} className="flex-1 rounded-lg bg-amber-500 py-2 text-sm font-extrabold text-white disabled:opacity-50">Quay lại</button>
                  <button onClick={() => setRerollFor(null)} className="flex-1 rounded-lg bg-white py-2 text-sm font-bold text-slate-600 ring-1 ring-[#E7ECF3]">Huỷ</button>
                </div>
              </div>
            ) : (
              <button onClick={() => { setRerollFor(g.id); setRerollCount(String(g.winnerCount || 1)); }} className="mt-3 w-full rounded-lg bg-white py-2 text-[13px] font-bold ring-1 ring-[#E7ECF3]" style={{ color: BRAND }}>Quay lại người thắng</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
/* ---------------- Dọn kênh Clean/Nuke (Tín lệnh 2026-11-28) ----------------
 * Trang riêng đúng 2 tab Tín chỉ định: Dùng lệnh | Lịch sử.
 * Mini App không có client Discord → ghi yêu cầu vào hàng đợi
 * DiscordModRequest, bot nhặt và thực thi bằng client của bot rồi
 * ghi kết quả lại cho tab Lịch sử. Xác nhận 2 lớp: chọn lệnh →
 * khối cảnh báo riêng (NUKE cảnh báo đỏ) → bấm xác nhận chạy. */

function ModCleanPage({ api }: { api: Api }) {
  const [sub, setSub] = useState("run");
  const tabs = [{ key: "run", label: "Dùng lệnh" }, { key: "history", label: "Lịch sử" }];
  return (
    <PageShell title="Dọn kênh" icon={IC.broom} tone="amber" tabs={tabs} active={sub} onTab={setSub}>
      {sub === "run" ? <ModCleanRunTab api={api} onDone={() => setSub("history")} /> : <ModCleanHistoryTab api={api} />}
    </PageShell>
  );
}

function ModCleanRunTab({ api, onDone }: { api: Api; onDone: () => void }) {
  const notify = useNotify();
  const dir = useDiscordDirectory(api);
  const [channelId, setChannelId] = useState("");
  const [kind, setKind] = useState<"clean" | "nuke">("clean");
  const [amount, setAmount] = useState("50");
  const [arming, setArming] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const d = await api("/api/activity/admin/modrequest/create", {
        method: "POST",
        body: JSON.stringify({ kind, channelId, amount: kind === "clean" ? Number(amount) || 0 : undefined, confirm: true }),
      });
      notify(`Đã ghi yêu cầu ${d.kind === "NUKE" ? "Nuke" : "Clean"} (#{d.id}) — bot sẽ thực thi trong ít giây, kết quả ở tab Lịch sử.`);
      setArming(false);
      onDone();
    } catch (e: any) { notify(String(e.message || e), true); }
    setBusy(false);
  };

  return (
    <div>
      <p className="mb-3 text-[13px] leading-5 text-slate-500">Lệnh chạy bằng bot của shop (cùng lõi lệnh /clear và /nuke trong Discord). Yêu cầu được ghi lại rồi bot thực thi — kết quả xem ở tab Lịch sử.</p>
      <div className={cardCls}>
        <div className="space-y-2.5">
          <div>
            <p className={labelCls}>Kênh cần dọn</p>
            <DirChannelSelect dir={dir} value={channelId} onChange={(v) => { setChannelId(v); setArming(false); }} className={inputCls} ariaLabel="Kênh cần dọn" emptyLabel="— Chọn kênh —" />
          </div>
          <div>
            <p className={labelCls}>Lệnh</p>
            {/* Nút chọn lệnh theo ĐÚNG pattern segmented của trang
             * Sản phẩm (khung pill p-1, nút py-2) — Tín chê nút trang
             * này "bự quá" (2026-11-28 17:51): thu về cỡ chuẩn SPA,
             * Nuke nổi bật bằng MÀU đỏ, không bằng kích thước. */}
            <div className="flex gap-1 rounded-full bg-white p-1 shadow-[0_1px_2px_rgba(16,24,40,0.05)] ring-1 ring-[#E7ECF3]">
              <button onClick={() => { setKind("clean"); setArming(false); }} className={`flex-1 rounded-full px-3 py-2 text-sm font-bold ${kind === "clean" ? "text-white" : ""}`} style={kind === "clean" ? { background: BRAND } : { color: SLATE_TXT }}>Clean — xoá tin</button>
              <button onClick={() => { setKind("nuke"); setArming(false); }} className={`flex-1 rounded-full px-3 py-2 text-sm font-bold ${kind === "nuke" ? "bg-red-600 text-white" : "text-red-600"}`}>Nuke — tạo lại kênh</button>
            </div>
          </div>
          {kind === "clean" && (
            <div>
              <p className={labelCls}>Số tin nhắn gần nhất cần xoá (1–100)</p>
              <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={inputCls} />
              <p className="mt-1 text-xs text-slate-400">Tin nhắn quá 14 ngày không xoá hàng loạt được (giới hạn của Discord, như lệnh /clear).</p>
            </div>
          )}
        </div>
        {!arming ? (
          <button onClick={() => setArming(true)} disabled={!channelId} className={`${btnCls} mt-4 ${kind === "nuke" ? "!bg-red-600" : ""}`} style={kind === "clean" ? { background: BRAND } : undefined}>
            {kind === "nuke" ? "Tiếp tục — Nuke kênh này" : "Tiếp tục — Clean kênh này"}
          </button>
        ) : (
          <div className={`mt-4 rounded-xl p-3 ring-1 ${kind === "nuke" ? "bg-red-50 ring-red-100" : "bg-amber-50 ring-amber-100"}`}>
            {kind === "nuke" ? (
              <>
                <p className="text-[13px] font-extrabold text-red-700">NUKE kênh {channelId} — KHÔNG hoàn tác được</p>
                <p className="mt-1 text-xs leading-5 text-red-500">
                  Bot sẽ nhân bản kênh này thành một kênh sạch (giữ tên, chủ đề, quyền, vị trí) rồi XOÁ VĨNH VIỄN kênh cũ cùng toàn bộ tin nhắn trong đó.
                  Cấu hình bot đang trỏ vào kênh này (kênh đơn, mod-log…) sẽ tự chuyển sang kênh mới; sticky của kênh cũ bị bỏ.
                </p>
              </>
            ) : (
              <>
                <p className="text-[13px] font-extrabold text-amber-700">Clean {amount || "?"} tin nhắn gần nhất trong kênh {channelId}?</p>
                <p className="mt-1 text-xs leading-5 text-amber-600">Tin đã xoá không khôi phục được. Bot cần quyền Manage Messages trong kênh đó.</p>
              </>
            )}
            <div className="mt-2.5 flex gap-2">
              {/* Hàng xác nhận về chiều cao nút phụ CHUẨN của SPA
               * (py-2.5 text-sm = 40px như nút trang Sản phẩm);
               * nút xác nhận rộng hơn (flex 1.5) + whitespace-nowrap
               * để nhãn không rớt 2 dòng phình chiều cao — cảnh báo
               * vẫn nổi bằng nền đỏ/khối cảnh báo, không bằng cỡ nút. */}
              <button disabled={busy} onClick={() => void run()} className={`flex-[1.5] whitespace-nowrap rounded-xl py-2.5 text-sm font-bold text-white disabled:opacity-50 ${kind === "nuke" ? "bg-red-600" : "bg-amber-500"}`}>
                {busy ? "Đang ghi yêu cầu…" : kind === "nuke" ? "Xác nhận NUKE ngay" : "Xác nhận Clean ngay"}
              </button>
              <button onClick={() => setArming(false)} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-bold text-slate-600 ring-1 ring-[#E7ECF3]">Huỷ</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ModCleanHistoryTab({ api }: { api: Api }) {
  const notify = useNotify();
  const [rows, setRows] = useState<any[] | null>(null);
  const load = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/modrequests");
      setRows(d.rows || []);
    } catch (e: any) { notify(String(e.message || e), true); }
  }, [api, notify]);
  useEffect(() => { void load(); }, [load]);

  if (!rows) return <p className="text-sm text-slate-500">Đang tải lịch sử…</p>;
  const statusPill = (s: string) =>
    s === "DONE" ? <Pill tone="green">Đã chạy</Pill>
    : s === "FAILED" ? <Pill tone="rose">Lỗi</Pill>
    : s === "RUNNING" ? <Pill tone="blue">Đang chạy</Pill>
    : <Pill tone="amber">Chờ bot chạy</Pill>;
  return (
    <div>
      <p className="mb-3 text-[13px] leading-5 text-slate-500">Các lần dọn kênh chạy TỪ MINI APP này. Lệnh /clear, /nuke gõ thẳng trong Discord được ghi ở kênh mod-log của server, không nằm ở đây.</p>
      {rows.length === 0 && <p className="text-sm text-slate-500">Chưa có lần dọn kênh nào từ Mini App.</p>}
      <div className="space-y-2.5">
        {rows.map((r) => (
          <div key={r.id} className={cardCls}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold" style={{ color: INK }}>
                  {r.kind === "NUKE" ? "Nuke" : `Clean ${r.amount ?? ""} tin`} — <span className="font-mono text-[12px]">#{r.channelId}</span>
                </p>
                <p className="mt-0.5 text-xs leading-5 text-slate-500">
                  {r.requestedByName || r.requestedBy} · {gaWhen(r.createdAt)}
                  {r.newChannelId ? <> · kênh mới <span className="font-mono">{r.newChannelId}</span></> : null}
                </p>
              </div>
              {statusPill(r.status)}
            </div>
            {r.result && <p className="mt-2 rounded-xl bg-slate-50 p-2.5 text-xs leading-5 text-slate-600">{r.result}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
