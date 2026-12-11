"use server";
import { getSettings, setSetting } from "@/lib/settings";
import { beginDashJob, type JobStartResult } from "@/lib/dash-jobs";
import { runBotConnectionTestJob, runChatAiTestJob } from "@/lib/dash-job-tasks";
import { requireDashSession, dashAudit, type DashSession } from "@/lib/discord-dash";
import { parseVnd } from "@/lib/format";
import { dashBack, dashStr } from "../ui";

/** Các action cấu hình của dashboard (bot, cổng, kênh, rank,
 *  raid, kênh thống kê). Cùng kho setting + cùng
 *  luật kiểm như Admin Shop trước đây (ID phải là số Discord, tỉ giá
 *  > 0, khoá bí mật chỉ ghi khi nhập mới) — khác ở chỗ: quyền kiểm
 *  bằng session dashboard và mọi thao tác ghi AuditLog actor Discord.
 *  Đường redirect là path công khai của dashboard. */

async function audit(session: DashSession, action: string, detail: string, targetId?: string | number | null) {
  await dashAudit(session, action, "settings", targetId ?? null, detail);
}

/** ── Bot & Token ─────────────────────────────────────────────── */

export async function saveBotTokenAction(formData: FormData) {
  const session = await requireDashSession();
  const token = dashStr(formData, "discord_bot_token");
  if (!token) dashBack("/bot", "err", "Chưa nhập token mới — ô trống thì token cũ giữ nguyên, không cần lưu.");
  await setSetting("discord_bot_token", token);
  await audit(session, "dash.infra.bot_token", "Đã thay token bot Discord từ dashboard (giá trị không hiển thị lại)");
  dashBack("/bot", "msg", "Đã lưu token bot mới. Bot sẽ dùng token mới ở lần khởi động lại gần nhất.");
}

/** Bật/tắt bot THẬT: ghi cờ discord_bot_enabled — vòng lặp của bot
 *  đọc cờ này mỗi chu kỳ (~20 giây): tắt = destroy gateway nhưng
 *  tiến trình sống, bật = login lại. */
export async function setBotPowerAction(formData: FormData) {
  const session = await requireDashSession();
  const on = dashStr(formData, "on") === "1";
  await setSetting("discord_bot_enabled", on ? "1" : "0");
  await audit(session, "dash.infra.bot_power", on ? "BẬT bot Discord từ dashboard" : "TẮT bot Discord từ dashboard (destroy gateway, tiến trình vẫn sống)");
  dashBack("/bot", "msg", on ? "Đã bật bot — bot sẽ đăng nhập lại trong ít giây." : "Đã tắt bot — bot ngắt kết nối Discord trong ít giây, tiến trình vẫn chạy.");
}

export async function restartBotAction() {
  const session = await requireDashSession();
  const s = await getSettings();
  const next = String((parseInt(s.discord_bot_restart_nonce || "0") || 0) + 1);
  await setSetting("discord_bot_restart_nonce", next);
  await audit(session, "dash.infra.bot_restart", `Yêu cầu khởi động lại tiến trình bot (nonce ${next})`);
  dashBack("/bot", "msg", "Đã gửi lệnh khởi động lại bot — trạng thái cập nhật sau vài giây.");
}

/** Kiểm tra kết nối bot bằng token ĐÃ LƯU — nay chạy qua JOB
 *  NỀN có tiến trình + kết quả tại chỗ (Tín lệnh 2026-12-02
 *  20:41; thay bản flash cũ). Thân phép kiểm tra ở
 *  lib/dash-job-tasks (runBotConnectionTestJob) — cùng luật kiểm
 *  như trước: 401 = token sai/thu hồi, lỗi mạng nói rõ, kèm ghi
 *  chú bot có ở trong server đã cấu hình hay chưa. */
export async function startBotTestJobAction(): Promise<JobStartResult> {
  const session = await requireDashSession();
  const { job, attached } = await beginDashJob("bot_test", session.discordId);
  await audit(session, attached ? "dash.job.attach" : "dash.job.start", `Kiểm tra kết nối bot Discord qua job nền${attached ? " — bám vào phiên đang chạy" : ""} (job #${job.id})`);
  if (!attached) void runBotConnectionTestJob(job.id);
  return { ok: true, jobId: job.id, attached };
}

