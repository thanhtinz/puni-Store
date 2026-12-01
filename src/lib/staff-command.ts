// Lệnh /staff — mở APP NHÂN VIÊN (Discord Activity, đích "staff")
// trên app bot bán hàng (Tín lệnh 2026-11-30 18:52 EST).
//  - Đăng ký ẩn bằng default_member_permissions "0" như /admin và
//    /taodon (tầng 1); lúc bot ready còn 1 bước BEST-EFFORT cấp
//    quyền guild cho 2 role staff dùng /staff + /taodon (xem
//    applyStaffCommandPermissions — Discord có thể từ chối nếu app
//    thiếu scope applications.commands.permissions.update, khi đó
//    Tín cấp tay trong Cài đặt server → Tích hợp).
//  - Handler kiểm lại qua cầu nối web (tầng 2): web kiểm role staff
//    thật (Nhân viên/Quản lý) + công tắc + ghi launch intent đích
//    "staff" (hạn 10 phút). not_staff -> báo rõ chỉ dành cho nhân
//    viên; disabled/unavailable -> báo mềm như /user.
// Mọi lỗi đều trả lời ẩn thân thiện, không làm sập handler của bot.
import { ChatInputCommandInteraction, SlashCommandBuilder, type Client } from "discord.js";
import { getConfig } from "./env";
import { error, log, warn } from "./logger";
import { requestStaffLaunch } from "./web-bridge";

/** Guild chính của Puni Store + 2 role staff (hợp đồng chung với
 *  phía web — KHÔNG đổi ở đây mà không sửa cả web). */
export const MAIN_GUILD_ID = "1505404647924564091";
export const STAFF_ROLE_IDS: readonly string[] = [
  "1505406310311657624", // Nhân viên
  "1505406211636592780", // Quản lý
];

/** Các lệnh được cấp quyền cho role staff ở tầng guild. */
export const STAFF_GUILD_COMMAND_NAMES: readonly string[] = ["taodon", "staff"];

export function buildStaffCommand(): SlashCommandBuilder {
  return new SlashCommandBuilder()
    .setName("staff")
    .setDescription("Mở App Nhân viên Puni Store (chỉ nhân viên shop)")
    .setDefaultMemberPermissions(0);
}

export async function handleStaffCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const verdict = await requestStaffLaunch(interaction.user.id);
  if (verdict === "not_staff") {
    await interaction
      .reply({ content: "Lệnh này chỉ dành cho nhân viên shop.", ephemeral: true })
      .catch(() => {});
    return;
  }
  if (verdict === "disabled") {
    await interaction
      .reply({ content: "App Nhân viên đang tắt — quay lại sau nhé.", ephemeral: true })
      .catch(() => {});
    return;
  }
  if (verdict === "unavailable") {
    await interaction
      .reply({ content: "Chưa kết nối được máy chủ lúc này — thử lại sau ít phút nhé.", ephemeral: true })
      .catch(() => {});
    return;
  }
  try {
    await interaction.launchActivity();
  } catch (e) {
    error("bot", "launchActivity (/staff) thất bại", e);
    await interaction
      .reply({ content: "Chưa mở được App Nhân viên lúc này — thử lại sau ít phút nhé.", ephemeral: true })
      .catch(() => {});
  }
}

// ---------- Cấp quyền lệnh theo guild cho role staff (BEST-EFFORT) ----------

/** 1 mục quyền của discord.js ApplicationCommandPermissionsManager:
 *  type 1 = ROLE (ApplicationCommandPermissionType.Role). */
export interface GuildCommandPermissionEntry {
  id: string; // command id
  permissions: { id: string; type: 1; permission: true }[];
}

/** Dựng payload quyền guild — THUẦN để test không cần Discord:
 *  từ danh sách lệnh thật của guild (id + name), chỉ giữ các lệnh
 *  trong STAFF_GUILD_COMMAND_NAMES và cấp cho ĐÚNG 2 role staff. */
export function buildStaffGuildCommandPermissions(
  commands: readonly { id: string; name: string }[],
  roleIds: readonly string[] = STAFF_ROLE_IDS,
  commandNames: readonly string[] = STAFF_GUILD_COMMAND_NAMES,
): GuildCommandPermissionEntry[] {
  const out: GuildCommandPermissionEntry[] = [];
  for (const cmd of commands) {
    if (!commandNames.includes(cmd.name)) continue;
    out.push({
      id: cmd.id,
      permissions: roleIds.map((id) => ({ id, type: 1 as const, permission: true as const })),
    });
  }
  return out;
}

/** Lấy Bearer token OAuth (client_credentials) với scope
 *  applications.commands.permissions.update — endpoint sửa quyền
 *  lệnh của Discord KHÔNG nhận bot token, discord.js cũng bắt
 *  buộc truyền token này vào permissions.set. Token chỉ sống
 *  trong bộ nhớ của lần gọi này, TUYỆT ĐỐI không log/lưu.
 *  Thiếu client id/secret trong .env -> null (bỏ qua êm). */
