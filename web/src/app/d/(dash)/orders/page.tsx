import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireDashSession } from "@/lib/discord-dash";
import { vnd, PRE_STATUS } from "@/lib/format";
import { PREMIUM_ORDER_MANUAL_STATUSES } from "@/lib/premium-order-ops";
import { DashFlash, DashHead, inputCls } from "../ui";
import { OrderCard, OrderRow, type DashOrderRowData } from "./order-row";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;
const STATUSES = ["AWAITING_PAYMENT", "PENDING", "PAID", "DELIVERED", "COMPLETED", "WARRANTY", "CANCELED", "REFUNDED"];

/** Đơn hàng phát sinh từ Discord (PremiumOrder.source = DISCORD): lọc
 *  trạng thái + khoảng ngày + tìm mã đơn/tên khách. Đơn GIAO TAY
 *  (MANUAL/API) xử lý ngay tại đây: giao hàng + đổi trạng thái qua
 *  lib/discord-dash-orders (lõi dùng chung với admin web). Đơn kho
 *  tự động chỉ xem; huỷ/hoàn tiền vẫn ở Admin web. */
export default async function DashOrders({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; days?: string; page?: string; msg?: string; err?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const q = (sp.q || "").trim();
  const status = STATUSES.includes(sp.status || "") ? sp.status : "";
  const days = [7, 30, 90].includes(parseInt(sp.days || "")) ? parseInt(sp.days || "") : 0;
  const page = Math.max(1, parseInt(sp.page || "1") || 1);

  const where: any = { source: "DISCORD" };
  if (status) where.status = status;
  if (days) where.createdAt = { gte: new Date(Date.now() - days * 24 * 3600 * 1000) };
  if (q) {
    where.OR = [
      { code: { contains: q.toUpperCase() } },
      { discordName: { contains: q, mode: "insensitive" } },
      { discordUserId: q.replace(/\D/g, "") || undefined },
    ];
  }

  const [total, orders] = await Promise.all([
    prisma.premiumOrder.count({ where }),
    prisma.premiumOrder.findMany({
      where,
      orderBy: { id: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { variant: { include: { product: { select: { name: true, fulfillment: true } } } } },
    }),
  ]);

  const qs = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), ...(days ? { days: String(days) } : {}), page: String(page), ...patch });
    return `/orders?${p.toString()}`;
  };

  const statusOptions = PREMIUM_ORDER_MANUAL_STATUSES.map((s) => ({ value: s as string, label: PRE_STATUS[s]?.label || s }));
  const rows: DashOrderRowData[] = orders.map((o) => ({
    id: o.id,
    code: o.code,
    customer: o.discordName || "—",
    discordUserId: o.discordUserId,
    productLabel: `${o.variant.product.name} — ${o.variant.name} × ${o.quantity}`,
    totalText: vnd(o.total),
    status: o.status,
    statusLabel: PRE_STATUS[o.status]?.label || o.status,
    statusCls: PRE_STATUS[o.status]?.cls || "bg-slate-100 text-slate-600",
    createdText: o.createdAt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }),
    manual: o.variant.product.fulfillment !== "AUTO_STOCK",
    deliveryData: o.deliveryData || "",
    adminNote: o.adminNote || "",
    statusOptions,
  }));

  return (
    <div>
      <DashHead title="Đơn hàng Discord" desc={`${total} đơn khớp bộ lọc. Đơn giao tay có nút Giao hàng và đổi trạng thái ngay tại đây.`} />
      <DashFlash msg={sp.msg} err={sp.err} />
      <form method="get" className="toolbar" style={{ marginBottom: 16 }}>
        <div className="grow">
          <input name="q" defaultValue={q} className={`${inputCls} h-10`} placeholder="Tìm mã đơn, tên Discord hoặc Discord ID…" />
        </div>
        <select name="status" defaultValue={status} className={inputCls} style={{ width: "auto" }}>
          <option value="">Mọi trạng thái</option>
          {STATUSES.map((st) => (
            <option key={st} value={st}>{PRE_STATUS[st]?.label || st}</option>
          ))}
        </select>
        <select name="days" defaultValue={String(days)} className={inputCls} style={{ width: "auto" }}>
          <option value="0">Mọi thời gian</option>
          <option value="7">7 ngày qua</option>
          <option value="30">30 ngày qua</option>
          <option value="90">90 ngày qua</option>
        </select>
        <button type="submit" className="btn ghost">Lọc</button>
      </form>

      {/* Điện thoại: thẻ xếp chồng theo từng đơn (không bảng ngang).
          Từ sm trở lên: bảng đầy đủ như cũ. */}
      <div className="card sm:hidden">
        {rows.map((o) => (
          <OrderCard key={o.id} o={o} />
        ))}
        {!rows.length && <div className="px-4 py-6 text-center text-sm text-slate-400">Không có đơn nào khớp.</div>}
      </div>

      <div className="card tbl-wrap hidden sm:block">
        <table className="tbl">
          <thead>
            <tr>
              <th>Mã đơn</th>
              <th>Khách Discord</th>
              <th>Sản phẩm</th>
              <th className="r">Tổng</th>
              <th>Trạng thái</th>
              <th>Ngày tạo</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <OrderRow key={o.id} o={o} />
            ))}
            {!rows.length && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">Không có đơn nào khớp.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {total > PAGE_SIZE && (
        <div className="pager" style={{ marginTop: 16 }}>
          {page > 1 && <Link href={qs({ page: String(page - 1) })}>← Trước</Link>}
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Trang {page} / {Math.ceil(total / PAGE_SIZE)}</span>
          {page * PAGE_SIZE < total && <Link href={qs({ page: String(page + 1) })}>Sau →</Link>}
        </div>
      )}
    </div>
  );
}