/** Cấu hình dashboard ngay trong dashboard (cùng setting với ô
 *  bootstrap ở Admin Shop — một kho dữ liệu, hai cửa vào theo đúng
 *  thiết kế bootstrap). */
export async function saveDashConfigAction(formData: FormData) {
  const session = await requireDashSession();
  const secret = dashStr(formData, "discord_dash_oauth_secret");
  if (secret) await setSetting("discord_dash_oauth_secret", secret);
  await setSetting("discord_dash_enabled", formData.get("discord_dash_enabled") ? "1" : "0");
  await audit(session, "dash.infra.dash_config", secret ? "Cập nhật Client Secret OAuth + công tắc dashboard từ trong dashboard" : "Cập nhật công tắc dashboard từ trong dashboard");
  dashBack("/bot", "msg", "Đã lưu cấu hình dashboard.");
}

/** Công tắc Mini App Discord (Activities) — ghi cờ
 *  discord_activity_enabled. Từ 2026-11-28 Mini App CHỈ dành cho
 *  admin: bật = lệnh /admin trên bot mở được Activity quản trị;
 *  tắt = handler /admin từ chối mở. Trang vỏ + API admin chạy
 *  thường trực nhưng phiên chỉ cấp qua OAuth của app. */
export async function saveActivityConfigAction(formData: FormData) {
  const session = await requireDashSession();
  const on = formData.get("discord_activity_enabled") ? "1" : "0";
  await setSetting("discord_activity_enabled", on);
  await audit(session, "dash.infra.activity_toggle", on === "1" ? "BẬT Mini App Discord (Activities) từ dashboard" : "TẮT Mini App Discord (Activities) từ dashboard");
  dashBack("/bot", "msg", on === "1" ? "Đã bật Mini App — admin dùng lệnh /admin trên bot để mở Mini App quản trị." : "Đã tắt Mini App — lệnh /admin trên bot sẽ không mở được Mini App quản trị.");
}

/** Cấu hình CHAT AI khi @Puni (lib/discord-chat; lệnh Tín
 *  2026-11-28): khách mention bot kèm câu hỏi -> AI trả lời theo
 *  persona Puni + ngữ cảnh shop thật. Bộ khoá discord_chat_ai_*
 *  RIÊNG của tính năng này (không dùng chung ai_* của web); key
 *  chứa "api_key" nên setSetting tự mã hoá secret-box, ở đây chỉ
 *  ghi khi nhập mới (trống = giữ nguyên). Mặc định TẮT — tắt/chưa
 *  có key thì mention kèm câu hỏi = bot im lặng, mention trống
 *  vẫn chào bằng câu dựng sẵn. */
export async function saveChatAiConfigAction(formData: FormData) {
  const session = await requireDashSession();
  const enabled = formData.get("discord_chat_ai_enabled") ? "1" : "0";
  const baseUrl = dashStr(formData, "discord_chat_ai_base_url").replace(/\/+$/, "");
  const model = dashStr(formData, "discord_chat_ai_model");
  const key = dashStr(formData, "discord_chat_ai_api_key");
  if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
    dashBack("/bot", "err", "Base URL của Chat AI phải bắt đầu bằng http:// hoặc https:// (để trống = mặc định OpenAI).");
  }
  await setSetting("discord_chat_ai_enabled", enabled);
  await setSetting("discord_chat_ai_base_url", baseUrl);
  await setSetting("discord_chat_ai_model", model);
  if (key) await setSetting("discord_chat_ai_api_key", key);
  await audit(session, "dash.infra.chat_ai", `Lưu cấu hình Chat AI khi @Puni: bật=${enabled}, baseUrl=${baseUrl || "(mặc định)"}, model=${model || "(mặc định)"}${key ? ", đã thay API key (giá trị không hiển thị lại)" : ""}`);
  dashBack("/bot", "msg", enabled === "1"
    ? "Đã lưu cấu hình Chat AI — khách @Puni kèm câu hỏi là bot trả lời bằng AI (cần có API key)."
    : "Đã lưu cấu hình Chat AI (đang TẮT — @Puni kèm câu hỏi bot sẽ im lặng, @Puni trống vẫn chào).");
}

