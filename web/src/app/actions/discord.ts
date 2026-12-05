"use server";
import { requireAdmin, assertStepUp } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { setSetting, getSettings } from "@/lib/settings";
import { parseVnd } from "@/lib/format";
import { redirect } from "next/navigation";

const PAGE = "/admin/discord";
function back(key: "msg" | "err", text: string): never {
  redirect(`${PAGE}?${key}=${encodeURIComponent(text)}`);
}
const done = (text = "Đã lưu cấu hình bot Discord") => back("msg", text);
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/** Lưu cấu hình bot Discord (một nhà: trang /admin/discord). Token là
 *  bí mật: chỉ ghi khi admin nhập mới, và đổi token bắt xác thực lại
 *  (step-up) như các khoá nhạy cảm khác. Bật/tắt module nằm ở trang
 *  Mô-đun (khoá discord_bot_enabled) — không lặp công tắc tại đây. */
export async function saveDiscordConfigAction(formData: FormData) {
  const admin = await requireAdmin();
  const token = str(formData, "discord_bot_token");
  const paySecret = str(formData, "discord_pay_secret");
  const payApiToken = str(formData, "discord_pay_api_token");
  // Token bot + khoá của cổng thanh toán Discord đều là bí mật: chỉ
  // ghi khi nhập mới, và đổi khoá bắt xác thực lại (step-up).
  if (token || paySecret || payApiToken) await assertStepUp(admin.id, PAGE);
  // Rank chi tiêu Discord: tối đa 50 dòng rank_<field>_<i> từ form (trình
  // sửa rank thêm/xoá dòng tự do phía admin), kiểm
  // TRƯỚC khi lưu bất cứ thứ gì (dòng sai = không lưu gì cả). Dòng trống
  // hoàn toàn thì bỏ qua; dòng nhập dở thì báo lỗi rõ ràng. Chuẩn hoá
  // cuối cùng nằm ở parseDiscordRankTiers phía đọc (lib/discord-rank.ts)
  // — hai lớp kiểm chồng nhau.
  const rankTiers: { name: string; minSpendVnd: number; roleId: string }[] = [];
  for (let i = 0; i < 50; i++) {
    const name = str(formData, `rank_name_${i}`);
    const minRaw = str(formData, `rank_min_${i}`);
    const roleId = str(formData, `rank_role_${i}`);
    if (!name && !minRaw && !roleId) continue;
    const minSpendVnd = parseVnd(minRaw);
    // Mốc 0 hợp lệ khi admin gõ tường minh (bậc nền, vd Đồng 0đ);
    // parseVnd trả 0 cho cả ô rác/trống nên phải phân biệt "0 cố ý".
    const zeroTyped = /^0+(?:[.,]0+)?$/.test(minRaw.replace(/[đ₫\s]/gi, ""));
    if (!name || !(minSpendVnd > 0 || zeroTyped)) back("err", `Dòng rank thứ ${i + 1}: cần có tên rank và mức chi tiêu tối thiểu hợp lệ (từ 0 trở lên).`);
    if (roleId && !/^\d{5,25}$/.test(roleId)) back("err", `Dòng rank thứ ${i + 1}: ID role Discord chưa đúng định dạng số.`);
    rankTiers.push({ name: name.slice(0, 40), minSpendVnd, roleId });
  }
  const textKeys = [
    "discord_guild_id", "discord_ch_flash", "discord_ch_orders", "discord_ch_modlog",
    "discord_ch_vouch", "discord_ch_delivery", "discord_ch_rank", "discord_ch_ticket", "discord_pay_notify_channel",
    "discord_role_admin", "discord_role_mod",
  ] as const;
  for (const k of textKeys) {
    const v = str(formData, k);
    if (v && !/^\d{5,25}$/.test(v)) back("err", `Mã ID chưa đúng định dạng số Discord: ${k}`);
    await setSetting(k, v);
  }
  await setSetting("discord_rank_tiers", JSON.stringify(rankTiers));
  const raidLimit = Math.min(200, Math.max(1, parseInt(str(formData, "discord_raid_join_limit") || "10") || 10));
  const raidWindow = Math.min(3600, Math.max(5, parseInt(str(formData, "discord_raid_join_window_sec") || "60") || 60));
  await setSetting("discord_raid_join_limit", String(raidLimit));
  await setSetting("discord_raid_join_window_sec", String(raidWindow));
  if (token) await setSetting("discord_bot_token", token);
  // Cổng thanh toán RIÊNG của Discord (tách cổng 2026-11-20). Tỉ giá
  // KHÔNG còn thuộc cổng này — đã gom về Quản lý tiền tệ (2026-11-22).
  await setSetting("discord_pay_enabled", formData.get("discord_pay_enabled") ? "1" : "0");
  await setSetting("discord_pay_auth_type", str(formData, "discord_pay_auth_type") === "hmac" ? "hmac" : "apikey");
  await setSetting("discord_pay_bank_name", str(formData, "discord_pay_bank_name").slice(0, 80));
  await setSetting("discord_pay_bank_account", str(formData, "discord_pay_bank_account").replace(/\s/g, "").slice(0, 40));
  await setSetting("discord_pay_bank_holder", str(formData, "discord_pay_bank_holder").slice(0, 80));
  await setSetting("discord_pay_bank_qr", str(formData, "discord_pay_bank_qr").slice(0, 500));
  if (paySecret) await setSetting("discord_pay_secret", paySecret);
  if (payApiToken) await setSetting("discord_pay_api_token", payApiToken);
  await writeAudit({ actorId: admin.id, actorName: admin.username, role: (admin as any).role || "ADMIN", action: "discord.config", targetType: "settings", targetId: null, detail: (token || paySecret || payApiToken) ? "Cập nhật cấu hình + khoá bí mật Discord (token bot / cổng thanh toán)" : "Cập nhật cấu hình bot Discord", ip: "" }).catch(() => {});
  done();
}

