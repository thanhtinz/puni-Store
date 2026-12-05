import { requireStudioSession } from "@/lib/studio-dash";
import { listTemplates } from "@/lib/studio-store";
import { SHead, SFlash, cardCls, btnPrimary, btnDanger } from "../ui";
import { useTemplateAction, deleteTemplateAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireStudioSession();
  const sp = await searchParams;
  const msg = Array.isArray(sp.msg) ? sp.msg[0] : sp.msg;
  const err = Array.isArray(sp.err) ? sp.err[0] : sp.err;
  const templates = await listTemplates(session.discordId);

  return (
    <div>
      <SHead title="Templates" desc="Mẫu message dùng lại. Dùng template sẽ tạo một thiết kế MỚI — template gốc không bao giờ bị sửa." />
      <SFlash msg={msg} err={err} />
      <div className="space-y-3">
        {templates.length === 0 && (
          <div className={cardCls}><p className="text-sm text-slate-500">Chưa có template nào. Mở trang Thiết kế và chọn “Lưu thành template” ở một thiết kế bất kỳ.</p></div>
        )}
        {templates.map((t) => {
          const msgs = Array.isArray(t.payload?.messages) ? t.payload.messages : [];
          const firstEmbed = msgs.flatMap((m: any) => (Array.isArray(m?.embeds) ? m.embeds : []))[0];
          return (
            <div key={t.id} className={cardCls}>
              <div className="flex flex-wrap items-start gap-3">
                <span className="mt-1 h-10 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: firstEmbed?.color != null ? `#${Number(firstEmbed.color).toString(16).padStart(6, "0")}` : "#cbd5e1" }} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-extrabold text-slate-900">{t.name}</div>
                  {t.description && <div className="mt-0.5 text-[13px] text-slate-500">{t.description}</div>}
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-slate-400">
                    <span>{msgs.length} message · cập nhật {new Date(t.updatedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</span>
                    {t.tags.map((tag) => (
                      <span key={tag} className="rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-500">{tag}</span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <form action={useTemplateAction}>
                  <input type="hidden" name="id" value={t.id} />
                  <button type="submit" className={btnPrimary}>Dùng template này</button>
                </form>
                <form action={deleteTemplateAction} className="ml-auto">
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="confirm" value="1" />
                  <button type="submit" className={btnDanger}>Xoá</button>
                </form>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
