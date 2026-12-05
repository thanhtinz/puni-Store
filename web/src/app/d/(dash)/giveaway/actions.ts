"use server";
import { getSettings, setSetting } from "@/lib/settings";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { getGiveawayById, parseGiveawayDuration, updateGiveaway } from "@/lib/discord-giveaway";
import { dashBack, dashStr } from "../ui";

const PAGE = "/tinklh/giveaway";

/** Tạo giveaway từ dashboard: dashboard không có gateway Discord
 *  nên yêu cầu được xếp vào hàng đợi setting — bot lấy ra đăng tin +
 *  tạo record bằng ĐÚNG luồng của lệnh /giveaway (cùng lib). */
export async function createGiveawayAction(formData: FormData) {
  const session = await requireDashSession();
  const prize = dashStr(formData, "prize").slice(0, 300);
  const durationRaw = dashStr(formData, "duration");
  const ms = parseGiveawayDuration(durationRaw);
  const winnerCount = Math.max(1, Math.min(20, parseInt(dashStr(formData, "winners") || "1") || 1));
  const channelId = dashStr(formData, "channel_id").replace(/\D/g, "");
  const roleId = dashStr(formData, "role_id").replace(/\D/g, "");
  const requirement = dashStr(formData, "requirement").slice(0, 300) || null;
  const sponsor = dashStr(formData, "sponsor").slice(0, 200) || null;
  if (!prize) dashBack(PAGE, "err", "Giải thưởng không được để trống.");
  if (!ms) dashBack(PAGE, "err", "Thời lượng không hợp lệ. Dùng dạng 30m, 2h, 1d, 1d12h… (tối đa 30 ngày).");
  if (!/^\d{5,25}$/.test(channelId)) dashBack(PAGE, "err", "ID kênh đăng giveaway chưa đúng định dạng số.");
  if (roleId && !/^\d{5,25}$/.test(roleId)) dashBack(PAGE, "err", "ID role yêu cầu chưa đúng định dạng số.");

  const s = await getSettings();
  let queue: any[] = [];
  try { queue = JSON.parse(s.discord_giveaway_requests || "[]"); } catch { queue = []; }
  if (!Array.isArray(queue)) queue = [];
  queue.push({
    prize,
    winnerCount,
    requiredRoleId: roleId || null,
    requirement,
    sponsor,
    channelId,
    durationMs: ms,
    hostId: session.discordId,
    hostName: session.username,
    at: new Date().toISOString(),
  });
  await setSetting("discord_giveaway_requests", JSON.stringify(queue));
  await dashAudit(session, "dash.giveaway.create_request", "giveaway", null, `Yêu cầu tạo giveaway "${prize}" (${winnerCount} người trúng, ${durationRaw}) tại kênh ${channelId} — chờ bot đăng`);
  dashBack(PAGE, "msg", "Đã xếp yêu cầu tạo giveaway — bot sẽ đăng tin trong ít giây.");
}

/** Kết thúc sớm: dời endsAt về hiện tại; poller của bot chốt +
 *  công bố người trúng như kết thúc đúng hạn. */
export async function endGiveawayAction(formData: FormData) {
  const session = await requireDashSession();
  const id = parseInt(dashStr(formData, "id") || "0");
  const g = id ? await getGiveawayById(id) : null;
  if (!g) dashBack(PAGE, "err", "Không tìm thấy giveaway.");
  if (g!.status !== "RUNNING") dashBack(PAGE, "err", "Giveaway này đã kết thúc rồi.");
  await updateGiveaway(g!.id, { endsAt: new Date() });
  await dashAudit(session, "dash.giveaway.end", "giveaway", g!.id, `Kết thúc sớm giveaway #${g!.id} "${g!.prize}"`);
  dashBack(PAGE, "msg", `Đã ra lệnh kết thúc giveaway #${g!.id} — bot sẽ quay và công bố người trúng trong ít giây.`);
}

/** Reroll: xếp yêu cầu vào hàng đợi — bot quay thêm bằng đúng hàm
 *  concludeGiveaway("reroll") của nó (loại người đã trúng + bị cấm). */
export async function rerollGiveawayAction(formData: FormData) {
  const session = await requireDashSession();
  const id = parseInt(dashStr(formData, "id") || "0");
  const count = Math.max(1, Math.min(20, parseInt(dashStr(formData, "count") || "1") || 1));
  const g = id ? await getGiveawayById(id) : null;
  if (!g) dashBack(PAGE, "err", "Không tìm thấy giveaway.");
  if (g!.status !== "ENDED") dashBack(PAGE, "err", "Giveaway còn đang chạy — hãy kết thúc trước khi quay lại.");
  const s = await getSettings();
  let queue: any[] = [];
  try { queue = JSON.parse(s.discord_giveaway_rerolls || "[]"); } catch { queue = []; }
  if (!Array.isArray(queue)) queue = [];
  queue.push({ id: g!.id, count, by: session.discordId, at: new Date().toISOString() });
  await setSetting("discord_giveaway_rerolls", JSON.stringify(queue));
  await dashAudit(session, "dash.giveaway.reroll", "giveaway", g!.id, `Yêu cầu quay lại ${count} người trúng cho giveaway #${g!.id} "${g!.prize}"`);
  dashBack(PAGE, "msg", `Đã xếp yêu cầu quay lại ${count} người cho giveaway #${g!.id} — bot xử lý trong ít giây.`);
}
