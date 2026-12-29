"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MINIAPP_CARD } from "./activity-app";
import { toast } from "@/components/toast";
import RecruitmentView from "./recruitment-user";
import WebShopView from "./activity-user-shop";
import SupportView, { FaqView, MyTicketsView, NotificationsView, NotificationBell, SupportEmailLine } from "./support-user";
import { puniOrderProgress, puniOrderStatusIsLive } from "@/lib/puni-order-progress";

/**
 * Mini App NGƯỜI DÙNG của bot Puni Store — mở bằng lệnh /user trên
 * bot (intent "user", xem lib/discord-activity USER_INTENT_TARGET).
 * Bản song song phía khách của khu quản trị: cùng ngôn ngữ thiết
 * kế (bản sáng đã duyệt: nền #F3F5F9, thẻ trắng bo 16, brand
 * rgb(56,102,204), footer tab bar) nhưng CHỈ dữ liệu của chính
 * khách — mọi API /api/activity/user/* khoá theo Discord ID của
 * phiên phía server, component này không gửi ID nào của mình cả.
 *
 * Các mục khai báo trong USER_TABS: Hồ sơ · Đơn hàng · Giveaway
 * · Bảng xếp hạng (Giveaway thêm ở giai đoạn 2, Tín lệnh
 * 2026-11-30 11:36: danh sách đợt đang chạy + THAM GIA ngay
 * trong app qua GiveawayJoin + lịch sử của mình; Hồ sơ có thêm
 * thẻ TIỀN TIẾT KIỆM — số dư savingsVnd + lần cộng gần nhất).
 * MENU MỞ RỘNG trong Hồ sơ (Tín lệnh 2026-11-30 18:50): mục phụ
 * ngoài thanh tab — đầu tiên là ĐÁNH GIÁ NHÂN VIÊN ẩn danh
 * (StaffRatingView, dữ liệu qua lib puni-staff-rating; chỉ admin
 * xem được tổng hợp, khách không đọc lại được đánh giá nào).
 * Thêm mục mới sau này = thêm 1 dòng vào USER_TABS + 1 view,
 * không phải sửa khung (Tín lệnh 2026-11-30: "sau mở rộng thêm").
 *
 * Hồ sơ (nâng cấp 2026-11-30): avatar + banner Discord THẬT (API
 * profile trả URL CDN dựng phía server), RANK chi tiêu + tiến
 * trình lên rank kế (cơ chế bot cũ: bậc admin cấu hình, tiến độ =
 * chi tiêu / mốc tiếp theo). Làm lại giao diện hồ sơ
 * (2026-11-30 lượt 2, Tín: "vẫn chưa chuyên nghiệp đầy đủ"): đầu
 * trang banner + avatar nổi + huy hiệu rank cạnh tên, thẻ rank
 * riêng có % tiến trình, hàng thống kê 2 thẻ (Đơn hàng · Tổng
 * chi tiêu) — thống kê CHỈ còn tổng số đơn + tổng chi tiêu, bỏ
 * hẳn số đơn thành công theo lệnh Tín. Lượt 3
 * (2026-11-30, Tín bắt lỗi qua ảnh chụp): tên + @username nằm trọn
 * dưới biên banner (không vắt ngang xanh/trắng), avatar nền trắng
 * đặc chống lộ banner qua PNG trong suốt, thẻ thống kê bỏ hết dòng
 * ghi chú (chỉ còn số + nhãn), dòng meta dưới tên thay bằng CHIP
 * ROLE của khách trong server (màu Discord, bỏ @everyone; không
 * role thì ẩn hẳn). Đơn hàng: danh sách thẻ gọn
 * có nhãn trạng thái màu, TÌM KIẾM + LỌC trạng thái + TẢI THÊM
 * phía server, chi tiết đơn đủ mặt hàng/đơn giá/thành tiền, mốc
 * thời gian, mã đơn sao chép được, nội dung đã giao cho chính chủ.
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

const BRAND = "var(--puni-action, rgb(56,102,204))";
const INK = "var(--puni-text, #16233B)";
const MUTED = "var(--puni-muted, #8A97AC)";

function Ic({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={d} />
    </svg>
  );
}
/* Path Lucide — cùng bộ icon với activity-admin.tsx. */
const IC = {
  user: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  receipt: "M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z",
  medal: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.6 13.9 7 22l5-3 5 3-1.6-8.1",
  chevL: "M15 18l-6-6 6-6",
  chevR: "m9 18 6-6-6-6",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM12 6v6l4 2",
  alert: "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h16.4a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3",
  copy: "M9 9h11v11H9zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  check: "M20 6 9 17l-5-5",
  ticket: "M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2M13 11v2M13 17v2",
  gift: "M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z",
  wallet: "M21 12V7H5a2 2 0 0 1 0-4h14v4M3 5v14a2 2 0 0 0 2 2h16v-5M18 12a2 2 0 0 0 0 4h4v-4z",
  briefcase: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M4 6h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM2 13h20",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  x: "M18 6 6 18M6 6l12 12",
};

/** Khai báo các mục của mặt khách — điểm mở rộng DUY NHẤT cần
 *  sửa khi thêm mục mới (kèm view tương ứng ở cuối file). */
const USER_TABS = [
  { key: "profile", label: "Hồ sơ", icon: IC.user },
  { key: "orders", label: "Đơn hàng", icon: IC.receipt },
  { key: "coupons", label: "Mã giảm", icon: IC.ticket },
  { key: "giveaway", label: "Giveaway", icon: IC.gift },
  { key: "recruit", label: "Tuyển dụng", icon: IC.briefcase },
  { key: "board", label: "Xếp hạng", icon: IC.medal },
] as const;
type UserTab = (typeof USER_TABS)[number]["key"];

/* ---------------- Helpers ---------------- */

const vnd = (s: string | number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(s) || 0))}đ`;
const dt = (iso: string) => new Date(iso).toLocaleString("vi-VN", { hour12: false, timeZone: "Asia/Ho_Chi_Minh" });
const dshort = (iso: string) => new Date(iso).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
/** Thời gian còn lại tới mốc kết thúc, dạng tương đối gọn kiểu
 *  "còn 2 ngày 3 giờ" / "còn 45 phút" (như cách giveaway của bot
 *  chỉ hiện thời gian tương đối). */
const relLeft = (iso: string) => {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "sắp kết thúc";
  const m = Math.floor(ms / 60000);
  if (m < 60) return `còn ${Math.max(1, m)} phút`;
  const h = Math.floor(m / 60);
  if (h < 24) return `còn ${h} giờ${m % 60 ? ` ${m % 60} phút` : ""}`;
  const d = Math.floor(h / 24);
  return `còn ${d} ngày${h % 24 ? ` ${h % 24} giờ` : ""}`;
};

const STATUS_META: Record<string, { label: string; bg: string; color: string }> = {
  PENDING: { label: "Đang xử lý", bg: "#EEF1F6", color: "#5B6B82" },
  AWAITING_PAYMENT: { label: "Chờ thanh toán", bg: "#FEF3D8", color: "#9A6B0F" },
  PAID: { label: "Đã thanh toán", bg: "#E4ECFC", color: "rgb(56,102,204)" },
  DELIVERED: { label: "Đã giao hàng", bg: "#DCF5E7", color: "#12703C" },
  COMPLETED: { label: "Hoàn tất", bg: "#DCF5E7", color: "#12703C" },
  CANCELED: { label: "Đã huỷ", bg: "#FDE3E3", color: "#B3261E" },
  REFUNDED: { label: "Đã hoàn tiền", bg: "#EFE7FD", color: "#6D3BC9" },
};
const statusMeta = (s: string) => STATUS_META[s] || { label: s, bg: "#EEF1F6", color: "#5B6B82" };

/** Nhãn trạng thái THANH TOÁN suy từ trạng thái đơn (chi tiết đơn). */
const payStatusLabel = (s: string) =>
  s === "AWAITING_PAYMENT" || s === "PENDING" ? "Chưa thanh toán"
  : s === "CANCELED" ? "Đã huỷ — không cần thanh toán"
  : s === "REFUNDED" ? "Đã hoàn tiền"
  : "Đã thanh toán";

/* Nhãn phương thức phía KHÁCH (Tín lệnh 2026-12-03 17:28:
 * hiện theo PHƯƠNG THỨC khách trả, không hiện tên cổng). */
const payMethodLabel = (m: string | null) =>
  m === "SEPAY" ? "QR thanh toán" : m === "BOLTCOIN" ? "Crypto (USDT)" : m === "PAYMEGATE" ? "Thẻ quốc tế (Visa / Mastercard)" : "—";

function StatusChip({ status }: { status: string }) {
  const m = statusMeta(status);
  return (
    <span className="shrink-0 rounded-full px-2 py-[3px] text-[10.5px] font-bold" style={{ background: m.bg, color: m.color }}>
      {m.label}
    </span>
  );
}

/** Thanh TIẾN TRÌNH ĐƠN (Đợt A mục 1): 5 bước tuyến tính theo
 *  trạng thái thật (ánh xạ thuần ở lib/puni-order-progress) —
 *  bước đã qua có dấu hoàn thành, bước hiện tại nổi bật vòng
 *  brand, bước chưa tới mờ. Đơn CANCELED/REFUNDED (và trạng thái
 *  lạ) KHÔNG ép vào thanh: hiện dải kết thúc riêng. */
export function OrderProgressBar({ status }: { status: string }) {
  const prog = puniOrderProgress(status);
  if (prog.kind === "terminal") {
    const tone = prog.tone === "canceled"
      ? { bg: "#FDE3E3", color: "#B3261E", icon: IC.x }
      : prog.tone === "refunded"
        ? { bg: "#EFE7FD", color: "#6D3BC9", icon: IC.check }
        : { bg: "#EEF1F6", color: "#5B6B82", icon: IC.alert };
    return (
      <div className="mt-4 flex items-center gap-2 rounded-xl px-3.5 py-2.5" style={{ background: tone.bg }} role="status">
        <span style={{ color: tone.color }}><Ic d={tone.icon} size={15} /></span>
        <p className="text-[13px] font-bold" style={{ color: tone.color }}>
          Đơn đã kết thúc: {prog.label}
          {prog.tone === "canceled" && <span className="font-semibold"> — kho và lượt pick (nếu có) đã được hoàn lại.</span>}
        </p>
      </div>
    );
  }
  return (
    <ol className="puni-progress mt-4 flex items-start" aria-label="Tiến trình đơn hàng">
      {prog.steps.map((s, i) => (
        <li key={s.key} data-step={s.state} className="flex min-w-0 flex-1 flex-col items-center">
          <span className="flex w-full items-center">
            <span className="h-[2px] flex-1" style={{ background: i === 0 ? "transparent" : prog.steps[i - 1].state === "done" ? BRAND : "#D8E0EC" }} />
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold"
              style={s.state === "done"
                ? { background: BRAND, color: "#fff" }
                : s.state === "current"
                  ? { background: "#fff", color: BRAND, boxShadow: `0 0 0 2px ${BRAND}, 0 0 0 5px #E4ECFC` }
                  : { background: "#EEF1F6", color: MUTED }}
              aria-current={s.state === "current" ? "step" : undefined}
            >
              {s.state === "done" ? <Ic d={IC.check} size={12} /> : i + 1}
            </span>
            <span className="h-[2px] flex-1" style={{ background: i === prog.steps.length - 1 ? "transparent" : s.state === "done" ? BRAND : "#D8E0EC" }} />
          </span>
          <span
            className="mt-1.5 px-0.5 text-center text-[10px] leading-[13px]"
            style={s.state === "current" ? { color: BRAND, fontWeight: 800 } : s.state === "done" ? { color: INK, fontWeight: 700 } : { color: MUTED, fontWeight: 600 }}
          >
            {s.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Loading() {
  return (
    <section role="status" className={`${MINIAPP_CARD} flex items-center gap-3 p-5`}>
      <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: BRAND }} />
      <p className="text-sm font-semibold text-slate-700">Đang tải…</p>
    </section>
  );
}

function ErrorCard({ text }: { text: string }) {
  return (
    <section role="alert" className={`${MINIAPP_CARD} p-5 !ring-rose-200`}>
      <p className="flex items-center gap-2 text-sm font-bold text-rose-600"><Ic d={IC.alert} size={16} />Không tải được dữ liệu</p>
      <p className="mt-2 text-[13px] leading-5 text-slate-600">{text}</p>
    </section>
  );
}

/** Hook tải dữ liệu 1 endpoint khi tab được mở lần đầu (và nút thử
 *  lại khi lỗi). */
function useFetch<T>(api: Api, path: string, active: boolean) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [seq, setSeq] = useState(0);
  useEffect(() => {
    if (!active) return;
    let dead = false;
    setErr(null);
    api(path)
      .then((d) => { if (!dead) setData(d as T); })
      .catch((e: any) => { if (!dead) setErr(String(e?.message || e)); });
    return () => { dead = true; };
  }, [api, path, active, seq]);
  return { data, err, retry: () => setSeq((x) => x + 1) };
}

/** Nút sao chép nhỏ (mã đơn / nội dung giao) — phản hồi "Đã chép"
 *  tại chỗ; clipboard bị chặn trong iframe thì giữ nguyên nhãn. */
function CopyButton({ text, label = "Sao chép" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Đã sao chép");
      setTimeout(() => setCopied(false), 1600);
    } catch { /* khách vẫn đọc/chép tay được */ }
  }, [text]);
  return (
    <button onClick={copy} className="flex shrink-0 items-center gap-1 rounded-full bg-white px-2 py-[3px] text-[10.5px] font-bold ring-1 ring-[#E7ECF3]" style={{ color: copied ? "#12703C" : BRAND }}>
      <Ic d={copied ? IC.check : IC.copy} size={12} />{copied ? "Đã chép" : label}
    </button>
  );
}

/* ---------------- Kiểu dữ liệu từ API ---------------- */

type SelfProfile = {
  id: string; username: string; globalName: string | null; memberSince: string | null;
  /** Thống kê hồ sơ CHỈ còn 2 số (Tín lệnh 2026-11-30): tổng số
   *  đơn (mọi trạng thái) + tổng chi tiêu đã chốt. */
  orderCount: number; spentVnd: string;
};
/** Icon THẬT của role Discord: ảnh CDN role-icons hoặc emoji
 *  unicode; cả hai null/không có = UI lùi về icon mặc định. */
type RoleVisual = { iconUrl: string | null; emoji: string | null };
type RankView = {
  enabled: boolean; tierName: string | null; tierMinVnd: number | null;
  nextTierName: string | null; nextTierMinVnd: number | null; remainVnd: number | null;
  progressPct: number; maxRank: boolean; spendVnd: number;
  /** Icon của role gắn với rank hiện tại / rank kế (route profile
   *  tra từ guild) — null khi bậc chưa gắn role hoặc role không
   *  có icon (Tín lệnh 2026-11-30: rank lấy đúng icon của role). */
  tierIcon?: RoleVisual | null;
  nextTierIcon?: RoleVisual | null;
};
type SelfSavings = {
  balanceVnd: string;
  recent: { id: string; amountVnd: string; orderCode: string | null; createdAt: string }[];
};
/** KIỂU TÊN HIỂN THỊ Discord (display_name_styles — route
 *  profile chuẩn hoá từ user object): fontId/effectId giữ số
 *  của Discord, colors là hex theo thứ tự Discord trả. */
type DisplayNameStyle = { fontId: number; effectId: number; colors: string[] };
/** HIỆU ỨNG HỒ SƠ đã chuẩn hoá phía server (cache bắt tại
 *  OAuth callback — lib/puni-profile-effect): các lớp APNG +
 *  bản tĩnh cho giảm chuyển động. */
