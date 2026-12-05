import { requireStudioSession } from "@/lib/studio-dash";
import { listFolders, listWebhooks } from "@/lib/studio-store";
import { SHead, SFlash, cardCls, inputCls, labelCls, btnPrimary, btnGhost, btnDanger } from "../ui";
import { createFolderAction, deleteFolderAction, updateWebhookAction, checkWebhookAction, deleteWebhookAction, testWebhookAction } from "../actions";
import AddWebhookForm from "./add-webhook-form";

export const dynamic = "force-dynamic";

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

export default async function WebhooksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireStudioSession();
  const sp = await searchParams;
  const msg = Array.isArray(sp.msg) ? sp.msg[0] : sp.msg;
  const err = Array.isArray(sp.err) ? sp.err[0] : sp.err;
  const [folders, webhooks] = await Promise.all([listFolders(session.discordId), listWebhooks(session.discordId)]);
  const folderName = new Map(folders.map((f) => [f.id, f.name]));

  return (
    <div>
      <SHead title="Webhooks" desc="Quản lý webhook Discord đã lưu. URL được mã hoá khi lưu và không bao giờ hiển thị lại — chỉ có tên, kênh đích và trạng thái." />
      <SFlash msg={msg} err={err} />

      <div className={cardCls}>
        <h2 className="mb-3 text-[15px] font-extrabold text-slate-900">Thêm webhook mới</h2>
        <AddWebhookForm folders={folders.map((f) => ({ id: f.id, name: f.name }))} />
      </div>

      <div className={`${cardCls} mt-4`}>
        <h2 className="mb-3 text-[15px] font-extrabold text-slate-900">Thư mục</h2>
        <form action={createFolderAction} className="flex flex-wrap items-end gap-2">
          <div className="min-w-[220px] flex-1">
            <label className={labelCls}>Tên thư mục mới</label>
            <input name="name" className={inputCls} maxLength={120} placeholder="VD: Server chính" required />
          </div>
          <button type="submit" className={btnPrimary}>Tạo thư mục</button>
        </form>
        {folders.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {folders.map((f) => (
              <span key={f.id} className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-3 pr-1 text-sm font-semibold text-slate-700">
                {f.name}
                <form action={deleteFolderAction}>
                  <input type="hidden" name="id" value={f.id} />
                  <button type="submit" className="rounded-full px-2 py-0.5 text-xs font-bold text-red-600 hover:bg-red-50" title="Xoá thư mục">Xoá</button>
                </form>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 space-y-3">
        {webhooks.length === 0 && (
          <div className={cardCls}>
            <p className="text-sm text-slate-500">Chưa có webhook nào. Dán URL webhook ở form trên để bắt đầu.</p>
          </div>
        )}
        {webhooks.map((w) => (
          <div key={w.id} className={cardCls}>
            <div className="flex flex-wrap items-start gap-3">
              {w.avatar
                ? <img src={w.avatar} alt="" className="h-11 w-11 rounded-full bg-slate-100 object-cover" />
                : <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-50 text-sm font-extrabold text-brand-600">{w.name.slice(0, 1).toUpperCase()}</span>}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[15px] font-extrabold text-slate-900">{w.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${w.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                    {w.status === "ACTIVE" ? "Hoạt động" : "Không hợp lệ"}
                  </span>
                  {w.folderId && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">{folderName.get(w.folderId) || "Thư mục"}</span>}
                </div>
                <div className="mt-0.5 text-[13px] text-slate-500">
                  Kênh: <span className="font-semibold text-slate-700">{w.channelName || `#${w.channelId}`}</span>
                  <span className="text-slate-400"> · webhook …{w.webhookIdTail} · kiểm tra gần nhất {fmtDate(w.lastCheckedAt)}</span>
                </div>
                {w.note && <div className="mt-0.5 text-[13px] text-slate-400">{w.note}</div>}
              </div>
            </div>

            <form action={updateWebhookAction} className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-[1fr_1fr_auto]">
              <input type="hidden" name="id" value={w.id} />
              <input name="name" className={inputCls} defaultValue={w.name} maxLength={120} aria-label="Tên hiển thị" />
              <select name="folderId" className={inputCls} defaultValue={w.folderId ?? ""} aria-label="Thư mục">
                <option value="">— Không phân nhóm —</option>
                {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <button type="submit" className={btnGhost}>Lưu</button>
              <input name="note" className={`${inputCls} sm:col-span-3`} defaultValue={w.note} maxLength={500} placeholder="Ghi chú" aria-label="Ghi chú" />
            </form>

            <div className="mt-3 flex flex-wrap gap-2">
              <form action={checkWebhookAction}>
                <input type="hidden" name="id" value={w.id} />
                <button type="submit" className={btnGhost}>Kiểm tra kết nối</button>
              </form>
              <form action={testWebhookAction}>
                <input type="hidden" name="id" value={w.id} />
                <button type="submit" className={btnGhost}>Gửi tin kiểm tra</button>
              </form>
              <form action={deleteWebhookAction} className="ml-auto">
                <input type="hidden" name="id" value={w.id} />
                <input type="hidden" name="confirm" value="1" />
                <button type="submit" className={btnDanger}>Xoá webhook</button>
              </form>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
