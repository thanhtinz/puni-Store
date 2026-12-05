"use server";

import { requireDashSession } from "@/lib/discord-dash";
import { getSettings } from "@/lib/settings";
import { ticketGuildId } from "@/lib/tickets";
import {
  setTicketBotEnabled, saveTicketBotConnection, publishTicketPanel,
} from "@/lib/ticket-ops-admin";
import { dashBack, dashStr, rethrowNextSignal } from "../ui";

/** Action của tab "Bot ticket" trong trang Vận hành bot — nhà MỚI
 *  của các thao tác vận hành bot ticket (trước ở dashboard ticket
 *  riêng, đã gỡ theo lệnh Tín 2026-11-29). Trang này qua cổng chủ shop
 *  (requireDashSession = chỉ super-admin) nên không còn tầng quyền
 *  MANAGER+ như dashboard cũ. Lõi nghiệp vụ + audit nằm ở
 *  lib/ticket-ops-admin; ở đây chỉ: phiên → guild → gọi lõi → quay về
 *  /bot?tab=ticket kèm thông báo. */

const BACK = "/bot?tab=ticket";

async function ctx() {
  const session = await requireDashSession();
  const s = await getSettings();
  return { session, guildId: ticketGuildId(s), actor: { discordId: session.discordId, username: session.username } };
}

export async function toggleTicketBotAction(fd: FormData) {
  const { guildId, actor } = await ctx();
  const on = dashStr(fd, "enabled") === "1";
  await setTicketBotEnabled(guildId, actor, on);
  dashBack(BACK, "msg", on
    ? "Đã BẬT bot ticket — bot tự đăng nhập trong tối đa 60 giây."
    : "Đã TẮT bot ticket — bot sẽ đăng xuất êm trong tối đa 60 giây.");
}

export async function saveTicketBotConnectionAction(fd: FormData) {
  const { guildId, actor } = await ctx();
  await saveTicketBotConnection(guildId, actor, {
    token: dashStr(fd, "ticket_bot_token"),
    appId: dashStr(fd, "ticket_bot_app_id"),
  });
  dashBack(BACK, "msg", "Đã lưu kết nối bot ticket.");
}

export async function publishTicketPanelAction(fd: FormData) {
  const { guildId, actor } = await ctx();
  const id = parseInt(dashStr(fd, "id") || "0", 10);
  try {
    await publishTicketPanel(guildId, actor, id);
    dashBack(BACK, "msg", "Đã đăng/cập nhật panel lên Discord.");
  } catch (e: any) {
    rethrowNextSignal(e);
    dashBack(BACK, "err", `Đăng panel thất bại: ${String(e?.message || e).slice(0, 200)}`);
  }
}

