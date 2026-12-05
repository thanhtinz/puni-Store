import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireDashSession } from "@/lib/discord-dash";
import { vnd } from "@/lib/format";
import { DashHead, inputCls } from "../ui";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;
const SPEND_STATUSES = ["PAID", "PARTIAL", "DELIVERED", "COMPLETED"] as const;

/** User Discord ĐÃ MUA HÀNG: tổng hợp từ đơn source DISCORD (tổng chi
 *  tiêu chỉ tính đơn đã trả/giao), tìm theo username hoặc Discord ID,
 *  sắp xếp theo tổng chi tiêu hoặc lần mua gần nhất. */
export default async function DashUsers({ searchParams }: { searchParams: Promise<{ q?: string; sort?: string; page?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const q = (sp.q || "").trim();
  const sort = sp.sort === "recent" ? "recent" : "spend";
  const page = Math.max(1, parseInt(sp.page || "1") || 1);

  const grouped = await prisma.premiumOrder.groupBy({
    by: ["userId"],
    where: { source: "DISCORD" },
    _sum: { total: true },
    _count: { _all: true },
    _max: { createdAt: true },
  });
  // Tổng chi tiêu "đã trả/giao" tính riêng (groupBy trên không lọc theo
  // trạng thái được đồng thời với đếm mọi đơn) — chạy thêm một tổng hợp
  // theo trạng thái đã trả tiền.
  const paidGrouped = await prisma.premiumOrder.groupBy({
    by: ["userId"],
    where: { source: "DISCORD", status: { in: [...SPEND_STATUSES] } },
    _sum: { total: true },
  });
  const paidMap = new Map(paidGrouped.map((g) => [g.userId, g._sum.total ?? 0]));

  let rows = grouped.map((g) => ({
    userId: g.userId,
    spend: paidMap.get(g.userId) ?? 0,
    orders: g._count._all,
    lastAt: g._max.createdAt,
  }));
  rows = rows.filter((r) => r.spend > 0 || r.orders > 0);

  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) }, username: { startsWith: "dc_" } },
    select: { id: true, username: true, fullName: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u]));
  rows = rows.filter((r) => userMap.has(r.userId));
  if (q) {
    const digits = q.replace(/\D/g, "");
    rows = rows.filter((r) => {
      const u = userMap.get(r.userId)!;
      return (
        u.username.toLowerCase().includes(q.toLowerCase()) ||
        (u.fullName || "").toLowerCase().includes(q.toLowerCase()) ||
        (digits.length >= 5 && u.username === `dc_${digits}`)
      );
    });
  }
  rows.sort((a, b) => (sort === "recent" ? (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0) : b.spend - a.spend));
  const total = rows.length;
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const now = new Date();

  const qs = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), sort, page: String(page), ...patch });
    return `/users?${p.toString()}`;
  };

  return (
    <div>
      <DashHead title="User Discord" desc={`${total} khách Discord đã phát sinh đơn hàng.`} />
      <form method="get" className="toolbar" style={{ marginBottom: 16 }}>
        <div className="grow">
          <input name="q" defaultValue={q} className={`${inputCls} h-10`} placeholder="Tìm theo tên hiển thị hoặc Discord ID…" />
        </div>
        <select name="sort" defaultValue={sort} className={inputCls} style={{ width: "auto" }}>
          <option value="spend">Tổng chi tiêu cao nhất</option>
          <option value="recent">Mua gần nhất</option>
        </select>
        <button type="submit" className="btn ghost">Lọc</button>
      </form>

      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Khách</th>
              <th>Discord ID</th>
              <th className="r">Tổng chi tiêu</th>
              <th className="r">Số đơn</th>
              <th>Mua gần nhất</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => {
              const u = userMap.get(r.userId)!;
              return (
                <tr key={r.userId}>
                  <td>
                    <Link href={`/users/${u.id}`} className="font-semibold text-brand-700 hover:underline">
                      {u.fullName || u.username}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap font-mono text-[12px] text-slate-500">{u.username.slice(3)}</td>
                  <td className="whitespace-nowrap text-right font-semibold text-slate-800">{vnd(r.spend)}</td>
                  <td className="text-right text-slate-600">{r.orders}</td>
                  <td className="whitespace-nowrap text-slate-500">{r.lastAt ? r.lastAt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—"}</td>
                </tr>
              );
            })}
            {!pageRows.length && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">Không có khách nào khớp.</td>
              </tr>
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