type ProfileEffectRender = {
  id: string; title: string | null; animationType: number;
  layers: { src: string; x: number; y: number; zIndex: number; loop: boolean }[];
  reducedMotionSrc: string | null; staticFrameSrc: string | null;
};
type ProfileResp = {
  profile: SelfProfile;
  discord: {
    avatarUrl: string; bannerUrl: string | null;
    /** URL ảnh DECO avatar khách đang đeo (CDN
     *  avatar-decoration-presets) — null khi không đeo, UI không
     *  phủ lớp deco (Tín lệnh 2026-11-30). */
    avatarDecorationUrl?: string | null;
    /** KIỂU TÊN HIỂN THỊ Discord của khách (font/effect/màu) —
     *  null khi không đặt style, tên hiện như thường. */
    displayNameStyle?: DisplayNameStyle | null;
    /** TOÀN BỘ role của khách trong server (tên + màu hex + icon
     *  ảnh/emoji của role, bỏ @everyone) — UI hiện 3 chip đầu +
     *  chip "+N" mở popup đủ role (Tín lệnh 2026-11-30). */
    roles: { id: string; name: string; color: string; iconUrl: string | null; emoji: string | null }[];
  };
  /** Hiệu ứng hồ sơ đang đeo (null = không đeo / chưa bắt
   *  được dữ liệu — xem lib/puni-profile-effect). */
  profileEffect?: ProfileEffectRender | null;
  rank: RankView;
  savings: SelfSavings;
};
type RunningGiveaway = {
  id: string; seq: number; prize: string; winnersCount: number;
  sponsor: string | null; requirement: string | null; hostName: string | null;
  endsAt: string; participants: number; joined: boolean; joinReady: boolean;
};
type GiveawayHistoryItem = {
  id: string; seq: number; prize: string; winnersCount: number;
  sponsor: string | null; endsAt: string; endedAt: string | null;
  won: boolean; joinedVia: "APP" | "REACTION";
};
type GiveawaysResp = { running: RunningGiveaway[]; history: GiveawayHistoryItem[] };
/** Tab con trong mục Giveaway (Tín lệnh 2026-11-30): đợt đang
 *  chạy tách riêng khỏi lịch sử tham gia của chính chủ. */
type GiveawaySubTab = "running" | "history";
const GA_SUBTABS: { key: GiveawaySubTab; label: string }[] = [
  { key: "running", label: "Đang diễn ra" },
  { key: "history", label: "Lịch sử" },
];
type SelfOrder = {
  code: string; status: string; totalVnd: string; discountVnd: string; payableVnd: string; createdAt: string;
  paidAt: string | null; expiresAt: string | null; payMethod: string | null; itemSummary: string;
};
type SelfOrderDetail = {
  order: {
    code: string; status: string; totalVnd: string; discountVnd: string; payableVnd: string;
    couponCode: string | null; note: string | null;
    createdAt: string; updatedAt: string; expiresAt: string | null;
    paidAt: string | null; payMethod: string | null;
  };
  items: { productName: string; variantName: string; priceVnd: string; quantity: number; hasDelivery: boolean; deliveryData: string | null }[];
};
type MyCoupon = {
  id: string; code: string; kind: "PERCENT" | "FIXED"; value: string;
  maxDiscountVnd: string | null; minOrderVnd: string; expiresAt: string | null;
  audience: "PUBLIC" | "ROLE" | "USER"; available: boolean;
};
type CouponsResp = { coupons: MyCoupon[]; awaitingOrders: string[] };
/** 1 dòng BXH bục vinh danh (route leaderboard): tên hiển thị đã
 *  ưu tiên Discord thật, avatar + DECO thật của chính khách đó,
 *  bậc rank + icon role thật của bậc (null khi rank tắt / chưa
 *  đạt bậc nào / bậc chưa gắn role có icon). */
type BoardRow = {
  rank: number; discordId: string; name: string; username: string;
  avatarUrl: string; avatarDecorationUrl: string | null;
  tierName: string | null; tierIcon: RoleVisual | null;
  spentVnd: string; paidOrderCount: number; isSelf: boolean;
};
type Board = { top: BoardRow[]; self: { rank: number; spentVnd: string; paidOrderCount: number } | null };

/* ---------------- Hồ sơ ---------------- */


/** Icon THẬT của role (ảnh CDN role-icons / emoji unicode) —
 *  có thì hiện, không thì trả null để nơi gọi tự lùi về mặc định. */
function RoleMarkOrNull({ visual, px }: { visual: RoleVisual | null | undefined; px: number }) {
  if (visual?.iconUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={visual.iconUrl} alt="" className="shrink-0 rounded-full object-cover" style={{ width: px, height: px }} aria-hidden="true" />;
  }
  if (visual?.emoji) {
    return <span className="shrink-0 leading-none" style={{ fontSize: px }} aria-hidden="true">{visual.emoji}</span>;
  }
  return null;
}

/** Dấu rank: icon THẬT của role gắn với bậc khi có; chưa gắn
 *  role / role không icon -> icon medal mặc định như trước (Tín
 *  lệnh 2026-11-30: rank phải lấy đúng icon của role). */
function RankMark({ visual, px }: { visual: RoleVisual | null | undefined; px: number }) {
  return RoleMarkOrNull({ visual, px }) ?? <Ic d={IC.medal} size={px} />;
}

/** Chip 1 role của khách: role có icon ảnh -> ảnh tròn nhỏ; có
 *  unicode_emoji -> emoji; không có cả hai -> chấm màu như bản
 *  đầu (Tín lệnh 2026-11-30). */
function RoleChip({ role }: { role: ProfileResp["discord"]["roles"][number] }) {
  return (
    <span
      className="flex items-center gap-1.5 rounded-full py-[3px] pl-2 pr-2.5 text-[11px] font-bold"
      style={{ background: `${role.color}14`, color: role.color, boxShadow: `inset 0 0 0 1px ${role.color}40` }}
    >
      {role.iconUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={role.iconUrl} alt="" className="h-3.5 w-3.5 shrink-0 rounded-full object-cover" aria-hidden="true" />
      ) : role.emoji ? (
        <span className="shrink-0 text-[11px] leading-none" aria-hidden="true">{role.emoji}</span>
      ) : (
        <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: role.color }} aria-hidden="true" />
      )}
      {role.name}
    </span>
  );
}

/** Tiêu đề mục trong hồ sơ: icon nằm trong ô vuông bo góc nhuộm
 *  brand — đồng nhất mọi thẻ của trang cho cảm giác chuyên nghiệp.
 *  Có `visual` (icon role thật) thì ô vuông hiện icon đó thay
 *  icon vẽ sẵn. */
function SectionTitle({ icon, visual, children }: { icon: string; visual?: RoleVisual | null; children: string }) {
  return (
    <p className="flex items-center gap-2.5 text-sm font-bold text-slate-800">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]" style={{ background: "#E4ECFC", color: BRAND }}>
        {RoleMarkOrNull({ visual, px: 20 }) ?? <Ic d={icon} size={16} />}
      </span>
      {children}
    </p>
  );
}

/* ---- Kiểu tên hiển thị Discord (display_name_styles) ----
 * Map font_id -> biến font do page.tsx nạp (next/font/google,
 * font MỞ tương đương — font gốc của Discord là bản quyền,
 * không nhúng; bảng map + ghi chú gần đúng ở page.tsx). Trọng
 * lượng kèm theo là weight đã nạp của font đó (font trang trí
 * thường chỉ 1 weight — để fontWeight mặc định 800 của tiêu đề
 * sẽ bị trình duyệt bôi đậm giả, xấu). font_id 11 (gg sans) và
 * font lạ -> giữ font mặc định của app. */
const NAME_STYLE_FONTS: Record<number, { family: string; weight: number }> = {
  1: { family: "var(--font-ns-1)", weight: 400 },
  2: { family: "var(--font-ns-2)", weight: 400 },
  3: { family: "var(--font-ns-3)", weight: 400 },
  4: { family: "var(--font-ns-4)", weight: 400 },
  5: { family: "var(--font-ns-5)", weight: 400 },
  6: { family: "var(--font-ns-6)", weight: 700 },
  7: { family: "var(--font-ns-7)", weight: 400 },
  8: { family: "var(--font-ns-8)", weight: 500 },
  9: { family: "var(--font-ns-9)", weight: 400 },
  10: { family: "var(--font-ns-10)", weight: 400 },
  12: { family: "var(--font-ns-12)", weight: 600 },
};

/** CSS chữ gradient (màu chuyển dải qua background-clip: text)
 *  cho effect Gradient (2 màu) / Prism (5 màu). */
function gradientNameCss(colors: string[]): React.CSSProperties {
  return {
    backgroundImage: `linear-gradient(90deg, ${colors.join(", ")})`,
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    color: "transparent",
  };
}

/** Dựng CSS cho tên hiển thị theo style Discord của khách.
 *  Effect (theo catalog Discord): 1 Solid = màu đơn; 2 Gradient
 *  = chuyển 2 màu; 3 Neon = màu + phát sáng neon nhiều lớp;
 *  4 Toon = màu + viền tối + bóng cứng kiểu hoạt hình; 5 Pop =
 *  màu + bóng cứng lệch; 6 Glow = màu + hào quang mềm; 7 Prism
 *  = chuyển dải đủ 5 màu (bản tĩnh như Discord trên mobile —
 *  bản desktop có chạy dải động, ở đây giữ tĩnh). Effect lạ /
 *  thiếu màu -> lùi về màu đơn colors[0] hoặc không đổi màu. */
function displayNameCss(style: DisplayNameStyle | null | undefined): React.CSSProperties {
  if (!style) return {};
  const css: React.CSSProperties = {};
  const font = NAME_STYLE_FONTS[style.fontId];
  if (font) {
    css.fontFamily = `${font.family}, var(--font-bvp), sans-serif`;
    css.fontWeight = font.weight;
  }
  const colors = Array.isArray(style.colors) ? style.colors.filter(Boolean) : [];
  const c0 = colors[0];
  switch (style.effectId) {
    case 2:
      if (colors.length >= 2) Object.assign(css, gradientNameCss(colors.slice(0, 2)));
      else if (c0) css.color = c0;
      break;
    case 7:
      if (colors.length >= 2) Object.assign(css, gradientNameCss(colors));
      else if (c0) css.color = c0;
      break;
    case 3:
      if (c0) {
        css.color = c0;
        css.textShadow = `0 0 6px ${c0}, 0 0 14px ${c0}, 0 0 26px ${c0}`;
      }
      break;
    case 4:
      if (c0) {
        css.color = c0;
        css.WebkitTextStroke = "1px rgba(18,18,28,0.9)";
        css.textShadow = "2px 2px 0 rgba(18,18,28,0.9)";
      }
      break;
    case 5:
      if (c0) {
        css.color = c0;
        css.textShadow = "3px 3px 0 rgba(18,18,28,0.85)";
      }
      break;
    case 6:
      if (c0) {
        css.color = c0;
        css.textShadow = `0 0 10px ${c0}, 0 0 22px ${c0}`;
      }
      break;
    default:
      if (c0) css.color = c0;
  }
  return css;
}

/** Lớp HIỆU ỨNG HỒ SƠ phủ thẻ đầu hồ sơ: các lớp APNG xếp theo
 *  zIndex (âm = sau nội dung thẻ, dương = phủ trên — khớp cách
 *  Discord xếp lớp quanh nội dung hồ sơ), phủ kín thẻ
 *  (object-cover; cấu hình gốc của Discord vẽ cho khung hồ sơ
 *  dọc nên ở thẻ ngang này ảnh được cắt giữa — gần đúng, ghi
 *  rõ). prefers-reduced-motion -> chỉ hiện KHUNG TĨNH
 *  (staticFrameSrc, lùi về reducedMotionSrc). Không có dữ
 *  liệu render -> không hiện gì. */
function ProfileEffectLayers({ fx, reducedMotion }: { fx: ProfileEffectRender | null | undefined; reducedMotion: boolean }) {
  if (!fx) return null;
  if (reducedMotion) {
    const src = fx.staticFrameSrc || fx.reducedMotionSrc;
    if (!src) return null;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 h-full w-full object-cover" />;
  }
  if (!fx.layers.length) {
    const src = fx.reducedMotionSrc || fx.staticFrameSrc;
    if (!src) return null;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 h-full w-full object-cover" />;
  }
  const behind = fx.layers.filter((l) => l.zIndex < 1);
  const front = fx.layers.filter((l) => l.zIndex >= 1);
  return (
    <>
      {behind.length > 0 && (
        <span className="pointer-events-none absolute inset-0 z-0 block" aria-hidden="true">
          {behind.map((l, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={`b${i}`} src={l.src} alt="" className="absolute inset-0 h-full w-full object-cover" />
          ))}
        </span>
      )}
      {front.length > 0 && (
        <span className="pointer-events-none absolute inset-0 z-20 block" aria-hidden="true">
          {front.map((l, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={`f${i}`} src={l.src} alt="" className="absolute inset-0 h-full w-full object-cover" />
          ))}
        </span>
      )}
    </>
  );
}

