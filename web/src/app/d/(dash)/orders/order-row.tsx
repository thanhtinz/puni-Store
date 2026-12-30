"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { I } from "@/components/ui";
import { dashChangeOrderStatusAction, dashDeliverOrderAction } from "./actions";
import { btnGhost, btnPrimary, inputCls, labelCls } from "../ui";

export interface DashOrderRowData {
  id: number;
  code: string;
  customer: string;
  discordUserId: string | null;
  productLabel: string;
  totalText: string;
  status: string;
  statusLabel: string;
  statusCls: string;
  createdText: string;
  /** Đơn giao tay (MANUAL/API) — đơn kho AUTO_STOCK giao tự động. */
  manual: boolean;
  deliveryData: string;
  adminNote: string;
  statusOptions: { value: string; label: string }[];
}

const DELIVERABLE = ["PAID"];
const TERMINAL = ["REFUNDED", "CANCELED"];

/** Form giao hàng dùng chung cho hàng bảng (desktop) và thẻ xếp
 *  chồng (điện thoại): nhập nội dung giao → đơn sang DELIVERED qua
 *  server action của dashboard. */
function DeliverForm({ o, onClose }: { o: DashOrderRowData; onClose: () => void }) {
  return (
    <form action={dashDeliverOrderAction}>
      <input type="hidden" name="id" value={o.id} />
      <input type="hidden" name="next" value="/orders" />
      <label className={labelCls}>Nội dung giao cho khách — đơn {o.code}</label>
      <textarea
        name="deliveryData"
        rows={4}
        required
        defaultValue={o.deliveryData}
        placeholder={"Tài khoản: ...\nMật khẩu: ...\nHướng dẫn: ..."}
        className={`${inputCls} font-mono`}
      />
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button type="submit" className={`${btnPrimary} [&>svg]:h-4 [&>svg]:w-4`}>
          {I.truck} Giao cho khách
        </button>
        <button type="button" onClick={onClose} className={btnGhost}>Đóng</button>
        <span className="min-w-0 text-xs text-slate-400">Đơn chuyển “Đã giao”; bot tự DM nội dung + hoá đơn cho khách.</span>
      </div>
    </form>
  );
}

