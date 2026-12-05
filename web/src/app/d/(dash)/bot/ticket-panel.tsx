import type { ReactNode } from "react";
import { getSettings } from "@/lib/settings";
import { prisma } from "@/lib/db";
import { ticketGuildId } from "@/lib/tickets";
import { ticketBotConnection, type TicketBotConnState } from "@/lib/ticket-ops";
import { ticketBotInviteUrl } from "@/lib/ticket-discord";
import { I } from "@/components/ui";
import { btnGhost, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { DashCopyBtn } from "./copy-btn";
import {
  toggleTicketBotAction, saveTicketBotConnectionAction, publishTicketPanelAction,
} from "./ticket-actions";

/** Panel "Bot ticket" trong trang Vận hành bot — phòng điều khiển
 *  runtime của bot ticket, chuyển về dashboard shop theo lệnh Tín
 *  2026-11-29 (trước là trang /operations của dashboard ticket
 *  riêng): trạng thái kết nối theo nhịp tim thật, công tắc bật/tắt,
 *  kết nối bot (token chỉ ghi + app id + link mời), gửi lại panel.
 *  Trang /bot đã qua cổng chủ shop nên ở đây không còn tầng quyền riêng. */

const CONN_UI: Record<TicketBotConnState, { tone: string; label: string }> = {
  ONLINE: { tone: "green", label: "Đang online" },
  OFFLINE: { tone: "amber", label: "Mất kết nối" },
  UNCONFIGURED: { tone: "gray", label: "Chưa cấu hình token" },
  DISABLED: { tone: "gray", label: "Đã tắt theo công tắc" },
};

function fmtTime(d: Date | number | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleString("vi-VN");
}
function fmtAgo(ts: number, now: number): string {
  if (!ts) return "chưa có";
  const m = Math.max(0, Math.floor((now - ts) / 60000));
  if (m < 1) return "vừa xong";
  if (m < 60) return `${m} phút trước`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} giờ trước`;
  return `${Math.floor(h / 24)} ngày trước`;
}
/** ID snowflake dài chỉ hiện rút gọn (đầu…cuối) — bản đầy đủ xem qua
 *  title và chép bằng nút sao chép cạnh bên. */
function shortId(id: string | null | undefined): string {
  const v = (id || "").trim();
  if (!v) return "—";
  if (v.length <= 10) return v;
  return `${v.slice(0, 4)}…${v.slice(-4)}`;
}

/** Ô thông tin nhỏ trong thẻ hero: ô icon brand + nhãn muted + giá
 *  trị — cùng ngôn ngữ thẻ của trang vận hành cũ. */
function InfoTile({ icon, label, value, sub, copyText, title }: {
  icon: ReactNode; label: string; value: string; sub?: string; copyText?: string; title?: string;
}) {
  return (
    <div className="rounded-[10px] border border-[#edf1f7] bg-[#f7f9fc] p-3">
      <div className="flex items-center gap-2">
        <span className="chip-ic blue" style={{ width: 32, height: 32, borderRadius: 8 }}>{icon}</span>
        <div className="text-xs font-semibold text-slate-500">{label}</div>
      </div>
      <div className="mt-1.5 flex items-center gap-0.5 pl-0.5">
        <span className="min-w-0 truncate text-sm font-bold tabular-nums text-slate-800" title={title}>{value}</span>
        {copyText && <DashCopyBtn text={copyText} />}
      </div>
      {sub && <div className="mt-0.5 pl-0.5 text-xs text-slate-400">{sub}</div>}
    </div>
  );
}

export default async function TicketOpsPanel() {
  const now = Date.now();
  const s = await getSettings();
  const guildId = ticketGuildId(s);
  const conn = ticketBotConnection(s, now);
  const connUi = CONN_UI[conn.state];
  const appId = s.ticket_bot_app_id || "";
  const inviteUrl = appId ? ticketBotInviteUrl(appId) : "";
  const botName = conn.heartbeat?.botTag || conn.heartbeat?.username || "Bot ticket";
  const hbAt = conn.heartbeat?.at || 0;

  const panels = await prisma.discordTicketPanel.findMany({ where: { guildId }, orderBy: { id: "asc" } });

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className={cardCls}>
          <div className="flex items-start gap-3">
            <span className="chip-ic blue" style={{ width: 44, height: 44, borderRadius: 12 }}>{I.discord}</span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-extrabold text-slate-900">{botName}</h2>
                <span className={`badge ${connUi.tone}`}>
                  <i />
                  {connUi.label}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">Trạng thái theo nhịp tim thật của process bot ticket.</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-3">
            <InfoTile icon={I.key} label="Bot" value={shortId(appId)} title={appId || undefined} copyText={appId || undefined} />
            <InfoTile icon={I.server} label="Server" value={shortId(guildId)} title={guildId} copyText={guildId} />
            <InfoTile icon={I.clock} label="Nhịp tim" value={hbAt ? new Date(hbAt).toLocaleTimeString("vi-VN") : "—"}
              sub={hbAt ? `${new Date(hbAt).toLocaleDateString("vi-VN")} · ${fmtAgo(hbAt, now)}` : "chưa có"} />
          </div>

          <div className="mt-4 flex items-center gap-3 border-t border-[#edf1f7] pt-4">
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-800">Công tắc bot ticket</div>
              <div className="text-xs text-slate-400">Bot tự đăng nhập/đăng xuất êm trong tối đa 60 giây sau khi đổi.</div>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-2.5">
              <span className={`text-sm font-bold ${conn.enabled ? "text-emerald-600" : "text-slate-500"}`}>{conn.enabled ? "Đang BẬT" : "Đang TẮT"}</span>
              <form action={toggleTicketBotAction}>
                <input type="hidden" name="enabled" value={conn.enabled ? "0" : "1"} />
                <button type="submit" role="switch" aria-checked={conn.enabled} aria-label="Công tắc bot ticket"
                  style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}>
                  <span className={`switch${conn.enabled ? " on" : ""}`}><i /></span>
                </button>
              </form>
            </div>
          </div>
        </div>

        <form action={saveTicketBotConnectionAction} className={cardCls}>
          <h2 className="mb-3 text-sm font-extrabold text-slate-800">Kết nối bot <span className="font-semibold text-slate-400">(chỉ ghi — không hiện lại)</span></h2>
          <div className="space-y-3">
            <div><label className={labelCls}>Token bot ticket {s.ticket_bot_token ? "(đã có — để trống nếu giữ nguyên)" : "(CHƯA CÓ)"}</label>
              <input name="ticket_bot_token" type="password" autoComplete="off" placeholder={s.ticket_bot_token ? "••••••••" : "Dán token bot ticket"} className={inputCls} /></div>
            <div><label className={labelCls}>Application ID của app bot ticket</label>
              <input name="ticket_bot_app_id" defaultValue={appId} placeholder="Application ID ở Developer Portal" className={inputCls} /></div>
          </div>
          <button className={`${btnPrimary} mt-4`} type="submit">Lưu kết nối</button>
          {appId ? (
            <div className="mt-4 border-t border-[#edf1f7] pt-4">
              <div className={labelCls}>Link mời bot</div>
              <div className="flex flex-wrap gap-2">
                <a className={btnGhost} href={inviteUrl} target="_blank" rel="noreferrer">Mở link mời</a>
                <DashCopyBtn text={inviteUrl} label="Sao chép link" />
              </div>
              <div className="mt-3 rounded-[10px] bg-[#f7f9fc] p-3 text-xs leading-relaxed text-slate-500">
                <p className="mb-1 font-semibold text-slate-600">Khi cần thay token hoặc mời lại bot:</p>
                <ol className="list-decimal space-y-1 pl-4">
                  <li>Developer Portal → app bot ticket → mục Bot: Reset Token → dán token vào ô trên.</li>
                  <li>Mục Bot → Privileged Gateway Intents: bật <b>Server Members Intent</b> và <b>Message Content Intent</b>.</li>
                  <li>Mời bot bằng link mời ở trên (quyền tối thiểu: View Channel, Send Messages, Read Message History, Embed Links, Attach Files, Manage Channels, Manage Messages).</li>
                </ol>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-400">Điền Application ID để hiện link mời kèm đúng bộ quyền tối thiểu.</p>
          )}
        </form>
      </div>

      <div className={cardCls}>
        <h2 className="mb-1 text-sm font-extrabold text-slate-800">Panels trên Discord</h2>
        <ul>
          {panels.map((p) => (
            <li key={p.id} className="mini-row" style={{ flexWrap: "wrap" }}>
              <span className="font-bold text-slate-800">{p.name}</span>
              <span className={`badge ${p.status === "PUBLISHED" ? "green" : "gray"}`}><i />{p.status}</span>
              {p.channelId && (
                <span className="inline-flex items-center gap-0.5">
                  <span className="tag" title={p.channelId}>#{shortId(p.channelId)}</span>
                  <DashCopyBtn text={p.channelId} />
                </span>
              )}
              <span className="text-xs text-slate-400">
                {p.messageId ? <>message <span className="tabular-nums" title={p.messageId}>{shortId(p.messageId)}</span> · </> : "chưa đăng · "}
                cập nhật {fmtTime(p.updatedAt)}
              </span>
              <form action={publishTicketPanelAction} className="ml-auto">
                <input type="hidden" name="id" value={p.id} />
                <button className={btnGhost} type="submit">{p.messageId ? "Gửi lại" : "Đăng panel"}</button>
              </form>
            </li>
          ))}
          {panels.length === 0 && <li className="py-2 text-sm text-slate-400">Chưa có panel nào trong dữ liệu — panel do Bé nạp theo cấu hình Tín gửi.</li>}
        </ul>
      </div>

    </div>
  );
}
