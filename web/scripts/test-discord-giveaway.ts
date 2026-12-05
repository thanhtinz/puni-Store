import "./test-bootstrap";
/* Test hệ thống giveaway Discord (lib/discord-giveaway.ts):
 *  1. parseGiveawayDuration: các dạng hợp lệ + rác + vượt 30 ngày
 *  2. pickWinners: loại banned/exclude, không trùng, không vượt pool
 *  3. CRUD record: create (kèm sponsor/requirement) -> due -> finish
 *     (chốt một lần) -> append winners khi reroll -> delete
 *  4. Ban: ban -> isBanned/bannedIdSet -> unban; upsert không trùng
 *  5. Embed theo mẫu Discohook 2026-11-29 + chỉnh 17:44/17:48 cùng
 *     ngày: title đệm căn giữa, prize heading ##, Yêu cầu gạch chân
 *     và CHỈ hiện khi có yêu cầu thật, Thời gian chỉ tương đối,
 *     payload không ảnh
 *  6. Tin chúc mừng + matcher emoji tham gia (mới + 🎉 cũ)
 *  7. Parser lệnh prefix giveaway (họ pga/prerollga/...)
 *  8. Logic gửi tin xác nhận tạo: slash -> ephemeral, prefix -> DM
 *     (không đường nào công khai ra kênh)
 *  9. Quét source bot: không còn gắn banner vào tin giveaway
 * 10. Duyệt reaction entries qua Collection Map-like (discord.js):
 *     helper phải trả MessageReaction (giá trị), KHÔNG phải cặp
 *     [key, value] — hồi quy sự cố kẹt giveaway 2026-11-29
 * Chạy: npx tsx scripts/test-discord-giveaway.ts (cần DB local). */
import {
  parseGiveawayDuration, pickWinners, giveawayWinnersOf, buildGiveawayEmbedData,
  buildGiveawayCongratsContent, giveawayRequirementText, giveawaySponsorText,
  centerGiveawayTitle, giveawayTitleDisplayWidth, GIVEAWAY_TITLE_PAD_CHAR,
  giveawayCreateConfirmMode, deliverGiveawayCreateConfirm,
  giveawayEntryReactions, fetchReactionUserIds,
  giveawayEmojiMatches, parseGiveawayPrefixCommand, giveawayPrefixUsage,
  GIVEAWAY_EMOJI_ID, GIVEAWAY_EMOJI_MENTION, GIVEAWAY_EMOJI_KEY, GIVEAWAY_LEGACY_EMOJI,
  createGiveawayRecord, getGiveawayById, dueGiveaways, finishGiveaway,
  appendGiveawayWinners, deleteGiveaway,
  banFromGiveaways, unbanFromGiveaways, isBannedFromGiveaways, bannedIdSet, listGiveawayBans,
} from "../src/lib/discord-giveaway";
import { prisma } from "../src/lib/db";
import { readFileSync } from "fs";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

