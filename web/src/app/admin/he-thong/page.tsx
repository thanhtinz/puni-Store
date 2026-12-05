import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PageHead, Flash, Badge, Empty, Stat, I } from "@/components/ui";
import { AdminFamilyTabs } from "@/components/admin-tabs";
import { cleanupSystemAction, clearCacheAction, cleanupAllAction } from "@/app/actions/admin-features";
import { readUpdateStatus, readUpdateCheck, currentCommit } from "@/lib/self-update";
import { checkForUpdatesAction, startSystemUpdateAction } from "@/app/actions/system-update";
import { UpdateAutoRefresh } from "@/components/update-status";
import { num, dt, vnd } from "@/lib/format";
import { getServerI18n } from "@/lib/lang-server";
import * as fs from "fs";
import * as path from "path";

export const dynamic = "force-dynamic";

/** TRANG HỆ THỐNG DUY NHẤT của admin (luật gộp trang của Tín 2026-11-15:
 *  trước đây rải 3 trang — Hệ thống, Cập nhật hệ thống, Dọn dẹp hệ thống —
 *  và thẻ dọn dữ liệu cũ còn trùng giữa trang Hệ thống với trang Dọn dẹp).
 *  Nay tất cả nằm ở đây, chia 3 tab: Tình trạng / Cập nhật / Dọn dẹp.
 *  Hai URL cũ /admin/cap-nhat và /admin/don-dep chỉ còn chuyển hướng. */

type MigRow = { migration_name: string; finished_at: Date | null; applied_steps_count: number };

const TAB_IDS = ["tinh-trang", "cap-nhat", "don-dep"];

/** Nhãn các bước của tiến trình tự cập nhật phía máy chủ (bntshop-update.sh). */
const UPDATE_STEP_LABEL: Record<string, string> = {
  fetch: "Kéo code từ GitHub", pull: "Áp code mới", install: "Cài thư viện",
  migrate: "Đồng bộ cơ sở dữ liệu", build: "Build", restart: "Khởi động lại",
};
const updateStepLabel = (step?: string) => (step ? UPDATE_STEP_LABEL[step] || step : "—");