/** Kiểm tra kết nối bot: gọi /users/@me của Discord bằng token
 *  đang nhập trong form (chưa lưu cũng test được), trống thì dùng
 *  token đã lưu. Có ID server thì kiểm thêm bot có ở trong server
 *  đó không. Chỉ đọc — không gửi tin nhắn nào. */
export async function testDiscordConnectionAction(formData: FormData) {
  await requireAdmin();
  const s = await getSettings();
  const token = str(formData, "discord_bot_token") || s.discord_bot_token || "";
  if (!token) back("err", "Chưa có token để kiểm tra — nhập token bot rồi bấm Kiểm tra kết nối.");
  const headers = { Authorization: `Bot ${token}` };
  let me: any = null;
  try {
    const res = await fetch("https://discord.com/api/v10/users/@me", { headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      if (res.status === 401) back("err", "Token bot Discord không đúng hoặc đã bị thu hồi — kiểm tra lại token ở Discord Developer Portal.");
      back("err", `Discord trả lỗi ${res.status} khi kiểm tra token.`);
    }
    me = await res.json().catch(() => null);
  } catch {
    back("err", "Không gọi được tới máy chủ Discord từ máy chủ web — thử lại sau ít phút.");
  }
  let guildNote = "";
  const guildId = str(formData, "discord_guild_id") || s.discord_guild_id || "";
  if (guildId) {
    try {
      const res = await fetch(`https://discord.com/api/v10/guilds/${guildId}`, { headers, signal: AbortSignal.timeout(8000) });
      const json = await res.json().catch(() => null);
      guildNote = res.ok && json?.name
        ? ` Server: bot đang ở trong "${json.name}".`
        : " Server: bot CHƯA ở trong server này — kiểm tra ID server và lời mời bot.";
    } catch { guildNote = " Server: chưa kiểm tra được (lỗi mạng)."; }
  }
  back("msg", `Kết nối OK: bot ${me?.username || ""}${me?.discriminator && me.discriminator !== "0" ? `#${me.discriminator}` : ""}.${guildNote}`);
}

/** Reset bot: tăng nonce — tiến trình bot đọc thấy đổi thì tự thoát,
 *  systemd khởi động lại ngay (Restart=always). Có ghi nhật ký. */
export async function resetDiscordBotAction() {
  const admin = await requireAdmin();
  const s = await getSettings();
  const next = String((parseInt(s.discord_bot_restart_nonce || "0") || 0) + 1);
  await setSetting("discord_bot_restart_nonce", next);
  await writeAudit({ actorId: admin.id, actorName: admin.username, role: (admin as any).role || "ADMIN", action: "discord.reset", targetType: "bot", targetId: null, detail: `Yêu cầu khởi động lại bot Discord (nonce ${next})`, ip: "" }).catch(() => {});
  done("Đã gửi lệnh khởi động lại bot — trạng thái sẽ cập nhật sau vài giây");
}

/** Gửi lại board cố định của bot (bảng xếp hạng): đóng dấu
 * thời gian vào setting — poller của bot thấy dấu mới thì sửa board
 * tại chỗ (vẫn đúng luật một board duy nhất). */
export async function resendDiscordBoardAction(formData: FormData) {
  const admin = await requireAdmin();
  const board = str(formData, "board");
  if (board !== "rank") back("err", "Board không hợp lệ.");
  const key = "discord_board_resend_rank";
  const label = "bảng xếp hạng";
  await setSetting(key, String(Date.now()));
  await writeAudit({ actorId: admin.id, actorName: admin.username, role: (admin as any).role || "ADMIN", action: "discord.board_resend", targetType: "bot", targetId: board, detail: `Yêu cầu bot gửi lại ${label}`, ip: "" }).catch(() => {});
  done(`Đã gửi lệnh đăng lại ${label} — bot sẽ xoá board cũ và đăng lại trong ít giây`);
}
/** Bootstrap Dashboard quản lý bot tại store.puni.bot (đặc tả
 *  docs/DAC-TA-DASHBOARD-PUNI-v1.md): đây là chỗ cấu hình DUY NHẤT còn
 *  lại ở Admin Shop sau khi hạ tầng chuyển sang dashboard — ô Client
 *  Secret OAuth (chỉ ghi, đổi phải step-up) + công tắc bật dashboard.
 *  Lần đầu phải cấu hình ở đây vì chưa đăng nhập dashboard được. */
export async function saveDiscordDashBootstrapAction(formData: FormData) {
  const admin = await requireAdmin();
  const secret = str(formData, "discord_dash_oauth_secret");
  if (secret) await assertStepUp(admin.id, PAGE);
  if (secret) await setSetting("discord_dash_oauth_secret", secret);
  await setSetting("discord_dash_enabled", formData.get("discord_dash_enabled") ? "1" : "0");
  await writeAudit({ actorId: admin.id, actorName: admin.username, role: (admin as any).role || "ADMIN", action: "discord.dash.bootstrap", targetType: "settings", targetId: null, detail: secret ? "Cập nhật Client Secret OAuth + công tắc Dashboard store.puni.bot" : "Cập nhật công tắc Dashboard store.puni.bot", ip: "" }).catch(() => {});
  done("Đã lưu cấu hình Dashboard store.puni.bot");
}

/** Lưu cấu hình KÊNH THỐNG KÊ shop (lệnh Tín 2026-11-21 — cấu hình ở
 *  admin): giờ mở/đóng cửa (giờ VN) + role nhân viên trực ca. Kiểm
 *  định dạng ở máy chủ (lớp 2 sau kiểm phía form): giờ phải HH:mm
 *  hợp lệ, role ID là số Discord hoặc để trống. Kênh do bot tạo bằng
 *  /statsetup trong Discord; ở đây chỉ sửa cấu hình. */
export async function saveStatConfigAction(formData: FormData) {
  const admin = await requireAdmin();
  const { parseHm } = await import("@/lib/discord-stats");
  const open = str(formData, "discord_stat_open");
  const close = str(formData, "discord_stat_close");
  const role = str(formData, "discord_stat_role");
  if (parseHm(open) === null || parseHm(close) === null) back("err", "Giờ mở/đóng cửa phải đúng định dạng HH:mm (vd 08:00 và 00:00).");
  if (role && !/^\d{5,25}$/.test(role)) back("err", "Role nhân viên phải là ID số của role Discord (hoặc để trống).");
  await setSetting("discord_stat_open", open);
  await setSetting("discord_stat_close", close);
  await setSetting("discord_stat_role", role);
  await writeAudit({ actorId: admin.id, actorName: admin.username, role: (admin as any).role || "ADMIN", action: "discord.stat_config.save", targetType: "setting", detail: `Kênh thống kê: giờ ${open}–${close} (giờ VN), role nhân viên ${role || "(trống)"}`, ip: "" }).catch(() => {});
  done("Đã lưu cấu hình kênh thống kê.");
}