/** Kiểm tra kết nối Chat AI bằng cấu hình ĐÃ LƯU — nay chạy
 *  qua JOB NỀN có tiến trình + kết quả tại chỗ (thay bản flash
 *  cũ). Thân phép kiểm tra vẫn là testChatAiConnection ở
 *  lib/discord-chat (gọi thử một lượt AI tối thiểu, lỗi nhà
 *  cung cấp hiện nguyên văn — bài học 2026-11-29: key NoneCap bị
 *  dán nhầm vào ô Chat AI mà không nơi nào hiện lỗi 401). */
export async function startChatAiTestJobAction(): Promise<JobStartResult> {
  const session = await requireDashSession();
  const { job, attached } = await beginDashJob("chat_ai_test", session.discordId);
  await audit(session, attached ? "dash.job.attach" : "dash.job.start", `Kiểm tra kết nối Chat AI khi @Puni qua job nền${attached ? " — bám vào phiên đang chạy" : ""} (job #${job.id})`);
  if (!attached) void runChatAiTestJob(job.id);
  return { ok: true, jobId: job.id, attached };
}

/** ── Cổng thanh toán kênh Discord: ĐÃ GỠ 2026-11-30 ──
 * Các action lưu/test cổng của BOT CŨ (discord_pay_* /
 * discord_boltcoin_*) đã gỡ cùng trang /gateway — bot cũ đã xoá
 * hẳn khi tách puni-Store, Tín chốt chỉ còn 1 cổng của bot ở
 * /puni-gateway. Hàm planPaymentsWrites trong lib/activity-admin
 * vẫn giữ cho các bề mặt cũ khác đọc/ghi nếu cần. */

/** ── Kênh Discord (chỉ ID server/kênh/role quản trị) ────────── */

export async function saveChannelsAction(formData: FormData) {
  const session = await requireDashSession();
  const textKeys = [
    "discord_guild_id", "discord_ch_flash", "discord_ch_orders", "discord_ch_modlog",
    "discord_ch_vouch", "discord_ch_delivery", "discord_ch_rank", "discord_ch_ticket",
    "discord_role_admin", "discord_role_mod",
  ] as const;
  // Kiểm TẤT CẢ trước khi lưu (sai một ô = không lưu gì).
  for (const k of textKeys) {
    const v = dashStr(formData, k);
    if (v && !/^\d{5,25}$/.test(v)) dashBack("/channels", "err", `Mã ID chưa đúng định dạng số Discord: ${k}`);
  }
  for (const k of textKeys) await setSetting(k, dashStr(formData, k));
  await audit(session, "dash.infra.channels", "Cập nhật ID server/kênh/role quản trị từ trang Kênh Discord");
  dashBack("/channels", "msg", "Đã lưu cấu hình kênh Discord.");
}

/** ── Rank chi tiêu Discord (trang riêng) ─────────────────────── */

export async function saveRankAction(formData: FormData) {
  const session = await requireDashSession();
  const rankTiers: { name: string; minSpendVnd: number; roleId: string }[] = [];
  for (let i = 0; i < 50; i++) {
    const name = dashStr(formData, `rank_name_${i}`);
    const minRaw = dashStr(formData, `rank_min_${i}`);
    const roleId = dashStr(formData, `rank_role_${i}`);
    if (!name && !minRaw && !roleId) continue;
    const minSpendVnd = parseVnd(minRaw);
    // Mốc 0 hợp lệ khi admin gõ tường minh (bậc nền, vd Đồng 0đ);
    // parseVnd trả 0 cho cả ô rác/trống nên phải phân biệt "0 cố ý".
    const zeroTyped = /^0+(?:[.,]0+)?$/.test(minRaw.replace(/[đ₫\s]/gi, ""));
    if (!name || !(minSpendVnd > 0 || zeroTyped)) dashBack("/rank", "err", `Dòng rank thứ ${i + 1}: cần có tên rank và mức chi tiêu tối thiểu hợp lệ (từ 0 trở lên).`);
    if (roleId && !/^\d{5,25}$/.test(roleId)) dashBack("/rank", "err", `Dòng rank thứ ${i + 1}: ID role Discord chưa đúng định dạng số.`);
    rankTiers.push({ name: name.slice(0, 40), minSpendVnd, roleId });
  }
  await setSetting("discord_rank_tiers", JSON.stringify(rankTiers));
  await audit(session, "dash.rank.save", "Cập nhật bậc rank chi tiêu Discord từ trang Rank chi tiêu");
  dashBack("/rank", "msg", "Đã lưu bậc rank chi tiêu.");
}