/** Form đổi trạng thái dùng chung cho hàng bảng và thẻ điện thoại. */
function StatusForm({ o, onClose }: { o: DashOrderRowData; onClose: () => void }) {
  return (
    <form action={dashChangeOrderStatusAction}>
      <input type="hidden" name="id" value={o.id} />
      <input type="hidden" name="next" value="/orders" />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Trạng thái mới — đơn {o.code}</label>
          <select name="status" defaultValue={o.status} className={inputCls}>
            {o.statusOptions.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Ghi chú nội bộ</label>
          <input name="adminNote" defaultValue={o.adminNote} className={inputCls} placeholder="Để trống = giữ nguyên" />
        </div>
      </div>
      <label className={`${labelCls} mt-3`}>Nội dung giao (để trống = giữ nguyên)</label>
      <textarea name="deliveryData" rows={3} defaultValue={o.deliveryData} className={`${inputCls} font-mono`} />
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button type="submit" className={btnPrimary}>Lưu thay đổi</button>
        <button type="button" onClick={onClose} className={btnGhost}>Đóng</button>
        <span className="min-w-0 text-xs text-slate-400">Huỷ đơn/hoàn tiền vẫn xử lý ở Admin Shop.</span>
      </div>
    </form>
  );
}

function useOrderForms(o: DashOrderRowData) {
  const [open, setOpen] = useState<null | "deliver" | "status">(null);
  const canDeliver = o.manual && DELIVERABLE.includes(o.status);
  const canStatus = o.manual && !TERMINAL.includes(o.status);
  const toggle = (k: "deliver" | "status") => setOpen((cur) => (cur === k ? null : k));
  return { open, setOpen, canDeliver, canStatus, toggle };
}

// Lucian #008. Only the order reference can be copied, never the delivery data.
function OrderReference({ code }: { code: string }) {
  const [status, setStatus] = useState<"ready" | "copied" | "error">("ready");
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (status === "ready") return;
    const timer = setTimeout(() => setStatus("ready"), 2400);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus("copied");
    } catch {
      if (ref.current) {
        const range = document.createRange();
        range.selectNodeContents(ref.current);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setStatus("error");
    }
  }
  const hint = status === "copied" ? "Đã sao chép" : status === "error" ? "Hãy sao chép mã đã chọn" : "";
  return (
    <span className="order-ref">
      <Link ref={ref} href={`/orders/${code}`} className="font-mono text-[13px] font-semibold text-brand-700 hover:underline">{code}</Link>
      <button type="button" aria-label={`Sao chép mã đơn ${code}`} title="Sao chép mã đơn" onClick={copy} data-copied={status === "copied"}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {status === "copied" ? <path d="M4 12l5 5L20 6"/> : <><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2h9a1 1 0 0 1 1 1v1"/></>}
        </svg>
      </button>
      <span role="status">{hint}</span>
    </span>
  );
}

function StatusPill({ o }: { o: DashOrderRowData }) {
  // statusCls là bộ class Tailwind cũ từ PRE_STATUS (lib/format) —
  // dịch tông màu sang .badge của hệ thiết kế mới tại chỗ render.
  const c = o.statusCls;
  const tone = c.includes("emerald")
    ? "green"
    : c.includes("rose")
      ? "red"
      : c.includes("amber")
        ? "amber"
        : c.includes("blue")
          ? "blue"
          : c.includes("indigo") || c.includes("violet")
            ? "violet"
            : "gray";
  return (
    <span className={`badge ${tone}`}><i />{o.statusLabel}</span>
  );
}

/** Một hàng đơn trong BẢNG desktop: đơn thủ công có nút "Giao hàng"
 *  (mở form nhập nội dung giao ngay tại danh sách) và nút "Trạng
 *  thái" (mở form đổi trạng thái). */
export function OrderRow({ o }: { o: DashOrderRowData }) {
  const { open, setOpen, canDeliver, canStatus, toggle } = useOrderForms(o);

  return (
    <>
      <tr>
        <td>
          <OrderReference code={o.code} />
        </td>
        <td className="text-slate-600">
          {o.customer}
          {o.discordUserId && <span className="block font-mono text-[11px] text-slate-400">{o.discordUserId}</span>}
        </td>
        <td className="text-slate-600">{o.productLabel}</td>
        <td className="text-right font-semibold text-slate-800">{o.totalText}</td>
        <td>
          <StatusPill o={o} />
        </td>
        <td className="whitespace-nowrap text-slate-500">{o.createdText}</td>
        <td>
          {o.manual ? (
            <div className="flex flex-nowrap gap-1.5">
              {canDeliver && (
                <button type="button" onClick={() => toggle("deliver")} className="btn pri sm [&>svg]:h-4 [&>svg]:w-4">
                  {I.truck} Giao hàng
                </button>
              )}
              {canStatus && (
                <button type="button" onClick={() => toggle("status")} className={`${btnGhost} [&>svg]:h-4 [&>svg]:w-4`}>
                  {I.refresh} Trạng thái
                </button>
              )}
            </div>
          ) : (
            <span className="whitespace-nowrap text-[12px] text-slate-400">Giao tự động</span>
          )}
        </td>
      </tr>
      {open && (
        <tr className="border-b border-slate-100 bg-slate-50/70">
          <td colSpan={7} className="px-4 py-4">
            <div className="max-w-2xl">
              {open === "deliver" ? <DeliverForm o={o} onClose={() => setOpen(null)} /> : <StatusForm o={o} onClose={() => setOpen(null)} />}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/** Một THẺ đơn cho điện thoại (danh sách xếp chồng, không bảng
 *  ngang): mã đơn + pill trạng thái ở dòng đầu; khách / sản phẩm /
 *  tiền / ngày ở thân thẻ; hai nút thao tác bằng nhau ở cuối thẻ;
 *  form giao/đổi trạng thái mở ngay trong thẻ. */
export function OrderCard({ o }: { o: DashOrderRowData }) {
  const { open, setOpen, canDeliver, canStatus, toggle } = useOrderForms(o);

  return (
    <div className="border-b border-slate-100 px-4 py-3.5 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <OrderReference code={o.code} />
        <StatusPill o={o} />
      </div>
      <div className="mt-1.5 text-sm text-slate-600">{o.customer}</div>
      {o.discordUserId && <div className="break-all font-mono text-[11px] text-slate-400">{o.discordUserId}</div>}
      <div className="mt-1 text-sm text-slate-600">{o.productLabel}</div>
      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <span className="font-semibold text-slate-800">{o.totalText}</span>
        <span className="whitespace-nowrap text-[13px] text-slate-500">{o.createdText}</span>
      </div>
      {o.manual ? (
        <div className="mt-3 flex gap-2">
          {canDeliver && (
            <button type="button" onClick={() => toggle("deliver")} className="btn pri flex-1 [&>svg]:h-4 [&>svg]:w-4">
              {I.truck} Giao hàng
            </button>
          )}
          {canStatus && (
            <button type="button" onClick={() => toggle("status")} className="btn ghost flex-1 [&>svg]:h-4 [&>svg]:w-4">
              {I.refresh} Trạng thái
            </button>
          )}
        </div>
      ) : (
        <div className="mt-2 text-[12px] text-slate-400">Giao tự động</div>
      )}
      {open && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          {open === "deliver" ? <DeliverForm o={o} onClose={() => setOpen(null)} /> : <StatusForm o={o} onClose={() => setOpen(null)} />}
        </div>
      )}
    </div>
  );
}