export default async function AdminSystem({ searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string; tab?: string }> }) {
  const searchParams = await searchParamsPromise;
  await requireAdminPage();
  const { L, Ld } = await getServerI18n(null);
  const d30 = new Date(Date.now() - 30 * 86400000);
  const [apiLogOld, apiLogTotal, notifOld, eventsOld, users, orders, providersCached] = await Promise.all([
    prisma.apiLog.count({ where: { createdAt: { lt: d30 } } }),
    prisma.apiLog.count(),
    prisma.notification.count({ where: { read: true, createdAt: { lt: d30 } } }),
    prisma.orderEvent.count({ where: { createdAt: { lt: d30 } } }),
    prisma.user.count(),
    prisma.premiumOrder.count(),
    prisma.provider.count({ where: { balanceCache: { gt: 0 } } }),
  ]);
  // --- Sức khoẻ hệ thống: DB, cron gần nhất, hàng chờ, sức khoẻ provider, backup
  const t0 = Date.now();
  const dbOk = await prisma.$queryRaw`SELECT 1 as ok`.then(() => true).catch(() => false);
  const dbMs = Date.now() - t0;
  const d24 = new Date(Date.now() - 24 * 3600000);
  const [lastCron, pendingOrders, activeSubs, providers, err24, tot24] = await Promise.all([
    prisma.apiLog.findFirst({ where: { kind: "cron_sync" }, orderBy: { id: "desc" } }),
    prisma.premiumOrder.count({ where: { status: "PENDING" } }),
    prisma.user.count({ where: { passExpiresAt: { gt: new Date() } } }),
    prisma.provider.findMany({ where: { active: true }, orderBy: { id: "asc" } }),
    prisma.premiumOrder.count({ where: { updatedAt: { gte: d24 }, status: { in: ["CANCELED", "REFUNDED"] } } }),
    prisma.premiumOrder.count({ where: { updatedAt: { gte: d24 } } }),
  ]);
  const healthCards = [
    { label: L("Cơ sở dữ liệu"), value: dbOk ? L("Đang kết nối") + " · " + dbMs + "ms" : L("Mất kết nối") },
    { label: L("Cron đồng bộ gần nhất"), value: lastCron ? dt(lastCron.createdAt) : L("Chưa ghi nhận") },
    { label: L("Đơn đang xử lý (hàng chờ)"), value: num(pendingOrders) },
    { label: L("Thành viên Pass còn hạn"), value: num(activeSubs) },
    { label: L("Tỉ lệ đơn lỗi 24 giờ"), value: tot24 ? Ld(`${Math.round((err24 / tot24) * 1000) / 10}% (${num(err24)}/${num(tot24)})`) : "0%" },
    { label: L("Sao lưu dữ liệu"), value: L("Xem deploy/backup.sh — bản sao nằm ở máy chủ (/var/backups/smmv2)") },
  ];
  const cards = [
    { label: L("Phiên bản"), value: "1.0" },
    { label: L("Môi trường chạy"), value: Ld(`Next.js 14 · Node ${process.versions.node}`) },
    { label: L("Tổng người dùng"), value: num(users) },
    { label: L("Tổng đơn Premium"), value: num(orders) },
    { label: L("Nhật ký API (tổng)"), value: num(apiLogTotal) },
    { label: L("Uptime tiến trình"), value: Math.floor(process.uptime() / 60) + " " + L("phút") },
  ];
  // --- Cập nhật: phiên bản + lịch sử migration
  let version = "—";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    version = pkg.version || "—";
  } catch { /* bỏ qua */ }
  let dbVersion = "—";
  let dbVersionOk = false;
  try {
    const r = await prisma.$queryRaw<{ v: string }[]>`SELECT VERSION() AS v`;
    const v = r[0]?.v || "—";
    dbVersion = v.includes("PostgreSQL") ? v.split(" ").slice(0, 2).join(" ") : `MariaDB ${v.split("-")[0]}`;
    dbVersionOk = true;
  } catch { /* bỏ qua */ }
  let migrations: MigRow[] = [];
  try {
    migrations = await prisma.$queryRaw<MigRow[]>`SELECT migration_name, finished_at, applied_steps_count FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 30`;
  } catch { migrations = []; }
  const lastMig = migrations[0]?.finished_at || null;
  void lastMig;
  // --- Tự cập nhật từ GitHub: trạng thái tiến trình + kết quả kiểm tra gần nhất
  const updStatus = readUpdateStatus();
  const [updCheck, curCommit] = await Promise.all([readUpdateCheck(), currentCommit()]);
  // --- Dọn dẹp
  const statuses = [
    { label: L("TRẠNG THÁI CACHE"), value: L("Đang hoạt động"), cls: "bg-blue-50 text-blue-500", icon: (<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m13 11 8-8" /><path d="m14 11-7.5 1L9 20l3 2 3-2 2-1-3-8Z" /><path d="m5 21 3-8" /><path d="M2 21h20" /></svg>) },
    { label: L("BỘ NHỚ ĐỆM"), value: L("Tự động tối ưu"), cls: "bg-amber-50 text-amber-500", icon: (<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><circle cx="12" cy="13" r="3" /></svg>) },
    { label: "DATABASE", value: dbOk ? L("Đã kết nối") : L("Mất kết nối"), cls: "bg-emerald-50 text-emerald-500", icon: (<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M3 5v14a9 3 0 0 0 18 0V5" /><path d="M3 12a9 3 0 0 0 18 0" /></svg>) },
  ];
  const caches = [
    { kind: "pages", title: L("Cache trang"), desc: L("Xoá cache dựng sẵn của các trang công khai (trang chủ, dịch vụ, premium, bài viết, website) để khách thấy dữ liệu mới nhất") },
    { kind: "routes", title: L("Cache route"), desc: L("Xoá toàn bộ cache route/layout của Next.js trên toàn hệ thống — mọi trang dựng lại từ đầu ở lần mở kế tiếp") },
    { kind: "providers", title: L("Cache số dư nhà cung cấp"), desc: L("Đặt lại số dư nhà cung cấp đang lưu đệm (") + num(providersCached) + L(" nguồn) — lần kiểm tra kế tiếp sẽ lấy số dư thật từ nguồn") },
  ];
  const jobs = [
    { kind: "apilog", title: L("Nhật ký API cũ"), desc: L("Bản ghi gọi API nhà cung cấp / webhook cũ hơn 30 ngày"), count: apiLogOld },
    { kind: "notifications", title: L("Thông báo đã đọc cũ"), desc: L("Thông báo khách đã đọc, cũ hơn 30 ngày (thông báo chưa đọc được giữ lại)"), count: notifOld },
    { kind: "events", title: L("Dòng thời gian đơn cũ"), desc: L("Mốc tiến độ đơn hàng cũ hơn 30 ngày (bản thân đơn hàng vẫn giữ nguyên)"), count: eventsOld },
  ];
  const trashIcon = (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-1.5 inline"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>);
  const initialTab = TAB_IDS.includes(searchParams.tab || "") ? (searchParams.tab as string) : "tinh-trang";

  return (
    <div>
      <PageHead title={L("Hệ thống")} />
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
      <AdminFamilyTabs
        key={initialTab}
        initial={initialTab}
        tabs={[
          { id: "tinh-trang", label: "Tình trạng", content: (
            <>
      <div className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-400">{L("Sức khoẻ hệ thống")}</div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {healthCards.map((c) => (
          <div key={c.label} className="card p-5">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{c.label}</div>
            <div className="mt-1 truncate text-lg font-bold text-slate-900">{c.value}</div>
          </div>
        ))}
      </div>
      {providers.length > 0 && (
        <div className="card mt-6 overflow-x-auto">
          <div className="border-b border-slate-100 px-5 py-4 font-bold text-slate-900">{L("Nhà cung cấp — lần kiểm tra gần nhất")}</div>
          <table className="w-full min-w-[560px]">
            <thead><tr><th className="th">{L("Nhà cung cấp")}</th><th className="th">{L("Số dư (VNĐ)")}</th><th className="th">{L("Đồng bộ gần nhất")}</th><th className="th">{L("Trạng thái")}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {providers.map((pv) => (
                <tr key={pv.id}>
                  <td className="td font-medium">{pv.name}</td>
                  <td className="td">{vnd(pv.balanceCache)}</td>
                  <td className="td whitespace-nowrap text-slate-500">{pv.lastSyncAt ? dt(pv.lastSyncAt) : L("Chưa đồng bộ")}</td>
                  <td className="td">{pv.active ? L("Đang bật") : L("Đã tắt")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mb-3 mt-8 text-xs font-bold uppercase tracking-widest text-slate-400">{L("Thông tin hệ thống")}</div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="card p-5">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{c.label}</div>
            <div className="mt-1 truncate text-lg font-bold text-slate-900">{c.value}</div>
          </div>
        ))}
      </div>
            </>
          ) },
          { id: "cap-nhat", label: "Cập nhật", content: (
            <>
      <UpdateAutoRefresh active={updStatus?.state === "running" || updStatus?.state === "queued"} />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label={L("Phiên bản")} value={`v${version}`} icon={I.cpu} tone="brand" />
        <Stat label={L("Commit đang chạy")} value={curCommit ? curCommit.hash : "—"} icon={I.clock} tone="blue" />
        <Stat label="Node.js" value={process.version} icon={I.server} tone="violet" />
        <Stat label="Database" value={dbVersionOk ? dbVersion : L("Mất kết nối")} icon={I.landmark} tone={dbVersionOk ? "emerald" : "rose"} />
      </div>
      <div className="card mt-5 p-6">
        <div className="font-bold text-slate-900">{L("Cập nhật hệ thống")}</div>
        <div className="mt-3 space-y-1.5 text-sm leading-relaxed text-slate-600">
          <p>{L("Đang chạy:")} <b className="text-slate-800">{curCommit ? `${curCommit.hash} — ${curCommit.subject}` : "—"}</b>{curCommit?.date ? <span className="text-slate-400"> ({dt(new Date(curCommit.date))})</span> : null}</p>
          {updCheck === null ? (
            <p>{L("Chưa kiểm tra bản mới — bấm Kiểm tra cập nhật để đối chiếu với bản mới nhất trên GitHub.")}</p>
          ) : updCheck.behind > 0 ? (
            <p>{L("Có bản mới:")} <b className="text-amber-600">{updCheck.behind} commit</b> {L("— bản mới nhất")} <b className="text-slate-800">{updCheck.remote}{updCheck.remoteSubject ? ` — ${updCheck.remoteSubject}` : ""}</b> <span className="text-slate-400">({L("kiểm tra lúc")} {dt(new Date(updCheck.at))})</span></p>
          ) : (
            <p>{L("Đã là bản mới nhất")} <span className="text-slate-400">({L("kiểm tra lúc")} {dt(new Date(updCheck.at))})</span></p>
          )}
          {updStatus?.state === "queued" && <p className="font-medium text-brand-600">{L("Đang chờ tiến trình cập nhật bắt đầu…")}</p>}
          {updStatus?.state === "running" && <p className="font-medium text-brand-600">{L("Đang cập nhật — bước:")} {updateStepLabel(updStatus.step)}</p>}
          {updStatus?.state === "done" && <p className="font-medium text-emerald-600">{L("Lượt cập nhật gần nhất: xong")}{updStatus.at ? ` (${dt(new Date(updStatus.at))})` : ""}{updStatus.from && updStatus.to ? ` — ${updStatus.from} → ${updStatus.to}` : ""}{updStatus.message ? ` · ${updStatus.message}` : ""}</p>}
          {updStatus?.state === "error" && <p className="font-medium text-rose-600">{L("Lượt cập nhật gần nhất lỗi ở bước")} {updateStepLabel(updStatus.step)}: {updStatus.message || L("xem nhật ký cập nhật trên máy chủ")}</p>}
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <form action={checkForUpdatesAction}><button className="btn-ghost !py-2.5">{L("Kiểm tra cập nhật")}</button></form>
          {updCheck && updCheck.behind > 0 ? (
            <form action={startSystemUpdateAction}><button className="btn-primary !py-2.5">{L("Cập nhật ngay")}</button></form>
          ) : (
            <button className="btn-primary !py-2.5 opacity-50" disabled>{L("Cập nhật ngay")}</button>
          )}
        </div>
      </div>
      <div className="card mt-5 p-6">
        <div className="font-bold text-slate-900">{L("Cách cập nhật")}</div>
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-600">
          {L("Đẩy code lên GitHub (nhánh main) → vào trang này bấm Kiểm tra cập nhật → bấm Cập nhật ngay. Hệ thống tự kéo bản mới về, cài thêm thư viện nếu có thay đổi, đồng bộ cơ sở dữ liệu, build và khởi động lại. Nếu build lỗi, hệ thống tự quay về bản đang chạy.")}
        </div>
      </div>
      <div className="card mt-5 overflow-x-auto p-0">
        <div className="border-b border-slate-100 px-6 py-4 font-bold text-slate-900">{L("Lịch sử cập nhật")}</div>
        {migrations.length === 0 ? (
          <Empty text={L("Chưa có bản ghi migration (cơ sở dữ liệu đang đồng bộ bằng db push).")} />
        ) : (
          <table className="tbl">
            <thead>
              <tr><th>{L("Phiên bản (migration)")}</th><th>{L("Trạng thái")}</th><th>{L("Bước áp dụng")}</th><th>{L("Thời gian")}</th></tr>
            </thead>
            <tbody>
              {migrations.map((m) => (
                <tr key={m.migration_name}>
                  <td className="font-mono text-[13px] text-slate-700">{m.migration_name}</td>
                  <td><Badge cls="bg-emerald-50 text-emerald-600">{L("Đã áp dụng")}</Badge></td>
                  <td className="text-slate-500">{m.applied_steps_count}</td>
                  <td className="whitespace-nowrap text-slate-500">{m.finished_at ? dt(m.finished_at) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
            </>
          ) },
          { id: "don-dep", label: "Dọn dẹp", content: (
            <>
      <div className="grid gap-4 md:grid-cols-3">
        {statuses.map((c) => (
          <div key={c.label} className="card flex items-center gap-4 p-6">
            <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${c.cls}`}>{c.icon}</span>
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">{c.label}</div>
              <div className="mt-0.5 truncate text-xl font-extrabold text-slate-900">{c.value}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="card mt-6 p-6">
        <div className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
          <span className="text-blue-500">{statuses[0].icon}</span> {L("Quản lý bộ nhớ đệm (Cache)")}
        </div>
        <div className="mt-4 space-y-3">
          {caches.map((c) => (
            <div key={c.kind} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="min-w-0 flex-1">
                <div className="font-bold text-slate-800">{c.title}</div>
                <p className="mt-0.5 text-sm text-slate-400">{c.desc}</p>
              </div>
              <form action={clearCacheAction}>
                <input type="hidden" name="kind" value={c.kind} />
                <input type="hidden" name="from" value="/admin/he-thong?tab=don-dep" />
                <button className="btn-ghost !py-2">{trashIcon}{L("Xoá")}</button>
              </form>
            </div>
          ))}
        </div>
        <form action={clearCacheAction} className="mt-5">
          <input type="hidden" name="kind" value="all" />
          <input type="hidden" name="from" value="/admin/he-thong?tab=don-dep" />
          <button className="w-full rounded-xl bg-red-500 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-red-600">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" className="mr-2 inline"><path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z" /></svg>
            {L("Xoá toàn bộ Cache")}
          </button>
        </form>
        <form action={cleanupAllAction} className="mt-3">
          <input type="hidden" name="from" value="/admin/he-thong?tab=don-dep" />
          <button className="w-full rounded-xl bg-amber-500 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-amber-600">
            {trashIcon}{L("Dọn dẹp hệ thống")}
          </button>
        </form>
        <p className="mt-3 text-center text-xs text-slate-400">{L("Nút Dọn dẹp hệ thống xoá toàn bộ nhật ký API, thông báo đã đọc và dòng thời gian đơn cũ hơn 30 ngày bên dưới.")}</p>
      </div>

      <div className="card mt-6 divide-y divide-slate-100">
        <div className="p-5 pb-2 font-bold text-slate-900">{L("Dọn dữ liệu cũ chi tiết")}</div>
        {jobs.map((j) => (
          <div key={j.kind} className="flex flex-wrap items-center gap-4 p-5">
            <div className="min-w-0 flex-1">
              <div className="font-bold text-slate-800">{j.title}</div>
              <p className="mt-0.5 text-sm text-slate-400">{j.desc}</p>
            </div>
            <div className="text-right">
              <div className="text-lg font-extrabold text-slate-900">{num(j.count)}</div>
              <div className="text-xs text-slate-400">{L("bản ghi có thể dọn")}</div>
            </div>
            <form action={cleanupSystemAction}>
              <input type="hidden" name="kind" value={j.kind} />
              <input type="hidden" name="from" value="/admin/he-thong?tab=don-dep" />
              <button className="btn-primary !py-2 px-5" disabled={j.count === 0}>{L("Dọn ngay")}</button>
            </form>
          </div>
        ))}
      </div>
            </>
          ) },
        ]}
      />
    </div>
  );
}
