"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MINIAPP_CARD } from "./activity-app";

/**
 * APP NHÂN VIÊN của Puni Store — mở bằng lệnh staff trên bot
 * (intent "staff"). Cùng ngôn ngữ thiết kế với mặt khách
 * (activity-user.tsx): nền sáng #F3F5F9, thẻ trắng bo 16, tím
 * Puni rgb(56,102,204), font Be Vietnam Pro (kế thừa từ vỏ).
 * Mọi dữ liệu qua /api/activity/staff/* — server khoá theo
 * Discord ID của PHIÊN + kiểm role staff tươi mỗi request;
 * component này không gửi danh tính nào của mình cả.
 *
 * Đầu trang: thẻ nhân viên (avatar/tên) + CÔNG TẮC CA. Tab:
 * Đơn hàng (lọc/tìm/chi tiết + xác nhận tiền + huỷ, đều 2 bước) ·
 * Tạo đơn (job StaffOrderJob, poll tới khi có mã đơn/lỗi) ·
 * Thanh toán (chỉ đọc, lọc ngày) · Đánh giá (của chính mình,
 * không có danh tính người đánh giá).
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

const BRAND = "var(--puni-action, rgb(56,102,204))";
const INK = "var(--puni-text, #16233B)";
const MUTED = "var(--puni-muted, #8A97AC)";

const vnd = (s: string | number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(s) || 0))}đ`;
const dt = (iso: string) => new Date(iso).toLocaleString("vi-VN", { hour12: false, timeZone: "Asia/Ho_Chi_Minh" });
const hm = (iso: string) => new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Ho_Chi_Minh" });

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

function StatusChip({ status }: { status: string }) {
  const m = statusMeta(status);
  return <span className="shrink-0 rounded-full px-2 py-[3px] text-[11px] font-bold" style={{ background: m.bg, color: m.color }}>{m.label}</span>;
}

function Loading() {
  return (
    <div className="flex items-center gap-3 py-6 justify-center">
      <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: BRAND }} />
      <p className="text-sm font-semibold text-slate-600">Đang tải…</p>
    </div>
  );
}

function ErrorCard({ text }: { text: string }) {
  return <section className={`${MINIAPP_CARD} p-4`}><p className="text-sm font-semibold text-rose-600">{text}</p></section>;
}

type Shift = { id: string; staffDiscordId: string; staffName: string; onAt: string; offAt: string | null };
type MeResp = { staff: { discordId: string; username: string; globalName: string | null; avatarUrl: string }; shift: Shift | null };

/** Icon nét (cùng bộ Lucide với app khách) cho footer menu. */
function Ic({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const IC = {
  plusCircle: "M12 22a10 10 0 1 0 0-20 10 10 0 1 0 0 20ZM12 8v8M8 12h8",
  receipt: "M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z",
  wallet: "M21 12V7H5a2 2 0 0 1 0-4h14v4M3 5v14a2 2 0 0 0 2 2h16v-5M18 12a2 2 0 0 0 0 4h4v-4z",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM12 6v6l4 2",
  /* Icon cho form tạo đơn (bố cục mới 2026-12-04, path Lucide): */
  medal: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.6 13.9 7 22l5-3 5 3-1.6-8.1",
  sparkles: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3ZM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15ZM5 16l.7 1.8L7.5 18.5l-1.8.7L5 21l-.7-1.8L2.5 18.5l1.8-.7L5 16Z",
  zap: "M13 2 3 14h7l-1 8 10-12h-7l1-8z",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  check: "M20 6 9 17l-5-5",
  chevR: "M9 18l6-6-6-6",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3",
  x: "M18 6 6 18M6 6l12 12",
};

/** Footer menu CỐ ĐỊNH của app nhân viên (Tín lệnh 2026-11-30
 *  20:00: "App staff làm footer menu luôn, không dùng tab") — thay
 *  hẳn cơ chế tab cũ; đúng thứ tự Tín liệt kê, Ca làm việc là 1
 *  màn riêng trong menu (công tắc ca + lịch sử ca). */
const STAFF_MENU = [
  { key: "create", label: "Tạo đơn", icon: IC.plusCircle },
  { key: "orders", label: "Đơn hàng", icon: IC.receipt },
  { key: "payments", label: "Thanh toán", icon: IC.wallet },
  { key: "ratings", label: "Đánh giá", icon: IC.star },
  { key: "shift", label: "Ca làm việc", icon: IC.clock },
] as const;
type TabKey = (typeof STAFF_MENU)[number]["key"];

export default function ActivityStaffApp({ api, webChrome }: { api: Api; webChrome?: { tab: string; onTab: (k: string) => void } }) {
  const [me, setMe] = useState<MeResp | null>(null);
  const [meErr, setMeErr] = useState<string | null>(null);
  const [localTab, setLocalTab] = useState<TabKey>("orders");
  // Cửa WEB (Tín lệnh 2026-12-01 20:14): điều hướng bằng BURGER
  // MENU của chrome web như /user — tab do chrome giữ, panel ẩn
  // footer menu cố định. Mini App giữ footer như cũ 100%.
  const tab = (webChrome ? webChrome.tab : localTab) as TabKey;
  const setTab = (k: TabKey) => { if (webChrome) webChrome.onTab(k); else setLocalTab(k); };
  const [shiftBusy, setShiftBusy] = useState(false);
  const [shiftMsg, setShiftMsg] = useState<string | null>(null);

  const loadMe = useCallback(async () => {
    try {
      const r = await api("/api/activity/staff/me");
      setMe({ staff: r.staff, shift: r.shift ?? null });
      setMeErr(null);
    } catch (e: any) {
      setMeErr(e?.status === 403 ? "Tài khoản của bạn không còn role nhân viên trong server Puni Store." : (e?.message || "Không tải được hồ sơ nhân viên."));
    }
  }, [api]);

  useEffect(() => { void loadMe(); }, [loadMe]);

  const toggleShift = async () => {
    if (!me || shiftBusy) return;
    setShiftBusy(true);
    setShiftMsg(null);
    try {
      const r = await api("/api/activity/staff/shift", { method: "POST", body: JSON.stringify({ action: me.shift ? "off" : "on" }) });
      setMe({ ...me, shift: me.shift ? null : (r.shift as Shift) });
      setShiftMsg(me.shift ? "Đã tắt ca." : "Đã bật ca — chúc bạn ca làm vui vẻ!");
    } catch (e: any) {
      setShiftMsg(e?.message || "Không đổi được trạng thái ca.");
    }
    setShiftBusy(false);
  };

  if (meErr) {
    return (
      <section className={`${MINIAPP_CARD} p-5`}>
        <p className="text-sm font-bold text-slate-800">Không có quyền nhân viên</p>
        <p className="mt-2 text-[13px] leading-5 text-slate-500">{meErr}</p>
      </section>
    );
  }
  if (!me) return <Loading />;

  return (
    <div className={webChrome ? "" : "pb-24"}>
      {/* Thẻ nhân viên (chỉ danh tính + chip trạng thái ca; công tắc
          ca nằm ở màn "Ca làm việc" trong footer menu) */}
      <section className={`${MINIAPP_CARD} p-4`}>
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={me.staff.avatarUrl} alt="" className="h-12 w-12 shrink-0 rounded-full bg-slate-100 object-cover" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold" style={{ color: INK }}>{me.staff.globalName || me.staff.username}</p>
            <p className="truncate text-xs" style={{ color: MUTED }}>@{me.staff.username} · Nhân viên Puni Store</p>
          </div>
          <span className={`shrink-0 rounded-full px-2 py-[3px] text-[11px] font-bold ${me.shift ? "bg-[#DCF5E7] text-[#12703C]" : "bg-[#EEF1F6] text-[#5B6B82]"}`}>
            {me.shift ? "Đang trong ca" : "Ngoài ca"}
          </span>
        </div>
      </section>

      <div className="mt-4">
        {tab === "orders" && <OrdersTab api={api} />}
        {tab === "create" && <CreateTab api={api} onDone={() => setTab("orders")} />}
        {tab === "payments" && <PaymentsTab api={api} />}
        {tab === "ratings" && <RatingsTab api={api} />}
        {tab === "shift" && (
          <ShiftTab api={api} me={me} shiftBusy={shiftBusy} shiftMsg={shiftMsg} onToggle={() => void toggleShift()} />
        )}
      </div>

      {/* Footer menu cố định ở đáy — luôn hiện khi cuộn/chuyển màn
          (kiểu thanh tab dưới của app khách /user). Cửa web ẩn:
          chrome web dùng burger menu thay thế. */}
      {!webChrome && (
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E7ECF3] bg-white shadow-[0_-6px_20px_rgba(16,24,40,0.05)]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Menu nhân viên"
      >
        <div className="mx-auto flex w-full max-w-md px-2 pt-2">
          {STAFF_MENU.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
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
        </div>
      </nav>
      )}
    </div>
  );
}

/* ---------------- Ca làm việc ---------------- */

/** Màn Ca làm việc (mục riêng trong footer menu): trạng thái ca
 *  hiện tại + công tắc Bật/Tắt ca + lịch sử 10 ca gần nhất của
 *  chính staff (GET /api/activity/staff/shift). */
function ShiftTab({ api, me, shiftBusy, shiftMsg, onToggle }: {
  api: Api;
  me: MeResp;
  shiftBusy: boolean;
  shiftMsg: string | null;
  onToggle: () => void;
}) {
  const [recent, setRecent] = useState<Shift[]>([]);
  const [histErr, setHistErr] = useState<string | null>(null);
  const shiftKey = me.shift ? `${me.shift.id}:on` : "off";
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await api("/api/activity/staff/shift");
        if (!alive) return;
        setRecent(Array.isArray(r.recent) ? (r.recent as Shift[]) : []);
        setHistErr(null);
      } catch (e: any) {
        if (alive) setHistErr(e?.message || "Không tải được lịch sử ca.");
      }
    })();
    return () => { alive = false; };
  }, [api, shiftKey]);

  return (
    <div>
      <section className={`${MINIAPP_CARD} p-4`}>
        <p className="text-[15px] font-bold" style={{ color: INK }}>Ca làm việc</p>
        <p className="mt-1.5 text-[13px] leading-5 text-slate-600">
          {me.shift
            ? <>Bạn đang <b>trong ca</b> từ <b>{hm(me.shift.onAt)}</b> ({dt(me.shift.onAt)}).</>
            : "Bạn đang ngoài ca — bật ca khi bắt đầu làm việc để shop biết bạn đang trực."}
        </p>
        <button
          onClick={onToggle}
          disabled={shiftBusy}
          className="mt-3 w-full rounded-full py-2.5 text-sm font-bold text-white disabled:opacity-50"
          style={{ background: me.shift ? "#B3261E" : BRAND }}
        >
          {shiftBusy ? "Đang xử lý…" : me.shift ? "Tắt ca" : "Bật ca"}
        </button>
        {shiftMsg && <p className="mt-2 text-[12.5px] font-semibold text-slate-600">{shiftMsg}</p>}
      </section>

      <section className={`${MINIAPP_CARD} mt-4 p-4`}>
        <p className="text-[13px] font-bold" style={{ color: INK }}>Lịch sử ca gần đây</p>
        {histErr ? (
          <p className="mt-2 text-[12.5px] font-semibold text-rose-600">{histErr}</p>
        ) : recent.length === 0 ? (
          <p className="mt-2 text-[12.5px] text-slate-500">Chưa có ca nào được ghi nhận.</p>
        ) : (
          <ul className="mt-2 divide-y divide-[#EEF1F6]">
            {recent.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                <span className="text-slate-600">{dt(s.onAt)} · {hm(s.onAt)} → {s.offAt ? hm(s.offAt) : "…"}</span>
                <span className={`shrink-0 rounded-full px-2 py-[2px] text-[11px] font-bold ${s.offAt ? "bg-[#EEF1F6] text-[#5B6B82]" : "bg-[#DCF5E7] text-[#12703C]"}`}>
                  {s.offAt ? "Đã kết thúc" : "Đang mở"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ---------------- Đơn hàng ---------------- */

type OrderRow = { code: string; status: string; totalVnd: string; discountVnd: string; createdAt: string; userId: string; username: string; itemSummary: string; awaitingInfo?: boolean };

const FILTERS = [
  { key: "all", label: "Tất cả" },
  { key: "awaiting", label: "Chờ thanh toán" },
  { key: "paid", label: "Đã thanh toán" },
  { key: "delivered", label: "Đã giao" },
  { key: "canceled", label: "Đã huỷ" },
  { key: "refunded", label: "Hoàn tiền" },
] as const;

function OrdersTab({ api }: { api: Api }) {
  const [filter, setFilter] = useState<string>("all");
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  const [openCode, setOpenCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    setOrders(null);
    setErr(null);
    try {
      const r = await api(`/api/activity/staff/orders?status=${encodeURIComponent(filter)}&q=${encodeURIComponent(q)}&page=${page}`);
      setOrders(r.orders as OrderRow[]);
      setTotal(r.total as number);
    } catch (e: any) {
      setErr(e?.message || "Không tải được danh sách đơn.");
    }
  }, [api, filter, q, page]);

  useEffect(() => { void load(); }, [load]);

  if (openCode) return <OrderDetail api={api} code={openCode} onBack={() => { setOpenCode(null); void load(); }} />;

  return (
    <div>
      <div className="mb-3 flex gap-2">
        <input
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { setPage(1); setQ(qInput.trim()); } }}
          placeholder="Tìm mã đơn / tên khách / Discord ID…"
          className="min-w-0 flex-1 rounded-xl border border-[#D8E0EC] bg-white px-3 py-2 text-sm outline-none"
        />
        <button onClick={() => { setPage(1); setQ(qInput.trim()); }} className="shrink-0 rounded-xl px-3 py-2 text-sm font-bold text-white" style={{ background: BRAND }}>Tìm</button>
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => { setFilter(f.key); setPage(1); }}
            className="rounded-full px-2.5 py-1.5 text-[12px] font-bold"
            style={filter === f.key ? { background: BRAND, color: "#fff" } : { background: "#E8EDF5", color: "#5B6B82" }}
          >
            {f.label}
          </button>
        ))}
      </div>
      {err && <ErrorCard text={err} />}
      {!orders && !err && <Loading />}
      {orders && orders.length === 0 && <section className={`${MINIAPP_CARD} p-4`}><p className="text-sm text-slate-500">Không có đơn nào khớp bộ lọc.</p></section>}
      <div className="space-y-2.5">
        {(orders || []).map((o) => (
          <button key={o.code} onClick={() => setOpenCode(o.code)} className={`${MINIAPP_CARD} block w-full p-4 text-left`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold" style={{ color: INK }}>{o.code}</span>
              <StatusChip status={o.status} />
            </div>
            <p className="mt-1 truncate text-[13px] text-slate-600">{o.itemSummary || "—"}</p>
            <p className="mt-1 text-[12.5px]" style={{ color: MUTED }}>
              {o.username} · {vnd((BigInt(o.totalVnd || "0") - BigInt(o.discountVnd || "0")).toString())} · {dt(o.createdAt)}
            </p>
            {o.awaitingInfo && (
              <p className="mt-1.5 inline-block rounded-full bg-[#FEF3D8] px-2 py-[2px] text-[11px] font-bold text-[#9A6B0F]">Đang chờ khách gửi thông tin</p>
            )}
          </button>
        ))}
      </div>
      {total > 20 && (
        <div className="mt-3 flex items-center justify-between">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-full bg-[#E8EDF5] px-3 py-1.5 text-[12.5px] font-bold text-slate-600 disabled:opacity-40">Trang trước</button>
          <span className="text-[12.5px]" style={{ color: MUTED }}>Trang {page} · {total} đơn</span>
          <button disabled={page * 20 >= total} onClick={() => setPage(page + 1)} className="rounded-full bg-[#E8EDF5] px-3 py-1.5 text-[12.5px] font-bold text-slate-600 disabled:opacity-40">Trang sau</button>
        </div>
      )}
    </div>
  );
}

