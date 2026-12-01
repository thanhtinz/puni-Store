// Cầu nối bot -> web quản lý (POST /api/bot/bridge trên store.puni.bot).
// Sau đợt tách repo/DB, bot không ghi thẳng DB web được nữa; hai tín hiệu
// xưa phải đi qua cầu nối có khoá bí mật dùng chung (BOT_BRIDGE_SECRET):
//  1) Nhịp tim trạng thái để dashboard Vận hành bot báo online đúng.
//  2) Chuẩn bị mở Mini App cho lệnh /admin (web kiểm allowlist + công
//     tắc + ghi launch intent bằng đúng logic cũ; bot chỉ launchActivity).
//  3) Chuẩn bị mở Mini App NGƯỜI DÙNG cho lệnh /user (web chỉ giữ công
//     tắc + ghi intent đích "user", KHÔNG allowlist — xem requestUserLaunch).
// Mọi lỗi cầu nối đều fail-soft: log cảnh báo, KHÔNG làm sập bot.
import type { Client } from "discord.js";
import { getConfig } from "./env";
import { warn } from "./logger";

const PROCESS_STARTED_AT = new Date().toISOString();
const HEARTBEAT_INTERVAL_MS = 30_000;

interface BridgeResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

async function bridgePost(scope: string, payload: Record<string, unknown>): Promise<BridgeResponse | null> {
  const cfg = getConfig();
  if (!cfg.botBridgeSecret) {
    warn(scope, "BOT_BRIDGE_SECRET chưa cấu hình trong .env — bỏ qua cầu nối web (nhịp tim + lệnh /admin chưa hoạt động).");
    return null;
  }
  try {
    const res = await fetch(`${cfg.webBridgeUrl}/api/bot/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-bot-bridge-secret": cfg.botBridgeSecret },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json().catch(() => null)) as BridgeResponse | null;
    if (!res.ok && res.status !== 403) {
      warn(scope, `Cầu nối web trả HTTP ${res.status}: ${data?.error ?? data?.reason ?? "không rõ"}`);
    }
    return data;
  } catch (err) {
    warn(scope, `Gọi cầu nối web thất bại: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/** Bắt đầu gửi nhịp tim định kỳ cho 1 bot. Gửi ngay 1 nhịp khi ready rồi
 *  lặp mỗi 30 giây (dashboard coi là mất kết nối sau 90 giây với bot bán
 *  hàng / 3 phút với bot ticket). Trả hàm dừng. */
export function startWebHeartbeat(client: Client, bot: "shop" | "ticket", scope: string): () => void {
  let stopped = false;
  const tick = async (): Promise<void> => {
    if (stopped || !client.user) return;
    const guilds = [...client.guilds.cache.values()];
    const mainGuild = guilds.sort((a, b) => b.memberCount - a.memberCount)[0];
    await bridgePost(scope, {
      action: "heartbeat",
      bot,
      since: PROCESS_STARTED_AT,
      username: client.user.username,
      botTag: client.user.tag,
      guildName: mainGuild?.name ?? "",
      memberCount: mainGuild?.memberCount ?? null,
    });
  };
  void tick();
  const timer = setInterval(() => void tick(), HEARTBEAT_INTERVAL_MS);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

export type AdminLaunchVerdict = "ok" | "not_admin" | "disabled" | "unavailable";

/** Nhờ web kiểm quyền mở Mini App cho lệnh /admin (allowlist dùng chung
 *  dashboard + công tắc Mini App + ghi launch intent). Cầu nối chết /
 *  chưa cấu hình -> "unavailable" để handler báo lỗi mềm, không mở bừa. */
export async function requestAdminLaunch(discordId: string): Promise<AdminLaunchVerdict> {
  const r = await bridgePost("bot", { action: "adminLaunch", discordId });
  if (!r) return "unavailable";
  if (r.ok) return "ok";
  if (r.reason === "not_admin") return "not_admin";
  if (r.reason === "disabled") return "disabled";
  return "unavailable";
}

export type StaffLaunchVerdict = "ok" | "not_staff" | "disabled" | "unavailable";

/** Nhờ web kiểm quyền mở APP NHÂN VIÊN cho lệnh /staff (web kiểm
 *  role staff thật trong guild chính + công tắc + ghi launch intent
 *  đích "staff"). Khác /user: KHÔNG phải ai cũng mở được — người
 *  không mang role Nhân viên/Quản lý nhận "not_staff". Cầu nối chết
 *  / chưa cấu hình -> "unavailable" để handler báo lỗi mềm, không
 *  mở bừa (fail-closed như /admin). */
export async function requestStaffLaunch(discordId: string): Promise<StaffLaunchVerdict> {
  const r = await bridgePost("bot", { action: "staffLaunch", discordId });
  if (!r) return "unavailable";
  if (r.ok) return "ok";
  if (r.reason === "not_staff") return "not_staff";
  if (r.reason === "disabled") return "disabled";
  return "unavailable";
}

export type UserLaunchVerdict = "ok" | "disabled" | "unavailable";

/** Nhờ web ghi launch intent cho lệnh /user (Mini App NGƯỜI DÙNG).
 *  Khác /admin: MỌI user đều mở được — web KHÔNG kiểm allowlist, chỉ
 *  giữ công tắc Mini App + ghi intent đích "user" (hạn 10 phút).
 *  Cầu nối chết / chưa cấu hình -> "unavailable" để handler báo lỗi
 *  mềm, không mở bừa. */
export async function requestUserLaunch(discordId: string): Promise<UserLaunchVerdict> {
  const r = await bridgePost("bot", { action: "userLaunch", discordId });
  if (!r) return "unavailable";
  if (r.ok) return "ok";
  if (r.reason === "disabled") return "disabled";
  return "unavailable";
}
