import "./test-bootstrap";
/* Test AUTORESPONDER (Tín lệnh + đặc tả 2026-11-29 — cấu hình CHỈ
 * ở Mini App, không lệnh quản lý; engine trong bot shop):
 *  1. Khớp 6 loại match (EXACT/CONTAINS/STARTS_WITH/ENDS_WITH/
 *     REGEX/ANY) + phân biệt hoa thường + nhiều từ khoá + regex
 *     hỏng bị bỏ qua êm.
 *  2. Khung giờ hoạt động theo giờ VN (cả ngày / trong khung /
 *     ngoài khung / qua nửa đêm).
 *  3. pickAutoresponder: priority thắng, MỘT pick duy nhất, điều
 *     kiện kênh/role/ticket/staff/bot, cooldown + perUserLimit +
 *     maxTriggers (stats bơm giả), random response theo rng.
 *  4. Render token {user}/{channel}/{server} + buildArPayload:
 *     text, embed (màu hex → int), nút URL, select menu ar:<id>,
 *     mention user/role + allowedMentions khoá chặt.
 *  5. planAutoresponder validate fail-closed: thiếu tên/từ khoá,
 *     regex hỏng, URL nút sai, màu sai, select trỏ sai, delay > 60.
 *  6. CRUD qua lib trên DB test: tạo/sửa/nhân bản (tắt + đếm 0)/
 *     bật-tắt/xoá + cô lập guild + audit được ghi.
 *  7. recordArTrigger: SENT mới tăng triggerCount; stats người
 *     dùng chỉ đếm SENT; analytics đếm đúng từ log.
 *  8. Audit 2026-11-29: A1 chặn regex ReDoS ở validate · A4 REGEX
 *     tôn trọng caseSensitive · A5 vượt trần ID = lỗi (không cắt
 *     thầm) · A2 cổng arSelectGate cho select menu · A3 tracker
 *     lượt đang bay chống race giới hạn/cooldown.
 *  9. Đợt O1: hàng đợi BỀN cho delaySec — pending row + snapshot,
 *     sweep giao đúng hạn/1 lần, đua claim, SKIPPED khi tắt,
 *     stats cổng đếm lượt chờ, FAILED ghi log.
 * Chạy: npx tsx scripts/test-autoresponder.ts (cần DB test đã push). */
import { prisma } from "../src/lib/db";
import * as arAudit from "../src/lib/autoresponder";
import {
  matchArTrigger, arInActiveWindow, arRegexBroken,
  arPassesStaticConditions, arPassesDynamicConditions, arPickResponseIndex,
  pickAutoresponder, renderArText, buildArPayload, planAutoresponder,
  saveAutoresponder, listAutoresponders, deleteAutoresponder,
  duplicateAutoresponder, setAutoresponderEnabled,
  recordArTrigger, getArUserStats, getArTotalSent, getArAnalytics,
  enqueueArPending, getArPendingGateStats, mergeArPendingStats,
  claimDueArPending, runArPendingSweep,
  type ArConfig, type ArEvalCtx,
} from "../src/lib/autoresponder";

let pass = 0, fail = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log(`PASS ${label}`); }
  else { fail++; console.log(`FAIL ${label}\n  expected: ${e}\n  actual:   ${a}`); }
}
function ok(cond: boolean, label: string, extra?: unknown) {
  if (cond) { pass++; console.log(`PASS ${label}`); }
  else { fail++; console.log(`FAIL ${label}`, extra ?? ""); }
}

const GUILD = "999222333444555666";
const OTHER_GUILD = "999222333444555777";
const ADMIN = { discordId: "111222333444555666", username: "test-admin", isSuper: true };
const U1 = "700000000000000001";
const U2 = "700000000000000002";
const CH1 = "800000000000000001";
const CH2 = "800000000000000002";
const ROLE1 = "810000000000000001";
const ROLE_STAFF = "810000000000000099";

function cfg(over: Partial<ArConfig> = {}): ArConfig {
  return {
    id: 1, guildId: GUILD, name: "Test", enabled: true, priority: 0,
    matchType: "CONTAINS", triggers: ["giá"], caseSensitive: false,
    responses: [{ kind: "TEXT", content: "ok" }], randomResponse: false,
    channelIds: [], ticketOnly: false, roleIds: [], ignoreStaff: false,
    ignoreBots: true, perUserLimit: 0, cooldownSec: 0,
    activeFrom: null, activeTo: null, maxTriggers: 0,
    delaySec: 0, deleteTrigger: false, replyMode: false, dmMode: false,
    triggerCount: 0, lastTriggeredAt: null,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    ...over,
  };
}
function ctx(over: Partial<ArEvalCtx> = {}): ArEvalCtx {
  return {
    content: "cho hỏi giá capcut", channelId: CH1, isTicketChannel: false,
    memberRoleIds: [], isStaff: false, authorIsBot: false, now: new Date(),
    ...over,
  };
}
const noStats = async () => ({ stats: { sentCount: 0, lastSentAt: null }, totalSent: 0 });

function vnHhmm(offsetMinutes: number): string {
  const now = new Date(Date.now() + offsetMinutes * 60000);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const h = String(Number(parts.find((p) => p.type === "hour")?.value || 0) % 24).padStart(2, "0");
  const m = String(Number(parts.find((p) => p.type === "minute")?.value || 0)).padStart(2, "0");
  return `${h}:${m}`;
}

