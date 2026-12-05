import { prisma } from "./db";
import { getSettings, setSetting } from "./settings";
import { logTicketEvent } from "./tickets";
import { publishPanel } from "./ticket-discord";

/**
 * Lõi THAO TÁC VẬN HÀNH bot ticket — nhà hiện tại là tab "Bot ticket"
 * trong trang Vận hành bot của dashboard shop (trước đây là trang
 * /operations của dashboard ticket riêng; Tín lệnh 2026-11-29 chuyển
 * về dashboard shop + gỡ dashboard ticket). Action ở tầng web chỉ làm
 * nhiệm vụ: lấy phiên → gọi lõi này → quay về kèm thông báo. Audit giữ
 * nguyên chuẩn cũ: mọi thao tác ghi một dòng DiscordTicketEvent
 * (CONFIG_CHANGED / STOCK_JOB_RETRIED) với actor là người thao tác.
 */

export interface TicketOpsActor { discordId: string; username: string }

async function audit(guildId: string, actor: TicketOpsActor, eventType: string, metadata: Record<string, any>) {
  await logTicketEvent({
    guildId, ticketId: null, actorId: actor.discordId, actorName: actor.username,
    eventType, metadata,
  }).catch(() => {});
}

/** Công tắc bật/tắt bot ticket: bot đọc setting này mỗi chu kỳ
 *  (tối đa 60 giây) và tự đăng nhập/đăng xuất êm. */
export async function setTicketBotEnabled(guildId: string, actor: TicketOpsActor, enabled: boolean): Promise<void> {
  await setSetting("ticket_bot_enabled", enabled ? "1" : "0");
  await audit(guildId, actor, "CONFIG_CHANGED", { resource: "bot_toggle", enabled });
}

/** Kết nối bot: token CHỈ ghi khi có giá trị mới (mã hoá lúc lưu,
 *  không bao giờ hiện lại); App ID chỉ nhận ký tự số, rỗng = giữ
 *  nguyên. Trả về cờ đã cập nhật để tầng web báo đúng. */
export async function saveTicketBotConnection(
  guildId: string, actor: TicketOpsActor, input: { token?: string | null; appId?: string | null },
): Promise<{ tokenUpdated: boolean; appIdUpdated: boolean }> {
  const token = (input.token || "").trim();
  const tokenUpdated = !!token;
  if (tokenUpdated) await setSetting("ticket_bot_token", token);
  const appId = (input.appId || "").replace(/\D/g, "");
  const appIdUpdated = !!appId;
  if (appIdUpdated) await setSetting("ticket_bot_app_id", appId);
  await audit(guildId, actor, "CONFIG_CHANGED", { resource: "bot_connection", tokenUpdated, appIdUpdated });
  return { tokenUpdated, appIdUpdated };
}

/** Đăng/Gửi lại panel: đăng mới hoặc PATCH message tại chỗ qua
 *  service publishPanel (không bao giờ đăng trùng). Ném Error kèm lý
 *  do thân thiện khi hỏng để tầng web hiện ?err=. */
export async function publishTicketPanel(guildId: string, actor: TicketOpsActor, panelId: number): Promise<void> {
  const s = await getSettings();
  const token = s.ticket_bot_token || "";
  if (!token) throw new Error("Chưa có token bot ticket — dán token ở tab Bot ticket trước.");
  const panel = await prisma.discordTicketPanel.findFirst({ where: { id: panelId, guildId } });
  if (!panel) throw new Error("Không tìm thấy panel.");
  const catIds = JSON.parse(panel.categoryIds || "[]") as number[];
  const cats = await prisma.discordTicketCategory.findMany({ where: { guildId, enabled: true, id: { in: catIds } } });
  const ordered = catIds.map((cid) => cats.find((c) => c.id === cid)).filter(Boolean) as typeof cats;
  if (!ordered.length) throw new Error("Panel chưa có category nào đang bật.");
  const res = await publishPanel(token, panel, ordered.map((c) => ({ id: c.id, name: c.name, buttonLabel: c.buttonLabel, emoji: c.emoji, description: c.description })));
  await prisma.discordTicketPanel.update({ where: { id: panelId }, data: { messageId: res.messageId, channelId: res.channelId, status: "PUBLISHED" } });
  await audit(guildId, actor, "CONFIG_CHANGED", { resource: "panel", id: panelId, published: true });
}