async function fetchCommandPermissionsToken(): Promise<string | null> {
  const cfg = getConfig();
  if (!cfg.shopClientId || !cfg.shopClientSecret) return null;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope: "applications.commands.permissions.update",
  });
  const res = await fetch("https://discord.com/api/v10/oauth2/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${Buffer.from(`${cfg.shopClientId}:${cfg.shopClientSecret}`).toString("base64")}`,
    },
    body,
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) {
    throw new Error(`Discord từ chối cấp token quyền lệnh (HTTP ${res.status})`);
  }
  const data = (await res.json().catch(() => null)) as { access_token?: string } | null;
  return data?.access_token ?? null;
}

let staffPermsAttempted = false;

/** BEST-EFFORT lúc bot ready: đặt guild command permissions cho
 *  guild chính để 2 role staff THẤY và DÙNG ĐƯỢC /taodon + /staff
 *  (hai lệnh này đăng ký default_member_permissions "0" nên mặc
 *  định chỉ Administrator thấy). Fail-soft tuyệt đối: Discord từ
 *  chối (thiếu scope applications.commands.permissions.update)
 *  hay bất kỳ lỗi nào cũng chỉ log rõ — KHÔNG làm sập bot.
 *  Trả "ok" | "partial" | "failed" | "skipped" để log/test đọc. */
export async function applyStaffCommandPermissions(
  client: Client,
): Promise<"ok" | "partial" | "failed" | "skipped"> {
  if (staffPermsAttempted) return "skipped";
  staffPermsAttempted = true;
  try {
    if (!client.application) {
      warn("bot", "Cấp quyền lệnh staff: client.application chưa sẵn sàng — bỏ qua (cấp tay trong Cài đặt server → Tích hợp nếu cần).");
      return "skipped";
    }
    const guild = await client.guilds.fetch(MAIN_GUILD_ID).catch(() => null);
    if (!guild) {
      warn("bot", `Cấp quyền lệnh staff: bot không ở guild chính ${MAIN_GUILD_ID} — bỏ qua.`);
      return "skipped";
    }
    // Lệnh của bot đăng ký GLOBAL (không phải guild) nên phải tra
    // ở application.commands; guild.commands chỉ chứa lệnh guild.
    // Quyền theo guild vẫn đặt qua guild.commands.permissions với
    // id của lệnh global (đúng endpoint Discord cho phép).
    const guildCommands = await guild.commands.fetch().catch(() => null);
    let simple = guildCommands ? [...guildCommands.values()].map((c) => ({ id: c.id, name: c.name })) : [];
    if (!STAFF_GUILD_COMMAND_NAMES.every((n) => simple.some((c) => c.name === n))) {
      const appCommands = await client.application.commands.fetch().catch(() => null);
      if (appCommands) {
        simple = [...appCommands.values()].map((c) => ({ id: c.id, name: c.name }));
      }
    }
    const fullPermissions = buildStaffGuildCommandPermissions(simple);
    if (fullPermissions.length === 0) {
      warn("bot", "Cấp quyền lệnh staff: không thấy lệnh taodon/staff ở cả guild lẫn application — bỏ qua.");
      return "skipped";
    }
    // discord.js 14.28: permissions.set chỉ còn dạng TỪNG lệnh
    // (không còn bulk fullPermissions) và BẮT BUỘC kèm Bearer
    // token OAuth scope applications.commands.permissions.update
    // (bot token bị Discord từ chối ở endpoint này).
    const token = await fetchCommandPermissionsToken();
    if (!token) {
      warn("bot", "Cấp quyền lệnh staff: thiếu DISCORD_CLIENT_ID/DISCORD_CLIENT_SECRET trong .env nên không lấy được token quyền lệnh — bỏ qua (cấp tay trong Cài đặt server → Tích hợp nếu cần).");
      return "skipped";
    }
    const covered: string[] = [];
    let lastErr: unknown = null;
    for (const entry of fullPermissions) {
      try {
        await guild.commands.permissions.set({ command: entry.id, permissions: entry.permissions, token });
        const cmd = simple.find((c) => c.id === entry.id);
        covered.push(cmd ? `/${cmd.name}` : entry.id);
      } catch (e) {
        lastErr = e;
      }
    }
    if (covered.length === 0 && lastErr) throw lastErr;
    if (lastErr) {
      warn(
        "bot",
        `Cấp quyền lệnh staff: 1 phần thất bại (${lastErr instanceof Error ? lastErr.message : String(lastErr)}) — đã cấp được: ${covered.join(", ") || "không lệnh nào"}`,
      );
    }
    log(
      "bot",
      `Đã cấp quyền guild cho role Nhân viên + Quản lý dùng lệnh: ${covered.join(", ")} (guild ${MAIN_GUILD_ID})`,
    );
    return covered.length >= STAFF_GUILD_COMMAND_NAMES.length ? "ok" : "partial";
  } catch (e) {
    warn(
      "bot",
      "Cấp quyền lệnh staff TỰ ĐỘNG thất bại (bot vẫn chạy bình thường) — Discord thường từ chối vì app thiếu scope " +
        "applications.commands.permissions.update. Tín cấp tay: Cài đặt server → Tích hợp → Puni bán hàng → " +
        `/taodon và /staff → thêm role Nhân viên + Quản lý. Chi tiết lỗi: ${e instanceof Error ? e.message : String(e)}`,
    );
    return "failed";
  }
}
