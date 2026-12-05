import Link from "next/link";
import { requireStudioSession } from "@/lib/studio-dash";
import { listDesigns } from "@/lib/studio-store";
import { messageCharCounts } from "@/lib/studio";
import { SHead, SFlash, cardCls, inputCls, labelCls, btnPrimary, btnGhost, btnDanger } from "../ui";
import { duplicateDesignAction, deleteDesignAction, designToTemplateAction, importBackupAction } from "../actions";

export const dynamic = "force-dynamic";

function summarize(payload: any): string {
  const msgs = Array.isArray(payload?.messages) ? payload.messages : [];
  let embeds = 0;
  for (const m of msgs) if (Array.isArray(m?.embeds)) embeds += m.embeds.length;
  const first = msgs[0] ? messageCharCounts(msgs[0]) : { content: 0 };
  return `${msgs.length} message · ${embeds} embed${first.content ? ` · mở đầu ${first.content} ký tự` : ""}`;
}

export default async function DesignsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireStudioSession();
  const sp = await searchParams;
  const msg = Array.isArray(sp.msg) ? sp.msg[0] : sp.msg;
  const err = Array.isArray(sp.err) ? sp.err[0] : sp.err;
  const designs = await listDesigns(session.discordId);

  return (
    <div>
      <SHead title="Thiết kế của tôi" desc="Mọi bản thiết kế message đã lưu. Mở để tiếp tục soạn trong Studio, nhân bản, lưu thành template hoặc xoá." />
      <SFlash msg={msg} err={err} />

      <div className="mb-4 flex flex-wrap gap-2">
        <Link href="/" className={btnPrimary}>+ Thiết kế mới trong Studio</Link>
        <a href="/api/studio/backup" className={btnGhost}>Tải backup JSON</a>
      </div>

      <div className="space-y-3">
        {designs.length === 0 && (
          <div className={cardCls}><p className="text-sm text-slate-500">Chưa có thiết kế nào. Vào Studio soạn message đầu tiên rồi bấm Lưu.</p></div>
        )}
        {designs.map((d) => (
          <div key={d.id} className={cardCls}>
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-extrabold text-slate-900">{d.title}</div>
                <div className="mt-0.5 text-[13px] text-slate-500">
                  {summarize(d.payload)} · sửa gần nhất {new Date(d.updatedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
                </div>
              </div>
              <Link href={`/?design=${d.id}`} className={btnPrimary}>Mở trong Studio</Link>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <form action={duplicateDesignAction}>
                <input type="hidden" name="id" value={d.id} />
                <button type="submit" className={btnGhost}>Nhân bản</button>
              </form>
              <form action={deleteDesignAction} className="ml-auto">
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="confirm" value="1" />
                <button type="submit" className={btnDanger}>Xoá</button>
              </form>
            </div>
            <form action={designToTemplateAction} className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-[1fr_1fr_auto]">
              <input type="hidden" name="id" value={d.id} />
              <input name="name" className={inputCls} placeholder="Tên template (để trống = tên thiết kế)" maxLength={200} aria-label="Tên template" />
              <input name="tags" className={inputCls} placeholder="Tags, cách nhau bằng dấu phẩy" aria-label="Tags" />
              <button type="submit" className={btnGhost}>Lưu thành template</button>
            </form>
          </div>
        ))}
      </div>

      <div className={`${cardCls} mt-4`}>
        <h2 className="mb-1 text-[15px] font-extrabold text-slate-900">Nhập backup</h2>
        <p className="mb-3 text-[13px] text-slate-500">Dán nội dung file backup JSON của Message Studio (có schema_version) để khôi phục thiết kế + template. Dữ liệu được kiểm tra hợp lệ trước khi ghi.</p>
        <form action={importBackupAction} className="space-y-2">
          <div>
            <label className={labelCls}>Nội dung backup JSON</label>
            <textarea name="backup" className={`${inputCls} min-h-[120px] font-mono text-xs`} placeholder='{"app":"discord-message-studio","schema_version":1,…}' required />
          </div>
          <button type="submit" className={btnPrimary}>Nhập backup</button>
        </form>
      </div>
    </div>
  );
}
