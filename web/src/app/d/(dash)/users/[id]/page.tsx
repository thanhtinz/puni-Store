import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireDashSession } from "@/lib/discord-dash";
import { vnd, PRE_STATUS } from "@/lib/format";
import { DashHead, cardCls } from "../../ui";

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

/** Chi tiết một khách Discord: ví chính, lịch sử đơn / nạp / giao
 *  dịch ví. Chỉ xem — thao tác tiền đi qua đúng các luồng sẵn có ở
 *  các khu chuyên trách (Admin web). */
export default async function DashUserDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireDashSession();
  const { id } = await params;
  const userId = parseInt(id);
  if (!userId) notFound();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.username.startsWith("dc_")) notFound();
  const discordId = user.username.slice(3);

  const [orders, deposits, txns] = await Promise.all([
    prisma.premiumOrder.findMany({
      where: { userId: user.id },
      orderBy: { id: "desc" },
      take: 20,
      include: { variant: { include: { product: { select: { name: true } } } } },
    }),
    prisma.deposit.findMany({ where: { userId: user.id }, orderBy: { id: "desc" }, take: 20 }),
    prisma.transaction.findMany({ where: { userId: user.id }, orderBy: { id: "desc" }, take: 20 }),
  ]);

  return (
    <div>
      <DashHead
        title={user.fullName || user.username}
        desc={`Discord ID ${discordId} • Tài khoản #${user.id} • Tham gia ${dt(user.createdAt)}`}
      />
      <div style={{ marginBottom: 16 }}><Link href="/users" className="btn ghost sm">← Danh sách User Discord</Link></div>

      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <div className="stat">
          <div className="lb">Số dư ví chính</div>
          <div className="num">{vnd(user.balance)}</div>
        </div>
        <div className="stat">
          <div className="lb">Tổng chi tiêu (hệ thống)</div>
          <div className="num">{vnd(user.totalSpent)}</div>
        </div>
      </div>

      <div className="card tbl-wrap mb-4">
        <h2 style={{ padding: "16px 20px 2px", fontSize: 14, fontWeight: 700, color: "var(--ink)", margin: 0 }}>Đơn hàng gần nhất</h2>
        <table className="tbl">
          <thead>
            <tr>
              <th>Mã đơn</th>
              <th>Sản phẩm</th>
              <th className="r">Tổng</th>
              <th>Trạng thái</th>
              <th>Ngày</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td className="whitespace-nowrap"><Link href={`/orders/${o.code}`} className="font-mono text-[13px] font-semibold text-brand-700 hover:underline">{o.code}</Link></td>
                <td className="text-slate-600">{o.variant.product.name} — {o.variant.name}</td>
                <td className="whitespace-nowrap text-right font-semibold">{vnd(o.total)}</td>
                <td><span className={`badge ${badgeTone(PRE_STATUS[o.status]?.cls)}`}><i />{PRE_STATUS[o.status]?.label || o.status}</span></td>
                <td className="whitespace-nowrap text-slate-500">{dt(o.createdAt)}</td>
              </tr>
            ))}
            {!orders.length && <tr><td colSpan={5} className="px-4 py-4 text-slate-400">Chưa có đơn nào.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="card tbl-wrap">
          <h2 style={{ padding: "16px 20px 2px", fontSize: 14, fontWeight: 700, color: "var(--ink)", margin: 0 }}>Lịch sử nạp</h2>
          <table className="tbl">
            <thead>
              <tr>
                <th>Mã nạp</th>
                <th className="r">Số tiền</th>
                <th>Trạng thái</th>
                <th>Ngày</th>
              </tr>
            </thead>
            <tbody>
              {deposits.map((d) => (
                <tr key={d.id}>
                  <td className="whitespace-nowrap font-mono text-[13px]">{d.code}</td>
                  <td className="whitespace-nowrap text-right font-semibold">{vnd(d.amount)}</td>
                  <td className="text-slate-600">{d.status}</td>
                  <td className="whitespace-nowrap text-slate-500">{dt(d.createdAt)}</td>
                </tr>
              ))}
              {!deposits.length && <tr><td colSpan={4} className="px-4 py-4 text-slate-400">Chưa có lượt nạp nào.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card tbl-wrap">
          <h2 style={{ padding: "16px 20px 2px", fontSize: 14, fontWeight: 700, color: "var(--ink)", margin: 0 }}>Giao dịch ví gần nhất</h2>
          <table className="tbl">
            <thead>
              <tr>
                <th>Loại</th>
                <th className="r">Số tiền</th>
                <th>Ghi chú</th>
                <th>Ngày</th>
              </tr>
            </thead>
            <tbody>
              {txns.map((t) => (
                <tr key={t.id}>
                  <td className="text-slate-600">{t.type}</td>
                  <td className={`r mono ${t.amount >= 0 ? "text-emerald-600" : "text-red-500"}`} style={{ fontWeight: 600 }}>{t.amount >= 0 ? "+" : ""}{vnd(t.amount)}</td>
                  <td className="max-w-[220px] truncate text-slate-500">{t.note || ""}</td>
                  <td className="whitespace-nowrap text-slate-500">{dt(t.createdAt)}</td>
                </tr>
              ))}
              {!txns.length && <tr><td colSpan={4} className="px-4 py-4 text-slate-400">Chưa có giao dịch nào.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
