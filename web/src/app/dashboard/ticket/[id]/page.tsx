import { notFound, redirect } from "next/navigation";
import { authPopupUrl } from "@/lib/auth-popup";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { BackLink, Badge, I, Flash } from "@/components/ui";
import { Stars } from "@/components/premium-card";
import { replyTicketAction, rateTicketAction } from "@/app/actions/user";
import { TicketAttachInput, TicketAttachments } from "@/components/ticket-attach";
import { dt } from "@/lib/format";
import { getServerI18n } from "@/lib/lang-server";
import { requireModuleOn } from "@/lib/modules";

export const dynamic = "force-dynamic";

export default async function TicketDetail( { params: paramsPromise, searchParams: searchParamsPromise }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; err?: string }> }) {
  const params = await paramsPromise;
  const searchParams = await searchParamsPromise;
  await requireModuleOn("tickets");
  const user = await getCurrentUser();
  if (!user) redirect(authPopupUrl("login"));
  const { L, Ld } = await getServerI18n();
  const t = await prisma.ticket.findFirst({
    where: { id: parseInt(params.id), userId: user.id },
    include: { messages: { orderBy: { id: "asc" } } },
  });
  if (!t) notFound();
  return (
    <div className="max-w-3xl">
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
      <BackLink href="/dashboard/ticket">{L("Tất cả ticket")}</BackLink>
      <div className="card p-6">
        <div className="flex items-start justify-between gap-3 mb-6">
          <h1 className="text-xl font-bold text-slate-900">{t.subject}</h1>
          <Badge cls={t.status === "CLOSED" ? "bg-slate-200 text-slate-600" : t.status === "ANSWERED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}>{t.status === "CLOSED" ? L("Đã đóng") : t.status === "ANSWERED" ? L("Đã phản hồi") : L("Chờ phản hồi")}</Badge>
        </div>
        <div className="space-y-4">
          {t.messages.map((m) => (
            <div key={m.id} className={`flex ${m.fromAdmin ? "" : "justify-end"}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${m.fromAdmin ? "bg-slate-100 text-slate-800" : "bg-brand-600 text-white"}`}>
                <div className={`text-[11px] mb-1 ${m.fromAdmin ? "text-slate-400" : "text-brand-100"}`}>{`${m.fromAdmin ? L("Hỗ trợ") : L("Bạn")} · ${dt(m.createdAt)}`}</div>
                <p className="text-sm whitespace-pre-wrap">{m.body}</p>
                <TicketAttachments raw={m.attachments} />
              </div>
            </div>
          ))}
        </div>
        {t.status !== "CLOSED" ? (
          <form action={replyTicketAction} className="mt-6 space-y-3">
            <input type="hidden" name="ticketId" value={t.id} />
            <div className="flex gap-2">
              <input className="inp flex-1" name="body" required placeholder={L("Nhập phản hồi...")} />
              <button className="btn-primary">{L("Gửi")}</button>
            </div>
            <TicketAttachInput />
          </form>
        ) : (
          <div className="mt-6 border-t border-slate-100 pt-5">
            <p className="text-center text-sm text-slate-400">{L("Ticket đã đóng. Tạo ticket mới nếu cần hỗ trợ thêm.")}</p>
            {t.rating ? (
              <p className="mt-3 text-center text-sm text-slate-600">{L("Bạn đã đánh giá hỗ trợ:")} <span className="inline-flex align-middle"><Stars value={t.rating} className="h-4 w-4" /></span>{t.ratingNote ? ` — ${t.ratingNote}` : ""}</p>
            ) : (
              <form action={rateTicketAction} className="mx-auto mt-4 max-w-md space-y-3">
                <input type="hidden" name="ticketId" value={t.id} />
                <div className="text-center text-sm font-semibold text-slate-800">{L("Đánh giá chất lượng hỗ trợ")}</div>
                <div className="flex justify-center gap-2">
                  {[5, 4, 3, 2, 1].map((n) => (
                    <label key={n} className="cursor-pointer rounded-full border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-600 hover:border-amber-300 hover:text-amber-600">
                      <input type="radio" name="rating" value={n} className="mr-1 accent-amber-500" /><span className="inline-flex items-center gap-0.5">{n}<span className="text-amber-500 [&_svg]:h-3.5 [&_svg]:w-3.5">{I.star}</span></span>
                    </label>
                  ))}
                </div>
                <input className="inp" name="ratingNote" placeholder={L("Nhận xét thêm (không bắt buộc)")} />
                <button className="btn-primary w-full">{L("Gửi đánh giá")}</button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
