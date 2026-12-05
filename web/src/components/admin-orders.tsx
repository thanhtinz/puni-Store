import Link from "next/link";
import { prisma } from "@/lib/db";
import { I, Badge, Empty, Stat } from "@/components/ui";
import { LiveSearchInput } from "@/components/live-search";
import { PRE_STATUS, dt } from "@/lib/format";
import { getServerI18n } from "@/lib/lang-server";
import { adminListPageSize } from "@/lib/settings";

/**
 * Khung DANH SÁCH ĐƠN dùng chung cho mọi khu admin — đúng cấu trúc trang
 * Đơn Telegram (lệnh Tín 2026-11-17: "Sửa lại các trang đơn hàng trong
 * admin cho giống đơn telegram đi"): 4 thẻ thống kê (Đơn hôm nay / Đã
 * giao / Chờ xử lý / Doanh thu đã giao) -> form lọc CÓ NHÃN dạng lưới
 * (Tìm kiếm / [select phụ] / Trạng thái / Từ ngày / Đến ngày / Lọc) ->
 * bảng trong card -> PHÂN TRANG giữ nguyên mọi tham số lọc.
 * Mỗi khu chỉ truyền baseWhere (phạm vi đơn của khu) + basePath.
 */
export interface AdminOrdersSp {
  q?: string; status?: string; from?: string; to?: string; page?: string; source?: string;
}