/** ── Chống raid (trang riêng) ────────────────────────────────── */

export async function saveRaidAction(formData: FormData) {
  const session = await requireDashSession();
  const raidLimit = Math.min(200, Math.max(1, parseInt(dashStr(formData, "discord_raid_join_limit") || "10") || 10));
  const raidWindow = Math.min(3600, Math.max(5, parseInt(dashStr(formData, "discord_raid_join_window_sec") || "60") || 60));
  await setSetting("discord_raid_join_limit", String(raidLimit));
  await setSetting("discord_raid_join_window_sec", String(raidWindow));
  await audit(session, "dash.raid.save", `Cập nhật chống raid: tối đa ${raidLimit} lượt vào / ${raidWindow} giây`);
  dashBack("/anti-raid", "msg", "Đã lưu cấu hình chống raid.");
}

/** ── Kênh thống kê (trang riêng) ── */

export async function saveStatConfigAction(formData: FormData) {
  const session = await requireDashSession();
  const { parseHm } = await import("@/lib/discord-stats");
  const open = dashStr(formData, "discord_stat_open");
  const close = dashStr(formData, "discord_stat_close");
  const role = dashStr(formData, "discord_stat_role");
  if (parseHm(open) === null || parseHm(close) === null) dashBack("/stat-channels", "err", "Giờ mở/đóng cửa phải đúng định dạng HH:mm (vd 08:00 và 00:00).");
  if (role && !/^\d{5,25}$/.test(role)) dashBack("/stat-channels", "err", "Role nhân viên phải là ID số của role Discord (hoặc để trống).");
  await setSetting("discord_stat_open", open);
  await setSetting("discord_stat_close", close);
  await setSetting("discord_stat_role", role);
  await dashAudit(session, "dash.stat_config.save", "settings", null, `Kênh thống kê: giờ ${open}–${close} (giờ VN), role nhân viên ${role || "(trống)"}`);
  dashBack("/stat-channels", "msg", "Đã lưu cấu hình kênh thống kê.");
}

/** Tên (nhãn) 6 kênh thống kê: kiểm TẤT CẢ nhãn trước khi lưu (sai
 *  một ô = không lưu gì) — nhãn không rỗng và cả tên kênh khi ghép
 *  giá trị vẫn ≤ 100 ký tự (giới hạn Discord, luật kiểm ở
 *  lib/discord-stats). Bot đọc lại setting này ở mỗi vòng làm mới
 *  tên kênh nên nhãn mới tự áp ở vòng kế tiếp, không cần đường đổi
 *  tên riêng. */
export async function saveStatLabelsAction(formData: FormData) {
  const session = await requireDashSession();
  const { STAT_CHANNEL_KEYS, STAT_CHANNEL_META, statLabelError } = await import("@/lib/discord-stats");
  const labels: Record<string, string> = {};
  for (const key of STAT_CHANNEL_KEYS) {
    const v = dashStr(formData, `stat_label_${key}`);
    const err = statLabelError(key, v);
    if (err) dashBack("/stat-channels", "err", `${STAT_CHANNEL_META[key].name}: ${err}.`);
    labels[key] = v;
  }
  await setSetting("discord_stat_labels", JSON.stringify(labels));
  await audit(session, "dash.stat_labels.save", `Đổi nhãn kênh thống kê: ${STAT_CHANNEL_KEYS.map((k) => `${k} = "${labels[k]}"`).join("; ")}`);
  dashBack("/stat-channels", "msg", "Đã lưu tên kênh thống kê.");
}
