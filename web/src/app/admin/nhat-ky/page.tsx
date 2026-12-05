import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth";
import { getSettings, siteUrlFromSettings } from "@/lib/settings";
import { PageHead, Badge, Empty } from "@/components/ui";
import { dt } from "@/lib/format";
import { getServerI18n } from "@/lib/lang-server";

export const dynamic = "force-dynamic";

export default async function AdminLogs( { searchParams: searchParamsPromise }: { searchParams: Promise<{ kind?: string }> }) {
  const searchParams = await searchParamsPromise;
  await requireAdminPage();
  const { L } = await getServerI18n(null);
  const s = await getSettings();
  const base = siteUrlFromSettings(s) || "https://your-domain.vn";
  const where: any = searchParams.kind ? { kind: searchParams.kind } : {};
  const logs = await prisma.apiLog.findMany({ where, orderBy: { id: "desc" }, take: 100 });
  const kinds = ["provider_out", "provider_sync", "reseller_in", "webhook"];
  return (
    <div>
      <PageHead title={L("Nhật ký API & Webhook")} />
      <section className="card mb-5 space-y-3 p-5 text-sm">
        <div className="font-bold text-slate-900">{L("API đại lý")}</div>
        <div>
          <div className="mb-1 text-slate-500">Base URL:</div>
          <code className="block break-all rounded-xl bg-slate-950 px-4 py-3 text-slate-100">{base}/api/v2</code>
        </div>
        <p className="text-slate-600">{L("Xác thực: gửi kèm")} <span className="font-mono">key</span> {L("= API key riêng của từng tài khoản (khách tự lấy ở mục API trong tài khoản). Các action:")} <span className="font-mono">products · category · buy · premium_status · history</span>{L(".")}</p>
        <p className="text-slate-600">{L("Tài liệu đầy đủ cho khách ở trang")} <a className="font-semibold text-brand-600" href={`${base}/dashboard/api-docs`} target="_blank">{L("Tài liệu API")}</a>{L(".")}</p>
      </section>
      <form className="flex gap-2 mb-5">
        <select className="inp !w-56" name="kind" defaultValue={searchParams.kind || ""}>
          <option value="">{L("Tất cả loại")}</option>
          {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <button className="btn-primary">{L("Lọc")}</button>
      </form>
      {logs.length === 0 ? <Empty text={L("Chưa có nhật ký")} /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="th">{L("Thời gian")}</th><th className="th">{L("Loại")}</th><th className="th">{L("Tham chiếu")}</th><th className="th">{L("Chi tiết")}</th><th className="th">{L("Kết quả")}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="td text-xs text-slate-500 whitespace-nowrap">{dt(l.createdAt)}</td>
                  <td className="td font-mono text-xs">{l.kind}</td>
                  <td className="td font-mono text-xs">{l.ref || "—"}</td>
                  <td className="td text-slate-500"><span className="block max-w-[420px] truncate" title={l.detail || ""}>{l.detail || "—"}</span></td>
                  <td className="td"><Badge cls={l.ok ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}>{l.ok ? "OK" : L("Lỗi")}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
