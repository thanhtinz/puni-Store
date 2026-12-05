import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireDashSession } from "@/lib/discord-dash";
import { vnd } from "@/lib/format";
import { formatVnd } from "@/lib/discord-money";
import { DashHead, btnPrimary, inputCls, labelCls } from "../ui";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <div className="lb">{label}</div>
      <div className="num" style={{ fontSize: 19, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{value}</div>
    </div>
  );
}

export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;
const STATUS_LABEL: Record<string, string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã cộng tiền",
  REJECTED: "Đã từ chối",
};

/** Thanh toán: các lệnh nạp qua CỔNG DISCORD (providerData có dấu
 *  "gw":"discord") — trạng thái, số tiền VNĐ/USD, mã nạp, và tín hiệu
 *  webhook gần nhất (lần nạp tự động gần nhất). Cấu hình cổng ở trang Cổng
 *  thanh toán. Chỉ xem — duyệt/từ chối nạp vẫn ở Admin Shop. */
export default async function DashPayments({ searchParams }: { searchParams: Promise<{ status?: string; days?: string; page?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const status = ["PENDING", "APPROVED", "REJECTED"].includes(sp.status || "") ? sp.status! : "";
  const days = sp.days === "7" ? 7 : sp.days === "90" ? 90 : 30;
  const page = Math.max(1, parseInt(sp.page || "1") || 1);
  const since = new Date(Date.now() - days * 24 * 3600 * 1000);

  const where: any = {
    providerData: { contains: '"gw":"discord"' },
    createdAt: { gte: since },
    ...(status ? { status } : {}),
  };
  const [rows, total, approvedAgg, lastAuto] = await Promise.all([
    prisma.deposit.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { user: { select: { username: true, fullName: true } } },
    }),
    prisma.deposit.count({ where }),
    prisma.deposit.aggregate({
      where: { providerData: { contains: '"gw":"discord"' }, status: "APPROVED", createdAt: { gte: since } },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.deposit.findFirst({
      where: { providerData: { contains: '"gw":"discord"' }, auto: true },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, status: true },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ days: String(days), ...(status ? { status } : {}), ...extra });
    return `/payments?${p.toString()}`;
  };

  return (
    <div>
      <DashHead title="Thanh toán" desc={`Nạp tiền qua cổng Discord trong ${days} ngày gần nhất. Duyệt/từ chối lệnh nạp vẫn làm ở Admin Shop — trang này chỉ theo dõi.`} />

      <div className="stats">
        <Stat label="Tổng lệnh nạp" value={String(total)} />
        <Stat label="Đã cộng tiền" value={String(approvedAgg._count)} />
        <Stat label="Tổng tiền đã cộng" value={vnd(approvedAgg._sum.amount || 0)} />
        <Stat label="Webhook tự động gần nhất" value={lastAuto ? new Date(lastAuto.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "Chưa có"} />
      </div>
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <div>
          <label className={labelCls} htmlFor="status">Trạng thái</label>
          <select id="status" name="status" defaultValue={status} className={`${inputCls} w-40`}>
            <option value="">Tất cả</option>
            <option value="PENDING">Chờ duyệt</option>
            <option value="APPROVED">Đã cộng tiền</option>
            <option value="REJECTED">Đã từ chối</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="days">Khoảng ngày</label>
          <select id="days" name="days" defaultValue={String(days)} className={`${inputCls} w-32`}>
            <option value="7">7 ngày</option>
            <option value="30">30 ngày</option>
            <option value="90">90 ngày</option>
          </select>
        </div>
        <button type="submit" className={btnPrimary}>Lọc</button>
      </form>

      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Mã nạp</th>
              <th>Khách</th>
              <th>Số tiền</th>
              <th>Trạng thái</th>
              <th>Kênh vào</th>
              <th>Thời gian</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              let vndAmt: number | null = null;
              let via = "";
              try {
                const pd = JSON.parse(d.providerData || "{}");
                if (typeof pd.vndAmount === "number") vndAmt = pd.vndAmount;
                if (typeof pd.via === "string") via = pd.via;
              } catch { /* providerData không phải JSON — bỏ qua */ }
              return (
                <tr key={d.id}>
                  <td className="whitespace-nowrap font-mono text-[12px] font-semibold text-slate-700">{d.code}</td>
                  <td className="text-slate-600">{d.user.fullName || d.user.username}</td>
                  <td>
                    <span className="font-semibold text-slate-800">{vnd(d.amount)}</span>
                    {vndAmt !== null && <span className="block text-xs text-slate-400">{formatVnd(vndAmt)}</span>}
                  </td>
                  <td>
                    <span className={`badge ${d.status === "APPROVED" ? "green" : d.status === "REJECTED" ? "red" : "amber"}`}>
                      <i />{STATUS_LABEL[d.status] || d.status}
                    </span>
                    {d.auto && <span className="tag" style={{ marginLeft: 4 }}>Tự động</span>}
                  </td>
                  <td className="text-slate-500">{via || "—"}</td>
                  <td className="whitespace-nowrap text-slate-500">{new Date(d.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr><td colSpan={6} className="px-4 py-5 text-slate-400">Chưa có lệnh nạp nào qua cổng Discord trong khoảng này.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="pager" style={{ marginTop: 16 }}>
          {page > 1 && <Link href={qs({ page: String(page - 1) })}>← Trước</Link>}
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Trang {page}/{pages}</span>
          {page < pages && <Link href={qs({ page: String(page + 1) })}>Sau →</Link>}
        </div>
      )}
    </div>
  );
}
