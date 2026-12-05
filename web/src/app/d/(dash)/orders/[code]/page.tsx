import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireDashSession } from "@/lib/discord-dash";
import { vnd, PRE_STATUS } from "@/lib/format";
import { PREMIUM_ORDER_MANUAL_STATUSES } from "@/lib/premium-order-ops";
import { I } from "@/components/ui";
import { DashFlash, DashHead, btnPrimary, cardCls, inputCls, labelCls } from "../../ui";
import { dashChangeOrderStatusAction, dashDeliverOrderAction } from "../actions";

export const dynamic = "force-dynamic";

/** Dịch bộ class Tailwind cũ của PRE_STATUS (lib/format) sang
 *  tông .badge của hệ thiết kế mới tại chỗ render. */
function badgeTone(cls: string | undefined): string {
  const c = cls || "";
  return c.includes("emerald") ? "green" : c.includes("rose") ? "red" : c.includes("amber") ? "amber" : c.includes("blue") ? "blue" : c.includes("indigo") ? "violet" : "gray";
}

function dt(d: Date | null | undefined): string {
  return d ? d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—";
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-2 border-b border-[#edf1f7] py-2 text-sm last:border-0">
      <span className="w-44 shrink-0 font-semibold text-slate-500">{k}</span>
      <span className="min-w-0 flex-1 text-slate-800">{v}</span>
    </div>
  );
}

/** Chi tiết đơn Discord. Đơn GIAO TAY (MANUAL/API): giao hàng + đổi
 *  trạng thái ngay tại đây qua cùng lõi lib/premium-order-ops với
 *  admin web. Huỷ/hoàn tiền và đơn kho tự động vẫn xử lý ở Admin Shop. */
export default async function DashOrderDetail({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requireDashSession();
  const { code } = await params;
  const sp = await searchParams;
  const order = await prisma.premiumOrder.findUnique({
    where: { code: code.toUpperCase() },
    include: { variant: { include: { product: { select: { name: true, fulfillment: true } } } }, user: { select: { id: true, username: true, fullName: true } } },
  });
  if (!order || order.source !== "DISCORD") notFound();

  const manual = order.variant.product.fulfillment !== "AUTO_STOCK";
  const terminal = order.status === "REFUNDED" || order.status === "CANCELED";
  const canDeliver = manual && order.status === "PAID";
  const back = `/orders/${order.code}`;

  return (
    <div>
      <DashHead title={`Đơn ${order.code}`} desc="Đơn phát sinh từ kênh Discord." />
      <DashFlash msg={sp.msg} err={sp.err} />
      <div style={{ marginBottom: 16 }}><Link href="/orders" className="btn ghost sm">← Danh sách đơn hàng</Link></div>

      <div className={`${cardCls} mb-4`}>
        <Row k="Trạng thái" v={<span className={`badge ${badgeTone(PRE_STATUS[order.status]?.cls)}`}><i />{PRE_STATUS[order.status]?.label || order.status}</span>} />
        <Row k="Khách" v={`${order.discordName || order.user.fullName || order.user.username}${order.discordUserId ? ` (ID ${order.discordUserId})` : ""} — tài khoản #${order.user.id}`} />
        <Row k="Sản phẩm" v={`${order.variant.product.name} — ${order.variant.name} × ${order.quantity}`} />
        <Row k="Hình thức giao" v={manual ? "Giao tay" : "Kho tự động"} />
        <Row k="Tổng tiền" v={<b>{vnd(order.total)}</b>} />
        {order.promoCode && <Row k="Mã giảm giá" v={`${order.promoCode} (−${vnd(order.promoDiscount)})`} />}
        {order.passDiscount > 0 && <Row k="Giảm Pass" v={`−${vnd(order.passDiscount)}`} />}
        <Row k="Ngày tạo" v={dt(order.createdAt)} />
        <Row k="Cập nhật gần nhất" v={dt(order.updatedAt)} />
        {order.warrantyUntil && <Row k="Bảo hành tới" v={dt(order.warrantyUntil)} />}
        {order.buyerInfo && <Row k="Thông tin khách gửi" v={<span className="whitespace-pre-wrap break-words">{order.buyerInfo}</span>} />}
        {order.deliveryData && <Row k="Nội dung đã giao" v={<span className="whitespace-pre-wrap break-words font-mono text-[13px]">{order.deliveryData}</span>} />}
        {order.adminNote && <Row k="Ghi chú nội bộ" v={<span className="whitespace-pre-wrap break-words">{order.adminNote}</span>} />}
        {order.refundedAmount > 0 && <Row k="Đã hoàn" v={`${vnd(order.refundedAmount)} (${order.refundedUnits} đơn vị)`} />}
      </div>

      {manual && !terminal && (
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          {canDeliver && (
            <form action={dashDeliverOrderAction} className={cardCls}>
              <input type="hidden" name="id" value={order.id} />
              <input type="hidden" name="next" value={back} />
              <div className="mb-2 flex items-center gap-2 font-bold text-slate-900 [&>svg]:h-5 [&>svg]:w-5 [&>svg]:text-brand-600">
                {I.truck} Giao hàng
              </div>
              <label className={labelCls}>Nội dung giao cho khách</label>
              <textarea
                name="deliveryData"
                rows={5}
                required
                defaultValue={order.deliveryData || ""}
                placeholder={"Tài khoản: ...\nMật khẩu: ...\nHướng dẫn: ..."}
                className={`${inputCls} font-mono`}
              />
              <button type="submit" className={`${btnPrimary} mt-3 w-full`}>Giao cho khách</button>
              <p className="mt-2 text-xs text-slate-400">Đơn chuyển “Đã giao”; bot tự DM nội dung + hoá đơn cho khách.</p>
            </form>
          )}
          <form action={dashChangeOrderStatusAction} className={cardCls}>
            <input type="hidden" name="id" value={order.id} />
            <input type="hidden" name="next" value={back} />
            <div className="mb-2 flex items-center gap-2 font-bold text-slate-900 [&>svg]:h-5 [&>svg]:w-5 [&>svg]:text-brand-600">
              {I.refresh} Đổi trạng thái
            </div>
            <label className={labelCls}>Trạng thái mới</label>
            <select name="status" defaultValue={order.status} className={inputCls}>
              {PREMIUM_ORDER_MANUAL_STATUSES.map((s) => (
                <option key={s} value={s}>{PRE_STATUS[s]?.label || s}</option>
              ))}
            </select>
            <label className={`${labelCls} mt-3`}>Nội dung giao (để trống = giữ nguyên)</label>
            <textarea name="deliveryData" rows={3} defaultValue={order.deliveryData || ""} className={`${inputCls} font-mono`} />
            <label className={`${labelCls} mt-3`}>Ghi chú nội bộ (để trống = giữ nguyên)</label>
            <textarea name="adminNote" rows={2} defaultValue={order.adminNote || ""} className={inputCls} />
            <button type="submit" className={`${btnPrimary} mt-3 w-full`}>Lưu thay đổi</button>
          </form>
        </div>
      )}

      <a
        href={`https://punistore.com/admin/don-premium/${order.id}`}
        target="_blank"
        rel="noreferrer"
        className="btn ghost"
      >
        Mở đơn này trong Admin Shop
      </a>
      <p className="mt-2 text-xs text-slate-400">
        Huỷ đơn và hoàn tiền chỉ thực hiện ở Admin Shop — nơi có đủ kiểm tra sổ sách và nhật ký kiểm toán cho thao tác tiền.
      </p>
    </div>
  );
}