function OrderDetail({ api, code, onBack }: { api: Api; code: string; onBack: () => void }) {
  const [data, setData] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState<null | "paid" | "cancel">(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api(`/api/activity/staff/order/${encodeURIComponent(code)}`);
      setData(r);
      setErr(null);
    } catch (e: any) {
      setErr(e?.message || "Không tải được chi tiết đơn.");
    }
  }, [api, code]);

  useEffect(() => { void load(); }, [load]);

  const act = async (kind: "paid" | "cancel") => {
    setBusy(true);
    setMsg(null);
    try {
      if (kind === "paid") {
        const r = await api(`/api/activity/staff/order/${encodeURIComponent(code)}/confirm-paid`, { method: "POST", body: "{}" });
        setMsg({ text: r.alreadyPaid ? "Đơn đã ở trạng thái đã thanh toán từ trước." : "Đã xác nhận nhận tiền — bot sẽ giao hàng.", err: false });
      } else {
        await api(`/api/activity/staff/order/${encodeURIComponent(code)}/cancel`, { method: "POST", body: "{}" });
        setMsg({ text: "Đã huỷ đơn — kho và mã giảm (nếu có) đã được trả lại.", err: false });
      }
      setConfirmStep(null);
      await load();
    } catch (e: any) {
      setMsg({ text: e?.message || "Thao tác thất bại.", err: true });
    }
    setBusy(false);
  };

  return (
    <div>
      <button onClick={onBack} className="mb-3 text-[13px] font-bold" style={{ color: BRAND }}>← Quay lại danh sách</button>
      {err && <ErrorCard text={err} />}
      {!data && !err && <Loading />}
      {data && (
        <section className={`${MINIAPP_CARD} p-4`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[15px] font-bold" style={{ color: INK }}>{data.order.code}</span>
            <StatusChip status={data.order.status} />
          </div>
          <div className="mt-3 space-y-1.5 text-[13px] text-slate-600">
            <p>Khách: <b>{data.order.username}</b> ({data.order.userId})</p>
            {(data.items || []).map((it: any) => (
              <p key={it.id}>{it.productName} — {it.variantName} ×{it.quantity}: <b>{vnd(it.priceVnd)}</b>{it.hasDelivery ? " · đã có nội dung giao" : ""}</p>
            ))}
            <p>Tổng: <b>{vnd(data.order.totalVnd)}</b>{BigInt(data.order.discountVnd || "0") > BigInt(0) ? <> · Giảm: <b>{vnd(data.order.discountVnd)}</b>{data.order.couponCode ? ` (mã ${data.order.couponCode})` : ""}</> : null}</p>
            <p>Tạo lúc: {dt(data.order.createdAt)}{data.order.paidAt ? <> · Đã trả: {dt(data.order.paidAt)}</> : null}</p>
            {data.order.expiresAt ? <p>Hết hạn thanh toán: {dt(data.order.expiresAt)}</p> : null}
          </div>
          {data.customInfo && (
            <div className="mt-3 rounded-xl bg-slate-50 px-3 py-3">
              <p className="text-[13px] font-bold" style={{ color: INK }}>Thông tin khách cung cấp</p>
              {data.customInfo.awaiting && (
                <p className="mt-1.5 rounded-lg bg-[#FEF3D8] px-2.5 py-1.5 text-[12.5px] font-bold text-[#9A6B0F]">
                  Đang chờ khách gửi thông tin — bot đã ping hỏi ở {data.order.ticketChannelId ? "kênh ticket của đơn" : "DM của khách"}.
                </p>
              )}
              <div className="mt-2 space-y-1.5">
                {data.customInfo.fields.map((f: any) => (
                  <p key={f.label} className="text-[13px] text-slate-600">
                    {f.label}{f.required ? " (bắt buộc)" : ""}: {f.value
                      ? <b className="whitespace-pre-wrap break-words" style={{ color: INK }}>{f.value}</b>
                      : <span className="font-semibold text-[#B3261E]">chưa có</span>}
                  </p>
                ))}
              </div>
            </div>
          )}
          {msg && <p className={`mt-3 rounded-xl px-3 py-2 text-[13px] font-semibold ${msg.err ? "bg-[#FDE3E3] text-[#B3261E]" : "bg-[#DCF5E7] text-[#12703C]"}`}>{msg.text}</p>}
          {data.order.status === "AWAITING_PAYMENT" && (
            <div className="mt-4 space-y-2">
              {confirmStep === null && (
                <div className="flex gap-2">
                  <button onClick={() => setConfirmStep("paid")} className="flex-1 rounded-xl px-3 py-2.5 text-sm font-bold text-white" style={{ background: BRAND }}>Xác nhận đã nhận tiền</button>
                  <button onClick={() => setConfirmStep("cancel")} className="flex-1 rounded-xl bg-[#FDE3E3] px-3 py-2.5 text-sm font-bold text-[#B3261E]">Huỷ đơn</button>
                </div>
              )}
              {confirmStep === "paid" && (
                <div className="rounded-xl bg-[#E4ECFC] px-3 py-3">
                  <p className="text-[13px] font-semibold text-slate-700">Xác nhận đã nhận đủ tiền cho đơn {data.order.code}? Bot sẽ giao hàng ngay sau đó.</p>
                  <div className="mt-2 flex gap-2">
                    <button disabled={busy} onClick={() => void act("paid")} className="flex-1 rounded-lg px-3 py-2 text-sm font-bold text-white disabled:opacity-50" style={{ background: BRAND }}>{busy ? "Đang xử lý…" : "Đúng, đã nhận tiền"}</button>
                    <button disabled={busy} onClick={() => setConfirmStep(null)} className="flex-1 rounded-lg bg-white px-3 py-2 text-sm font-bold text-slate-600">Quay lại</button>
                  </div>
                </div>
              )}
              {confirmStep === "cancel" && (
                <div className="rounded-xl bg-[#FDE3E3] px-3 py-3">
                  <p className="text-[13px] font-semibold text-[#B3261E]">Huỷ đơn {data.order.code}? Kho đã giữ sẽ được trả lại, mã giảm (nếu có) được thả, lượt Stock Sale được hoàn.</p>
                  <div className="mt-2 flex gap-2">
                    <button disabled={busy} onClick={() => void act("cancel")} className="flex-1 rounded-lg bg-[#B3261E] px-3 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? "Đang xử lý…" : "Đúng, huỷ đơn"}</button>
                    <button disabled={busy} onClick={() => setConfirmStep(null)} className="flex-1 rounded-lg bg-white px-3 py-2 text-sm font-bold text-slate-600">Quay lại</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/* ---------------- Tạo đơn ---------------- */

type CatalogResp = { categories: any[]; products: any[]; variants: any[] };

/** Tiêu đề BƯỚC trong form tạo đơn (bố cục mới, Tín lệnh
 *  2026-12-04): số bước trong vòng tròn tím + chữ đậm — các ô
 *  nhập liệu nhóm theo đúng thứ tự tạo đơn 1 → 2 → 3. */
function StepTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-[13.5px] font-bold" style={{ color: INK }}>
      <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold text-white" style={{ background: BRAND }}>{n}</span>
      {children}
    </p>
  );
}

/** Chip tình trạng kho trên hàng gói: còn hàng = xanh lá, hết
 *  hàng = đỏ (đúng mã màu tình trạng của shop). */
function StockChip({ available }: { available: number }) {
  return available > 0
    ? <span className="shrink-0 rounded-full bg-[#DCF5E7] px-2 py-[3px] text-[11px] font-bold text-[#12703C]">Còn {available}</span>
    : <span className="shrink-0 rounded-full bg-[#FDE3E3] px-2 py-[3px] text-[11px] font-bold text-[#B3261E]">Hết hàng</span>;
}

/** Style hàng chọn (sản phẩm/gói/bộ sưu tập) trong form tạo đơn:
 *  đang chọn = nền xanh nhạt + viền tím; chưa chọn = nền xám
 *  rất nhạt + viền mảnh. */
const pickRowStyle = (selected: boolean): React.CSSProperties => selected
  ? { background: "#E4ECFC", boxShadow: `inset 0 0 0 1.5px ${BRAND}` }
  : { background: "#F8FAFC", boxShadow: "inset 0 0 0 1px #E7ECF3" };
type Customer = { id: string; username: string; globalName: string | null; displayName?: string; avatarUrl?: string; isNew?: boolean };

/** Gập chữ để lọc không dấu: thường hoá + bỏ dấu tiếng Việt
 *  (gõ "capcut" vẫn thấy "CapCut", "do hoa" thấy "Đồ hoạ"). */
const foldText = (s: string) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");

export function CreateTab({ api, onDone }: { api: Api; onDone: () => void }) {
  const [catalog, setCatalog] = useState<CatalogResp | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [custQ, setCustQ] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [productId, setProductId] = useState("");
  const [productQ, setProductQ] = useState("");
  const [variantId, setVariantId] = useState("");
  const [qty, setQty] = useState(1);
  const [coupon, setCoupon] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [job, setJob] = useState<any | null>(null);
  const [sending, setSending] = useState(false);
  const pollRef = useRef<number | null>(null);
  const custTimerRef = useRef<number | null>(null);
  // LOẠI ĐƠN (Tín lệnh 2026-11-30 22:33): "regular" = đơn
  // thường qua job của bot như cũ; "decor" = đơn Trang trí
  // Discord: chọn BỘ SƯU TẬP -> SẢN PHẨM thuộc bộ -> SỐ LƯỢNG,
  // tạo thẳng qua lõi dùng chung với form admin (không qua job).
  // "boost" = đơn Boost BST (Tín lệnh 2026-12-03 19:31): chọn
  // TỔ HỢP gói (tháng × số boost) + link invite của khách, tạo
  // thẳng qua lõi tạo đơn boost của web (không qua job).
  const [kind, setKind] = useState<"regular" | "decor" | "boost">("regular");
  const [boostSell, setBoostSell] = useState<any>(null);
  const [boostMonths, setBoostMonths] = useState(1);
  const [boostCount, setBoostCount] = useState(0);
  const [boostInvite, setBoostInvite] = useState("");
  const [boostDone, setBoostDone] = useState<{ code: string; total: number } | null>(null);
  const [decorSell, setDecorSell] = useState<any>(null);
  const [decorCollectionId, setDecorCollectionId] = useState(0);
  const [decorProductId, setDecorProductId] = useState(0);
  const [decorVariantId, setDecorVariantId] = useState(0);
  const [decorCollectionQ, setDecorCollectionQ] = useState("");
  const [decorProductQ, setDecorProductQ] = useState("");
  const [decorDone, setDecorDone] = useState<{ code: string; total: number } | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [c, u] = await Promise.all([api("/api/activity/staff/catalog"), api("/api/activity/staff/customers")]);
        setCatalog(c.catalog as CatalogResp);
        setCustomers(u.customers as Customer[]);
      } catch (e: any) {
        setErr(e?.message || "Không tải được dữ liệu tạo đơn.");
      }
    })();
  }, [api]);

  // Dữ liệu bán Trang trí: tải lười khi chuyển sang loại decor.
  useEffect(() => {
    if (kind !== "decor" || decorSell) return;
    void (async () => {
      try {
        const d = await api("/api/activity/staff/decor-catalog");
        setDecorSell(d);
      } catch (e: any) {
        setErr(e?.message || "Không tải được bộ sưu tập Trang trí.");
      }
    })();
  }, [api, kind, decorSell]);

  const decorCollections: any[] = decorSell?.collections || [];
  const decorProducts: any[] = (decorSell?.products || []).filter((p: any) => p.collectionId === decorCollectionId);
  const decorProduct = decorProducts.find((p: any) => p.id === decorProductId) || null;
  const decorVariant = decorProduct?.variants.find((v: any) => v.id === decorVariantId) || null;

  // Ô TÌM ở bước chọn bộ + chọn món decor (Tín góp ý 2026-12-04
  // 10:03: hơn 96 bộ, lưới chip liệt kê hết thì cuộn tìm bằng tay
  // không nổi): gõ là lọc ngay, khớp KHÔNG DẤU qua foldText như ô
  // tìm Premium. Lưới chip bộ chỉ render tối đa DECOR_CHIP_CAP
  // chip (chip đang chọn luôn được ghim vào nếu nằm ngoài phần
  // cắt) — muốn tới bộ ngoài phần cắt thì gõ tìm.
  const DECOR_CHIP_CAP = 24;
  const decorCollectionsFiltered = decorCollections.filter(
    (c: any) => !decorCollectionQ.trim() || foldText(c.name).includes(foldText(decorCollectionQ.trim())),
  );
  const decorCollectionsShown = (() => {
    const base = decorCollectionsFiltered.slice(0, DECOR_CHIP_CAP);
    const sel = decorCollectionsFiltered.find((c: any) => c.id === decorCollectionId);
    return sel && !base.some((c: any) => c.id === sel.id) ? [sel, ...base] : base;
  })();
  const decorProductsFiltered = decorProducts.filter(
    (p: any) => !decorProductQ.trim() || foldText(p.name).includes(foldText(decorProductQ.trim())),
  );

  // Dữ liệu bán Boost: tải lười khi chuyển sang loại boost.
  useEffect(() => {
    if (kind !== "boost" || boostSell) return;
    void (async () => {
      try {
        const d = await api("/api/activity/staff/boost-catalog");
        setBoostSell(d);
        const first = (d.packages || []).filter((p: any) => p.months === 1).sort((a: any, b: any) => a.boosts - b.boosts)[0];
        if (first) setBoostCount(first.boosts);
      } catch (e: any) {
        setErr(e?.message || "Không tải được bảng gói Boost.");
      }
    })();
  }, [api, kind, boostSell]);

  const boostPackages: any[] = boostSell?.packages || [];
  const boostPkgsOfMonths = boostPackages.filter((p: any) => p.months === boostMonths).sort((a: any, b: any) => a.boosts - b.boosts);
  const boostPkg = boostPkgsOfMonths.find((p: any) => p.boosts === boostCount) || null;

  const switchKind = (k: "regular" | "decor" | "boost") => {
    setKind(k);
    setErr(null);
    setDecorDone(null);
    setBoostDone(null);
    setDecorCollectionId(0); setDecorProductId(0); setDecorVariantId(0);
    setDecorCollectionQ(""); setDecorProductQ("");
  };

  // Sản phẩm decor chỉ có ĐÚNG 1 gói đang bán thì gói đó là gói
  // của đơn (hiện rõ ở dòng "Gói"); nhiều gói thì staff tự chọn.
  const pickDecorProduct = (id: number) => {
    setDecorProductId(id);
    const p = decorProducts.find((x: any) => x.id === id);
    const vs: any[] = p?.variants || [];
    setDecorVariantId(vs.length === 1 ? vs[0].id : 0);
  };

  useEffect(() => () => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    if (custTimerRef.current) window.clearTimeout(custTimerRef.current);
  }, []);

  // Tìm khách LIVE khi gõ (debounce 350ms): server tra cả thành
  // viên guild (username/tên hiển thị/ID, gồm khách mới) lẫn DB.
  const searchCustomers = useCallback(async (value: string) => {
    try {
      const u = await api(`/api/activity/staff/customers?q=${encodeURIComponent(value.trim())}`);
      setCustomers(u.customers as Customer[]);
    } catch { /* giữ danh sách cũ */ }
  }, [api]);

  const onCustQChange = (value: string) => {
    setCustQ(value);
    if (custTimerRef.current) window.clearTimeout(custTimerRef.current);
    custTimerRef.current = window.setTimeout(() => { void searchCustomers(value); }, 350);
  };

  // Sản phẩm đang bán = active và có ít nhất 1 gói active.
  const activeVariants = (catalog?.variants || []).filter((v) => v.active);
  const sellableProducts = (catalog?.products || []).filter(
    (p) => p.active && activeVariants.some((v) => v.productId === p.id),
  );
  const selectedProduct = sellableProducts.find((p) => p.id === productId) || null;
  const filteredProducts = sellableProducts.filter(
    (p) => !productQ.trim() || foldText(p.name).includes(foldText(productQ.trim())),
  );
  const productVariants = activeVariants.filter((v) => v.productId === productId);
  // Giá trị suy ra CHỈ để trình bày ở bố cục mới (tóm tắt khách
  // đã chọn + tạm tính) — logic tạo đơn ở submit() không đổi.
  const selectedCustomer = customers.find((c) => c.id === customerId.trim()) || null;
  const selectedVariant = productVariants.find((v) => v.id === variantId) || null;
  const previewTotal = kind === "decor"
    ? (decorVariant ? decorVariant.price * qty : null)
    : (selectedVariant ? Number(selectedVariant.priceVnd) * qty : null);

  const pickProduct = (p: any) => {
    setProductId(p.id);
    setProductQ(p.name);
    // Đổi sản phẩm: gói đang chọn (nếu có) thuộc sản phẩm khác -> xoá.
    if (variantId && !activeVariants.some((v) => v.id === variantId && v.productId === p.id)) setVariantId("");
  };

  const onProductQChange = (value: string) => {
    setProductQ(value);
    // Gõ khác tên sản phẩm đang chọn = bỏ chọn (gói khoá lại).
    if (selectedProduct && value !== selectedProduct.name) {
      setProductId("");
      setVariantId("");
    }
  };

  const submit = async () => {
    setErr(null);
    setJob(null);
    setDecorDone(null);
    setBoostDone(null);
    if (!/^\d{5,25}$/.test(customerId.trim())) { setErr("Discord ID của khách phải gồm 5–25 chữ số."); return; }
    if (kind === "boost") {
      if (!boostPkg) { setErr("Chưa chọn gói Boost."); return; }
      if (boostPkg.outOfStock) { setErr("Tổ hợp gói này đang tạm hết hàng — chọn tổ hợp khác."); return; }
      if (!boostInvite.trim()) { setErr("Chưa nhập link invite server của khách."); return; }
      setSending(true);
      try {
        const cust = customers.find((c) => c.id === customerId.trim());
        const r = await api("/api/activity/staff/orders", {
          method: "POST",
          body: JSON.stringify({
            kind: "boost",
            customerDiscordId: customerId.trim(),
            customerName: cust?.displayName || cust?.globalName || cust?.username || "",
            packageId: boostPkg.id,
            invite: boostInvite.trim(),
          }),
        });
        setBoostDone({ code: r.orderCode as string, total: Number(r.total) || 0 });
      } catch (e: any) {
        setErr(e?.message || "Không tạo được đơn Boost.");
      }
      setSending(false);
      return;
    }
    if (kind === "decor") {
      if (!decorCollectionId) { setErr("Chưa chọn bộ sưu tập."); return; }
      if (!decorProductId) { setErr("Chưa chọn sản phẩm."); return; }
      if (!decorVariantId) { setErr("Chưa chọn gói sản phẩm."); return; }
      setSending(true);
      try {
        const cust = customers.find((c) => c.id === customerId.trim());
        const r = await api("/api/activity/staff/orders", {
          method: "POST",
          body: JSON.stringify({
            kind: "decor",
            customerDiscordId: customerId.trim(),
            customerName: cust?.displayName || cust?.globalName || cust?.username || "",
            collectionId: decorCollectionId,
            productId: decorProductId,
            variantId: decorVariantId,
            quantity: qty,
          }),
        });
        setDecorDone({ code: r.orderCode as string, total: Number(r.total) || 0 });
      } catch (e: any) {
        setErr(e?.message || "Không tạo được đơn Trang trí.");
      }
      setSending(false);
      return;
    }
    if (!productId) { setErr("Chưa chọn sản phẩm."); return; }
    if (!variantId) { setErr("Chưa chọn gói sản phẩm."); return; }
    setSending(true);
    try {
      const r = await api("/api/activity/staff/orders", {
        method: "POST",
        body: JSON.stringify({ customerDiscordId: customerId.trim(), productId, variantId, quantity: qty, couponCode: coupon.trim() || undefined }),
      });
      const jobId = r.jobId as string;
      setJob({ id: jobId, status: "PENDING" });
      // Poll trạng thái job tới khi DONE/FAILED (tối đa ~2 phút).
      let tries = 0;
      pollRef.current = window.setInterval(() => {
        tries++;
        void (async () => {
          try {
            const j = await api(`/api/activity/staff/orders/job?jobId=${encodeURIComponent(jobId)}`);
            setJob(j.job);
            if (j.job.status !== "PENDING" || tries >= 40) {
              if (pollRef.current) window.clearInterval(pollRef.current);
            }
          } catch {
            if (tries >= 40 && pollRef.current) window.clearInterval(pollRef.current);
          }
        })();
      }, 3000);
    } catch (e: any) {
      setErr(e?.message || "Không gửi được yêu cầu tạo đơn.");
    }
    setSending(false);
  };

  return (
    <>
      {/* Đầu form + chọn LOẠI ĐƠN (bố cục mới — Tín lệnh
          2026-12-04): 3 loại đơn tách bạch Premium / Trang trí /
          Boost, mỗi tab chỉ hiện đúng sản phẩm của loại đó (tầng
          API đã lọc riêng: catalog bot trừ sản phẩm neo Boost,
          decor từ listActivityDecorSellable, boost từ bảng gói). */}
      <section className={`${MINIAPP_CARD} p-4`}>
        <p className="text-sm font-bold" style={{ color: INK }}>Tạo đơn cho khách</p>
        <p className="mt-1 text-[12.5px]" style={{ color: MUTED }}>
          {kind === "decor"
            ? "Đơn Trang trí Discord: chọn bộ sưu tập, chọn sản phẩm thuộc bộ rồi nhập số lượng — bot gửi hướng dẫn thanh toán vào ticket Mua hàng của khách (không có ticket thì qua DM)."
            : kind === "boost"
              ? "Đơn Boost: chọn tổ hợp gói (thời hạn × số boost) và nhập link invite server của khách — đơn BST chờ thanh toán, bot gửi hướng dẫn thanh toán vào ticket Mua hàng của khách (không có ticket thì qua DM)."
              : "Đơn Premium: bot tạo đơn và gửi hướng dẫn thanh toán vào ticket Mua hàng của khách (không có ticket thì qua DM, như lệnh /taodon)."}
        </p>
        <div className="mt-3 flex gap-1 rounded-full bg-slate-100 p-1">
          {([
            { k: "regular" as const, label: "Premium", icon: IC.medal },
            { k: "decor" as const, label: "Trang trí", icon: IC.sparkles },
            { k: "boost" as const, label: "Boost", icon: IC.zap },
          ]).map((t) => (
            <button
              key={t.k}
              onClick={() => switchKind(t.k)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-bold ${kind === t.k ? "text-white" : "text-slate-600"}`}
              style={kind === t.k ? { background: BRAND } : undefined}
            >
              <Ic d={t.icon} size={15} />
              {t.label}
            </button>
          ))}
        </div>
        {err && <p className="mt-3 rounded-xl bg-[#FDE3E3] px-3 py-2 text-[13px] font-semibold text-[#B3261E]">{err}</p>}
      </section>

      {/* BƯỚC 1 · Khách hàng */}
      <section className={`${MINIAPP_CARD} mt-3 p-4`}>
        <StepTitle n={1}>Khách hàng</StepTitle>
        <div className="mt-3 flex gap-2">
          <input value={custQ} onChange={(e) => onCustQChange(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void searchCustomers(custQ); }} placeholder="Tìm theo username, tên hiển thị hoặc Discord ID…" className="min-w-0 flex-1 rounded-xl border border-[#D8E0EC] px-3 py-2 text-sm outline-none" />
          <button onClick={() => void searchCustomers(custQ)} className="shrink-0 rounded-xl bg-[#E8EDF5] px-3 py-2 text-sm font-bold text-slate-600">Tìm</button>
        </div>
        {customers.length > 0 && (
          <div className="mt-2 max-h-44 space-y-1 overflow-y-auto">
            {customers.map((c) => (
              <button key={c.id} onClick={() => setCustomerId(c.id)} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left ${customerId === c.id ? "bg-[#E4ECFC]" : "bg-slate-50"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.avatarUrl || ""} alt="" className="h-8 w-8 shrink-0 rounded-full bg-slate-200 object-cover" />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[13px] ${customerId === c.id ? "font-bold" : "font-semibold"}`} style={{ color: INK }}>{c.displayName || c.globalName || c.username}</span>
                  <span className="block truncate text-[11.5px]" style={{ color: MUTED }}>@{c.username} · {c.id}</span>
                </span>
                {c.isNew && <span className="shrink-0 rounded-full bg-[#FEF3D8] px-2 py-[2px] text-[10.5px] font-bold text-[#9A6B0F]">Khách mới</span>}
                {customerId === c.id && <span className="shrink-0" style={{ color: BRAND }}><Ic d={IC.check} size={16} /></span>}
              </button>
            ))}
          </div>
        )}
        <input value={customerId} onChange={(e) => setCustomerId(e.target.value)} placeholder="Hoặc nhập Discord ID của khách" className="mt-2 w-full rounded-xl border border-[#D8E0EC] px-3 py-2 text-sm outline-none" inputMode="numeric" />
        {customerId.trim() && (
          <div className="mt-2 flex items-center gap-2.5 rounded-xl px-3 py-2.5" style={{ background: "#E4ECFC" }}>
            {selectedCustomer?.avatarUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={selectedCustomer.avatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full bg-slate-200 object-cover" />
              : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[13px] font-extrabold" style={{ color: BRAND }}>{(selectedCustomer?.displayName || selectedCustomer?.globalName || selectedCustomer?.username || "#").slice(0, 1).toUpperCase()}</span>}
            <span className="min-w-0 flex-1">
              <span className="block text-[10.5px] font-bold uppercase tracking-wide" style={{ color: BRAND }}>Khách đã chọn</span>
              <span className="block truncate text-[13px] font-bold" style={{ color: INK }}>{selectedCustomer ? (selectedCustomer.displayName || selectedCustomer.globalName || selectedCustomer.username) : `Discord ID ${customerId.trim()}`}</span>
              {selectedCustomer && <span className="block truncate text-[11.5px]" style={{ color: MUTED }}>@{selectedCustomer.username} · {selectedCustomer.id}</span>}
            </span>
            <button onClick={() => setCustomerId("")} aria-label="Bỏ chọn khách" className="shrink-0 rounded-lg bg-white p-1.5 text-slate-500"><Ic d={IC.x} size={15} /></button>
          </div>
        )}
      </section>

      {/* BƯỚC 2 · Sản phẩm theo loại đơn */}
      {kind === "regular" && (
      <section className={`${MINIAPP_CARD} mt-3 p-4`}>
        <StepTitle n={2}>Sản phẩm Premium &amp; gói</StepTitle>
        {!catalog ? <Loading /> : (<>
          <div className="relative mt-3">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"><Ic d={IC.search} size={16} /></span>
            <input
              value={productQ}
              onChange={(e) => onProductQChange(e.target.value)}
              placeholder="Tìm sản phẩm Premium…"
              className="w-full rounded-xl border border-[#D8E0EC] bg-white py-2 pl-9 pr-3 text-sm outline-none"
            />
          </div>
          <div className="mt-2 max-h-60 space-y-1.5 overflow-y-auto">
            {filteredProducts.length === 0 && <p className="px-1 py-2 text-[13px]" style={{ color: MUTED }}>Không thấy sản phẩm nào khớp.</p>}
            {filteredProducts.map((p) => {
              const pVars = activeVariants.filter((v) => v.productId === p.id);
              const sel = p.id === productId;
              return (
                <button key={p.id} onClick={() => pickProduct(p)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left" style={pickRowStyle(sel)}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold" style={{ color: INK }}>{p.name}</span>
                    <span className="block truncate text-[11.5px]" style={{ color: MUTED }}>
                      {p.categoryName ? `${p.categoryName} · ` : ""}{pVars.length} gói · từ {vnd(Math.min(...pVars.map((v) => Number(v.priceVnd))))}
                    </span>
                  </span>
                  {sel
                    ? <span className="shrink-0" style={{ color: BRAND }}><Ic d={IC.check} size={17} /></span>
                    : <span className="shrink-0 text-[#C3CEDD]"><Ic d={IC.chevR} size={16} /></span>}
                </button>
              );
            })}
          </div>

          <p className="mt-4 text-[13px] font-bold text-slate-700">Gói</p>
          {!productId ? (
            <p className="mt-1.5 text-[12.5px]" style={{ color: MUTED }}>Chọn sản phẩm ở trên trước, gói thuộc sản phẩm đó mới chọn được.</p>
          ) : (
            <div className="mt-1.5 space-y-1.5">
              {productVariants.map((v) => {
                const sel = v.id === variantId;
                return (
                  <button key={v.id} onClick={() => setVariantId(v.id)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left" style={pickRowStyle(sel)}>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold" style={{ color: INK }}>{v.name}</span>
                    <StockChip available={v.stockAvailable} />
                    <span className="shrink-0 text-sm font-extrabold" style={{ color: INK }}>{vnd(v.priceVnd)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </>)}
      </section>
      )}

      {kind === "decor" && (
      <section className={`${MINIAPP_CARD} mt-3 p-4`}>
        <StepTitle n={2}>Bộ sưu tập &amp; sản phẩm</StepTitle>
        {!decorSell ? <Loading /> : decorCollections.length === 0 ? (
          <p className="mt-2 text-[13px]" style={{ color: MUTED }}>Chưa có bộ sưu tập nào đang bán.</p>
        ) : (<>
          <div className="relative mt-3">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"><Ic d={IC.search} size={16} /></span>
            <input
              value={decorCollectionQ}
              onChange={(e) => setDecorCollectionQ(e.target.value)}
              placeholder="Tìm bộ sưu tập…"
              className="w-full rounded-xl border border-[#D8E0EC] bg-white py-2 pl-9 pr-3 text-sm outline-none"
            />
          </div>
          <p className="mt-1.5 text-[11.5px]" style={{ color: MUTED }}>
            {decorCollectionQ.trim()
              ? `Tìm thấy ${decorCollectionsFiltered.length} bộ khớp`
              : `${decorCollections.length} bộ sưu tập`}
          </p>
          {decorCollectionsFiltered.length === 0 ? (
            <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2.5 text-[12.5px]" style={{ color: MUTED }}>Không thấy bộ nào khớp với “{decorCollectionQ.trim()}” — thử từ khoá khác.</p>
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

          <p className="mt-4 text-[13px] font-bold text-slate-700">Sản phẩm</p>
          {!decorCollectionId ? (
            <p className="mt-1.5 text-[12.5px]" style={{ color: MUTED }}>Chọn bộ sưu tập ở trên trước, sản phẩm thuộc bộ đó mới chọn được.</p>
          ) : (<>
            <div className="relative mt-1.5">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"><Ic d={IC.search} size={16} /></span>
              <input
                value={decorProductQ}
                onChange={(e) => setDecorProductQ(e.target.value)}
                placeholder="Tìm sản phẩm trong bộ…"
                className="w-full rounded-xl border border-[#D8E0EC] bg-white py-2 pl-9 pr-3 text-sm outline-none"
              />
            </div>
            {decorProductQ.trim() && (
              <p className="mt-1.5 text-[11.5px]" style={{ color: MUTED }}>Tìm thấy {decorProductsFiltered.length} sản phẩm khớp</p>
            )}
            {decorProductsFiltered.length === 0 ? (
              <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2.5 text-[12.5px]" style={{ color: MUTED }}>Không thấy sản phẩm nào khớp — thử từ khoá khác.</p>
            ) : (
              <div className="mt-1.5 max-h-60 space-y-1.5 overflow-y-auto">
                {decorProductsFiltered.map((p: any) => {
                  const sel = p.id === decorProductId;
                  return (
                    <button key={p.id} onClick={() => pickDecorProduct(p.id)} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left" style={pickRowStyle(sel)}>
                      {p.imageUrl
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={p.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-slate-200 object-cover" />
                        : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E4ECFC] text-[13px] font-extrabold" style={{ color: BRAND }}>{(p.name || "?").slice(0, 1).toUpperCase()}</span>}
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

          {decorProduct && (<>
            <p className="mt-4 text-[13px] font-bold text-slate-700">Gói</p>
            {decorProduct.variants.length > 1 ? (
              <div className="mt-1.5 space-y-1.5">
                {decorProduct.variants.map((v: any) => {
                  const sel = v.id === decorVariantId;
                  return (
                    <button key={v.id} onClick={() => setDecorVariantId(v.id)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left" style={pickRowStyle(sel)}>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold" style={{ color: INK }}>{v.name}</span>
                      <span className="shrink-0 text-sm font-extrabold" style={{ color: INK }}>{vnd(v.price)}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="mt-1.5 rounded-xl bg-slate-50 px-3 py-2 text-sm" style={{ color: decorVariant ? INK : MUTED }}>
                {decorVariant ? <>{decorVariant.name} · <b>{vnd(decorVariant.price)}</b></> : "Chọn sản phẩm trước"}
              </p>
            )}
          </>)}
        </>)}
      </section>
      )}

      {kind === "boost" && (
      <section className={`${MINIAPP_CARD} mt-3 p-4`}>
        <StepTitle n={2}>Gói Boost &amp; invite</StepTitle>
        {!boostSell ? <Loading /> : (<>
          <p className="mt-3 text-[13px] font-bold text-slate-700">Thời hạn gói</p>
          <div className="mt-1.5 flex gap-1 rounded-full bg-slate-100 p-1">
            {[1, 3].map((m) => (
              <button
                key={m}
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

          <p className="mt-4 text-[13px] font-bold text-slate-700">Số boost</p>
          <div className="mt-1.5 grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto">
            {boostPkgsOfMonths.map((p: any) => {
              const sel = p.boosts === boostCount;
              return (
                <button key={p.id} disabled={!!p.outOfStock} onClick={() => setBoostCount(p.boosts)} className="rounded-xl px-3 py-2.5 text-left disabled:opacity-45" style={pickRowStyle(sel)}>
                  <span className="block text-sm font-extrabold" style={{ color: INK }}>{p.boosts} boost</span>
                  <span className="block text-[12px] font-semibold" style={{ color: p.outOfStock ? "#B3261E" : MUTED }}>{p.outOfStock ? "Tạm hết hàng" : vnd(p.priceVnd)}</span>
                </button>
              );
            })}
          </div>
          {boostPkg && (
            <p className="mt-2 text-[12.5px]" style={{ color: MUTED }}>
              Gói: <b style={{ color: INK }}>{boostPkg.name}</b> — tổng <b style={{ color: INK }}>{vnd(boostPkg.priceVnd)}</b>
            </p>
          )}

          <label className="mt-4 block text-[13px] font-bold text-slate-700">Link invite server của khách (bắt buộc)</label>
          <input
            value={boostInvite}
            onChange={(e) => setBoostInvite(e.target.value)}
            placeholder="https://discord.gg/..."
            className="mt-1.5 w-full rounded-xl border border-[#D8E0EC] px-3 py-2 text-sm outline-none"
          />
          <p className="mt-1 text-[11.5px]" style={{ color: MUTED }}>Boost sẽ áp vào server của link invite này sau khi khách thanh toán — nhập đúng link khách gửi.</p>
        </>)}
        <button disabled={sending} onClick={() => void submit()} className="mt-4 w-full rounded-xl px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50" style={{ background: BRAND }}>
          {sending ? "Đang gửi…" : "Tạo đơn"}
        </button>
        {boostDone && (
          <div className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-[13px]">
            <p className="font-semibold text-[#12703C]">
              Đã tạo đơn Boost <b>{boostDone.code}</b> ({vnd(boostDone.total)}) — đơn đang chờ thanh toán; bot sẽ gửi hướng dẫn thanh toán vào ticket Mua hàng của khách (không có ticket thì qua DM), khách cũng mở được đơn trong mục Đơn hàng trên web/app để thanh toán, boost áp vào server theo link invite sau khi tiền về.
            </p>
          </div>
        )}
      </section>
      )}

      {/* BƯỚC 3 · Số lượng & xác nhận (Premium + Trang trí) */}
      {kind !== "boost" && (
      <section className={`${MINIAPP_CARD} mt-3 p-4`}>
        <StepTitle n={3}>Số lượng &amp; xác nhận</StepTitle>
        <div className="mt-3 flex items-end gap-3">
          <div>
            <label className="block text-[13px] font-bold text-slate-700">Số lượng (1–10)</label>
            <div className="mt-1.5 flex items-center gap-1.5">
              <button type="button" aria-label="Giảm số lượng" disabled={qty <= 1} onClick={() => setQty(Math.max(1, qty - 1))} className="flex h-[38px] w-10 items-center justify-center rounded-xl border border-[#D8E0EC] bg-white text-slate-600 disabled:opacity-40">
                <Ic d={IC.minus} size={16} />
              </button>
              <input type="number" min={1} max={10} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(10, parseInt(e.target.value || "1", 10) || 1)))} aria-label="Số lượng" className="w-14 rounded-xl border border-[#D8E0EC] px-2 py-2 text-center text-sm outline-none" />
              <button type="button" aria-label="Tăng số lượng" disabled={qty >= 10} onClick={() => setQty(Math.min(10, qty + 1))} className="flex h-[38px] w-10 items-center justify-center rounded-xl border border-[#D8E0EC] bg-white text-slate-600 disabled:opacity-40">
                <Ic d={IC.plus} size={16} />
              </button>
            </div>
          </div>
          <div className="flex-1 text-right">
            <p className="text-[11px] font-bold uppercase tracking-[0.8px]" style={{ color: MUTED }}>Tạm tính</p>
            <p className="text-lg font-extrabold" style={{ color: INK }}>{previewTotal !== null ? vnd(previewTotal) : "—"}</p>
          </div>
        </div>
        {kind === "regular" && (
          <div className="mt-3">
            <label className="block text-[13px] font-bold text-slate-700">Mã giảm giá (tuỳ chọn)</label>
            <input value={coupon} onChange={(e) => setCoupon(e.target.value)} placeholder="VD: SALE10" className="mt-1.5 w-full rounded-xl border border-[#D8E0EC] px-3 py-2 text-sm outline-none" />
          </div>
        )}
        <p className="mt-2 text-[11.5px]" style={{ color: MUTED }}>Tổng chính thức do server tính khi tạo đơn.</p>
        <button disabled={sending} onClick={() => void submit()} className="mt-3 w-full rounded-xl px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50" style={{ background: BRAND }}>
          {sending ? "Đang gửi…" : "Tạo đơn"}
        </button>

        {decorDone && (
          <div className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-[13px]">
            <p className="font-semibold text-[#12703C]">
              Đã tạo đơn Trang trí <b>{decorDone.code}</b> ({vnd(decorDone.total)}) — bot sẽ gửi hướng dẫn thanh toán vào ticket Mua hàng của khách (không có ticket thì qua DM); khách cũng xem được đơn trong app /user.
            </p>
          </div>
        )}

        {job && (
          <div className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-[13px]">
            {job.status === "PENDING" && <p className="font-semibold text-slate-600">Đang chờ bot tạo đơn… (tự cập nhật)</p>}
            {job.status === "DONE" && (
              <p className="font-semibold text-[#12703C]">
                Đã tạo đơn <b>{job.orderCode || ""}</b> thành công.{job.noticeVia === "TICKET" ? " Đã gửi hướng dẫn thanh toán vào ticket Mua hàng của khách." : job.dmSent ? " Đã gửi hướng dẫn thanh toán qua DM cho khách." : " Chưa gửi được DM cho khách — khách xem đơn trong app /user."}
                <button onClick={onDone} className="ml-2 font-bold underline" style={{ color: BRAND }}>Xem ở tab Đơn hàng</button>
              </p>
            )}
            {job.status === "FAILED" && <p className="font-semibold text-[#B3261E]">Tạo đơn thất bại: {job.lastError || "lỗi không rõ phía bot — thử lại sau."}</p>}
          </div>
        )}
      </section>
      )}
    </>
  );
}

/* ---------------- Thanh toán ---------------- */

function PaymentsTab({ api }: { api: Api }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRows(null);
    setErr(null);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", `${to}T23:59:59`);
      const r = await api(`/api/activity/staff/payments${qs.toString() ? `?${qs.toString()}` : ""}`);
      setRows(r.payments as any[]);
    } catch (e: any) {
      setErr(e?.message || "Không tải được lịch sử thanh toán.");
    }
  }, [api, from, to]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div>
      <div className="mb-3 flex items-end gap-2">
        <div className="flex-1">
          <label className="block text-[12px] font-bold text-slate-600">Từ ngày</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-full rounded-xl border border-[#D8E0EC] bg-white px-2 py-2 text-sm outline-none" />
        </div>
        <div className="flex-1">
          <label className="block text-[12px] font-bold text-slate-600">Đến ngày</label>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full rounded-xl border border-[#D8E0EC] bg-white px-2 py-2 text-sm outline-none" />
        </div>
        {(from || to) && <button onClick={() => { setFrom(""); setTo(""); }} className="shrink-0 rounded-xl bg-[#E8EDF5] px-3 py-2 text-sm font-bold text-slate-600">Xoá lọc</button>}
      </div>
      {err && <ErrorCard text={err} />}
      {!rows && !err && <Loading />}
      {rows && rows.length === 0 && <section className={`${MINIAPP_CARD} p-4`}><p className="text-sm text-slate-500">Chưa có thanh toán nào trong khoảng này.</p></section>}
      <div className="space-y-2.5">
        {(rows || []).map((p) => (
          <section key={p.code} className={`${MINIAPP_CARD} p-4`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold" style={{ color: INK }}>{p.code}</span>
              <StatusChip status={p.status} />
            </div>
            <p className="mt-1 text-[12.5px]" style={{ color: MUTED }}>
              {p.username} · <b className="text-slate-700">{vnd(p.totalVnd)}</b> · {p.paidAt ? dt(p.paidAt) : ""}{p.paymentRef ? ` · ${p.paymentRef}` : ""}
            </p>
          </section>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Đánh giá ---------------- */

function RatingsTab({ api }: { api: Api }) {
  const [data, setData] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setData(await api("/api/activity/staff/my-ratings"));
      } catch (e: any) {
        setErr(e?.message || "Không tải được đánh giá.");
      }
    })();
  }, [api]);

  if (err) return <ErrorCard text={err} />;
  if (!data) return <Loading />;

  return (
    <div>
      <section className={`${MINIAPP_CARD} p-4 text-center`}>
        <p className="text-[28px] font-bold" style={{ color: INK }}>{data.average != null ? `${data.average} / 5` : "—"}</p>
        <p className="mt-1 text-[13px]" style={{ color: MUTED }}>
          {data.count > 0 ? `${data.count} lượt đánh giá từ khách hàng` : "Chưa có đánh giá nào"}
        </p>
        {data.average != null && (
          <p className="mt-1 text-lg tracking-[2px]" style={{ color: "#E8A33D" }}>
            {"★".repeat(Math.round(data.average))}<span className="text-slate-300">{"★".repeat(5 - Math.round(data.average))}</span>
          </p>
        )}
      </section>
      <div className="mt-3 space-y-2.5">
        {(data.rows || []).map((r: any, i: number) => (
          <section key={i} className={`${MINIAPP_CARD} p-4`}>
            <div className="flex items-center justify-between gap-2">
              <span className="tracking-[2px]" style={{ color: "#E8A33D" }}>{"★".repeat(r.stars)}<span className="text-slate-300">{"★".repeat(5 - r.stars)}</span></span>
              <span className="text-[12px]" style={{ color: MUTED }}>{dt(r.createdAt)}</span>
            </div>
            {r.comment ? <p className="mt-1.5 text-[13.5px] leading-5 text-slate-700">{r.comment}</p> : <p className="mt-1.5 text-[13px] italic" style={{ color: MUTED }}>Không có nhận xét.</p>}
          </section>
        ))}
      </div>
      <p className="mt-3 text-center text-[12px]" style={{ color: MUTED }}>Đánh giá ẩn danh — không hiện danh tính người đánh giá.</p>
    </div>
  );
}