async function main() {
  /* 1. parse thời lượng */
  check("1a 30m", parseGiveawayDuration("30m") === 30 * 60_000);
  check("1b 2h", parseGiveawayDuration("2h") === 2 * 3600_000);
  check("1c 1d12h", parseGiveawayDuration("1d12h") === 36 * 3600_000);
  check("1d 1h30m", parseGiveawayDuration("1h30m") === 90 * 60_000);
  check("1e có khoảng trắng '1d 12h'", parseGiveawayDuration("1d 12h") === 36 * 3600_000);
  check("1f chữ hoa '2H'", parseGiveawayDuration("2H") === 2 * 3600_000);
  check("1g rác 'abc'", parseGiveawayDuration("abc") === null);
  check("1h thiếu đơn vị '90'", parseGiveawayDuration("90") === null);
  check("1i rỗng", parseGiveawayDuration("") === null);
  check("1j 0m", parseGiveawayDuration("0m") === null);
  check("1k vượt 30 ngày '31d'", parseGiveawayDuration("31d") === null);
  check("1l đúng 30 ngày '30d'", parseGiveawayDuration("30d") === 30 * 86400_000);
  check("1m lẫn rác '1hxyz'", parseGiveawayDuration("1hxyz") === null);
  check("1n giây '45s'", parseGiveawayDuration("45s") === 45_000);

  /* 2. pickWinners */
  const pool = ["a", "b", "c", "d", "e"];
  const w1 = pickWinners(pool, { count: 2 });
  check("2a đúng số lượng", w1.length === 2, w1);
  check("2b không trùng", new Set(w1).size === w1.length);
  check("2c thuộc pool", w1.every((x) => pool.includes(x)));
  const w2 = pickWinners(pool, { count: 3, bannedIds: new Set(["a", "b", "c"]) });
  check("2d loại banned", w2.length === 2 && w2.every((x) => x === "d" || x === "e"), w2);
  const w3 = pickWinners(pool, { count: 2, excludeIds: new Set(["a", "b", "c", "d"]) });
  check("2e loại exclude (reroll)", w3.length === 1 && w3[0] === "e", w3);
  check("2f count > pool -> lấy hết pool", pickWinners(pool, { count: 99 }).length === 5);
  check("2g pool rỗng", pickWinners([], { count: 3 }).length === 0);
  check("2h trùng trong entries bị khử", pickWinners(["a", "a", "b"], { count: 5 }).length === 2);

  /* 3. CRUD record */
  const guild = "TESTGW" + Date.now();
  const g = await createGiveawayRecord({
    guildId: guild, channelId: "111", messageId: "msg-" + Date.now(), prize: "CapCut Pro 1 tháng",
    winnerCount: 2, requiredRoleId: "role9", hostId: "host1", hostName: "host", endsAt: new Date(Date.now() - 1000),
    sponsor: "  Puni Store  ", requirement: " Có role VIP ",
  });
  check("3a create có id + status RUNNING", g.id > 0 && g.status === "RUNNING");
  check("3b winnerCount giữ nguyên", g.winnerCount === 2);
  check("3b2 sponsor/requirement được trim + lưu", g.sponsor === "Puni Store" && g.requirement === "Có role VIP", { sponsor: g.sponsor, requirement: g.requirement });
  const due = await dueGiveaways(new Date());
  check("3c dueGiveaways thấy giveaway đã hết hạn", due.some((x) => x.id === g.id));
  const fin1 = await finishGiveaway(g.id, ["u1", "u2"]);
  const fin2 = await finishGiveaway(g.id, ["uX"]);
  check("3d finish lần đầu OK", fin1 === true);
  check("3e finish lần hai bị chặn (chỉ chốt một lần)", fin2 === false);
  const after = await getGiveawayById(g.id);
  check("3f winners đã lưu", JSON.stringify(giveawayWinnersOf(after!)) === JSON.stringify(["u1", "u2"]), after?.winners);
  await appendGiveawayWinners(g.id, ["u3", "u1"]);
  const after2 = await getGiveawayById(g.id);
  check("3g reroll append + khử trùng", JSON.stringify(giveawayWinnersOf(after2!)) === JSON.stringify(["u1", "u2", "u3"]), after2?.winners);

  /* 4. Ban */
  await banFromGiveaways({ guildId: guild, discordUserId: "bad1", discordName: "Bad", reason: "spam", modId: "mod1" });
  check("4a isBanned true", await isBannedFromGiveaways(guild, "bad1"));
  check("4b bannedIdSet chứa bad1", (await bannedIdSet(guild)).has("bad1"));
  await banFromGiveaways({ guildId: guild, discordUserId: "bad1", discordName: "Bad", reason: "lý do mới", modId: "mod2" });
  const bans = await listGiveawayBans(guild);
  check("4c ban lại là upsert (vẫn 1 dòng, lý do mới)", bans.length === 1 && bans[0].reason === "lý do mới", bans);
  check("4d unban true", await unbanFromGiveaways(guild, "bad1"));
  check("4e sau unban không còn banned", !(await isBannedFromGiveaways(guild, "bad1")));
  check("4f unban lần nữa false", (await unbanFromGiveaways(guild, "bad1")) === false);

  /* 5. Dữ liệu embed theo mẫu Discohook Tín gửi 2026-11-29, đã
   * chỉnh theo phản hồi dùng thật 17:44 + 17:48 + 18:46 cùng ngày
   * (18:46: bản kết thúc giữ tên giải + người tài trợ) */
  const END = new Date(1767225600_000); // 2026-01-01T00:00:00Z -> unix 1767225600
  const WING_L = "<a:wingleft:1576655471102791750>";
  const WING_R = "<a:wingright:1576655595619090664>";
  const STAR = "<a:pinkstar:1576656095844241458>";
  const run = buildGiveawayEmbedData({ id: 7, prize: "Nitro boost", winnerCount: 2, requiredRoleId: "role9", sponsor: null, requirement: null, hostId: "host1", status: "RUNNING", endsAt: END, winners: "[]" });
  check("5a title chạy = lõi được đệm căn giữa", run.title === centerGiveawayTitle(`${WING_L} Giveaway bắt đầu ${WING_R}`) && run.title.startsWith(GIVEAWAY_TITLE_PAD_CHAR) && run.title.endsWith(WING_R), run.title);
  check("5b màu mẫu 14905041", run.color === 14905041, run.color);
  check("5c description chạy đúng từng dòng", run.description === [
    "## Nitro boost",
    "Yêu cầu: __Có role <@&role9>__",
    "",
    `${STAR} Thời gian: <t:1767225600:R>`,
    "",
    `${STAR} Người tài trợ: <@host1>`,
    "",
    `➜ Vui lòng bấm vào emoji ${GIVEAWAY_EMOJI_MENTION} bên dưới để tham gia`,
  ].join("\n"), run.description);
  check("5d footer chạy đúng khung", run.footer === "Số người chiến thắng: 2 | Vui lòng tham gia một cách công bằng!", run.footer);
  check("5e không field nào", Array.isArray(run.fields) && run.fields.length === 0);
  const runCfg = buildGiveawayEmbedData({ id: 8, prize: "X", winnerCount: 1, requiredRoleId: null, sponsor: "Puni Store", requirement: "Theo dõi kênh", hostId: "h", status: "RUNNING", endsAt: END, winners: "[]" });
  check("5f yêu cầu/tài trợ theo cấu hình (yêu cầu gạch chân)", runCfg.description.includes("Yêu cầu: __Theo dõi kênh__") && runCfg.description.includes(`Người tài trợ: Puni Store`), runCfg.description);
  const runNone = buildGiveawayEmbedData({ id: 9, prize: "X", winnerCount: 1, requiredRoleId: null, sponsor: null, requirement: null, hostId: "h", status: "RUNNING", endsAt: END, winners: "[]" });
  check("5g trống hết -> KHÔNG có dòng Yêu cầu (điểm 6), tài trợ = host", !runNone.description.includes("Yêu cầu") && runNone.description.includes("Người tài trợ: <@h>"), runNone.description);
  check("5h helper yêu cầu: chữ tự do thắng role", giveawayRequirementText({ requirement: "ABC", requiredRoleId: "r1" }) === "ABC");
  check("5i helper tài trợ: trống -> mention host", giveawaySponsorText({ sponsor: " ", hostId: "h9" }) === "<@h9>");
  const ended = buildGiveawayEmbedData({ id: 7, prize: "Nitro boost", winnerCount: 2, requiredRoleId: null, hostId: "host1", status: "ENDED", endsAt: END, endedAt: new Date(1767229200_000), winners: JSON.stringify(["u1", "u2"]) });
  check("5j title kết thúc = lõi được đệm căn giữa", ended.title === centerGiveawayTitle(`${WING_L} Giveaway kết thúc ${WING_R}`), ended.title);
  check("5k description kết thúc đủ 3 phần đúng thứ tự (giải -> đã kết thúc -> tài trợ)", ended.description === [
    "## Nitro boost",
    "",
    "Đã kết thúc <t:1767229200:R>",
    "",
    `${STAR} Người tài trợ: <@host1>`,
  ].join("\n"), ended.description);
  check("5l màu + footer kết thúc giữ khung", ended.color === 14905041 && ended.footer === "Số người chiến thắng: 2 | Vui lòng tham gia một cách công bằng!", { color: ended.color, footer: ended.footer });
  const endedNoAt = buildGiveawayEmbedData({ id: 7, prize: "Nitro boost", winnerCount: 1, hostId: "host1", status: "ENDED", endsAt: END, endedAt: null, winners: "[]" });
  check("5m thiếu endedAt -> lùi về endsAt (vẫn đủ 3 phần)", endedNoAt.description === [
    "## Nitro boost",
    "",
    "Đã kết thúc <t:1767225600:R>",
    "",
    `${STAR} Người tài trợ: <@host1>`,
  ].join("\n"), endedNoAt.description);
  check("5n không còn mốc tuyệt đối :F ở cả hai bản", !run.description.includes(":F") && !ended.description.includes(":F") && !runNone.description.includes(":F"));
  check("5o payload không trường image/attachment", !("image" in run) && !("image" in ended) && !JSON.stringify(run).includes("attachment://") && !JSON.stringify(ended).includes("attachment://"));
  check("5p đo bề rộng title: emoji tính 2 ô", giveawayTitleDisplayWidth(`${WING_L} Giveaway bắt đầu ${WING_R}`) === 22, giveawayTitleDisplayWidth(`${WING_L} Giveaway bắt đầu ${WING_R}`));
  check("5q title dài hơn đích -> không đệm", centerGiveawayTitle("x".repeat(60)) === "x".repeat(60));
  check("5r có role (không chữ tự do) vẫn hiện dòng Yêu cầu", run.description.includes("Yêu cầu: __Có role <@&role9>__"));
  const endedCfg = buildGiveawayEmbedData({ id: 10, prize: "CapCut Pro", winnerCount: 3, requiredRoleId: null, sponsor: "Puni Store", requirement: null, hostId: "h", status: "ENDED", endsAt: END, endedAt: new Date(1767229200_000), winners: "[]" });
  check("5s kết thúc: tài trợ theo cấu hình + thứ tự giải < kết thúc < tài trợ", endedCfg.description.includes("## CapCut Pro") && endedCfg.description.includes(`${STAR} Người tài trợ: Puni Store`) && endedCfg.description.indexOf("## CapCut Pro") < endedCfg.description.indexOf("Đã kết thúc") && endedCfg.description.indexOf("Đã kết thúc") < endedCfg.description.indexOf("Người tài trợ:"), endedCfg.description);
  check("5t kết thúc không còn là description một dòng", ended.description.split("\n").length === 5 && !ended.description.startsWith("Đã kết thúc"), ended.description);

  /* 6. Tin chúc mừng reply + emoji tham gia */
  check("6a congrats 1 người đúng nguyên văn", buildGiveawayCongratsContent(["u1"], "Nitro boost") === "Chúc mừng <@u1> đã chiến thắng giveaway: Nitro boost");
  check("6b congrats nhiều người cùng một tin", buildGiveawayCongratsContent(["u1", "u2", "u3"], "X") === "Chúc mừng <@u1>, <@u2>, <@u3> đã chiến thắng giveaway: X");
  check("6c hằng số emoji đúng mẫu", GIVEAWAY_EMOJI_ID === "1576656803159220326" && GIVEAWAY_EMOJI_MENTION === "<a:button:1576656803159220326>" && GIVEAWAY_EMOJI_KEY === "button:1576656803159220326" && GIVEAWAY_LEGACY_EMOJI === "🎉");
  check("6d matcher: emoji button theo ID", giveawayEmojiMatches({ id: GIVEAWAY_EMOJI_ID, name: "button" }) === true);
  check("6e matcher: 🎉 cũ theo tên", giveawayEmojiMatches({ id: null, name: "🎉" }) === true);
  check("6f matcher: emoji khác bị loại", giveawayEmojiMatches({ id: "999", name: "button" }) === false && giveawayEmojiMatches({ id: null, name: "❤️" }) === false && giveawayEmojiMatches(null) === false);

  /* 7. Parser lệnh prefix giveaway */
  const P = "p";
  const pc = parseGiveawayPrefixCommand("pga 1d 2 Nitro Basic | yc: Có role VIP | tt: Puni Store | role: <@&123456789012345678>", P);
  check("7a pga đầy đủ", pc?.kind === "create" && pc.durationMs === 86400_000 && pc.winnerCount === 2 && pc.prize === "Nitro Basic" && pc.requirement === "Có role VIP" && pc.sponsor === "Puni Store" && pc.requiredRoleId === "123456789012345678", pc);
  const pc2 = parseGiveawayPrefixCommand("pga 2h CapCut Pro", P);
  check("7b pga tối thiểu (mặc định 1 người trúng)", pc2?.kind === "create" && pc2.winnerCount === 1 && pc2.prize === "CapCut Pro" && pc2.requiredRoleId === null, pc2);
  const pc3 = parseGiveawayPrefixCommand("pga 30m 500k xu", P);
  check("7c giải bắt đầu bằng số không bị nuốt thành số người trúng", pc3?.kind === "create" && pc3.prize === "500k xu" && pc3.winnerCount === 1, pc3);
  check("7d pga thiếu giải -> help", parseGiveawayPrefixCommand("pga 1d", P)?.kind === "help");
  check("7e pga sai thời lượng -> help", parseGiveawayPrefixCommand("pga abc Giải", P)?.kind === "help");
  check("7f plistga", parseGiveawayPrefixCommand("plistga", P)?.kind === "list");
  const pe = parseGiveawayPrefixCommand("pendga 5", P);
  check("7g pendga", pe?.kind === "end" && pe.id === 5, pe);
  check("7h pendga thiếu mã -> help", parseGiveawayPrefixCommand("pendga", P)?.kind === "help");
  const pr = parseGiveawayPrefixCommand("prerollga 5 3", P);
  check("7i prerollga có count", pr?.kind === "reroll" && pr.id === 5 && pr.count === 3, pr);
  const pr2 = parseGiveawayPrefixCommand("prerollga 5", P);
  check("7j prerollga không count", pr2?.kind === "reroll" && pr2.count === null, pr2);
  const pd = parseGiveawayPrefixCommand("pdelga 7", P);
  check("7k pdelga", pd?.kind === "delete" && pd.id === 7, pd);
  const pb = parseGiveawayPrefixCommand("pbanga <@123456789012345678> spam hoài", P);
  check("7l pbanga mention + lý do", pb?.kind === "ban" && pb.userId === "123456789012345678" && pb.reason === "spam hoài", pb);
  const pb2 = parseGiveawayPrefixCommand("pbanga 123456789012345678", P);
  check("7m pbanga ID trần, không lý do", pb2?.kind === "ban" && pb2.userId === "123456789012345678" && pb2.reason === null, pb2);
  const pu = parseGiveawayPrefixCommand("punbanga <@!123456789012345678>", P);
  check("7n punbanga", pu?.kind === "unban" && pu.userId === "123456789012345678", pu);
  const ped = parseGiveawayPrefixCommand("peditga 5 w3 2d Giải mới", P);
  check("7o peditga đủ trường", ped?.kind === "edit" && ped.id === 5 && ped.winnerCount === 3 && ped.durationMs === 2 * 86400_000 && ped.prize === "Giải mới", ped);
  const ped2 = parseGiveawayPrefixCommand("peditga 5 Giải mới", P);
  check("7p peditga chỉ đổi giải", ped2?.kind === "edit" && ped2.prize === "Giải mới" && ped2.winnerCount === null && ped2.durationMs === null, ped2);
  check("7q peditga không thay đổi -> help", parseGiveawayPrefixCommand("peditga 5", P)?.kind === "help");
  check("7r lệnh reaction không bị giành", parseGiveawayPrefixCommand("pkiss <@123456789012345678>", P) === null);
  check("7s tin thường -> null", parseGiveawayPrefixCommand("xin chào mọi người", P) === null && parseGiveawayPrefixCommand("pga", "x") === null);
  check("7t hoa thường + prefix tuỳ biến", parseGiveawayPrefixCommand("!GA 1d Giải", "!")?.kind === "create");
  check("7u usage có cú pháp đúng verb", giveawayPrefixUsage("ga", "p").includes("pga") && giveawayPrefixUsage("endga", "p").includes("pendga"));

  /* 8. Logic gửi tin XÁC NHẬN TẠO: chỉ người tạo thấy */
  check("8a mode: slash -> ephemeral", giveawayCreateConfirmMode("slash") === "ephemeral");
  check("8b mode: prefix -> dm", giveawayCreateConfirmMode("prefix") === "dm");
  {
    const calls: { sink: string; text: string }[] = [];
    const sinks = {
      ephemeralReply: async (t: string) => { calls.push({ sink: "ephemeral", text: t }); },
      dmSend: async (t: string) => { calls.push({ sink: "dm", text: t }); },
    };
    const modeP = await deliverGiveawayCreateConfirm("prefix", "Đã tạo Giveaway #9", sinks);
    check("8c prefix: chỉ DM nhận, đúng 1 lần, không ephemeral", modeP === "dm" && calls.length === 1 && calls[0].sink === "dm" && calls[0].text === "Đã tạo Giveaway #9", calls);
    calls.length = 0;
    const modeS = await deliverGiveawayCreateConfirm("slash", "Đã tạo Giveaway #10", sinks);
    check("8d slash: chỉ ephemeral nhận, đúng 1 lần, không DM", modeS === "ephemeral" && calls.length === 1 && calls[0].sink === "ephemeral" && calls[0].text === "Đã tạo Giveaway #10", calls);
  }

  /* 9. Quét source bot: giveaway không còn gắn banner/ảnh */
  {
    const botSrc = readFileSync(new URL("../bot/index.ts", import.meta.url), "utf8");
    check("9a bot không còn BANNER_FILES.giveaway", !botSrc.includes("BANNER_FILES.giveaway"));
    check("9b handler prefix dùng deliverGiveawayCreateConfirm cho nhánh tạo", botSrc.includes('deliverGiveawayCreateConfirm("prefix"'));
  }

  /* 10. Duyệt entries qua Collection Map-like (mô phỏng discord.js:
   * Collection extends Map — for..of cho ra cặp [key, value]; helper
   * phải lấy .values() để ra đúng MessageReaction). */
  {
    const userCol = (list: { id: string; bot?: boolean }[]) =>
      new Map(list.map((u) => [u.id, { id: u.id, bot: !!u.bot }]));
    const mkReaction = (emoji: any, users: Map<string, any>) => ({
      emoji,
      users: { fetch: async () => users, remove: async () => {} },
    });
    const rButton = mkReaction({ id: GIVEAWAY_EMOJI_ID, name: "button" },
      userCol([{ id: "u1" }, { id: "u2" }, { id: "botX", bot: true }]));
    const rParty = mkReaction({ id: null, name: "🎉" }, userCol([{ id: "u3" }]));
    const rHeart = mkReaction({ id: null, name: "❤️" }, userCol([{ id: "uX" }]));
    const fakeMsg = {
      reactions: {
        cache: new Map([
          [`button:${GIVEAWAY_EMOJI_ID}`, rButton],
          ["🎉", rParty],
          ["❤️", rHeart],
        ]),
      },
    };
    const matched = giveawayEntryReactions(fakeMsg);
    check("10a chỉ lấy reaction khớp (button + 🎉, loại ❤️)", matched.length === 2, matched.length);
    check("10b phần tử là MessageReaction thật (có users.fetch), không phải cặp [key, value]",
      matched.every((r: any) => r && typeof r.users?.fetch === "function") && matched.includes(rButton) && matched.includes(rParty));
    const ids: string[] = [];
    for (const r of matched) ids.push(...await fetchReactionUserIds(r));
    check("10c gom đúng entries, loại bot", JSON.stringify([...ids].sort()) === JSON.stringify(["u1", "u2", "u3"]), ids);
    check("10d tin không có reactions -> []", giveawayEntryReactions(null).length === 0 && giveawayEntryReactions({}).length === 0);

    /* Phân trang: trang 1 đủ 100 -> phải gọi tiếp với after = id cuối */
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: `p${i + 1}` }));
    const rPaged = {
      emoji: { id: GIVEAWAY_EMOJI_ID, name: "button" },
      users: {
        fetch: async (opts: any) => opts?.after
          ? userCol([{ id: "p101" }, { id: "p102" }])
          : userCol(page1),
        remove: async () => {},
      },
    };
    const pagedMsg = { reactions: { cache: new Map([[`button:${GIVEAWAY_EMOJI_ID}`, rPaged]]) } };
    const pagedIds: string[] = [];
    for (const r of giveawayEntryReactions(pagedMsg)) pagedIds.push(...await fetchReactionUserIds(r));
    check("10e phân trang gom đủ 102 entries", pagedIds.length === 102 && pagedIds[101] === "p102", pagedIds.length);

    const botSrc2 = readFileSync(new URL("../bot/index.ts", import.meta.url), "utf8");
    check("10f bot không còn duyệt thẳng reactions.cache.filter", !botSrc2.includes("reactions?.cache?.filter"));
    check("10g bot dùng giveawayEntryReactions ở cả 2 chỗ (fetch + gỡ khi ban)",
      (botSrc2.match(/giveawayEntryReactions\(msg\)/g) || []).length >= 2);
  }

  /* dọn dẹp */
  await deleteGiveaway(g.id);
  await prisma.discordGiveawayBan.deleteMany({ where: { guildId: guild } });
  check("6a delete record", (await getGiveawayById(g.id)) === null);

  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
  console.log("ALL PASS");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