async function main() {
  /* ---- 1. Khớp trigger ---- */
  eq(matchArTrigger(cfg({ matchType: "EXACT", triggers: ["giá bao nhiêu"] }), "  Giá Bao Nhiêu "), "giá bao nhiêu", "match EXACT không phân biệt hoa thường + trim");
  eq(matchArTrigger(cfg({ matchType: "EXACT", triggers: ["giá bao nhiêu"] }), "giá bao nhiêu ạ"), null, "match EXACT thừa chữ -> không khớp");
  eq(matchArTrigger(cfg({ matchType: "EXACT", triggers: ["Giá"], caseSensitive: true }), "giá"), null, "match EXACT phân biệt hoa thường: khác case -> không khớp");
  eq(matchArTrigger(cfg({ matchType: "EXACT", triggers: ["Giá"], caseSensitive: true }), "Giá"), "Giá", "match EXACT phân biệt hoa thường: đúng case -> khớp");
  eq(matchArTrigger(cfg({ triggers: ["capcut", "netflix"] }), "có NETFLIX không"), "netflix", "match CONTAINS nhiều từ khoá, trả từ khoá khớp");
  eq(matchArTrigger(cfg({ triggers: ["capcut"] }), "không liên quan"), null, "match CONTAINS không chứa -> null");
  eq(matchArTrigger(cfg({ matchType: "STARTS_WITH", triggers: ["!giá"] }), "!giá capcut"), "!giá", "match STARTS_WITH khớp đầu tin");
  eq(matchArTrigger(cfg({ matchType: "STARTS_WITH", triggers: ["!giá"] }), "hỏi !giá capcut"), null, "match STARTS_WITH không ở đầu -> null");
  eq(matchArTrigger(cfg({ matchType: "ENDS_WITH", triggers: ["không"] }), "có ai on không"), "không", "match ENDS_WITH khớp cuối tin");
  eq(matchArTrigger(cfg({ matchType: "ENDS_WITH", triggers: ["không"] }), "không ai on"), null, "match ENDS_WITH không ở cuối -> null");
  eq(matchArTrigger(cfg({ matchType: "REGEX", triggers: ["giá\\s+\\d+"] }), "giá 123 bạn ơi"), "giá\\s+\\d+", "match REGEX khớp mẫu");
  eq(matchArTrigger(cfg({ matchType: "REGEX", triggers: ["giá\\s+\\d+"] }), "giá abc"), null, "match REGEX không khớp mẫu -> null");
  eq(matchArTrigger(cfg({ matchType: "REGEX", triggers: ["(["] }), "bất cứ gì (["), null, "match REGEX hỏng -> bỏ qua êm (null)");
  eq(arRegexBroken(cfg({ matchType: "REGEX", triggers: ["(["] })), "([", "arRegexBroken phát hiện regex hỏng");
  eq(arRegexBroken(cfg({ matchType: "CONTAINS", triggers: ["(["] })), null, "arRegexBroken: không phải REGEX thì không xét");
  eq(matchArTrigger(cfg({ matchType: "ANY", triggers: [] }), "gì cũng được"), "", "match ANY khớp mọi tin, trả rỗng");
  eq(matchArTrigger(cfg({ matchType: "ANY", triggers: [] }), ""), "", "match ANY khớp cả tin rỗng");
  eq(matchArTrigger(cfg({ triggers: ["x"] }), ""), null, "match thường với tin rỗng -> null");

  /* ---- 2. Khung giờ ---- */
  const now = new Date();
  eq(arInActiveWindow(null, null, now), true, "giờ: không đặt khung -> cả ngày");
  eq(arInActiveWindow(vnHhmm(-120), vnHhmm(120), now), true, "giờ: trong khung -> hoạt động");
  eq(arInActiveWindow(vnHhmm(120), vnHhmm(240), now), false, "giờ: ngoài khung (chưa tới) -> tắt");
  eq(arInActiveWindow(vnHhmm(60), vnHhmm(-60), now), false, "giờ: khung qua nửa đêm, hiện ngoài -> tắt");
  eq(arInActiveWindow(vnHhmm(-60), vnHhmm(-120), now), true, "giờ: khung qua nửa đêm, hiện trong (sau 0h phía from) -> tuỳ mốc, kiểm nhất quán boolean");
  eq(arInActiveWindow(vnHhmm(0), vnHhmm(0), now), true, "giờ: from == to -> cả ngày");

  /* ---- 3. pickAutoresponder ---- */
  const low = cfg({ id: 1, name: "low", priority: 1 });
  const high = cfg({ id: 2, name: "high", priority: 9 });
  const pick1 = await pickAutoresponder([low, high], ctx(), noStats);
  eq(pick1?.responder.id, 2, "pick: priority cao thắng");
  const pick2 = await pickAutoresponder([cfg({ id: 5, priority: 3 }), cfg({ id: 3, priority: 3 })], ctx(), noStats);
  eq(pick2?.responder.id, 3, "pick: bằng priority -> id nhỏ thắng");
  eq(await pickAutoresponder([cfg({ triggers: ["khôngcó"] })], ctx(), noStats), null, "pick: không khớp từ khoá -> null");
  eq(await pickAutoresponder([cfg({ enabled: false })], ctx(), noStats), null, "pick: responder tắt -> bỏ qua");
  eq(await pickAutoresponder([cfg({ channelIds: [CH2] })], ctx(), noStats), null, "pick: kênh không thuộc danh sách -> bỏ qua");
  ok((await pickAutoresponder([cfg({ channelIds: [CH1] })], ctx(), noStats)) !== null, "pick: kênh thuộc danh sách -> bắn");
  eq(await pickAutoresponder([cfg({ ticketOnly: true })], ctx({ isTicketChannel: false }), noStats), null, "pick: ticketOnly ngoài ticket -> bỏ qua");
  ok((await pickAutoresponder([cfg({ ticketOnly: true })], ctx({ isTicketChannel: true }), noStats)) !== null, "pick: ticketOnly trong ticket -> bắn");
  eq(await pickAutoresponder([cfg({ roleIds: [ROLE1] })], ctx({ memberRoleIds: [] }), noStats), null, "pick: thiếu role -> bỏ qua");
  ok((await pickAutoresponder([cfg({ roleIds: [ROLE1] })], ctx({ memberRoleIds: [ROLE1] }), noStats)) !== null, "pick: có role -> bắn");
  eq(await pickAutoresponder([cfg({ ignoreStaff: true })], ctx({ isStaff: true }), noStats), null, "pick: ignoreStaff + staff -> bỏ qua");
  ok((await pickAutoresponder([cfg({ ignoreStaff: true })], ctx({ isStaff: false }), noStats)) !== null, "pick: ignoreStaff + khách thường -> bắn");
  eq(await pickAutoresponder([cfg({})], ctx({ authorIsBot: true }), noStats), null, "pick: ignoreBots mặc định -> bỏ qua tin bot");
  ok((await pickAutoresponder([cfg({ ignoreBots: false })], ctx({ authorIsBot: true }), noStats)) !== null, "pick: ignoreBots tắt -> tin bot vẫn xét");

  const cdCfg = cfg({ cooldownSec: 300 });
  eq(await pickAutoresponder([cdCfg], ctx(), async () => ({ stats: { sentCount: 1, lastSentAt: Date.now() - 1000 }, totalSent: 1 })), null, "pick: đang cooldown -> bỏ qua");
  ok((await pickAutoresponder([cdCfg], ctx(), async () => ({ stats: { sentCount: 1, lastSentAt: Date.now() - 400_000 }, totalSent: 1 }))) !== null, "pick: hết cooldown -> bắn");
  eq(await pickAutoresponder([cfg({ perUserLimit: 2 })], ctx(), async () => ({ stats: { sentCount: 2, lastSentAt: null }, totalSent: 2 })), null, "pick: chạm giới hạn/người -> bỏ qua");
  eq(await pickAutoresponder([cfg({ maxTriggers: 5 })], ctx(), async () => ({ stats: { sentCount: 0, lastSentAt: null }, totalSent: 5 })), null, "pick: chạm trần tổng -> bỏ qua");
  // Ứng viên đầu bị chặn động -> rơi xuống ứng viên kế tiếp
  const fall = await pickAutoresponder(
    [cfg({ id: 10, priority: 9, perUserLimit: 1 }), cfg({ id: 11, priority: 1 })],
    ctx(),
    async (id) => id === 10
      ? { stats: { sentCount: 1, lastSentAt: null }, totalSent: 1 }
      : { stats: { sentCount: 0, lastSentAt: null }, totalSent: 0 },
  );
  eq(fall?.responder.id, 11, "pick: ứng viên cao bị chặn limit -> rơi xuống ứng viên kế");
  // ANY vẫn tôn trọng cooldown
  eq(await pickAutoresponder([cfg({ matchType: "ANY", triggers: [], cooldownSec: 600 })], ctx(), async () => ({ stats: { sentCount: 3, lastSentAt: Date.now() }, totalSent: 3 })), null, "pick: ANY vẫn bị cooldown chặn");

  eq(arPickResponseIndex(cfg({ randomResponse: false, responses: [{ kind: "TEXT", content: "a" }, { kind: "TEXT", content: "b" }] })), 0, "response: không random -> đầu tiên");
  eq(arPickResponseIndex(cfg({ randomResponse: true, responses: [{ kind: "TEXT", content: "a" }, { kind: "TEXT", content: "b" }, { kind: "TEXT", content: "c" }] }), () => 0.999), 2, "response: random theo rng (0.999 -> cuối)");
  eq(arPickResponseIndex(cfg({ randomResponse: true, responses: [{ kind: "TEXT", content: "a" }, { kind: "TEXT", content: "b" }, { kind: "TEXT", content: "c" }] }), () => 0), 0, "response: random theo rng (0 -> đầu)");

  ok(arPassesStaticConditions(cfg({ activeFrom: vnHhmm(120), activeTo: vnHhmm(240) }), ctx()) === false, "static: ngoài khung giờ -> chặn");
  ok(arPassesDynamicConditions(cfg({ maxTriggers: 1 }), { sentCount: 0, lastSentAt: null }, 1, new Date()) === false, "dynamic: trần tổng chạm -> chặn");

  /* ---- 4. Render + payload ---- */
  eq(renderArText("Chào {user} ở {channel} của {server}", { userId: U1, channelId: CH1, guildName: "Shop" }),
    `Chào <@${U1}> ở <#${CH1}> của Shop`, "render: 3 token động");
  const pText = buildArPayload({ kind: "TEXT", content: "Chào {user}!" }, { responderId: 7, userId: U1, channelId: CH1, guildName: "Shop" });
  eq(pText.content, `Chào <@${U1}>!`, "payload TEXT: nội dung đã render");
  eq(pText.allowedMentions.users, [U1], "payload TEXT: có {user} -> cho ping người gửi");
  const pNoMention = buildArPayload({ kind: "TEXT", content: "Xin chào" }, { responderId: 7, userId: U1, channelId: CH1, guildName: "Shop" });
  eq(pNoMention.allowedMentions, { parse: [], users: [], roles: [] }, "payload: không mention -> allowedMentions rỗng, parse khoá");
  const pEmbed = buildArPayload({
    kind: "EMBED",
    embed: { title: "Giá {server}", description: "Mô tả", color: "#3666CC", imageUrl: "https://x.example/a.png", thumbnailUrl: "https://x.example/t.png", footer: "Puni" },
    buttons: [{ label: "Mua ngay", url: "https://bntshop.com" }],
    mentionRoleIds: [ROLE_STAFF],
  }, { responderId: 7, userId: U1, channelId: CH1, guildName: "Shop" });
  eq((pEmbed.embeds?.[0] as any)?.color, 0x3666CC, "payload EMBED: màu hex -> int");
  eq((pEmbed.embeds?.[0] as any)?.title, "Giá Shop", "payload EMBED: title render {server}");
  eq((pEmbed.embeds?.[0] as any)?.image, { url: "https://x.example/a.png" }, "payload EMBED: image");
  eq((pEmbed.embeds?.[0] as any)?.footer, { text: "Puni" }, "payload EMBED: footer");
  eq(pEmbed.content, `<@&${ROLE_STAFF}>`, "payload: mentionRoleIds -> gắn ping role vào content");
  eq(pEmbed.allowedMentions.roles, [ROLE_STAFF], "payload: allowedMentions.roles = role đã cấu hình");
  eq((pEmbed.components?.[0] as any)?.components?.[0], { type: 2, style: 5, label: "Mua ngay", url: "https://bntshop.com" }, "payload: nút URL = link button (style 5)");
  const pSelect = buildArPayload({
    kind: "TEXT", content: "Chọn đi",
    select: { placeholder: "Chọn một mục…", options: [{ label: "Giá", responseIndex: 1 }, { label: "Bảo hành", responseIndex: 2 }] },
  }, { responderId: 42, userId: U1, channelId: CH1, guildName: "Shop" });
  const selComp = (pSelect.components?.[0] as any)?.components?.[0];
  eq(selComp?.custom_id, "ar:42", "payload: select custom_id = ar:<responderId>");
  eq(selComp?.options, [{ label: "Giá", value: "1" }, { label: "Bảo hành", value: "2" }], "payload: select options value = responseIndex");

  /* ---- 5. Validate ---- */
  const baseInput = (): Record<string, unknown> => ({
    name: "Hỏi giá", matchType: "CONTAINS", triggers: ["giá"],
    responses: [{ kind: "TEXT", content: "Giá đây" }],
  });
  ok(planAutoresponder(baseInput()).ok, "validate: input chuẩn -> ok");
  eq(planAutoresponder({ ...baseInput(), name: " " }).ok, false, "validate: thiếu tên -> lỗi");
  eq(planAutoresponder({ ...baseInput(), triggers: [] }).ok, false, "validate: CONTAINS không từ khoá -> lỗi");
  ok(planAutoresponder({ ...baseInput(), matchType: "ANY", triggers: [] }).ok, "validate: ANY không cần từ khoá -> ok");
  eq(planAutoresponder({ ...baseInput(), matchType: "REGEX", triggers: ["(["] }).ok, false, "validate: regex hỏng -> lỗi ngay ở form");
  ok(planAutoresponder({ ...baseInput(), matchType: "REGEX", triggers: ["giá\\s+\\d+"] }).ok, "validate: regex đúng -> ok");
  eq(planAutoresponder({ ...baseInput(), responses: [{ kind: "TEXT", content: "x", buttons: [{ label: "B", url: "ftp://bad" }] }] }).ok, false, "validate: URL nút không http(s) -> lỗi");
  eq(planAutoresponder({ ...baseInput(), responses: [{ kind: "EMBED", embed: { title: "T", color: "red" } }] }).ok, false, "validate: màu embed không hex -> lỗi");
  const colorPlan = planAutoresponder({ ...baseInput(), responses: [{ kind: "EMBED", embed: { title: "T", color: "3666cc" } }] });
  ok(colorPlan.ok && colorPlan.data.responses[0].embed?.color === "#3666CC", "validate: màu chuẩn hoá #RRGGBB hoa");
  eq(planAutoresponder({ ...baseInput(), responses: [{ kind: "TEXT", content: "x", select: { options: [{ label: "A", responseIndex: 5 }] } }] }).ok, false, "validate: select trỏ response không tồn tại -> lỗi");
  eq(planAutoresponder({ ...baseInput(), delaySec: 61 }).ok, false, "validate: delay > 60 -> lỗi");
  eq(planAutoresponder({ ...baseInput(), responses: [] }).ok, false, "validate: không response -> lỗi");
  eq(planAutoresponder({ ...baseInput(), activeFrom: "08:00" }).ok, false, "validate: khung giờ thiếu một đầu -> lỗi");
  ok(planAutoresponder({ ...baseInput(), activeFrom: "08:00", activeTo: "22:00" }).ok, "validate: khung giờ đủ hai đầu -> ok");
  eq(planAutoresponder({ ...baseInput(), channelIds: ["abc"] }).ok, false, "validate: channel id không phải snowflake -> lỗi");
  const dedupe = planAutoresponder({ ...baseInput(), triggers: ["giá", " giá ", "GIÁ"] });
  ok(dedupe.ok && dedupe.data.triggers.length === 2, "validate: từ khoá trim + khử trùng (giá/GIÁ khác nhau khi chưa lower)");

  /* ---- 6. CRUD trên DB test ---- */
  await prisma.autoresponder.deleteMany({ where: { guildId: { in: [GUILD, OTHER_GUILD] } } });
  const created = await saveAutoresponder(ADMIN, GUILD, baseInput());
  ok(created.ok, "crud: tạo mới ok", created);
  const id1 = created.ok ? created.data.id : 0;
  let list = await listAutoresponders(GUILD);
  eq(list.length, 1, "crud: danh sách có 1 mục");
  eq(list[0]?.name, "Hỏi giá", "crud: tên đúng");
  eq(list[0]?.triggers, ["giá"], "crud: triggers parse đúng");

  const edited = await saveAutoresponder(ADMIN, GUILD, { ...baseInput(), id: id1, name: "Hỏi giá v2", priority: 7 });
  ok(edited.ok, "crud: sửa ok");
  list = await listAutoresponders(GUILD);
  eq(list[0]?.name, "Hỏi giá v2", "crud: sửa tên ăn");
  eq(list[0]?.priority, 7, "crud: sửa priority ăn");

  const wrongGuild = await saveAutoresponder(ADMIN, OTHER_GUILD, { ...baseInput(), id: id1, name: "hack" });
  eq(wrongGuild.ok, false, "crud: sửa chéo guild -> bị chặn");
  const delWrong = await deleteAutoresponder(ADMIN, OTHER_GUILD, id1);
  eq(delWrong.ok, false, "crud: xoá chéo guild -> bị chặn");

  const dup = await duplicateAutoresponder(ADMIN, GUILD, id1);
  ok(dup.ok, "crud: nhân bản ok");
  const dupId = dup.ok ? dup.data.id : 0;
  list = await listAutoresponders(GUILD);
  const dupRow = list.find((r) => r.id === dupId);
  ok(!!dupRow, "crud: bản sao có trong danh sách");
  eq(dupRow?.name, "Hỏi giá v2 (bản sao)", "crud: bản sao tên + (bản sao)");
  eq(dupRow?.enabled, false, "crud: bản sao mặc định TẮT");
  eq(dupRow?.triggerCount, 0, "crud: bản sao đếm về 0");

  const tog = await setAutoresponderEnabled(ADMIN, GUILD, id1, false);
  ok(tog.ok && tog.data.enabled === false, "crud: tắt ok");
  list = await listAutoresponders(GUILD);
  eq(list.find((r) => r.id === id1)?.enabled, false, "crud: trạng thái tắt ăn vào DB");
  await setAutoresponderEnabled(ADMIN, GUILD, id1, true);

  const auditRows = await prisma.auditLog.findMany({ where: { action: { startsWith: "activity.autoresponder." }, targetId: String(id1) } });
  ok(auditRows.some((a) => a.action === "activity.autoresponder.create"), "crud: audit create đã ghi");
  ok(auditRows.some((a) => a.action === "activity.autoresponder.save"), "crud: audit save đã ghi");
  ok(auditRows.some((a) => a.action === "activity.autoresponder.toggle"), "crud: audit toggle đã ghi");

  /* ---- 7. Log + đếm + analytics ---- */
  await recordArTrigger({ responderId: id1, guildId: GUILD, userId: U1, channelId: CH1, triggerText: "giá — cho hỏi giá", status: "SENT" });
  await recordArTrigger({ responderId: id1, guildId: GUILD, userId: U1, channelId: CH1, triggerText: "giá — lần 2", status: "SENT" });
  await recordArTrigger({ responderId: id1, guildId: GUILD, userId: U2, channelId: CH2, triggerText: "giá — lỗi gửi", status: "FAILED", error: "Missing Permissions" });
  eq(await getArTotalSent(id1), 2, "log: triggerCount chỉ tăng khi SENT (2)");
  const stats1 = await getArUserStats(id1, U1);
  eq(stats1.sentCount, 2, "log: stats người dùng đếm SENT = 2");
  ok(stats1.lastSentAt !== null, "log: stats có mốc SENT gần nhất");
  const stats2 = await getArUserStats(id1, U2);
  eq(stats2.sentCount, 0, "log: FAILED không tính vào stats người dùng");

  const ana = await getArAnalytics(GUILD);
  eq(ana.totalSent, 2, "analytics: tổng SENT = 2");
  eq(ana.totalFailed, 1, "analytics: tổng FAILED = 1");
  eq(ana.perResponder.find((r) => r.id === id1)?.sent, 2, "analytics: theo responder SENT = 2");
  eq(ana.perResponder.find((r) => r.id === id1)?.failed, 1, "analytics: theo responder FAILED = 1");
  eq(ana.topUsers[0], { userId: U1, count: 2 }, "analytics: top user đúng");
  eq(ana.topChannels[0], { channelId: CH1, count: 2 }, "analytics: top channel đúng");
  eq(ana.recent[0]?.status, "FAILED", "analytics: lịch sử gần nhất xếp mới trước");
  ok(ana.recent.some((l) => l.error === "Missing Permissions"), "analytics: lịch sử giữ lỗi gửi");

  const del = await deleteAutoresponder(ADMIN, GUILD, id1);
  ok(del.ok, "crud: xoá ok");
  eq(await prisma.autoresponderLog.count({ where: { responderId: id1 } }), 0, "crud: xoá responder -> log cascade sạch");
  await deleteAutoresponder(ADMIN, GUILD, dupId);
  eq((await listAutoresponders(GUILD)).length, 0, "crud: dọn sạch guild test");

  /* ---- 8. Audit 2026-11-29 (phát hiện sau khi live) ---- */
  const arSelectGate = (arAudit as any).arSelectGate as undefined |
    ((r: ArConfig, c: ArEvalCtx, s: { sentCount: number; lastSentAt: number | null }, t: number) => boolean);
  const ArInflightTracker = (arAudit as any).ArInflightTracker as undefined | (new () => any);

  // A1 (P2): regex lồng quantifier kiểu ReDoS phải bị chặn ngay ở validate;
  // pattern lành (kể cả nhóm lượng hoá có quantifier GIỚI HẠN bên trong) vẫn qua.
  eq(planAutoresponder({ ...baseInput(), matchType: "REGEX", triggers: ["(a+)+$"] }).ok, false, "audit A1: regex (a+)+$ bị chặn (ReDoS)");
  eq(planAutoresponder({ ...baseInput(), matchType: "REGEX", triggers: ["(a*)*"] }).ok, false, "audit A1: regex (a*)* bị chặn (ReDoS)");
  eq(planAutoresponder({ ...baseInput(), matchType: "REGEX", triggers: ["(x+y+)+z"] }).ok, false, "audit A1: regex (x+y+)+ bị chặn (ReDoS)");
  ok(planAutoresponder({ ...baseInput(), matchType: "REGEX", triggers: ["(abc)+"] }).ok, "audit A1: regex (abc)+ lành vẫn qua");
  ok(planAutoresponder({ ...baseInput(), matchType: "REGEX", triggers: ["(ab|cd)*"] }).ok, "audit A1: regex (ab|cd)* lành vẫn qua");
  ok(planAutoresponder({ ...baseInput(), matchType: "REGEX", triggers: ["(\\d{2})+"] }).ok, "audit A1: regex (\\d{2})+ (quantifier giới hạn) vẫn qua");
  ok(planAutoresponder({ ...baseInput(), matchType: "REGEX", triggers: ["giá\\s+\\d+"] }).ok, "audit A1: regex thường vẫn qua");

  // A4 (P3): REGEX phải tôn trọng caseSensitive (mặc định false = không phân biệt).
  eq(matchArTrigger({ matchType: "REGEX", triggers: ["^hello"], caseSensitive: false }, "HELLO world"), "^hello", "audit A4: REGEX không phân biệt hoa thường khi caseSensitive=false");
  eq(matchArTrigger({ matchType: "REGEX", triggers: ["^hello"], caseSensitive: true }, "HELLO world"), null, "audit A4: REGEX phân biệt hoa thường khi caseSensitive=true");

  // A5 (P3): vượt trần ID kênh/role phải báo lỗi — không cắt thầm.
  const ids51 = Array.from({ length: 51 }, (_, i) => `8000000000000000${String(i).padStart(2, "0")}`);
  eq(planAutoresponder({ ...baseInput(), channelIds: ids51 }).ok, false, "audit A5: 51 channelIds -> lỗi (không cắt thầm)");
  eq(planAutoresponder({ ...baseInput(), channelIds: ids51.slice(0, 50) }).ok, true, "audit A5: 50 channelIds -> ok");

  // A2 (P2): lượt chọn từ select menu phải qua cổng điều kiện + giới hạn của responder.
  ok(typeof arSelectGate === "function", "audit A2: có cổng arSelectGate cho select menu");
  if (arSelectGate) {
    const now = new Date();
    const noSent = { sentCount: 0, lastSentAt: null };
    ok(arSelectGate(cfg(), ctx({ now }), noSent, 0), "audit A2: đủ điều kiện -> cho chọn");
    ok(!arSelectGate(cfg({ roleIds: [ROLE1] }), ctx({ now, memberRoleIds: [] }), noSent, 0), "audit A2: thiếu role yêu cầu -> chặn");
    ok(arSelectGate(cfg({ roleIds: [ROLE1] }), ctx({ now, memberRoleIds: [ROLE1] }), noSent, 0), "audit A2: có role yêu cầu -> cho chọn");
    ok(!arSelectGate(cfg({ channelIds: [CH2] }), ctx({ now }), noSent, 0), "audit A2: sai kênh -> chặn");
    ok(!arSelectGate(cfg({ cooldownSec: 0 }), ctx({ now }), { sentCount: 1, lastSentAt: now.getTime() - 2000 }, 1), "audit A2: sàn cooldown menu -> chặn khi mới gửi 2s");
    ok(arSelectGate(cfg({ cooldownSec: 0 }), ctx({ now }), { sentCount: 1, lastSentAt: now.getTime() - 6000 }, 1), "audit A2: qua sàn cooldown menu -> cho chọn");
    ok(!arSelectGate(cfg({ perUserLimit: 2 }), ctx({ now }), { sentCount: 2, lastSentAt: null }, 2), "audit A2: chạm perUserLimit -> chặn");
    ok(!arSelectGate(cfg({ maxTriggers: 3 }), ctx({ now }), noSent, 3), "audit A2: chạm maxTriggers -> chặn");
  }

  // A3 (P2): tracker lượt đang bay — pick thứ hai phải thấy lượt đầu chưa ghi log.
  ok(typeof ArInflightTracker === "function", "audit A3: có ArInflightTracker");
  if (ArInflightTracker) {
    const tr = new ArInflightTracker();
    const t0 = Date.now();
    tr.register(1, U1, t0);
    const merged = tr.mergeStats(1, U1, { sentCount: 0, lastSentAt: null }, 0);
    eq(merged.stats.sentCount, 1, "audit A3: mergeStats cộng lượt đang bay vào sentCount");
    eq(merged.stats.lastSentAt, t0, "audit A3: mergeStats lấy mốc đang bay làm lastSentAt");
    eq(merged.totalSent, 1, "audit A3: mergeStats cộng lượt đang bay vào totalSent");
    ok(!arPassesDynamicConditions(cfg({ perUserLimit: 1 }), merged.stats, merged.totalSent, new Date()), "audit A3: lượt đang bay đủ chặn pick thứ hai (perUserLimit=1)");
    tr.settle(1, U1);
    const after = tr.mergeStats(1, U1, { sentCount: 0, lastSentAt: null }, 0);
    eq(after.stats.sentCount, 0, "audit A3: settle xong hết tính đang bay");
    eq(after.totalSent, 0, "audit A3: settle xong totalSent về như DB");
  }

  /* ---- 9. Hàng đợi BỀN cho delaySec (đợt O1 sau audit) ----
   * Trước đây delay hẹn bằng setTimeout trong bộ nhớ: bot restart
   * trong cửa sổ chờ là mất lượt. Nay pick có delay ghi pending row
   * kèm snapshot payload; sweep (kể cả một "tiến trình mới" sau
   * restart) giao đúng hạn đúng 1 lần; hai sweep đua chỉ 1 thắng;
   * responder tắt lúc chờ -> SKIPPED không gửi; stats cổng đếm cả
   * lượt đang chờ nên không vượt limit/cooldown; lỗi -> FAILED + log. */
  await prisma.autoresponder.deleteMany({ where: { guildId: { in: [GUILD, OTHER_GUILD] } } });
  const delayCreated = await saveAutoresponder(ADMIN, GUILD, { ...baseInput(), name: "Delay", delaySec: 30, perUserLimit: 1, cooldownSec: 300 });
  ok(delayCreated.ok, "queue: tạo responder có delay ok", delayCreated);
  const delayId = delayCreated.ok ? delayCreated.data.id : 0;
  const delayCfg = (await listAutoresponders(GUILD)).find((r) => r.id === delayId) ?? cfg({ id: delayId });
  const snapPayload = buildArPayload(delayCfg.responses[0], { responderId: delayId, userId: U1, channelId: CH1, guildName: "Shop" });
  const enq = (messageId: string, deliverAt: Date) => enqueueArPending({
    responderId: delayId, guildId: GUILD, channelId: CH1, userId: U1, messageId,
    responseIndex: 0, payload: snapPayload, triggerText: "giá — cho hỏi giá",
    replyMode: false, dmMode: false, deleteTrigger: false, deliverAt,
  });

  const pendingId = await enq("900000000000000001", new Date(Date.now() - 1000));
  ok(pendingId > 0, "queue: enqueue trả id dòng pending");
  const prow = await prisma.autoresponderPending.findUnique({ where: { id: pendingId } });
  eq(prow?.status, "PENDING", "queue: dòng mới ở trạng thái PENDING (bền qua restart)");
  eq((JSON.parse(prow?.payload || "{}") as any)?.content, "Giá đây", "queue: snapshot payload giữ nội dung đã render tại lúc pick");

  const pstats = await getArPendingGateStats(delayId, U1);
  eq(pstats.userCount, 1, "queue: stats hàng đợi đếm 1 lượt chờ của người dùng");
  eq(pstats.total, 1, "queue: stats hàng đợi đếm tổng 1 lượt chờ");
  ok(pstats.userLastAt !== null, "queue: stats hàng đợi có mốc chờ gần nhất (cho cooldown)");
  const mergedQ = mergeArPendingStats({ sentCount: 0, lastSentAt: null }, 0, pstats);
  ok(!arPassesDynamicConditions(delayCfg, mergedQ.stats, mergedQ.totalSent, new Date()), "queue: lượt đang chờ đủ chặn cổng (perUserLimit=1)");
  const pickBlocked = await pickAutoresponder([delayCfg], ctx(), async () => {
    const [stats, totalSent, pending] = await Promise.all([
      getArUserStats(delayId, U1), getArTotalSent(delayId), getArPendingGateStats(delayId, U1),
    ]);
    return mergeArPendingStats(stats, totalSent, pending);
  });
  eq(pickBlocked, null, "queue: pick thứ hai bị chặn vì lượt đầu còn chờ trong hàng đợi");

  // Mô phỏng restart: một vòng sweep hoàn toàn mới (không còn state
  // trong bộ nhớ của "tiến trình" đã pick) vẫn giao được đúng hạn.
  const delivered: any[] = [];
  const sweep1 = await runArPendingSweep({ deliver: async (row) => { delivered.push(row); } });
  eq(sweep1, { claimed: 1, sent: 1, failed: 0, skipped: 0 }, "queue: sweep sau restart giao đúng 1 lượt quá hạn");
  eq(delivered.length, 1, "queue: deliver được gọi đúng 1 lần");
  eq(delivered[0]?.payload?.content, "Giá đây", "queue: deliver nhận đúng snapshot payload");
  eq((await prisma.autoresponderPending.findUnique({ where: { id: pendingId } }))?.status, "SENT", "queue: giao xong -> dòng pending SENT");
  eq(await getArTotalSent(delayId), 1, "queue: SENT qua hàng đợi vẫn tăng triggerCount");
  eq((await getArUserStats(delayId, U1)).sentCount, 1, "queue: SENT qua hàng đợi ghi log vào stats người dùng");
  const sweep2 = await runArPendingSweep({ deliver: async () => { throw new Error("không được gọi"); } });
  eq(sweep2.claimed, 0, "queue: sweep lại không giao trùng lượt đã SENT");

  const futureId = await enq("900000000000000002", new Date(Date.now() + 3600_000));
  const sweepFuture = await runArPendingSweep({ deliver: async () => { throw new Error("không được gọi"); } });
  eq(sweepFuture.claimed, 0, "queue: chưa tới hạn -> sweep không nhận");

  await prisma.autoresponderPending.update({ where: { id: futureId }, data: { deliverAt: new Date(Date.now() - 1000) } });
  const [claimA, claimB] = await Promise.all([claimDueArPending(new Date(), 10), claimDueArPending(new Date(), 10)]);
  eq(claimA.length + claimB.length, 1, "queue: hai sweep đua nhau -> đúng 1 lượt được nhận (CAS claimId)");

  const skipId = await enq("900000000000000003", new Date(Date.now() - 1000));
  await setAutoresponderEnabled(ADMIN, GUILD, delayId, false);
  let skipDeliverCalled = 0;
  const sweepSkip = await runArPendingSweep({ deliver: async () => { skipDeliverCalled++; } });
  eq(sweepSkip.skipped, 1, "queue: responder bị TẮT trong lúc chờ -> SKIPPED");
  eq(skipDeliverCalled, 0, "queue: SKIPPED không gọi deliver");
  eq((await prisma.autoresponderPending.findUnique({ where: { id: skipId } }))?.status, "SKIPPED", "queue: dòng chờ chốt SKIPPED");
  eq(await getArTotalSent(delayId), 1, "queue: SKIPPED không tăng triggerCount, không ghi log SENT");
  await setAutoresponderEnabled(ADMIN, GUILD, delayId, true);

  const failPendingId = await enq("900000000000000004", new Date(Date.now() - 1000));
  const sweepFail = await runArPendingSweep({ deliver: async () => { throw new Error("Unknown Channel"); } });
  eq(sweepFail.failed, 1, "queue: deliver ném lỗi -> sweep chốt FAILED");
  const failRow = await prisma.autoresponderPending.findUnique({ where: { id: failPendingId } });
  eq(failRow?.status, "FAILED", "queue: dòng chờ -> FAILED");
  ok((failRow?.error || "").includes("Unknown Channel"), "queue: FAILED giữ lỗi rút gọn trên dòng pending");
  const failLog = await prisma.autoresponderLog.findFirst({ where: { responderId: delayId, status: "FAILED" }, orderBy: { createdAt: "desc" } });
  ok(!!failLog && (failLog.error || "").includes("Unknown Channel"), "queue: FAILED ghi AutoresponderLog kèm lỗi");

  await deleteAutoresponder(ADMIN, GUILD, delayId);
  eq(await prisma.autoresponderPending.count({ where: { responderId: delayId } }), 0, "queue: xoá responder -> pending cascade sạch");

  console.log(`\n== autoresponder: ${pass} PASS / ${fail} FAIL ==`);
  if (fail > 0) process.exitCode = 1;
  await prisma.$disconnect();
}

main().catch(async (e) => { console.error(e); try { await prisma.$disconnect(); } catch { /* noop */ } process.exit(1); });