function ProfileView({ api, fallbackName, webDoor, onOpenStaffRating, onOpenSupport, onOpenFaq }: { api: Api; fallbackName: string; webDoor?: boolean; onOpenStaffRating: () => void; onOpenSupport: () => void; onOpenFaq: () => void }) {
  const { data, err, retry } = useFetch<ProfileResp>(api, "/api/activity/user/profile", true);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [decoBroken, setDecoBroken] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  // Giảm chuyển động theo cài đặt hệ thống: hiệu ứng hồ sơ chỉ
  // hiện khung tĩnh (xem ProfileEffectLayers).
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  if (err) return <><ErrorCard text={err} /><button onClick={retry} className="mt-3 text-sm font-bold" style={{ color: BRAND }}>Thử lại</button></>;
  if (!data) return <Loading />;
  const p = data.profile;
  const display = p.globalName || p.username || fallbackName;
  const initial = (display.trim()[0] || "P").toUpperCase();
  const rank = data.rank;
  // Chip role: chỉ hiện 3 role đầu (cao -> thấp như API trả); có
  // nhiều hơn thì thêm chip "+N" mở popup liệt kê toàn bộ (Tín
  // lệnh 2026-11-30). Đúng 3 trở xuống -> hiện hết, không chip +N.
  const shownRoles = data.discord.roles.slice(0, 3);
  const extraRoles = data.discord.roles.length - shownRoles.length;
  return (
    <div className="space-y-4">
      <section className={`${MINIAPP_CARD} relative overflow-hidden`}>
        {/* Hiệu ứng hồ sơ phủ toàn thẻ đầu (lớp zIndex âm nằm
            sau nội dung z-10, lớp dương phủ trên cùng z-20) —
            không có effect thì component này trả null. */}
        <ProfileEffectLayers fx={data.profileEffect} reducedMotion={reducedMotion} />
        {data.discord.bannerUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.discord.bannerUrl} alt="" className="h-28 w-full object-cover" />
        ) : (
          // Không có banner Discord: dải gradient brand cùng chiều
          // cao để bố cục avatar đè banner không bao giờ vỡ.
          <div className="h-28 w-full" style={{ background: "linear-gradient(120deg,#2F5BC0 0%,#4A7DE0 55%,#7EA6EE 100%)" }} aria-hidden="true" />
        )}
        <div className="relative z-10 px-5 pb-5">
          {/* Bố cục chuẩn profile (Tín bắt lỗi 2026-11-30): avatar đè
              lên banner (nửa trên), còn khối TÊN + @username phải nằm
              TRỌN dưới đường biên banner — khối tên được đẩy xuống
              đúng 36px bằng phần avatar nhô lên, cộng 2px thở, nên
              không còn cảnh chữ vắt ngang biên xanh/trắng. Avatar có
              nền trắng đặc: avatar PNG trong suốt của khách không
              còn lộ banner xuyên qua giữa khung. */}
          <div className="flex items-start gap-3.5" style={{ marginTop: -36 }}>
            {/* Khung avatar 2 lớp TÁCH HẲN (sửa lỗi deco bị cắt —
                Tín chụp ảnh bắt lỗi 2026-11-30 13:19): (1) lớp VÒNG
                TRÒN avatar tự cắt tròn bằng overflow-hidden riêng,
                ring + bóng đổ thuộc về CHÍNH lớp này; (2) lớp DECO là
                lớp riêng NGANG CẤP nằm NGOÀI lớp tròn (không nằm
                trong phần tử overflow-hidden nào, wrapper ngoài
                overflow visible) phủ lên trên. Bản cũ để ring là lớp
                phủ RIÊNG nằm TRÊN deco: vệt ring trắng đặc 4px ôm
                NGOÀI vòng tròn + bóng đổ mềm của nó đè đúng phần deco
                nhô lên (chỉ ~5px) nên mầm cây trông như bị cắt cụt
                theo mép tròn — đo ảnh chụp đối chứng: bản cũ chỉ còn
                55px lá phía trên vòng tròn, bản này 484px (nhô trọn). */}
            <span className="relative block h-[72px] w-[72px] shrink-0">
              <span className="absolute inset-0 overflow-hidden rounded-full bg-white shadow-[0_8px_18px_rgba(56,102,204,0.35)] ring-4 ring-white">
                {avatarBroken ? (
                  <span
                    className="flex h-full w-full items-center justify-center text-[26px] font-extrabold text-white"
                    style={{ background: "linear-gradient(135deg,#4A7DE0,#2F5BC0)" }}
                    aria-hidden="true"
                  >
                    {initial}
                  </span>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={data.discord.avatarUrl}
                    alt={display}
                    className="h-full w-full object-cover"
                    onError={() => setAvatarBroken(true)}
                  />
                )}
              </span>
              {data.discord.avatarDecorationUrl && !decoBroken && (
                // Lớp DECO canh CHUẨN theo số đo thật (Tín lệnh
                // 2026-11-30 "Canh chuẩn vị trí chứ"): Discord vẽ
                // deco = 120% cạnh avatar, canh giữa — vòng tròn
                // avatar chiếm 83,33% ở giữa canvas deco, deco tràn
                // 10% ra mỗi phía (left/top −10%, cạnh 120%). Đo
                // asset deco của Tín (288×288, quét alpha bằng
                // sharp): deco dạng mầm trên đỉnh đầu, KHÔNG có lỗ
                // tròn ở giữa; hoạ tiết x 33,7–65,3% · y 2,4–17,4%
                // canvas, tâm cuống x = 50,2% ≈ tâm canvas nên
                // KHÔNG cần bù lệch tâm; phủ đúng 120% thì đáy
                // cuống rơi tại +10,8% chiều cao avatar (cắm vào
                // đỉnh đầu) và lá nhô 7,1% lên trên mép avatar —
                // khớp đúng cách Discord hiển thị. Lớp này là anh em
                // NGANG CẤP nằm TRÊN lớp vòng tròn avatar (không bị
                // lớp tròn cắt, không bị ring đè — xem khối comment
                // ở khung avatar phía trên).
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={data.discord.avatarDecorationUrl}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute max-w-none object-contain"
                  style={{ left: "-10%", top: "-10%", width: "120%", height: "120%" }}
                  onError={() => setDecoBroken(true)}
                />
              )}
            </span>
            <div className="min-w-0 flex-1" style={{ marginTop: 38 }}>
              <div className="flex items-center gap-2">
                <h3 className="truncate text-lg font-extrabold tracking-[-0.2px]" style={{ color: INK, ...displayNameCss(data.discord.displayNameStyle) }}>{display}</h3>
                {rank.enabled && rank.tierName && (
                  <span className="flex shrink-0 items-center gap-1 rounded-full px-2 py-[3px] text-[10.5px] font-extrabold uppercase tracking-[0.3px]" style={{ background: "#FEF3D8", color: "#9A6B0F" }}>
                    <RankMark visual={rank.tierIcon} px={12} />{rank.tierName}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs" style={{ color: MUTED }}>@{p.username}</p>
            </div>
          </div>
          <div className="mt-4 divide-y divide-[#EEF1F6] border-t border-[#EEF1F6]">
            {data.discord.roles.length > 0 && (
              <div
                className={`flex flex-wrap items-center gap-1.5 py-2.5${extraRoles > 0 ? " cursor-pointer" : ""}`}
                onClick={extraRoles > 0 ? () => setRolesOpen(true) : undefined}
              >
                {shownRoles.map((r) => (
                  <RoleChip key={r.id} role={r} />
                ))}
                {extraRoles > 0 && (
                  <button
                    type="button"
                    onClick={() => setRolesOpen(true)}
                    className="flex items-center rounded-full px-2.5 py-[3px] text-[11px] font-extrabold"
                    style={{ background: "#EEF1F6", color: BRAND }}
                    aria-label={`Xem thêm ${extraRoles} role nữa`}
                  >
                    +{extraRoles}
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center justify-between gap-3 py-2.5">
              <span className="flex items-center gap-2.5 text-[13px] text-slate-600">
                <span style={{ color: BRAND }}><Ic d={IC.user} size={15} /></span>Discord ID
              </span>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-mono text-xs text-slate-700">{p.id}</span>
                <CopyButton text={p.id} label="Chép" />
              </span>
            </div>
          </div>
          {!p.memberSince && (
            <p className="mt-3 rounded-xl bg-[#F6F8FB] px-3.5 py-3 text-[13px] leading-5 text-slate-600 ring-1 ring-[#E7ECF3]">
              {webDoor
                ? "Mua ngay trên web ở mục Mua hàng — đơn hàng và chi tiêu của bạn sẽ hiện tại đây."
                : "Mở ticket Mua hàng ở kênh 🎫┊ticket trong server để đặt đơn đầu tiên — đơn hàng và chi tiêu của bạn sẽ hiện tại đây."}
            </p>
          )}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3">
        {[
          { label: "Đơn hàng", value: String(p.orderCount), color: INK },
          { label: "Tổng chi tiêu", value: vnd(p.spentVnd), color: BRAND },
        ].map((s) => (
          <div key={s.label} className={`${MINIAPP_CARD} flex flex-col justify-center px-3 py-4 text-center`}>
            <p className="truncate text-[17px] font-extrabold leading-6" style={{ color: s.color, fontFamily: "var(--font-baloo), sans-serif" }}>{s.value}</p>
            <p className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.4px]" style={{ color: MUTED }}>{s.label}</p>
          </div>
        ))}
      </section>

      <section className={`${MINIAPP_CARD} p-5`}>
        <div className="flex items-center justify-between gap-3">
          <SectionTitle icon={IC.wallet}>Tiền tiết kiệm</SectionTitle>
          <span className="shrink-0 text-[19px] font-extrabold leading-none" style={{ color: "#12703C", fontFamily: "var(--font-baloo), sans-serif" }}>
            {vnd(data.savings?.balanceVnd ?? "0")}
          </span>
        </div>
        {data.savings && data.savings.recent.length > 0 ? (
          <div className="mt-3.5 divide-y divide-[#EEF1F6] border-t border-[#EEF1F6]">
            {data.savings.recent.map((s) => (
              <div key={s.id} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0 truncate text-[13px] text-slate-600">
                  {s.orderCode ? <>Cộng từ đơn <strong className="text-slate-800">{s.orderCode}</strong></> : "Cộng tiết kiệm"}
                  <span className="block text-[11px]" style={{ color: MUTED }}>{dt(s.createdAt)}</span>
                </span>
                <span className="shrink-0 text-[13px] font-extrabold text-[#12703C]">+{vnd(s.amountVnd)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2.5 text-[13px] leading-5 text-slate-500">
            Số dư tích từ phần giảm giá của các đơn đã hoàn tất — phát sinh đầu tiên sẽ hiện tại đây.
          </p>
        )}
      </section>

      {rank.enabled && (
        <section className={`${MINIAPP_CARD} p-5`}>
          <div className="flex items-center justify-between gap-3">
            <SectionTitle icon={IC.medal} visual={rank.tierIcon}>Rank thành viên</SectionTitle>
            <span className="flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[11px] font-extrabold" style={{ background: "#FEF3D8", color: "#9A6B0F" }}>
              {rank.tierName && <RankMark visual={rank.tierIcon} px={13} />}
              {rank.tierName || "Chưa có rank"}
            </span>
          </div>
          <div className="mt-4 flex items-baseline justify-between gap-3 text-xs">
            <span style={{ color: MUTED }}>
              {rank.maxRank
                ? "Bạn đã đạt rank cao nhất"
                : rank.nextTierName
                  ? <span className="inline-flex items-center gap-1.5">Tiến trình lên rank <RoleMarkOrNull visual={rank.nextTierIcon} px={14} /><strong className="text-slate-700">{rank.nextTierName}</strong></span>
                  : "Tiến trình tích luỹ"}
            </span>
            <span className="shrink-0 text-[13px] font-extrabold" style={{ color: "#9A6B0F" }}>
              {(rank.progressPct * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%
            </span>
          </div>
          <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-[#EEF1F6]">
            <div
              className="h-full rounded-full transition-[width] duration-500 ease-out"
              style={{ width: `${Math.round(Math.max(0, Math.min(1, rank.progressPct)) * 100)}%`, background: "linear-gradient(90deg,#F2B33D,#E8930C)" }}
            />
          </div>
          {rank.maxRank ? (
            <p className="mt-3 text-[13px] leading-5 text-slate-600">
              Tổng chi tiêu <strong className="text-slate-800">{vnd(rank.spendVnd)}</strong> — cảm ơn bạn đã đồng hành cùng shop.
            </p>
          ) : rank.nextTierName ? (
            <>
              <p className="mt-3 text-[13px] leading-5 text-slate-600">
                Còn <strong style={{ color: BRAND }}>{vnd(rank.remainVnd ?? 0)}</strong> nữa để lên rank{" "}
                <strong className="text-slate-800">{rank.nextTierName}</strong>
                {rank.tierName ? <> từ rank {rank.tierName} hiện tại</> : ""}.
              </p>
              <p className="mt-1 text-xs" style={{ color: MUTED }}>
                Đã chi tiêu {vnd(rank.spendVnd)}
                {rank.nextTierMinVnd != null && <> / mốc {vnd(rank.nextTierMinVnd)}</>}
              </p>
            </>
          ) : (
            <p className="mt-3 text-[13px] leading-5 text-slate-600">
              Tổng chi tiêu <strong className="text-slate-800">{vnd(rank.spendVnd)}</strong>.
            </p>
          )}
        </section>
      )}


      {/* MENU MỞ RỘNG (Tín lệnh 2026-11-30): các mục phụ không
          nằm trên thanh tab chính. Mục đầu tiên: Đánh giá nhân
          viên (ẩn danh) — mở màn hình riêng StaffRatingView.
          CỬA WEB KHÔNG CÓ section này (Tín lệnh 2026-12-01 20:06):
          các mục đã đưa thẳng vào burger menu của chrome web,
          mỗi mục một trang riêng; Đánh giá nhân viên thì ẩn hẳn
          ở cửa web. Mini App (không webDoor) giữ nguyên. */}
      {!webDoor && (
      <section className={`${MINIAPP_CARD} p-5`}>
        <SectionTitle icon={IC.star}>Menu mở rộng</SectionTitle>
        <button
          type="button"
          onClick={onOpenStaffRating}
          className="mt-3 flex w-full items-center gap-3 rounded-xl bg-[#F8FAFD] p-3.5 text-left ring-1 ring-[#EEF1F6]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FEF3D8] text-[#9A6B0F]">
            <Ic d={IC.star} size={19} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-bold text-slate-800">Đánh giá nhân viên</span>
            <span className="mt-0.5 block text-[11.5px] leading-4" style={{ color: MUTED }}>
              Chấm sao cho nhân viên đã hỗ trợ bạn — hoàn toàn ẩn danh, chỉ shop xem được.
            </span>
          </span>
          <span className="shrink-0" style={{ color: MUTED }}><Ic d={IC.chevR} size={16} /></span>
        </button>
        {/* SỬA ĐỢT B (2026-11-30 19:57): "Bài viết và hướng dẫn"
            (blog — bài viết theo danh mục, guide sản phẩm, wizard
            khắc phục) + card FAQ RIÊNG ngay bên dưới. Service
            Status và banner thông báo cũ đã bỏ hẳn; thông báo
            chuyển lên chuông ở header. */}
        <button
          type="button"
          onClick={onOpenSupport}
          className="mt-2.5 flex w-full items-center gap-3 rounded-xl bg-[#F8FAFD] p-3.5 text-left ring-1 ring-[#EEF1F6]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E4ECFC]" style={{ color: BRAND }}>
            <Ic d={IC.shield} size={19} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-bold text-slate-800">Bài viết và hướng dẫn</span>
            <span className="mt-0.5 block text-[11.5px] leading-4" style={{ color: MUTED }}>
              Bài viết, hướng dẫn sử dụng sản phẩm và cách khắc phục sự cố từ shop.
            </span>
          </span>
          <span className="shrink-0" style={{ color: MUTED }}><Ic d={IC.chevR} size={16} /></span>
        </button>
        <button
          type="button"
          onClick={onOpenFaq}
          className="mt-2.5 flex w-full items-center gap-3 rounded-xl bg-[#F8FAFD] p-3.5 text-left ring-1 ring-[#EEF1F6]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#DCF5E7] text-[#12703C]">
            <Ic d={IC.search} size={19} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-bold text-slate-800">Câu hỏi thường gặp</span>
            <span className="mt-0.5 block text-[11.5px] leading-4" style={{ color: MUTED }}>
              Cách mua hàng, thanh toán, bảo hành và các câu hỏi hay gặp — có tìm kiếm theo từ khoá.
            </span>
          </span>
          <span className="shrink-0" style={{ color: MUTED }}><Ic d={IC.chevR} size={16} /></span>
        </button>
      </section>
      )}

      {/* Popup TOÀN BỘ role (mở từ chip "+N" / bấm vào khu vực
          role khi có hơn 3 role): đủ icon + tên + màu, đóng bằng
          nút X hoặc bấm ra ngoài (Tín lệnh 2026-11-30). */}
      {rolesOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Tất cả role của bạn">
          <button
            type="button"
            aria-label="Đóng danh sách role"
            className="absolute inset-0 h-full w-full cursor-default bg-slate-900/50"
            onClick={() => setRolesOpen(false)}
          />
          <div className="relative max-h-[80vh] w-full max-w-sm overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-extrabold text-slate-800">
                Role của bạn <span className="font-bold" style={{ color: MUTED }}>({data.discord.roles.length})</span>
              </p>
              <button
                type="button"
                onClick={() => setRolesOpen(false)}
                aria-label="Đóng"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1F4F9] text-slate-500"
              >
                <Ic d={IC.x} size={15} />
              </button>
            </div>
            <div className="mt-3.5 flex flex-wrap gap-1.5">
              {data.discord.roles.map((r) => (
                <RoleChip key={r.id} role={r} />
              ))}
            </div>
            <p className="mt-3.5 text-xs leading-5" style={{ color: MUTED }}>
              Role bạn đang có trong server Puni Store, xếp từ cao xuống thấp.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Đơn hàng ---------------- */

const ORDER_FILTERS = [
  { key: "all", label: "Tất cả" },
  { key: "awaiting", label: "Chờ thanh toán" },
  { key: "paid", label: "Đã thanh toán" },
  { key: "delivered", label: "Đã giao" },
  { key: "canceled", label: "Đã huỷ" },
  { key: "refunded", label: "Hoàn tiền" },
] as const;
type OrderFilter = (typeof ORDER_FILTERS)[number]["key"];
const PAGE_SIZE = 20;

/** Nhãn THỜI GIAN CÒN LẠI tự tick mỗi giây cho đơn chờ thanh
 *  toán (cửa web): "còn 12:34 để thanh toán" / quá hạn thì báo
 *  đã hết thời gian chờ (đơn sẽ tự huỷ theo cơ chế sẵn có). */
function RemainLabel({ expiresAt }: { expiresAt: string }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(iv);
  }, []);
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return <span className="font-bold text-[#B3261E]">đã hết thời gian chờ</span>;
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const txt = h > 0 ? `${h} giờ ${String(m).padStart(2, "0")} phút` : `${m}:${String(s % 60).padStart(2, "0")}`;
  return <span className="font-bold text-[#9A6B0F]">còn {txt} để thanh toán</span>;
}

type PendingCheckoutItem = { code: string; kind: "catalog" | "boost" | "decor"; title: string; total: string; expiresAt: string | null };

/** DẢI ĐƠN ĐANG CHỜ THANH TOÁN ở đầu mục Đơn hàng — CHỈ cửa
 *  WEB (Tín lệnh 2026-12-02 23:27: lỡ mất trang checkout thì
 *  vào Đơn hàng vẫn mở lại được tới khi hết thời gian chờ).
 *  Gộp cả 3 loại đơn web: catalog (API orders có sẵn), Boost
 *  (boost-orders) và Trang trí (decor/orders). Bấm vào 1 đơn =
 *  mở lại ĐÚNG trang checkout /user/checkout/<mã> của đơn đó.
 *  Mini App KHÔNG render dải này (luồng mua của nó riêng). */
function PendingCheckoutStrip({ api }: { api: Api }) {
  const [items, setItems] = useState<PendingCheckoutItem[] | null>(null);
  const load = useCallback(async (): Promise<PendingCheckoutItem[]> => {
    const out: PendingCheckoutItem[] = [];
    const [cat, bst, dec] = await Promise.allSettled([
      api(`/api/activity/user/orders?status=awaiting&limit=50&offset=0`),
      api(`/api/activity/user/shop/boost-orders`),
      api(`/api/activity/user/shop/decor/orders`),
    ]);
    if (cat.status === "fulfilled") {
      for (const o of (cat.value?.orders || []) as SelfOrder[]) {
        out.push({ code: o.code, kind: "catalog", title: o.itemSummary || "Đơn hàng", total: o.payableVnd, expiresAt: o.expiresAt });
      }
    }
    if (bst.status === "fulfilled") {
      for (const o of (bst.value?.orders || []) as any[]) {
        if (o.status !== "AWAITING_PAYMENT") continue;
        out.push({ code: o.code, kind: "boost", title: `${o.packageName} · ${o.boosts} boost · ${o.months} tháng`, total: String(o.priceVnd), expiresAt: o.expiresAt ?? null });
      }
    }
    if (dec.status === "fulfilled") {
      for (const o of (dec.value?.orders || []) as any[]) {
        out.push({
          code: o.code, kind: "decor",
          title: o.summary ? `${o.summary.productName}${o.summary.variantName ? ` · ${o.summary.variantName}` : ""} ×${o.summary.quantity}` : "Trang trí Discord",
          total: String(o.total), expiresAt: o.expiresAt ?? null,
        });
      }
    }
    // Đơn sắp hết hạn lên đầu (không có hạn -> cuối).
    out.sort((a, b) => (a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity) - (b.expiresAt ? new Date(b.expiresAt).getTime() : Infinity));
    return out;
  }, [api]);
  useEffect(() => {
    let dead = false;
    load().then((r) => { if (!dead) setItems(r); }).catch(() => { if (!dead) setItems([]); });
    const iv = setInterval(() => { load().then((r) => { if (!dead) setItems(r); }).catch(() => { /* giữ dải cũ */ }); }, 30000);
    return () => { dead = true; clearInterval(iv); };
  }, [load]);
  if (!items || items.length === 0) return null;
  const kindLabel = (k: PendingCheckoutItem["kind"]) => (k === "boost" ? "Boost" : k === "decor" ? "Trang trí" : "Premium");
  return (
    <section className="mb-3 rounded-2xl p-4" style={{ background: "#FFF8E6", border: "1px solid #F0DFA8" }}>
      <p className="flex items-center gap-2 text-sm font-extrabold" style={{ color: "#7A6414" }}>
        <Ic d={IC.clock} size={16} /> Đơn đang chờ thanh toán ({items.length})
      </p>
      <p className="mt-1 text-xs leading-5" style={{ color: "#8A6D1F" }}>Bấm vào đơn để mở lại trang thanh toán của đơn — còn hiệu lực tới khi hết thời gian chờ.</p>
      <div className="mt-3 space-y-2">
        {items.map((it) => (
          <button
            key={`${it.kind}-${it.code}`}
            onClick={() => { window.location.assign(`/checkout/${it.code}`); }}
            className="block w-full rounded-xl bg-white p-3 text-left"
            style={{ border: "1px solid #F0DFA8" }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-extrabold tracking-[0.2px]" style={{ color: INK, fontFamily: "var(--font-baloo), sans-serif" }}>
                  {it.code}
                  <span className="ml-2 rounded-full px-2 py-[2px] text-[10px] font-bold" style={{ background: "#FEF3D8", color: "#9A6B0F" }}>{kindLabel(it.kind)}</span>
                </p>
                <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-slate-600">{it.title}</p>
              </div>
              <span className="shrink-0 text-sm font-extrabold" style={{ color: BRAND }}>{vnd(it.total)}</span>
            </div>
            <p className="mt-2 text-xs">
              {it.expiresAt ? <RemainLabel expiresAt={it.expiresAt} /> : <span className="font-semibold text-[#9A6B0F]">chờ chọn phương thức thanh toán</span>}
              <span className="font-bold" style={{ color: BRAND }}> · Thanh toán →</span>
            </p>
          </button>
        ))}
      </div>
    </section>
  );
}

function OrdersView({ api, webDoor }: { api: Api; webDoor?: boolean }) {
  /* Dòng hỗ trợ cuối trang Đơn hàng ở CỬA WEB (Tín lệnh
   * 2026-12-03 17:59): email hỗ trợ + "hoặc tham gia server
   * Discord" — lấy từ bundle hỗ trợ, lỗi thì ẩn (fail-soft). */
  const [supportLine, setSupportLine] = useState<{ email?: string | null; inviteUrl?: string | null } | null>(null);
  useEffect(() => {
    if (!webDoor) return;
    let dead = false;
    api("/api/activity/user/support").then((d) => { if (!dead && d?.ok) setSupportLine({ email: d.supportEmail, inviteUrl: d.inviteUrl }); }).catch(() => {});
    return () => { dead = true; };
  }, [api, webDoor]);
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<OrderFilter>("all");
  const [orders, setOrders] = useState<SelfOrder[] | null>(null);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const seqRef = useRef(0);

  // Debounce ô tìm kiếm 350ms — gõ tới đâu lọc tới đó phía server.
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), 350);
    return () => clearTimeout(t);
  }, [qInput]);

  const fetchPage = useCallback(async (offset: number) => {
    const seq = ++seqRef.current;
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (q) params.set("q", q);
    if (filter !== "all") params.set("status", filter);
    const d = await api(`/api/activity/user/orders?${params.toString()}`);
    if (seq !== seqRef.current) return null; // đã có lượt tải mới hơn
    return d as { orders: SelfOrder[]; total: number };
  }, [api, q, filter]);

  // Đổi tìm kiếm/lọc -> tải lại từ đầu.
  useEffect(() => {
    let dead = false;
    setErr(null);
    setOrders(null);
    fetchPage(0)
      .then((d) => { if (!dead && d) { setOrders(d.orders); setTotal(d.total); } })
      .catch((e: any) => { if (!dead) setErr(String(e?.message || e)); });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filter]);

  // LIVE UPDATES (Đợt A mục 2): danh sách tự nạp lại NHẸ mỗi
  // 20 giây khi app đang hiện + ngay khi app hiện lại
  // (visibilitychange/focus — cùng cơ chế vỏ activity-shell).
  // Không websocket. Polling dừng khi app ẩn (guard trong tick)
  // và khi component unmount (cleanup). Nạp lại đúng số đơn đang
  // hiện (tối đa 100) từ route orders hiện có — không route mới.
  const ordersLenRef = useRef(0);
  ordersLenRef.current = orders?.length ?? 0;
  const refreshList = useCallback(async () => {
    const seq = ++seqRef.current;
    const take = Math.min(100, Math.max(PAGE_SIZE, ordersLenRef.current));
    const params = new URLSearchParams({ limit: String(take), offset: "0" });
    if (q) params.set("q", q);
    if (filter !== "all") params.set("status", filter);
    const d = await api(`/api/activity/user/orders?${params.toString()}`) as { orders: SelfOrder[]; total: number };
    if (seq !== seqRef.current) return;
    setOrders(d.orders);
    setTotal(d.total);
  }, [api, q, filter]);
  const hasOrdersRef = useRef(false);
  hasOrdersRef.current = orders !== null;
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible" || !hasOrdersRef.current) return;
      void refreshList().catch(() => { /* giữ danh sách cũ — chu kỳ sau thử lại */ });
    };
    const t = setInterval(tick, 20000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [refreshList]);

  const loadMore = useCallback(async () => {
    if (!orders || loadingMore) return;
    setLoadingMore(true);
    try {
      const d = await fetchPage(orders.length);
      if (d) { setOrders([...orders, ...d.orders]); setTotal(d.total); }
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setLoadingMore(false);
    }
  }, [fetchPage, orders, loadingMore]);

  if (openCode) return <OrderDetail api={api} code={openCode} onBack={() => setOpenCode(null)} />;

  const filtered = q !== "" || filter !== "all";
  return (
    <div>
      {webDoor && <PendingCheckoutStrip api={api} />}
      <div className={`${MINIAPP_CARD} flex items-center gap-2 px-3.5 py-2.5`}>
        <span style={{ color: MUTED }}><Ic d={IC.search} size={17} /></span>
        <input
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          placeholder="Tìm mã đơn hoặc sản phẩm…"
          className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none placeholder:text-[#8A97AC]"
          type="search"
        />
        {qInput && (
          <button onClick={() => setQInput("")} className="shrink-0 text-xs font-bold" style={{ color: BRAND }}>Xoá</button>
        )}
      </div>

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {ORDER_FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
              style={active
                ? { background: BRAND, color: "#fff", border: `1px solid ${BRAND}` }
                : { background: "#fff", color: "#5B6B82", border: "1px solid #E7ECF3" }}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="mt-3">
        {err && <ErrorCard text={err} />}
        {!err && !orders && <Loading />}
        {!err && orders && orders.length === 0 && (
          <section className={`${MINIAPP_CARD} p-5`}>
            {filtered ? (
              <>
                <p className="text-sm font-bold text-slate-800">Không tìm thấy đơn nào khớp</p>
                <p className="mt-2 text-[13px] leading-5 text-slate-500">Thử đổi từ khoá hoặc bỏ bớt bộ lọc — hệ thống chỉ tìm trong đơn hàng của chính bạn.</p>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-slate-800">Bạn chưa có đơn hàng nào</p>
                <p className="mt-2 text-[13px] leading-5 text-slate-500">{webDoor ? "Mua ngay trên web ở mục Mua hàng — đơn sẽ hiện tại đây." : "Mở ticket Mua hàng ở kênh 🎫┊ticket trong server để đặt đơn — đơn sẽ hiện tại đây."}</p>
              </>
            )}
          </section>
        )}
        {!err && orders && orders.length > 0 && (
          <div className="space-y-3">
            {orders.map((o) => {
              /* Cửa WEB: đơn đang chờ thanh toán bấm vào là vào
               * lại TRANG CHECKOUT của đơn (không mở chi tiết
               * tại chỗ) + thẻ nổi bật viền vàng kèm thời gian
               * còn lại tick trực tiếp. Mini App giữ nguyên. */
              const awaitingWeb = !!webDoor && o.status === "AWAITING_PAYMENT";
              return (
              <button
                key={o.code}
                onClick={() => { if (awaitingWeb) { window.location.assign(`/checkout/${o.code}`); } else setOpenCode(o.code); }}
                className={`${MINIAPP_CARD} block w-full p-4 text-left`}
                style={awaitingWeb ? { border: "1px solid #F0DFA8", background: "#FFFBEB" } : undefined}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold tracking-[0.2px]" style={{ color: INK, fontFamily: "var(--font-baloo), sans-serif" }}>{o.code}</p>
                    <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-slate-600">{o.itemSummary || "—"}</p>
                  </div>
                  <StatusChip status={o.status} />
                </div>
                <div className="mt-3 flex items-baseline justify-between gap-2 border-t border-[#EEF1F6] pt-2.5">
                  <span className="text-xs" style={{ color: MUTED }}>
                    {dt(o.createdAt)}
                    {o.status === "AWAITING_PAYMENT" && o.expiresAt && (webDoor
                      ? <> · <RemainLabel expiresAt={o.expiresAt} /></>
                      : <span className="font-semibold text-[#9A6B0F]"> · hạn {dt(o.expiresAt)}</span>)}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    {Number(o.discountVnd) > 0 && (
                      <span className="text-[11px] font-semibold text-[#12703C]">đã giảm {vnd(o.discountVnd)}</span>
                    )}
                    <span className="text-sm font-extrabold" style={{ color: BRAND }}>{vnd(o.payableVnd)}</span>
                    <span style={{ color: MUTED }}><Ic d={IC.chevR} size={14} /></span>
                  </span>
                </div>
              </button>
              );
            })}
            <p className="pt-1 text-center text-xs" style={{ color: MUTED }}>Đã hiện {orders.length}/{total} đơn</p>
            {orders.length < total && (
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className={`${MINIAPP_CARD} block w-full py-3 text-center text-sm font-bold disabled:opacity-60`}
                style={{ color: BRAND }}
              >
                {loadingMore ? "Đang tải…" : "Tải thêm đơn"}
              </button>
            )}
          </div>
        )}
      </div>
      {webDoor && supportLine ? (
        <div className="mt-4">
          <SupportEmailLine email={supportLine.email} inviteUrl={supportLine.inviteUrl} />
        </div>
      ) : null}
    </div>
  );
}

function OrderDetail({ api, code, onBack }: { api: Api; code: string; onBack: () => void }) {
  // LIVE UPDATES (Đợt A mục 2): chi tiết đơn tự nạp lại mỗi 20
  // giây khi app đang hiện + ngay khi app hiện lại, CHỈ khi đơn
  // còn "sống" (PENDING/AWAITING_PAYMENT/PAID/DELIVERED — xem
  // puniOrderStatusIsLive); đơn đã kết thúc (COMPLETED/CANCELED/
  // REFUNDED) dừng polling. Dùng đúng route chi tiết hiện có.
  const [data, setData] = useState<SelfOrderDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [seq, setSeq] = useState(0);
  const retry = useCallback(() => setSeq((x) => x + 1), []);
  const detailPath = `/api/activity/user/order/${encodeURIComponent(code)}`;
  useEffect(() => {
    let dead = false;
    setErr(null);
    api(detailPath)
      .then((d) => { if (!dead) setData(d as SelfOrderDetail); })
      .catch((e: any) => { if (!dead) setErr(String(e?.message || e)); });
    return () => { dead = true; };
  }, [api, detailPath, seq]);
  const liveStatus = data?.order.status ?? "";
  useEffect(() => {
    if (!liveStatus || !puniOrderStatusIsLive(liveStatus)) return;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      api(detailPath)
        .then((d) => setData(d as SelfOrderDetail))
        .catch(() => { /* giữ dữ liệu cũ — chu kỳ sau thử lại */ });
    };
    const t = setInterval(tick, 20000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [api, detailPath, liveStatus]);
  const o = data?.order;
  const delivered = o && (o.status === "DELIVERED" || o.status === "COMPLETED");
  const [couponInput, setCouponInput] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponMsg, setCouponMsg] = useState<{ text: string; err: boolean } | null>(null);

  const applyCoupon = async () => {
    const raw = couponInput.trim();
    if (!raw || couponBusy) return;
    setCouponBusy(true);
    setCouponMsg(null);
    try {
      const r = await api(`/api/activity/user/order/${encodeURIComponent(code)}/coupon`, {
        method: "POST",
        body: JSON.stringify({ code: raw }),
      });
      setCouponMsg({ text: `Đã áp mã ${r.couponCode} — giảm ${vnd(r.discountVnd)}. Số cần thanh toán: ${vnd(r.payableVnd)}.`, err: false });
      setCouponInput("");
      retry();
    } catch (e: any) {
      setCouponMsg({ text: String(e?.message || "Không áp được mã — thử lại sau nhé."), err: true });
    } finally {
      setCouponBusy(false);
    }
  };

  const removeCoupon = async () => {
    if (couponBusy) return;
    setCouponBusy(true);
    setCouponMsg(null);
    try {
      await api(`/api/activity/user/order/${encodeURIComponent(code)}/coupon`, { method: "DELETE" });
      setCouponMsg({ text: "Đã bỏ mã giảm giá khỏi đơn.", err: false });
      retry();
    } catch (e: any) {
      setCouponMsg({ text: String(e?.message || "Không bỏ được mã — thử lại sau nhé."), err: true });
    } finally {
      setCouponBusy(false);
    }
  };
  return (
    <div>
      <button onClick={onBack} className="mb-3 flex items-center gap-1 text-sm font-bold" style={{ color: BRAND }}>
        <Ic d={IC.chevL} size={16} /> Đơn hàng của tôi
      </button>
      {err && <><ErrorCard text={err} /><button onClick={retry} className="mt-3 text-sm font-bold" style={{ color: BRAND }}>Thử lại</button></>}
      {!err && !data && <Loading />}
      {data && o && (
        <section className={`${MINIAPP_CARD} p-5`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate text-[16px] font-extrabold tracking-[0.2px]" style={{ color: INK, fontFamily: "var(--font-baloo), sans-serif" }}>{o.code}</h3>
              <CopyButton text={o.code} label="Chép mã" />
            </div>
            <StatusChip status={o.status} />
          </div>

          <OrderProgressBar status={o.status} />

          <div className="mt-4 space-y-0">
            {[
              { label: "Tạo đơn", time: o.createdAt, done: true },
              o.paidAt
                ? { label: "Đã thanh toán", time: o.paidAt, done: true }
                : o.status === "AWAITING_PAYMENT" && o.expiresAt
                  ? { label: "Hạn thanh toán", time: o.expiresAt, done: false }
                  : null,
              delivered ? { label: "Đã giao hàng", time: o.updatedAt, done: true } : null,
            ].filter(Boolean).map((s: any, i: number, arr: any[]) => (
              <div key={s.label} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.done ? BRAND : "#C9D4E6" }} />
                  {i < arr.length - 1 && <span className="w-px flex-1 bg-[#E7ECF3]" />}
                </div>
                <div className="flex flex-1 items-baseline justify-between gap-3 pb-3">
                  <span className="text-[13px] font-semibold text-slate-700">{s.label}</span>
                  <span className="text-[13px]" style={{ color: MUTED }}>{dt(s.time)}</span>
                </div>
              </div>
            ))}
          </div>

          <dl className="space-y-2.5 border-t border-[#EEF1F6] pt-3.5 text-[13px]">
            <div className="flex justify-between gap-3"><dt style={{ color: MUTED }}>Phương thức thanh toán</dt><dd className="font-semibold text-slate-700">{payMethodLabel(o.payMethod)}</dd></div>
            <div className="flex justify-between gap-3"><dt style={{ color: MUTED }}>Trạng thái thanh toán</dt><dd className="font-semibold text-slate-700">{payStatusLabel(o.status)}</dd></div>
            {o.note && <div className="flex justify-between gap-3"><dt style={{ color: MUTED }}>Ghi chú</dt><dd className="text-right font-semibold text-slate-700">{o.note}</dd></div>}
          </dl>

          <div className="mt-4 border-t border-[#EEF1F6] pt-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Sản phẩm</p>
            <ul className="space-y-3">
              {data.items.map((it, i) => (
                <li key={i} className="text-[13px]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-slate-700">
                      <span className="font-semibold">{it.productName}</span>
                      <span style={{ color: MUTED }}> · {it.variantName}</span>
                      {it.hasDelivery && <span className="ml-1.5 rounded-full bg-[#DCF5E7] px-1.5 py-[1px] text-[10px] font-bold text-[#12703C]">Đã giao</span>}
                    </span>
                    <span className="shrink-0 font-bold text-slate-800">{vnd(Number(it.priceVnd) * it.quantity)}</span>
                  </div>
                  <p className="mt-0.5 text-xs" style={{ color: MUTED }}>{vnd(it.priceVnd)} × {it.quantity}</p>
                  {it.deliveryData && <DeliveryBox text={it.deliveryData} />}
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-4 space-y-1.5 border-t border-[#EEF1F6] pt-3">
            {Number(o.discountVnd) > 0 && (
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-slate-600">Tổng cộng</span>
                <span className="text-sm font-bold text-slate-800">{vnd(o.totalVnd)}</span>
              </div>
            )}
            {Number(o.discountVnd) > 0 && (
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-slate-600">Giảm giá{o.couponCode ? ` (${o.couponCode})` : ""}</span>
                <span className="text-sm font-bold text-[#12703C]">−{vnd(o.discountVnd)}</span>
              </div>
            )}
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-semibold text-slate-600">{Number(o.discountVnd) > 0 ? "Cần thanh toán" : "Tổng cộng"}</span>
              <span className="text-[17px] font-extrabold" style={{ color: BRAND }}>{vnd(o.payableVnd)}</span>
            </div>
          </div>

          {/* BẢNG ĐIỀU KHIỂN ĐƠN (Đợt A mục 3): MỘT panel gom mọi
              thao tác của khách theo trạng thái đơn — thanh toán
              + mã giảm + huỷ (đơn chờ thanh toán), bảo hành (nối
              WarrantyBlock hiện có — KHÔNG dựng đường thứ hai) +
              feedback (đơn đã giao). Mọi thao tác qua route/lõi
              hiện hành. Panel kết thúc sau FeedbackBlock. */}
          <div className="mt-4 rounded-2xl bg-[#F8FAFD] px-3.5 pb-1 pt-3.5 ring-1 ring-[#E7ECF3]">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>
              <Ic d={IC.wallet} size={13} /> Thao tác với đơn này
            </p>
            {o.status === "AWAITING_PAYMENT" && (
              <div className="mt-3 rounded-xl bg-white px-3.5 py-3 ring-1 ring-[#E7ECF3]">
                <p className="text-[13px] font-bold text-slate-800">Thanh toán {vnd(o.payableVnd)}</p>
                <p className="mt-1 text-[13px] leading-5 text-slate-600">
                  Chuyển khoản đúng số tiền trên kèm mã đơn <b>{o.code}</b> theo hướng dẫn thanh toán (kèm mã QR) trong ticket/DM Discord của đơn này — hệ thống tự xác nhận khi tiền về và trạng thái đơn tự cập nhật ngay tại đây.
                  {o.expiresAt && <> Hạn thanh toán: <b>{dt(o.expiresAt)}</b>.</>}
                </p>
              </div>
            )}
          {o.status === "AWAITING_PAYMENT" && (
            <div className="mt-4 border-t border-[#EEF1F6] pt-3.5">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Mã giảm giá</p>
              {o.couponCode ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="rounded-full bg-[#DCF5E7] px-2.5 py-1 text-[12px] font-bold text-[#12703C]">{o.couponCode} · giảm {vnd(o.discountVnd)}</span>
                  <button onClick={() => void removeCoupon()} disabled={couponBusy} className="shrink-0 text-[13px] font-bold text-rose-600 disabled:opacity-50">
                    {couponBusy ? "Đang bỏ…" : "Bỏ mã"}
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Nhập mã giảm giá"
                    className="min-w-0 flex-1 rounded-lg border border-[#D8E0EC] px-3 py-2 text-sm font-semibold uppercase outline-none focus:border-[#2F5BC0]"
                  />
                  <button
                    onClick={() => void applyCoupon()}
                    disabled={couponBusy || !couponInput.trim()}
                    className="shrink-0 rounded-lg px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                    style={{ background: BRAND }}
                  >
                    {couponBusy ? "Đang áp…" : "Áp dụng"}
                  </button>
                </div>
              )}
              {couponMsg && (
                <p className={`mt-2 text-[13px] leading-5 ${couponMsg.err ? "font-semibold text-rose-600" : "font-semibold text-[#12703C]"}`}>{couponMsg.text}</p>
              )}
              <p className="mt-2 text-xs leading-5" style={{ color: MUTED }}>
                Số tiền chuyển khoản phải đúng số <b>Cần thanh toán</b> ở trên. Tiền được giảm sẽ thành tiền tiết kiệm của bạn khi đơn giao thành công.
              </p>
            </div>
          )}

          {o.status === "AWAITING_PAYMENT" && <CancelOrderBlock api={api} code={o.code} onCanceled={retry} />}
          {delivered && <WarrantyBlock api={api} code={o.code} />}
          {delivered && <FeedbackBlock api={api} code={o.code} />}
          </div>
        </section>
      )}
    </div>
  );
}

/** Khách TỰ HUỶ đơn chưa thanh toán (Đợt A mục 4): xác nhận 2
 *  chạm ngay trong panel, gọi route cancel tự phục vụ (lõi huỷ
 *  dùng chung phía server, khoá chủ đơn theo phiên). Huỷ xong
 *  nạp lại chi tiết — đơn chuyển CANCELED và thanh tiến trình
 *  hiện nhánh kết thúc riêng. */
function CancelOrderBlock({ api, code, onCanceled }: { api: Api; code: string; onCanceled: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const cancel = async () => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/activity/user/order/${encodeURIComponent(code)}/cancel`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setConfirming(false);
      setMsg({ text: "Đã huỷ đơn — kho và lượt pick (nếu có) đã được hoàn lại.", err: false });
      onCanceled();
    } catch (e: any) {
      setMsg({ text: String(e?.message || "Không huỷ được đơn — thử lại sau nhé."), err: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-4 border-t border-[#EEF1F6] pt-3.5">
      <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Huỷ đơn</p>
      {!confirming ? (
        <div>
          <p className="text-[13px] leading-5" style={{ color: MUTED }}>
            Đổi ý? Bạn tự huỷ được đơn này khi chưa thanh toán — không cần nhờ nhân viên.
          </p>
          <div className="mt-2">
            <button
              onClick={() => setConfirming(true)}
              className="rounded-lg px-3 py-2 text-sm font-bold text-rose-600 ring-1 ring-rose-200"
            >
              Huỷ đơn này
            </button>
          </div>
        </div>
      ) : (
        <div>
          <p className="text-[13px] leading-5 text-slate-700">
            Huỷ đơn <b>{code}</b>? Kho đang giữ cho đơn sẽ được nhả lại và đơn không thanh toán được nữa.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              onClick={() => void cancel()}
              disabled={busy}
              className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              {busy ? "Đang huỷ…" : "Xác nhận huỷ"}
            </button>
            <button
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="rounded-lg px-3 py-2 text-sm font-bold text-slate-600 ring-1 ring-[#D8E0EC] disabled:opacity-50"
            >
              Giữ lại đơn
            </button>
          </div>
        </div>
      )}
      {msg && (
        <p className={`mt-2 text-[13px] leading-5 ${msg.err ? "font-semibold text-rose-600" : "font-semibold text-[#12703C]"}`}>{msg.text}</p>
      )}
    </div>
  );
}

type WarrantyState = { state: string; channelId: string | null; channelUrl: string | null };

/** Bảo hành theo ĐƠN (Tín lệnh 2026-11-30 18:43): chỉ đơn ĐÃ
 *  GIAO mới có khối này — khách bấm nút là bot TỰ MỞ ticket Bảo
 *  hành cho đúng đơn đó trong Discord. Trạng thái đọc từ server
 *  (suy ra từ job + ticket thật, lưu bền phía bot): chưa mở ->
 *  nút mở (xác nhận gọn 2 chạm ngay trong khối); đang mở -> tự
 *  kiểm lại mỗi 4 giây và khi app hiện lại; đã mở -> nút link
 *  sang kênh ticket; đang có ticket mở khác -> báo rõ kèm link
 *  kênh đó; lỗi -> báo dễ hiểu + nút thử lại. */
function WarrantyBlock({ api, code }: { api: Api; code: string }) {
  const [w, setW] = useState<WarrantyState | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/activity/user/order/${encodeURIComponent(code)}/warranty`);
      if (d.warranty) setW(d.warranty as WarrantyState);
    } catch {
      /* giữ trạng thái đã có — lần kiểm sau thử lại */
    }
  }, [api, code]);

  useEffect(() => { void load(); }, [load]);

  // Đang mở dở: tự kiểm lại định kỳ + ngay khi app được hiện lại
  // (khách quay lại màn hình) cho tới khi bot mở xong kênh.
  useEffect(() => {
    if (w?.state !== "opening") return;
    const t = setInterval(() => { void load(); }, 4000);
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
    };
  }, [w?.state, load]);

  const request = async () => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api(`/api/activity/user/order/${encodeURIComponent(code)}/warranty`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (r.warranty) setW(r.warranty as WarrantyState);
      setConfirming(false);
      if (r.warranty?.state === "blocked") {
        setMsg({ text: "Bạn đang có 1 ticket đang mở — đóng ticket đó trước rồi quay lại mở bảo hành nhé.", err: true });
      } else if (r.warranty?.state === "opening" || r.warranty?.state === "open") {
        toast.success("Đã gửi yêu cầu mở ticket bảo hành");
      }
    } catch (e: any) {
      setMsg({ text: String(e?.message || "Chưa mở được ticket bảo hành — thử lại sau nhé."), err: true });
    } finally {
      setBusy(false);
    }
  };

  const linkBtn = (url: string, label: string) => (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold text-white"
      style={{ background: BRAND }}
    >
      <Ic d={IC.ticket} size={15} /> {label}
    </a>
  );

  return (
    <div className="mt-4 border-t border-[#EEF1F6] pt-3.5">
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>
        <Ic d={IC.shield} size={13} /> Bảo hành
      </p>
      {!w && <p className="text-[13px]" style={{ color: MUTED }}>Đang tải…</p>}
      {w?.state === "none" && !confirming && (
        <div>
          <p className="text-[13px] leading-5" style={{ color: MUTED }}>
            Sản phẩm của đơn này gặp lỗi? Mở ticket bảo hành để nhân viên hỗ trợ riêng ngay trong Discord.
          </p>
          <div className="mt-2">
            <button
              onClick={() => setConfirming(true)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold text-white"
              style={{ background: BRAND }}
            >
              <Ic d={IC.shield} size={15} /> Bảo hành
            </button>
          </div>
        </div>
      )}
      {w?.state === "none" && confirming && (
        <div>
          <p className="text-[13px] leading-5 text-slate-700">
            Mở ticket bảo hành cho đơn <b>{code}</b>? Bot sẽ tạo 1 kênh riêng trong Discord và gọi nhân viên vào hỗ trợ.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              onClick={() => void request()}
              disabled={busy}
              className="rounded-lg px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
              style={{ background: BRAND }}
            >
              {busy ? "Đang mở…" : "Mở ticket"}
            </button>
            <button
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="rounded-lg px-3 py-2 text-sm font-bold text-slate-600 ring-1 ring-[#D8E0EC] disabled:opacity-50"
            >
              Huỷ
            </button>
          </div>
        </div>
      )}
      {w?.state === "opening" && (
        <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
          <Ic d={IC.clock} size={15} /> Đang mở ticket bảo hành… (thường chỉ vài giây)
        </p>
      )}
      {w?.state === "open" && (
        <div>
          <p className="text-[13px] leading-5" style={{ color: MUTED }}>Ticket bảo hành của đơn này đang mở — bấm để vào kênh trao đổi với nhân viên.</p>
          <div className="mt-2">{w.channelUrl && linkBtn(w.channelUrl, "Mở ticket bảo hành")}</div>
        </div>
      )}
      {w?.state === "blocked" && (
        <div>
          <p className="text-[13px] leading-5 font-semibold text-[#9A6B0F]">
            Bạn đang có 1 ticket đang mở nên chưa mở thêm được — đóng ticket đó trước rồi quay lại đây mở bảo hành nhé.
          </p>
          <div className="mt-2 flex gap-2">
            {w.channelUrl && linkBtn(w.channelUrl, "Mở ticket đang mở")}
            <button onClick={() => void load()} className="rounded-lg px-3 py-2 text-sm font-bold text-slate-600 ring-1 ring-[#D8E0EC]">
              Kiểm tra lại
            </button>
          </div>
        </div>
      )}
      {w?.state === "error" && (
        <div>
          <p className="text-[13px] leading-5 font-semibold text-rose-600">
            Mở ticket bảo hành đang gặp lỗi — hệ thống sẽ tự thử lại, hoặc bạn bấm thử lại ngay.
          </p>
          <div className="mt-2">
            <button
              onClick={() => void request()}
              disabled={busy}
              className="rounded-lg px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
              style={{ background: BRAND }}
            >
              {busy ? "Đang mở…" : "Thử lại"}
            </button>
          </div>
        </div>
      )}
      {msg && (
        <p className={`mt-2 text-[13px] leading-5 ${msg.err ? "font-semibold text-rose-600" : "font-semibold text-[#12703C]"}`}>{msg.text}</p>
      )}
    </div>
  );
}

/** Feedback theo ĐƠN (Tín chốt 2026-11-30; mở rộng 2026-12-01
 *  23:03 — ĐỒNG BỘ lệnh /feedback phía bot): form đủ 4 phần —
 *  (1) CHỌN SẢN PHẨM (sản phẩm của các đơn đã giao của khách;
 *  mở từ đơn nào thì sản phẩm của đơn đó được chọn sẵn; chọn
 *  sản phẩm khác = feedback neo vào đơn chứa sản phẩm đó),
 *  (2) SỐ SAO 1–5 bấm chọn, (3) NỘI DUNG, (4) ẢNH đính kèm tuỳ
 *  chọn bằng TẢI LÊN file (không dán link). Ghi vào CÙNG bảng
 *  Feedback ở DB bot + job đăng kênh như feedback từ Discord —
 *  một nguồn duy nhất cho cả Mini App, cửa web và kênh. Server
 *  khoá 1 đơn 1 feedback ở tầng DB + kiểm sản phẩm thuộc đơn. */
type FbChoice = { productId: string; productName: string; orderCode: string; reviewed: boolean };
type FbSaved = { content: string; createdAt: string; rating: number | null; imageUrl: string | null };

export function FeedbackBlock({ api, code }: { api: Api; code: string }) {
  const [state, setState] = useState<"loading" | "none" | "sent">("loading");
  const [saved, setSaved] = useState<FbSaved | null>(null);
  const [choices, setChoices] = useState<FbChoice[]>([]);
  const [productId, setProductId] = useState<string>("");
  const [rating, setRating] = useState(0);
  const [draft, setDraft] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const d = await api(`/api/activity/user/order/${encodeURIComponent(code)}/feedback`);
        if (!alive) return;
        if (d.feedback) {
          setSaved(d.feedback);
          setState("sent");
        } else {
          const list: FbChoice[] = Array.isArray(d.form?.choices) ? d.form.choices : [];
          setChoices(list);
          const cur = d.form?.currentProductId || list.find((c) => c.orderCode === code)?.productId || list[0]?.productId || "";
          setProductId(cur);
          setState("none");
        }
      } catch {
        if (alive) setState("none");
      }
    })();
    return () => { alive = false; };
  }, [api, code]);

  const selected = choices.find((c) => c.productId === productId) || null;
  const anchorCode = selected?.orderCode || code;

  const pickImage = async (file: File | null) => {
    if (!file || uploading) return;
    setUploading(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api("/api/activity/user/feedback/image", { method: "POST", body: fd });
      setImageUrl(String(r.url));
    } catch (e: any) {
      setMsg({ text: String(e?.message || "Tải ảnh thất bại — thử lại nhé."), err: true });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async () => {
    const content = draft.trim();
    if (!content || busy || rating < 1 || selected?.reviewed) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api(`/api/activity/user/order/${encodeURIComponent(anchorCode)}/feedback`, {
        method: "POST",
        body: JSON.stringify({ content, rating, productId: productId || undefined, imageUrl: imageUrl || undefined }),
      });
      setSaved(r.feedback);
      setState("sent");
      setMsg({ text: r.already ? "Bạn đã gửi feedback cho đơn này rồi." : "Đã gửi feedback — cảm ơn bạn!", err: false });
    } catch (e: any) {
      setMsg({ text: String(e?.message || "Chưa gửi được feedback — thử lại sau nhé."), err: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 border-t border-[#EEF1F6] pt-3.5">
      <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Đánh giá của bạn</p>
      {state === "loading" && <p className="text-[13px]" style={{ color: MUTED }}>Đang tải…</p>}
      {state === "sent" && saved && (
        <div>
          {saved.rating ? (
            <div className="mb-1.5 flex items-center gap-0.5" aria-label={`${saved.rating} sao`}>
              {[1, 2, 3, 4, 5].map((n) => <StarFill key={n} filled={n <= (saved.rating ?? 0)} size={18} />)}
            </div>
          ) : null}
          <p className="whitespace-pre-wrap rounded-xl bg-[#F6F8FB] px-3 py-2.5 text-[13px] leading-5 text-slate-700 ring-1 ring-[#E7ECF3]">{saved.content}</p>
          {saved.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={saved.imageUrl} alt="Ảnh đính kèm feedback" className="mt-2 max-h-44 w-full rounded-xl object-cover ring-1 ring-[#E7ECF3]" />
          ) : null}
          <p className="mt-1.5 text-xs" style={{ color: MUTED }}>Bạn đã gửi đánh giá cho đơn này — mỗi đơn chỉ gửi được 1 lần.</p>
        </div>
      )}
      {state === "none" && (
        <div>
          {choices.length > 1 ? (
            <label className="mb-2 block">
              <span className="mb-1 block text-xs font-semibold text-slate-500">Sản phẩm</span>
              <select
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="w-full rounded-lg border border-[#D8E0EC] bg-white px-3 py-2 text-sm outline-none focus:border-[#2F5BC0]"
              >
                {choices.map((c) => (
                  <option key={c.productId} value={c.productId}>{c.productName}{c.reviewed ? " (đã đánh giá)" : ""}</option>
                ))}
              </select>
            </label>
          ) : selected ? (
            <p className="mb-2 text-[13px] text-slate-600">Sản phẩm: <strong className="text-slate-800">{selected.productName}</strong></p>
          ) : null}
          <div className="mb-1 flex items-center gap-1" role="radiogroup" aria-label="Số sao">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} sao`} onClick={() => setRating(n)} className="p-0.5">
                <StarFill filled={n <= rating} size={30} />
              </button>
            ))}
            <span className="ml-1.5 text-[13px] font-semibold text-slate-500">{rating ? STAR_LABELS[rating] : "Chọn số sao"}</span>
          </div>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="Nhận xét của bạn về sản phẩm / trải nghiệm mua hàng…"
            className="w-full rounded-lg border border-[#D8E0EC] px-3 py-2 text-sm leading-5 outline-none focus:border-[#2F5BC0]"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => void pickImage(e.target.files?.[0] ?? null)} />
            {imageUrl ? (
              <span className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageUrl} alt="Ảnh đính kèm" className="h-10 w-10 rounded-lg object-cover ring-1 ring-[#E7ECF3]" />
                <button type="button" onClick={() => setImageUrl(null)} className="text-xs font-bold text-rose-600">Xoá ảnh</button>
              </span>
            ) : (
              <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="rounded-lg border border-dashed border-[#B9C6DA] px-3 py-2 text-[13px] font-bold text-slate-500 disabled:opacity-50">
                {uploading ? "Đang tải ảnh…" : "Đính kèm ảnh (tuỳ chọn)"}
              </button>
            )}
            <span className="flex-1" />
            <button
              onClick={() => void submit()}
              disabled={busy || uploading || draft.trim().length < 3 || rating < 1 || !!selected?.reviewed}
              className="rounded-lg px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
              style={{ background: BRAND }}
            >
              {busy ? "Đang gửi…" : "Gửi đánh giá"}
            </button>
          </div>
          {selected?.reviewed && (
            <p className="mt-1.5 text-xs font-semibold text-amber-600">Sản phẩm này đã được bạn đánh giá ở đơn {selected.orderCode} — mỗi đơn chỉ gửi 1 lần.</p>
          )}
        </div>
      )}
      {msg && (
        <p className={`mt-2 text-[13px] leading-5 ${msg.err ? "font-semibold text-rose-600" : "font-semibold text-[#12703C]"}`}>{msg.text}</p>
      )}
    </div>
  );
}

/** Khối nội dung đã giao của chính chủ đơn (server chỉ giải mã
 *  cho chủ đơn của phiên) — chữ mono, giữ nguyên xuống dòng, có
 *  nút sao chép để khách lấy nhanh tài khoản/key đã mua. */
function DeliveryBox({ text }: { text: string }) {
  return (
    <div className="mt-2 rounded-xl bg-[#F6F8FB] ring-1 ring-[#E7ECF3]">
      <div className="flex items-center justify-between gap-2 px-3 pt-2">
        <span className="text-[10.5px] font-bold uppercase tracking-[0.6px] text-[#12703C]">Nội dung đã giao</span>
        <CopyButton text={text} />
      </div>
      <pre className="whitespace-pre-wrap break-all px-3 pb-3 pt-1 font-mono text-[12px] leading-5 text-slate-800">{text}</pre>
    </div>
  );
}

/* ---------------- Bảng xếp hạng (bục vinh danh) ----------------
 * Bố cục theo mockup Tín duyệt 2026-11-30: thẻ tím Puni chứa bục
 * 1-2-3 (hạng 1 ở GIỮA — avatar lớn nhất, vương miện + vòng hào
 * quang vàng, bục vàng cao nhất, tiền to hơn; hạng 2 trái bục
 * bạc; hạng 3 phải bục đồng), bên dưới là thẻ trắng hạng 4→10.
 * Avatar + DECO là của THẬT từng khách (route leaderboard trả từ
 * lib puni-discord-user) — deco phủ 120% đúng hình học đã chuẩn
 * hoá ở hồ sơ (lớp riêng ngang cấp NGOÀI lớp tròn avatar). */

/** Tông màu chip rank theo TÊN bậc (bậc do admin cấu hình động
 *  nên map theo tên đã bỏ dấu: kim cương/vàng/bạc/đồng như mockup;
 *  tên lạ -> tông tím brand). */
function bxhTierTone(tierName: string | null): { bg: string; color: string } {
  const k = (tierName || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  if (k.includes("kim cuong") || k.includes("diamond")) return { bg: "#E0F7FF", color: "#0E7BA6" };
  if (k.includes("vang") || k.includes("gold")) return { bg: "#FFF3CF", color: "#9A6B00" };
  if (k.includes("bac") || k.includes("silver") || k.includes("platinum") || k.includes("bach kim")) return { bg: "#EEF1F5", color: "#5D6A7D" };
  if (k.includes("dong") || k.includes("bronze") || k.includes("copper")) return { bg: "#FBE7D3", color: "#96551F" };
  return { bg: "#E9E2FF", color: "#5B3DF0" };
}

/** Chip bậc rank của 1 dòng BXH: icon THẬT của role gắn với bậc
 *  (RankMark — lùi về medal mặc định khi bậc chưa gắn role/icon)
 *  + tên bậc. Chưa có bậc (rank tắt / chưa đạt mốc đầu) -> không
 *  hiện chip. Trên bục: nền trắng mờ như mockup, chữ giữ màu bậc. */
function BoardRankChip({ row, onPodium }: { row: BoardRow; onPodium?: boolean }) {
  if (!row.tierName) return null;
  const tone = bxhTierTone(row.tierName);
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-[2.5px] text-[10.5px] font-bold"
      style={{ background: onPodium ? "rgba(255,255,255,0.92)" : tone.bg, color: tone.color }}
    >
      <RankMark visual={row.tierIcon} px={11} />{row.tierName}
    </span>
  );
}

/** Avatar BXH 2 lớp tách hẳn như hồ sơ: lớp tròn tự cắt bằng
 *  overflow-hidden riêng (ring trắng thuộc lớp này), lớp DECO
 *  phủ 120% là lớp riêng ngang cấp nằm NGOÀI — không bị cắt, không
 *  bị ring đè. Ảnh lỗi -> chữ cái đầu trên nền gradient; deco lỗi
 *  -> tự ẩn. `gold` = hào quang vàng của hạng 1. */
function LeaderAvatar({ row, size, gold }: { row: BoardRow; size: number; gold?: boolean }) {
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [decoBroken, setDecoBroken] = useState(false);
  const initial = (row.name.trim()[0] || "P").toUpperCase();
  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }}>
      <span
        className="absolute inset-0 overflow-hidden rounded-full bg-white ring-[3px] ring-white"
        style={gold ? { boxShadow: "0 0 0 4px rgba(255,209,26,0.85), 0 0 22px 6px rgba(255,209,26,0.55)" } : { boxShadow: "0 2px 8px rgba(43,16,96,0.18)" }}
      >
        {avatarBroken ? (
          <span className="flex h-full w-full items-center justify-center font-extrabold text-white" style={{ background: "linear-gradient(135deg,#9B7BFF,#7B61FF)", fontSize: Math.round(size * 0.38) }} aria-hidden="true">
            {initial}
          </span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={row.avatarUrl} alt={row.name} className="h-full w-full object-cover" onError={() => setAvatarBroken(true)} />
        )}
      </span>
      {row.avatarDecorationUrl && !decoBroken && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={row.avatarDecorationUrl}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute max-w-none object-contain"
          style={{ left: "-10%", top: "-10%", width: "120%", height: "120%" }}
          onError={() => setDecoBroken(true)}
        />
      )}
    </span>
  );
}

/** Vương miện của hạng 1 (SVG theo mockup đã duyệt — app không
 *  dùng emoji làm icon). */
function CrownMark() {
  return (
    <svg width="26" height="20" viewBox="0 0 24 24" className="mb-0.5 shrink-0" style={{ filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.25))" }} aria-hidden="true">
      <path d="M2 19 L3.5 7 L8.5 12 L12 4.5 L15.5 12 L20.5 7 L22 19 Z" fill="#FFD93B" stroke="#E0A800" strokeWidth="1" />
      <rect x="2" y="19" width="20" height="2.4" rx="1.2" fill="#F5B921" />
    </svg>
  );
}

const PODIUM_STYLE: Record<1 | 2 | 3, { avatar: number; blockH: number; blockBg: string; blockColor: string; spendPx: number; namePx: number }> = {
  1: { avatar: 82, blockH: 92, blockBg: "linear-gradient(180deg,#FFE066,#F5B921)", blockColor: "#7A5200", spendPx: 16.5, namePx: 15 },
  2: { avatar: 64, blockH: 66, blockBg: "linear-gradient(180deg,#F2F4F8,#C3CAD6)", blockColor: "#5D6A7D", spendPx: 13, namePx: 13.5 },
  3: { avatar: 64, blockH: 52, blockBg: "linear-gradient(180deg,#F0B27A,#CD7F3E)", blockColor: "#6E3C10", spendPx: 13, namePx: 13.5 },
};

/** 1 cột bục: (vương miện) + avatar + tên + chip rank + tiền ở
 *  trên, khối số hạng gradient ở dưới chạm đáy thẻ. */
function PodiumCol({ row, place }: { row: BoardRow; place: 1 | 2 | 3 }) {
  const st = PODIUM_STYLE[place];
  return (
    <div className="flex min-w-0 flex-col items-center text-center">
      <div className="flex w-full flex-col items-center pb-2.5">
        {place === 1 && <CrownMark />}
        <LeaderAvatar row={row} size={st.avatar} gold={place === 1} />
        <p className="mt-2 w-full truncate font-bold leading-[1.15] text-white" style={{ fontSize: st.namePx }} title={row.name}>
          {row.name}
          {row.isSelf && <span className="ml-1 text-[10px] font-bold text-white/85">(bạn)</span>}
        </p>
        <span className="mt-1.5">
          <BoardRankChip row={row} onPodium />
        </span>
        <p className="mt-1.5 font-extrabold text-white" style={{ fontSize: st.spendPx, textShadow: "0 1px 3px rgba(60,30,140,0.35)" }}>{vnd(row.spentVnd)}</p>
      </div>
      <div
        className="flex w-full items-start justify-center pt-2.5 font-black"
        style={{ height: st.blockH, background: st.blockBg, color: st.blockColor, borderRadius: "12px 12px 0 0", fontSize: 27, boxShadow: "inset 0 2px 0 rgba(255,255,255,0.6)", fontFamily: "var(--font-baloo), sans-serif" }}
      >
        {row.rank}
      </div>
    </div>
  );
}

/** Phần hiển thị thuần của BXH (tách khỏi fetch để kiểm chứng
 *  bằng dữ liệu fixture ngoài production). */
export function BoardDisplay({ data }: { data: Board }) {
  const [first, second, third] = data.top;
  const rest = data.top.slice(3);
  return (
    <div className="space-y-4">
      <div className="text-center">
        <h3 className="text-[21px] font-extrabold tracking-[0.2px]" style={{ color: INK }}>Bảng xếp hạng</h3>
        <p className="mt-0.5 text-[12.5px]" style={{ color: "#8A7FAE" }}>Top khách hàng chi tiêu cao nhất tại Puni Store</p>
      </div>

      {data.top.length === 0 ? (
        <section className={`${MINIAPP_CARD} p-5`}>
          <p className="text-[13px] text-slate-500">Chưa có dữ liệu xếp hạng — hoàn tất đơn đầu tiên là lên bảng ngay.</p>
        </section>
      ) : (
        <>
          {/* Bục vinh danh: lưới 3 cột cố định để hạng 1 LUÔN ở
              giữa — thiếu hạng 2/3 thì cột đó để trống. */}
          <section
            className="overflow-hidden px-3.5 pt-5"
            style={{ background: "linear-gradient(160deg,#7B61FF 0%,#9B7BFF 55%,#B18CFF 100%)", borderRadius: 22, boxShadow: "0 10px 24px rgba(123,97,255,0.28)" }}
          >
            <div className="grid grid-cols-3 items-end gap-2">
              <div>{second && <PodiumCol row={second} place={2} />}</div>
              <div>{first && <PodiumCol row={first} place={1} />}</div>
              <div>{third && <PodiumCol row={third} place={3} />}</div>
            </div>
          </section>

          {rest.length > 0 && (
            <div className="space-y-2.5">
              {rest.map((r) => (
                <div key={r.discordId} className={`${MINIAPP_CARD} flex items-center gap-3 px-3.5 py-2.5`} style={r.isSelf ? { background: "#F0EBFE" } : undefined}>
                  <span className="w-[22px] shrink-0 text-center text-base font-extrabold" style={{ color: "#7B61FF", fontFamily: "var(--font-baloo), sans-serif" }}>{r.rank}</span>
                  <LeaderAvatar row={r} size={46} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14.5px] font-bold" style={{ color: INK }}>
                      {r.name}
                      {r.isSelf && <span className="ml-1.5 text-[11px] font-bold" style={{ color: "#7B61FF" }}>(bạn)</span>}
                    </p>
                    <span className="mt-0.5 inline-block">
                      <BoardRankChip row={r} />
                    </span>
                  </div>
                  <span className="shrink-0 text-sm font-extrabold" style={{ color: "#4C1D95" }}>{vnd(r.spentVnd)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <section className={`${MINIAPP_CARD} p-5`}>
        <p className="text-sm font-bold text-slate-800">Hạng của bạn</p>
        {data.self ? (
          <p className="mt-1.5 text-[13px] leading-5 text-slate-600">
            Bạn đang ở hạng <strong style={{ color: "#7B61FF" }}>#{data.self.rank}</strong> với tổng chi tiêu{" "}
            <strong className="text-slate-800">{vnd(data.self.spentVnd)}</strong> ({data.self.paidOrderCount} đơn thành công).
          </p>
        ) : (
          <p className="mt-1.5 text-[13px] leading-5 text-slate-500">Bạn chưa có đơn thành công nào nên chưa có hạng — hoàn tất đơn đầu tiên là lên bảng ngay.</p>
        )}
      </section>
      <p className="text-center text-[11px]" style={{ color: "#A293C4" }}>Bảng xếp hạng tính theo tổng chi tiêu tại shop</p>
    </div>
  );
}

function BoardView({ api }: { api: Api }) {
  const { data, err, retry } = useFetch<Board>(api, "/api/activity/user/leaderboard", true);
  if (err) return <><ErrorCard text={err} /><button onClick={retry} className="mt-3 text-sm font-bold" style={{ color: BRAND }}>Thử lại</button></>;
  if (!data) return <Loading />;
  return <BoardDisplay data={data} />;
}

/* ---------------- Mã giảm giá ---------------- */

function couponSummary(c: MyCoupon): string {
  const parts = [c.kind === "PERCENT" ? `Giảm ${c.value}%` : `Giảm ${vnd(c.value)}`];
  if (c.kind === "PERCENT" && c.maxDiscountVnd) parts.push(`tối đa ${vnd(c.maxDiscountVnd)}`);
  if (Number(c.minOrderVnd) > 0) parts.push(`cho đơn từ ${vnd(c.minOrderVnd)}`);
  return parts.join(" · ");
}

const COUPON_AUDIENCE_LABEL: Record<MyCoupon["audience"], string> = {
  PUBLIC: "Công khai",
  ROLE: "Theo role của bạn",
  USER: "Dành riêng cho bạn",
};

/** "Mã giảm giá của tôi": CHỈ các mã khách được dùng (server đã
 *  lọc theo đối tượng — mã PRIVATE không bao giờ xuất hiện ở đây).
 *  Nút "Dùng ngay" áp thẳng vào đơn đang chờ thanh toán (1 đơn thì
 *  áp luôn, nhiều đơn thì chọn); chưa có đơn chờ thì sao chép mã. */
function CouponsView({ api }: { api: Api }) {
  const { data, err, retry } = useFetch<CouponsResp>(api, "/api/activity/user/coupons", true);
  const [pickedOrder, setPickedOrder] = useState<Record<string, string>>({});
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, { text: string; err: boolean }>>({});
  if (err) return <><ErrorCard text={err} /><button onClick={retry} className="mt-3 text-sm font-bold" style={{ color: BRAND }}>Thử lại</button></>;
  if (!data) return <Loading />;

  const awaiting = data.awaitingOrders;
  const applyTo = async (c: MyCoupon) => {
    const orderCode = pickedOrder[c.id] || awaiting[0];
    if (!orderCode || busyCode) return;
    setBusyCode(c.code);
    setMsg((s) => ({ ...s, [c.code]: { text: "", err: false } }));
    try {
      const r = await api(`/api/activity/user/order/${encodeURIComponent(orderCode)}/coupon`, {
        method: "POST",
        body: JSON.stringify({ code: c.code }),
      });
      setMsg((s) => ({ ...s, [c.code]: { text: `Đã áp vào đơn ${orderCode} — giảm ${vnd(r.discountVnd)}, cần thanh toán ${vnd(r.payableVnd)}.`, err: false } }));
      retry();
    } catch (e: any) {
      setMsg((s) => ({ ...s, [c.code]: { text: String(e?.message || "Không áp được mã — thử lại sau nhé."), err: true } }));
    } finally {
      setBusyCode(null);
    }
  };

  return (
    <div className="space-y-3">
      <section className={`${MINIAPP_CARD} p-5`}>
        <p className="text-sm font-bold text-slate-800">Mã giảm giá của tôi</p>
        <p className="mt-1.5 text-[13px] leading-5 text-slate-500">
          Các mã bạn được dùng tại shop.
        </p>
      </section>
      {data.coupons.length === 0 && (
        <section className={`${MINIAPP_CARD} p-5`}>
          <p className="text-sm font-bold text-slate-800">Chưa có mã giảm giá nào dành cho bạn</p>
          <p className="mt-2 text-[13px] leading-5 text-slate-500">Khi shop phát mã công khai hoặc mã dành riêng cho bạn, mã sẽ hiện tại đây.</p>
        </section>
      )}
      {data.coupons.map((c) => (
        <section key={c.id} className={`${MINIAPP_CARD} p-4`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[16px] font-extrabold tracking-[0.4px]" style={{ color: INK, fontFamily: "var(--font-baloo), sans-serif" }}>{c.code}</span>
              <CopyButton text={c.code} label="Chép mã" />
            </div>
            <span
              className="shrink-0 rounded-full px-2 py-[3px] text-[10.5px] font-bold"
              style={c.available ? { background: "#DCF5E7", color: "#12703C" } : { background: "#FDE3E3", color: "#B3261E" }}
            >
              {c.available ? "Còn dùng được" : "Đã hết lượt"}
            </span>
          </div>
          <p className="mt-1.5 text-[13px] font-semibold text-slate-700">{couponSummary(c)}</p>
          <p className="mt-0.5 text-xs" style={{ color: MUTED }}>
            {COUPON_AUDIENCE_LABEL[c.audience]}
            {c.expiresAt ? ` · Hạn dùng: ${dt(c.expiresAt)} (${relLeft(c.expiresAt)})` : " · Không giới hạn hạn dùng"}
          </p>
          {c.available && awaiting.length > 0 && (
            <div className="mt-3 flex gap-2">
              {awaiting.length > 1 && (
                <select
                  value={pickedOrder[c.id] || awaiting[0]}
                  onChange={(e) => setPickedOrder((s) => ({ ...s, [c.id]: e.target.value }))}
                  className="min-w-0 flex-1 rounded-lg border border-[#D8E0EC] px-2 py-2 text-sm font-semibold outline-none focus:border-[#2F5BC0]"
                >
                  {awaiting.map((code) => <option key={code} value={code}>{code}</option>)}
                </select>
              )}
              <button
                onClick={() => void applyTo(c)}
                disabled={busyCode === c.code}
                className="shrink-0 rounded-lg px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                style={{ background: BRAND }}
              >
                {busyCode === c.code ? "Đang áp…" : `Dùng cho đơn ${pickedOrder[c.id] || awaiting[0]}`}
              </button>
            </div>
          )}
          {c.available && awaiting.length === 0 && (
            <p className="mt-2 text-xs" style={{ color: MUTED }}>Bạn chưa có đơn đang chờ thanh toán — chép mã và nhập trong chi tiết đơn khi có đơn nhé.</p>
          )}
          {msg[c.code]?.text && (
            <p className={`mt-2 text-[13px] leading-5 ${msg[c.code].err ? "font-semibold text-rose-600" : "font-semibold text-[#12703C]"}`}>{msg[c.code].text}</p>
          )}
        </section>
      ))}
    </div>
  );
}

/* ---------------- Giveaway ---------------- */

/** Dịch mã lỗi join từ server sang câu tiếng Việt cho khách. */
const JOIN_ERROR_TEXT: Record<string, string> = {
  banned: "Bạn đang bị cấm tham gia giveaway của shop.",
  role_required: "Đợt này yêu cầu role riêng trong server — bạn chưa có role đó.",
  ended: "Đợt này vừa kết thúc rồi.",
  not_found: "Không tìm thấy đợt giveaway này nữa.",
  not_ready: "Tham gia ngay trong app đang được hoàn thiện — bạn tham gia bằng reaction trên tin giveaway trong server nhé.",
};

function GiveawayView({ api }: { api: Api }) {
  const { data, err, retry } = useFetch<GiveawaysResp>(api, "/api/activity/user/giveaways", true);
  const [joinedIds, setJoinedIds] = useState<Record<string, boolean>>({});
  const [joinCounts, setJoinCounts] = useState<Record<string, number>>({});
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [joinErr, setJoinErr] = useState<Record<string, string>>({});
  const [gaTab, setGaTab] = useState<GiveawaySubTab>("running");
  if (err) return <><ErrorCard text={err} /><button onClick={retry} className="mt-3 text-sm font-bold" style={{ color: BRAND }}>Thử lại</button></>;
  if (!data) return <Loading />;

  const join = async (g: RunningGiveaway) => {
    if (joiningId) return;
    setJoiningId(g.id);
    setJoinErr((s) => ({ ...s, [g.id]: "" }));
    try {
      const r = await api("/api/activity/user/giveaways/join", {
        method: "POST",
        body: JSON.stringify({ giveawayId: g.id }),
      });
      setJoinedIds((s) => ({ ...s, [g.id]: true }));
      if (!r?.alreadyJoined) setJoinCounts((s) => ({ ...s, [g.id]: (s[g.id] ?? g.participants) + 1 }));
    } catch (e: any) {
      const code = String(e?.error || "");
      setJoinErr((s) => ({ ...s, [g.id]: JOIN_ERROR_TEXT[code] || "Không tham gia được lúc này — thử lại sau nhé." }));
    } finally {
      setJoiningId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {GA_SUBTABS.map((t) => {
          const active = gaTab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setGaTab(t.key)}
              aria-current={active ? "page" : undefined}
              className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold"
              style={active
                ? { background: BRAND, color: "#fff", border: `1px solid ${BRAND}` }
                : { background: "#fff", color: "#5B6B82", border: "1px solid #E7ECF3" }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {gaTab === "running" && (data.running.length === 0 ? (
        <section className={`${MINIAPP_CARD} p-5`}>
          <p className="text-sm font-bold text-slate-800">Hiện chưa có giveaway nào đang chạy</p>
          <p className="mt-2 text-[13px] leading-5 text-slate-500">Khi shop mở đợt mới, bạn tham gia ngay tại đây hoặc bằng reaction trên tin giveaway trong server.</p>
        </section>
      ) : (
        data.running.map((g) => {
          const joined = g.joined || !!joinedIds[g.id];
          const participants = joinCounts[g.id] ?? g.participants;
          return (
            <section key={g.id} className={`${MINIAPP_CARD} p-5`}>
              <div className="flex items-start justify-between gap-3">
                <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.6px]" style={{ color: MUTED }}>
                  <span style={{ color: BRAND }}><Ic d={IC.gift} size={14} /></span>Giveaway #{g.seq}
                </p>
                <span className="shrink-0 rounded-full bg-[#FEF3D8] px-2 py-[3px] text-[10.5px] font-bold text-[#9A6B0F]">
                  Kết thúc {relLeft(g.endsAt)}
                </span>
              </div>
              <h3 className="mt-2 text-[17px] font-extrabold leading-6" style={{ color: INK }}>{g.prize}</h3>
              <div className="mt-2.5 space-y-1 text-[13px] leading-5 text-slate-600">
                <p>{g.winnersCount} người thắng · {participants} người đã tham gia</p>
                {g.sponsor && <p>Nhà tài trợ: <strong className="text-slate-800">{g.sponsor}</strong></p>}
                {g.hostName && <p>Người tổ chức: <strong className="text-slate-800">{g.hostName}</strong></p>}
                {g.requirement && <p>Yêu cầu: <span className="underline decoration-slate-300 underline-offset-2">{g.requirement}</span></p>}
              </div>
              {joined ? (
                <p className="mt-3.5 flex items-center gap-2 rounded-xl bg-[#DCF5E7] px-3.5 py-2.5 text-[13px] font-bold text-[#12703C]">
                  <Ic d={IC.check} size={15} />Bạn đã tham gia đợt này
                </p>
              ) : (
                <button
                  onClick={() => join(g)}
                  disabled={joiningId === g.id}
                  className="mt-3.5 w-full rounded-xl py-2.5 text-sm font-bold text-white disabled:opacity-60"
                  style={{ background: BRAND }}
                >
                  {joiningId === g.id ? "Đang ghi danh…" : "Tham gia ngay"}
                </button>
              )}
              {joinErr[g.id] && <p className="mt-2 text-[13px] leading-5 font-semibold text-[#B3261E]">{joinErr[g.id]}</p>}
            </section>
          );
        })
      ))}

      {gaTab === "history" && (
      <section className={`${MINIAPP_CARD} p-5`}>
        <SectionTitle icon={IC.clock}>Lịch sử của bạn</SectionTitle>
        {data.history.length === 0 ? (
          <p className="mt-2.5 text-[13px] leading-5 text-slate-500">Bạn chưa tham gia đợt giveaway nào đã kết thúc.</p>
        ) : (
          <div className="mt-2 divide-y divide-[#EEF1F6]">
            {data.history.map((h) => (
              <div key={h.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-bold text-slate-800">{h.prize}</p>
                  <p className="mt-0.5 text-[11px]" style={{ color: MUTED }}>
                    #{h.seq} · kết thúc {h.endedAt ? dt(h.endedAt) : dshort(h.endsAt)} · tham gia {h.joinedVia === "APP" ? "trong app" : "bằng reaction"}
                  </p>
                </div>
                {h.won ? (
                  <span className="shrink-0 rounded-full bg-[#FEF3D8] px-2 py-[3px] text-[10.5px] font-extrabold text-[#9A6B0F]">ĐÃ TRÚNG</span>
                ) : (
                  <span className="shrink-0 rounded-full bg-[#EEF1F6] px-2 py-[3px] text-[10.5px] font-bold text-[#5B6B82]">Đã tham gia</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      )}
    </div>
  );
}

/* ---------------- Đánh giá nhân viên (ẩn danh) ---------------- */

type StaffMember = {
  discordId: string; name: string; username: string; avatarUrl: string;
  role: "manager" | "staff";
};
type StaffListResp = { ok: boolean; staff: StaffMember[] };

const STAR_LABELS = ["", "Rất tệ", "Chưa tốt", "Bình thường", "Tốt", "Rất tốt"];
const RATING_COMMENT_MAX = 500;

/** Ngôi sao tô đặc cho bộ chọn sao (khác Ic nét viền ở menu). */
function StarFill({ filled, size = 34 }: { filled: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <polygon
        points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"
        fill={filled ? "#F5A301" : "#E2E8F2"}
        stroke={filled ? "#D98E0B" : "#CBD5E4"}
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Màn hình ĐÁNH GIÁ NHÂN VIÊN (Tín lệnh 2026-11-30 18:50) — mở
 *  từ Menu mở rộng trong Hồ sơ. Khách chọn nhân viên THẬT của
 *  server, chấm sao 1–5 (bắt buộc) + nhận xét tuỳ chọn rồi gửi;
 *  đánh giá ẨN DANH: app không hiện lịch sử đánh giá của chính
 *  khách ở bất kỳ đâu, gửi xong chỉ hiện lời cảm ơn. */
function StaffRatingView({ api, onBack, hideBack }: { api: Api; onBack: () => void; hideBack?: boolean }) {
  const { data, err, retry } = useFetch<StaffListResp>(api, "/api/activity/user/staff-ratings", true);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState<string | null>(null);
  const [done, setDone] = useState<"sent" | "already" | null>(null);
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});

  const reset = () => {
    setStaffId(null);
    setStars(0);
    setComment("");
    setSendErr(null);
    setDone(null);
  };

  const submit = async () => {
    if (!staffId || stars < 1 || sending) return;
    setSending(true);
    setSendErr(null);
    try {
      const d = await api("/api/activity/user/staff-ratings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ staffId, stars, comment: comment.trim() }),
      });
      if (!d?.ok) throw new Error(d?.error || "Chưa gửi được đánh giá — thử lại sau ít phút nhé.");
      setDone(d.already ? "already" : "sent");
    } catch (e: any) {
      setSendErr(String(e?.message || e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Tín lệnh 2026-11-30 22:18: THÊM LẠI nút "Quay lại hồ sơ" ở
          đầu màn hình (thay lệnh 19:18 từng gỡ nút quay lại) — bấm
          vào là về trang Hồ sơ qua onBack (về screen "main", tab
          vẫn giữ "profile"). Thanh tab dưới giữ nguyên như hiện tại;
          mẫu nút đồng nhất với nút quay lại của SupportView. */}
      {/* Cửa WEB ẩn nút "Quay lại hồ sơ" (Tín lệnh 2026-12-01 20:05) — Mini App giữ nguyên. */}
      {!hideBack && <button type="button" onClick={onBack} className="flex items-center gap-1 text-[13px] font-bold" style={{ color: BRAND }}><Ic d={IC.chevL} size={15} />Quay lại hồ sơ</button>}
      <div className="flex items-center gap-3">
        <h3 className="text-[17px] font-extrabold tracking-[-0.2px]" style={{ color: INK }}>Đánh giá nhân viên</h3>
      </div>

      {done ? (
        <section className={`${MINIAPP_CARD} p-5 text-center`}>
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#DCF5E7] text-[#12703C]">
            <Ic d={IC.check} size={22} />
          </span>
          <p className="mt-3 text-[15px] font-extrabold text-slate-800">
            {done === "sent" ? "Cảm ơn bạn đã đánh giá!" : "Bạn đã đánh giá nhân viên này hôm nay rồi"}
          </p>
          <p className="mx-auto mt-1.5 max-w-[300px] text-[13px] leading-5 text-slate-500">
            {done === "sent"
              ? "Đánh giá ẩn danh của bạn đã được ghi nhận — shop sẽ dựa vào đó để phục vụ tốt hơn."
              : "Mỗi nhân viên mỗi ngày chỉ nhận 1 đánh giá từ mỗi khách — mai bạn quay lại đánh giá tiếp nhé."}
          </p>
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={reset} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-bold ring-1 ring-[#E7ECF3]" style={{ color: BRAND }}>
              Đánh giá nhân viên khác
            </button>
            {/* Cửa WEB ẩn nút "Quay lại hồ sơ" (Tín lệnh 2026-12-01 20:05) — Mini App giữ nguyên. */}
            {!hideBack && (
              <button type="button" onClick={onBack} className="flex-1 rounded-xl py-2.5 text-sm font-bold text-white" style={{ background: BRAND }}>
                Quay lại hồ sơ
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          <section className="flex gap-3 rounded-2xl bg-[#F6F8FB] p-4 ring-1 ring-[#E7ECF3]">
            <span className="mt-0.5 shrink-0" style={{ color: BRAND }}><Ic d={IC.shield} size={18} /></span>
            <p className="text-[13px] leading-5 text-slate-600">
              Đánh giá của bạn <strong className="text-slate-800">hoàn toàn ẩn danh</strong> — shop chỉ xem được nội dung
              đánh giá để cải thiện phục vụ, không biết ai đã gửi.
            </p>
          </section>

          {err ? (
            <><ErrorCard text={err} /><button onClick={retry} className="text-sm font-bold" style={{ color: BRAND }}>Thử lại</button></>
          ) : !data ? (
            <Loading />
          ) : data.staff.length === 0 ? (
            <section className={`${MINIAPP_CARD} p-5`}>
              <p className="text-sm font-bold text-slate-800">Chưa có nhân viên nào để đánh giá</p>
              <p className="mt-2 text-[13px] leading-5 text-slate-500">Đội ngũ hỗ trợ sẽ hiện tại đây khi có nhân viên trực trong server.</p>
            </section>
          ) : (
            <>
              <section className={`${MINIAPP_CARD} p-5`}>
                <SectionTitle icon={IC.user}>Chọn nhân viên</SectionTitle>
                <div className="mt-3 space-y-2">
                  {data.staff.map((m) => {
                    const active = staffId === m.discordId;
                    const initial = (m.name.trim()[0] || "N").toUpperCase();
                    return (
                      <button
                        key={m.discordId}
                        type="button"
                        onClick={() => setStaffId(m.discordId)}
                        aria-pressed={active}
                        className="flex w-full items-center gap-3 rounded-xl p-3 text-left ring-1"
                        style={active
                          ? { background: "#F4F8FF", boxShadow: `inset 0 0 0 1px ${BRAND}` }
                          : { background: "#F8FAFD", boxShadow: "inset 0 0 0 1px #EEF1F6" }}
                      >
                        {brokenAvatars[m.discordId] ? (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[16px] font-extrabold text-white" style={{ background: "linear-gradient(135deg,#4A7DE0,#2F5BC0)" }} aria-hidden="true">{initial}</span>
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={m.avatarUrl}
                            alt={m.name}
                            className="h-11 w-11 shrink-0 rounded-full object-cover"
                            onError={() => setBrokenAvatars((s) => ({ ...s, [m.discordId]: true }))}
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-bold text-slate-800">{m.name}</span>
                          <span className="mt-0.5 block truncate text-[11.5px]" style={{ color: MUTED }}>@{m.username}</span>
                        </span>
                        <span
                          className="shrink-0 rounded-full px-2 py-[3px] text-[10.5px] font-extrabold"
                          style={m.role === "manager"
                            ? { background: "#FEF3D8", color: "#9A6B0F" }
                            : { background: "#E4ECFC", color: BRAND }}
                        >
                          {m.role === "manager" ? "Quản lý" : "Nhân viên"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className={`${MINIAPP_CARD} p-5`}>
                <SectionTitle icon={IC.star}>Chấm sao</SectionTitle>
                <div className="mt-3 flex items-center justify-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setStars(n)}
                      aria-label={`${n} sao`}
                      aria-pressed={stars === n}
                      className="rounded-full p-0.5 transition-transform active:scale-90"
                    >
                      <StarFill filled={n <= stars} />
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-center text-[13px] font-bold" style={{ color: stars ? "#9A6B0F" : MUTED }}>
                  {stars ? STAR_LABELS[stars] : "Chạm để chọn số sao"}
                </p>
                <label className="mt-4 block text-[12.5px] font-bold text-slate-600" htmlFor="staff-rating-comment">
                  Nhận xét (không bắt buộc)
                </label>
                <textarea
                  id="staff-rating-comment"
                  value={comment}
                  onChange={(e) => setComment(e.target.value.slice(0, RATING_COMMENT_MAX))}
                  rows={4}
                  maxLength={RATING_COMMENT_MAX}
                  placeholder="Nhân viên hỗ trợ bạn thế nào? Kể shop nghe nhé…"
                  className="mt-1.5 w-full rounded-xl bg-[#F8FAFD] px-3.5 py-3 text-sm leading-5 text-slate-700 outline-none ring-1 ring-[#E7ECF3] focus:ring-2"
                  style={{ ["--tw-ring-color" as any]: BRAND }}
                />
                <p className="mt-1 text-right text-[11px]" style={{ color: MUTED }}>{comment.length}/{RATING_COMMENT_MAX}</p>
                <button
                  type="button"
                  onClick={submit}
                  disabled={!staffId || stars < 1 || sending}
                  className="mt-2 w-full rounded-xl py-3 text-sm font-bold text-white disabled:opacity-50"
                  style={{ background: BRAND }}
                >
                  {sending ? "Đang gửi…" : "Gửi đánh giá ẩn danh"}
                </button>
                {sendErr && <p className="mt-2 text-[13px] font-semibold leading-5 text-[#B3261E]">{sendErr}</p>}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ---------------- Khung chính ---------------- */

export default function ActivityUserPanel({ api, botName, username, door, webChrome }: { api: Api; botName: string; username: string; door?: "web"; webChrome?: { tab: string; onTab: (t: string) => void; shopNode: React.ReactNode } }) {
  const [tab, setTab] = useState<UserTab | "shop">("profile");
  const [screen, setScreen] = useState<"main" | "staffrate" | "support" | "faq" | "notifications" | "tickets">("main");
  /* CHROME v10 (chỉ cửa web, khi webChrome có mặt): tab lấy từ
   * chrome ngoài. Ánh xạ mục menu web -> view sẵn có của panel:
   * "payments" là khoá CŨ của mục "Lịch sử thanh toán" đã GỘP vào
   * "Đơn hàng" (Tín lệnh 2026-12-01 21:09 — một chức năng một nhà;
   * mục đã gỡ khỏi burger web, ánh xạ này chỉ còn vai trò alias
   * lùi về tab Đơn hàng cho trạng thái cũ); "tickets" (Ticket của
   * tôi) -> screen "tickets" (MyTicketsView — danh sách
   * DiscordTicket thật của khách; sửa 2026-12-01 21:10, trước đó
   * mở nhầm SupportView). Khi webChrome vắng: MỌI THỨ như cũ. */
  const wcTab = webChrome?.tab;
  const effTab: UserTab | "shop" = !webChrome
    ? tab
    : wcTab === "payments" || wcTab === "orders"
      ? "orders"
      : wcTab === "shop"
        ? "shop"
        : (["profile", "coupons", "recruit", "board"] as const).includes(wcTab as any)
          ? (wcTab as UserTab)
          : "profile";
  /* Giveaway: cửa web GỠ HẲN (Tín lệnh 2026-12-01 21:10) — không
   * còn mục trong burger web, khoá "giveaway" không còn được ánh xạ
   * sang view Giveaway (rơi về Hồ sơ như khoá lạ), và API
   * /api/activity/user/giveaways* chặn phiên via="web" fail-closed
   * (cùng khuôn Đánh giá nhân viên). Mini App giữ nguyên 100%. */
  /* Cửa web: burger menu là nơi chứa TẤT CẢ các mục (Tín lệnh
   * 2026-12-01 20:06) — các mục từng nằm trong "Menu mở rộng" của
   * Hồ sơ thành tab riêng của chrome: "support" (Bài viết và hướng
   * dẫn) + "faq" (Câu hỏi thường gặp) mở thẳng màn tương ứng, mỗi
   * mục một trang riêng, không qua màn trung gian. "tickets" mở
   * màn Ticket của tôi (MyTicketsView). Đánh giá nhân viên: cửa web CHẶN
   * HẲN (Tín lệnh 2026-12-01 20:06) — màn staffrate không bao giờ
   * render khi có webChrome, và API staff-ratings cũng từ chối
   * phiên via="web"; Mini App giữ nguyên 100%. */
  const effScreen = !webChrome
    ? screen
    : wcTab === "tickets"
      ? "tickets"
      : wcTab === "support"
        ? "support"
        : wcTab === "faq"
          ? "faq"
          : screen === "staffrate"
            ? "main"
            : screen;
  return (
    <section className={webChrome ? "" : "pb-24"}>
      {!webChrome && (
      <header className="flex items-center gap-3">
        <span
          className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_6px_14px_rgba(56,102,204,0.35)]"
          style={{ background: "linear-gradient(135deg,#4A7DE0,#2F5BC0)" }}
        >
          <Ic d={IC.user} size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] font-bold tracking-[-0.2px]" style={{ color: INK }}>{botName}</h2>
          <p className="mt-0.5 truncate text-xs" style={{ color: MUTED }}>Xin chào {username} — tài khoản của bạn</p>
        </div>
        {/* Chuông thông báo (sửa Đợt B): số tin chưa đọc + bảng xổ
            xuống; "Xem tất cả" mở trang Thông báo đầy đủ. */}
        <NotificationBell api={api} onOpenAll={() => setScreen("notifications")} />
      </header>
      )}
      <div className={webChrome ? "" : "mt-5"}>
        {effScreen === "staffrate" ? (
          <StaffRatingView api={api} hideBack={!!webChrome} onBack={() => setScreen("main")} />
        ) : effScreen === "tickets" ? (
          <MyTicketsView api={api} hideBack={!!webChrome} onBack={() => { setScreen("main"); if (webChrome) webChrome.onTab("profile"); }} />
        ) : effScreen === "support" ? (
          <SupportView api={api} hideBack={!!webChrome} webDoor={!!webChrome} onBack={() => { setScreen("main"); if (webChrome && wcTab === "tickets") webChrome.onTab("profile"); }} />
        ) : effScreen === "faq" ? (
          <FaqView api={api} hideBack={!!webChrome} webDoor={!!webChrome} onBack={() => setScreen("main")} />
        ) : effScreen === "notifications" ? (
          <NotificationsView api={api} hideBack={!!webChrome} onBack={() => setScreen("main")} />
        ) : (
          <>
            {effTab === "profile" && <ProfileView api={api} fallbackName={username} webDoor={!!webChrome} onOpenStaffRating={() => setScreen("staffrate")} onOpenSupport={() => setScreen("support")} onOpenFaq={() => setScreen("faq")} />}
            {/* Mục MUA TRỰC TIẾP — CHỈ cửa web (Tín lệnh 2026-12-01):
                Mini App/bot mua hàng chỉ qua mở ticket nên panel
                trong Discord không truyền door="web" và mục này
                không tồn tại ở đó; API shop còn chặn fail-closed
                theo via="web" ở phía server. Khi chrome v10 có mặt
                thì render shopNode v10 thay WebShopView cũ. */}
            {effTab === "shop" && door === "web" && (webChrome ? webChrome.shopNode : <WebShopView api={api} />)}
            {effTab === "orders" && <OrdersView api={api} webDoor={!!webChrome} />}
            {effTab === "coupons" && <CouponsView api={api} />}
            {effTab === "giveaway" && <GiveawayView api={api} />}
            {effTab === "recruit" && <RecruitmentView api={api} />}
            {effTab === "board" && <BoardView api={api} />}
          </>
        )}
      </div>
      {/* Thanh tab luôn hiện (kể cả ở màn hình staffrate) — đây là
          đường rời các màn hình phụ sau khi bỏ nút Quay lại riêng:
          bấm tab nào cũng đưa về màn hình chính ở tab đó.
          Chrome v10 (webChrome): ẨN hẳn thanh tab đáy — điều hướng
          do drawer của chrome đảm nhiệm. */}
      {!webChrome && (
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E7ECF3] bg-white shadow-[0_-6px_20px_rgba(16,24,40,0.05)]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Menu người dùng"
      >
        <div className="mx-auto flex w-full max-w-md px-2 pt-2">
          {USER_TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => { setTab(t.key); setScreen("main"); }}
                aria-current={active ? "page" : undefined}
                className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-[3px] px-1 pb-1.5"
              >
                <span
                  className="flex h-[30px] w-[54px] items-center justify-center rounded-full"
                  style={{ background: active ? "#E4ECFC" : "transparent", color: active ? BRAND : "#8494AC" }}
                >
                  <Ic d={t.icon} size={21} />
                </span>
                <span className="whitespace-nowrap text-[10.5px] leading-3" style={{ color: active ? BRAND : "#8494AC", fontWeight: active ? 700 : 600 }}>
                  {t.label}
                </span>
              </button>
            );
          })}
          {/* Nút MUA HÀNG — chỉ cửa web (xem ghi chú ở view shop). */}
          {door === "web" && (
            <button
              onClick={() => { setTab("shop"); setScreen("main"); }}
              aria-current={tab === "shop" ? "page" : undefined}
              className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-[3px] px-1 pb-1.5"
            >
              <span
                className="flex h-[30px] w-[54px] items-center justify-center rounded-full"
                style={{ background: tab === "shop" ? "#E4ECFC" : "transparent", color: tab === "shop" ? BRAND : "#8494AC" }}
              >
                <Ic d={IC.wallet} size={21} />
              </span>
              <span className="whitespace-nowrap text-[10.5px] leading-3" style={{ color: tab === "shop" ? BRAND : "#8494AC", fontWeight: tab === "shop" ? 700 : 600 }}>
                Mua hàng
              </span>
            </button>
          )}
        </div>
      </nav>
      )}
    </section>
  );
}