export async function AdminOrdersView({
  basePath, baseWhere, sp, searchPlaceholder, emptyText,
  extraSelect, extraWhere, searchProviderOrderId = false, sourceBadges = false,
}: {
  basePath: string;
  baseWhere: any;
  sp: AdminOrdersSp;
  searchPlaceholder: string;
  emptyText: string;
  /** Select phụ trong form lọc (vd Nguồn ở Đơn Premium). */
  extraSelect?: { name: string; label: string; value: string; options: { value: string; label: string }[] };
  /** Mảnh where tương ứng với extraSelect (trang tự dựng từ searchParams). */
  extraWhere?: any;
  /** Tìm thêm theo mã đơn phía nhà cung cấp (khu Discord/nguồn decor đời đầu). */
  searchProviderOrderId?: boolean;
  /** Hiện chip nguồn Discord/Telegram ở cột Khách (Đơn Premium). */
  sourceBadges?: boolean;
}) {
  const { L, M } = await getServerI18n();
  const PAGE_SIZE = await adminListPageSize();
  const base = baseWhere;
  const startDay = new Date(); startDay.setHours(0, 0, 0, 0);
  const [todayCount, doneCount, pendingCount, revenueAgg] = await Promise.all([
    prisma.premiumOrder.count({ where: { ...base, createdAt: { gte: startDay } } }),
    prisma.premiumOrder.count({ where: { ...base, status: { in: ["DELIVERED", "COMPLETED"] } } }),
    prisma.premiumOrder.count({ where: { ...base, status: { in: ["PENDING", "PAID", "PARTIAL"] } } }),
    prisma.premiumOrder.aggregate({ where: { ...base, status: { in: ["DELIVERED", "COMPLETED"] } }, _sum: { total: true } }),
  ]);
  const q = (sp.q || "").trim();
  const status = sp.status && PRE_STATUS[sp.status as keyof typeof PRE_STATUS] ? sp.status : "";
  const fromD = sp.from ? new Date(`${sp.from}T00:00:00`) : null;
  const toD = sp.to ? new Date(`${sp.to}T23:59:59`) : null;
  const where: any = {
    ...base,
    ...(extraWhere || {}),
    ...(status ? { status } : {}),
    ...(fromD || toD ? { createdAt: { ...(fromD ? { gte: fromD } : {}), ...(toD ? { lte: toD } : {}) } } : {}),
    ...(q ? {
      OR: [
        { code: { contains: q, mode: "insensitive" } },
        { user: { username: { contains: q, mode: "insensitive" } } },
        ...(sourceBadges ? [{ discordName: { contains: q, mode: "insensitive" } }, { telegramName: { contains: q, mode: "insensitive" } }] : []),
        ...(searchProviderOrderId ? [{ providerOrderId: { contains: q } }] : []),
      ],
    } : {}),
  };
  const filtered = await prisma.premiumOrder.count({ where });
  const pages = Math.max(1, Math.ceil(filtered / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, parseInt(sp.page || "1") || 1));
  const orders = await prisma.premiumOrder.findMany({
    where, orderBy: { id: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
    include: { variant: { select: { name: true, product: { select: { name: true } } } }, user: { select: { username: true } } },
  });
  const qs = (patch: Record<string, string | number>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string> = {
      q, status, from: sp.from || "", to: sp.to || "",
      ...(extraSelect ? { [extraSelect.name]: extraSelect.value } : {}),
      page: String(page),
    };
    for (const [k, v] of Object.entries({ ...cur, ...patch })) if (v) p.set(k, String(v));
    return `${basePath}?${p.toString()}`;
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat icon={I.cart} label={L("Đơn hôm nay")} value={String(todayCount)} />
        <Stat icon={I.check} label={L("Đã giao")} value={String(doneCount)} />
        <Stat icon={I.clock} label={L("Chờ xử lý")} value={String(pendingCount)} />
        <Stat icon={I.money} label={L("Doanh thu đã giao")} value={M(revenueAgg._sum.total || 0)} />
      </div>
      <form method="get" action={basePath} className={`card mt-5 grid grid-cols-2 gap-3 p-4 ${extraSelect ? "lg:grid-cols-[1.4fr_0.9fr_1fr_1fr_1fr_auto]" : "lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto]"}`}>
        <div><label className="lbl">{L("Tìm kiếm")}</label><LiveSearchInput className="inp" name="q" defaultValue={q} placeholder={searchPlaceholder} /></div>
        {extraSelect && (
          <div><label className="lbl">{extraSelect.label}</label>
            <select className="inp" name={extraSelect.name} defaultValue={extraSelect.value}>
              {extraSelect.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select></div>
        )}
        <div><label className="lbl">{L("Trạng thái")}</label>
          <select className="inp" name="status" defaultValue={status}>
            <option value="">{L("Tất cả")}</option>
            {Object.entries(PRE_STATUS).map(([k, v]) => <option key={k} value={k}>{L(v.label)}</option>)}
          </select></div>
        <div><label className="lbl">{L("Từ ngày")}</label><input className="inp" type="date" name="from" defaultValue={sp.from || ""} /></div>
        <div><label className="lbl">{L("Đến ngày")}</label><input className="inp" type="date" name="to" defaultValue={sp.to || ""} /></div>
        <div className="flex items-end"><button className="btn-primary !py-2.5">{L("Lọc")}</button></div>
      </form>
      <div className="card mt-5 overflow-x-auto">
        {orders.length === 0 ? <Empty text={emptyText} /> : (
          <table className="w-full min-w-[860px]">
            <thead><tr><th className="th">{L("Mã đơn")}</th><th className="th">{L("Khách")}</th><th className="th">{L("Sản phẩm")}</th><th className="th">{L("Tổng tiền")}</th><th className="th">{L("Trạng thái")}</th><th className="th">{L("Ngày tạo")}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td className="td"><Link href={`/admin/don-premium/${o.id}`} className="font-mono text-xs font-bold text-brand-600">{o.code}</Link></td>
                  <td className="td font-medium">
                    {sourceBadges && o.source === "DISCORD" ? (<><span className="mr-1.5 inline-flex items-center rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-700">Discord</span>{o.discordName || o.user.username}</>)
                      : sourceBadges && o.source === "TELEGRAM" ? (<><span className="mr-1.5 inline-flex items-center rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-700">Telegram</span>{o.telegramName || o.user.username}</>)
                      : o.user.username}
                  </td>
                  <td className="td"><div className="font-medium">{o.variant.product.name} — {o.variant.name} × {o.quantity}</div><div className="max-w-[280px] truncate text-xs text-slate-400">{o.buyerInfo || ""}</div></td>
                  <td className="td"><div className="font-bold text-slate-900">{M(o.total)}</div><div className="text-xs text-slate-400">{L("vốn")} {M(o.cost)}</div></td>
                  <td className="td"><Badge cls={PRE_STATUS[o.status as keyof typeof PRE_STATUS]?.cls || "bg-slate-100 text-slate-600"}>{L(PRE_STATUS[o.status as keyof typeof PRE_STATUS]?.label || o.status)}</Badge></td>
                  <td className="td whitespace-nowrap text-slate-500">{dt(o.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-slate-500">{L("Trang")} {page}/{pages} · {filtered} {L("đơn")}</span>
          <span className="flex gap-2">
            {page > 1 && <Link className="btn-ghost btn-sm" href={qs({ page: page - 1 })}>{L("Trang trước")}</Link>}
            {page < pages && <Link className="btn-ghost btn-sm" href={qs({ page: page + 1 })}>{L("Trang sau")}</Link>}
          </span>
        </div>
      )}
    </>
  );
}
