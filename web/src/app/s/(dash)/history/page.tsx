import { requireStudioSession } from "@/lib/studio-dash";
import { listSendLogs } from "@/lib/studio-store";
import { SHead, cardCls, StatCard } from "../ui";
import { I } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const session = await requireStudioSession();
  const logs = await listSendLogs(session.discordId, 100);
  const success = logs.filter((l) => l.status === "SUCCESS").length;
  const failed = logs.filter((l) => l.status === "FAILED").length;

  return (
    <div>
      <SHead title="Lịch sử gửi" desc="100 lượt gửi gần nhất: webhook đích, thiết kế, trạng thái và lỗi đã làm sạch (không chứa URL/token webhook)." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="Tổng lượt gửi" value={String(logs.length)} icon={I.send} />
        <StatCard label="Thành công" value={String(success)} icon={I.check} />
        <StatCard label="Thất bại" value={String(failed)} icon={I.history} />
      </div>
      <div className="space-y-3">
        {logs.length === 0 && (
          <div className={cardCls}><p className="text-sm text-slate-500">Chưa có lượt gửi nào. Gửi thử từ trang Studio hoặc nút “Gửi tin kiểm tra” ở trang Webhooks.</p></div>
        )}
        {logs.map((l) => (
          <div key={l.id} className={cardCls}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${l.status === "SUCCESS" ? "bg-emerald-50 text-emerald-700" : l.status === "PENDING" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}`}>
                {l.status === "SUCCESS" ? "Thành công" : l.status === "PENDING" ? "Đang gửi" : "Thất bại"}
              </span>
              <span className="text-sm font-bold text-slate-800">{l.webhookName}</span>
              {l.designTitle && <span className="text-[13px] text-slate-500">· {l.designTitle}</span>}
              <span className="ml-auto text-[12px] text-slate-400">
                {new Date(l.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                {l.responseCode ? ` · HTTP ${l.responseCode}` : ""}
              </span>
            </div>
            {l.error && <div className="mt-2 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">{l.error}</div>}
            <details className="mt-2">
              <summary className="cursor-pointer text-[13px] font-semibold text-slate-500 hover:text-slate-700">Xem payload đã gửi</summary>
              <pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{safePretty(l.payloadSnapshot)}</pre>
            </details>
          </div>
        ))}
      </div>
    </div>
  );
}

function safePretty(snapshot: string): string {
  try { return JSON.stringify(JSON.parse(snapshot), null, 2); } catch { return snapshot; }
}
