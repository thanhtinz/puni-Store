import { randomInt } from "crypto";
import { prisma } from "./db";

/** ================================================================
 *  GIVEAWAY DISCORD (lệnh Tín 2026-11-19) — tầng dữ liệu + logic
 *  thuần cho lệnh /giveaway của bot (bot/index.ts là tầng Discord):
 *   - Giveaway là một message embed trong kênh; member thả reaction
 *     emoji "button" (GIVEAWAY_EMOJI_ID; trước 2026-11-29 là 🎉)
 *     vào message là tham gia.
 *   - Tuỳ chọn role bắt buộc (requiredRoleId): không có role thì
 *     không được tính khi quay (bot còn gỡ reaction ngay khi thả).
 *   - Ban giveaway (DiscordGiveawayBan theo guild + user): bị ban
 *     thì reaction bị gỡ và không bao giờ trúng.
 *   - Người trúng được bot fetch từ danh sách reaction THẬT tại lúc
 *     kết thúc (không lưu entries) — rời server/gỡ reaction trước
 *     giờ quay là tự mất lượt, đúng thông lệ giveaway.
 *  pickWinners + parseGiveawayDuration là hàm thuần để test được.
 *  ================================================================ */

/* Emoji tham gia (diện mới Tín gửi 2026-11-29): emoji động "button"
 * của server — bot thả sẵn emoji này dưới tin giveaway, member bấm
 * vào là tham gia (đúng câu chữ trong embed mẫu: "bấm vào emoji bên
 * dưới"). Cơ chế vẫn là REACTION như cũ, chỉ đổi emoji: cổng
 * MessageReactionAdd, fetch người tham gia và 2 đầu đọc REST đều
 * khớp theo ID emoji này. Giveaway tạo TRƯỚC đợt đổi diện dùng 🎉 —
 * các đầu đọc vẫn tính cả 🎉 (GIVEAWAY_LEGACY_EMOJI) để giveaway
 * đang chạy dở không mất lượt; chỉ giveaway mới được thả emoji mới. */
export const GIVEAWAY_EMOJI_ID = "1576656803159220326";
export const GIVEAWAY_EMOJI_NAME = "button";
/** Dạng mention để nhúng vào nội dung embed/tin nhắn. */
export const GIVEAWAY_EMOJI_MENTION = `<a:${GIVEAWAY_EMOJI_NAME}:${GIVEAWAY_EMOJI_ID}>`;
/** Dạng "name:id" dùng trong URL reactions của Discord REST API. */
export const GIVEAWAY_EMOJI_KEY = `${GIVEAWAY_EMOJI_NAME}:${GIVEAWAY_EMOJI_ID}`;
/** Emoji của giveaway tạo trước đợt đổi diện 2026-11-29. */
export const GIVEAWAY_LEGACY_EMOJI = "🎉";

/** Một reaction có phải emoji tham gia giveaway không (khớp theo
 *  ID emoji custom; 🎉 cũ khớp theo tên vì emoji unicode không có ID). */
export function giveawayEmojiMatches(emoji: { id?: string | null; name?: string | null } | null | undefined): boolean {
  if (!emoji) return false;
  if (emoji.id) return emoji.id === GIVEAWAY_EMOJI_ID;
  return emoji.name === GIVEAWAY_LEGACY_EMOJI;
}

/** Các MessageReaction tham gia giveaway trên một tin (emoji button
 *  mới + 🎉 cũ). QUAN TRỌNG: `message.reactions.cache` là discord.js
 *  Collection (Map-like) — duyệt bằng for..of cho ra cặp [key, value]
 *  chứ KHÔNG phải MessageReaction (sự cố production 2026-11-29:
 *  reaction hoá thành cặp [key, value] -> reaction.users undefined,
 *  giveaway có reaction thật kẹt không kết thúc được). Phải lấy
 *  .values() trước khi duyệt. */
export function giveawayEntryReactions(message: any): any[] {
  const cache = message?.reactions?.cache;
  if (!cache) return [];
  const all: any[] = typeof cache.values === "function" ? [...cache.values()] : (Array.isArray(cache) ? cache : []);
  return all.filter((r: any) => giveawayEmojiMatches(r?.emoji));
}

/** Gom id user (trừ bot) đã thả MỘT reaction, phân trang theo cursor
 *  `after` (tối đa 20 trang × 100 user — giữ nguyên giới hạn cũ). */
export async function fetchReactionUserIds(reaction: any): Promise<string[]> {
  const ids: string[] = [];
  let after: string | undefined;
  for (let page = 0; page < 20; page++) {
    const users: any = await reaction.users.fetch({ limit: 100, after }).catch(() => null);
    if (!users || !users.size) break;
    for (const u of users.values()) { if (!u.bot) ids.push(u.id); after = u.id; }
    if (users.size < 100) break;
  }
  return ids;
}

export const GIVEAWAY_MAX_MS = 30 * 24 * 3600 * 1000; // tối đa 30 ngày

const UNIT_MS: Record<string, number> = { s: 1000, m: 60_000, h: 3600_000, d: 86400_000 };

/** Parse thời lượng kiểu "30m", "2h", "1d12h", "1h30m" -> mili-giây.
 *  Chuỗi phải được tiêu thụ HẾT bởi các cặp số+đơn vị (s/m/h/d) mới
 *  hợp lệ; tổng phải > 0 và <= 30 ngày. Sai -> null. */
export function parseGiveawayDuration(raw: string): number | null {
  const text = String(raw || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!text) return null;
  const re = /(\d+)([smhd])/g;
  let total = 0;
  let consumed = "";
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    total += parseInt(m[1]) * UNIT_MS[m[2]];
    consumed += m[0];
  }
  if (consumed !== text || total <= 0 || total > GIVEAWAY_MAX_MS) return null;
  return total;
}

/** Chọn ngẫu nhiên `count` người trúng từ danh sách tham gia, loại
 *  trừ banned + exclude (người đã trúng ở lần quay trước khi reroll).
 *  Xáo trộn Fisher–Yates bằng crypto.randomInt — không trùng lặp. */
export function pickWinners(entries: string[], opts: { count: number; bannedIds?: Set<string>; excludeIds?: Set<string> }): string[] {
  const banned = opts.bannedIds || new Set<string>();
  const exclude = opts.excludeIds || new Set<string>();
  const pool = [...new Set(entries)].filter((id) => id && !banned.has(id) && !exclude.has(id));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(0, Math.min(opts.count, pool.length)));
}

export const giveawayWinnersOf = (g: { winners: string }): string[] => {
  try { const a = JSON.parse(g.winners || "[]"); return Array.isArray(a) ? a.filter((x) => typeof x === "string") : []; } catch { return []; }
};

export async function createGiveawayRecord(data: {
  guildId: string; channelId: string; messageId: string; prize: string;
  winnerCount: number; requiredRoleId?: string | null; hostId: string; hostName?: string; endsAt: Date;
  sponsor?: string | null; requirement?: string | null;
}) {
  return prisma.discordGiveaway.create({
    data: {
      guildId: data.guildId, channelId: data.channelId, messageId: data.messageId,
      prize: data.prize.slice(0, 300), winnerCount: Math.max(1, Math.min(20, Math.floor(data.winnerCount) || 1)),
      requiredRoleId: data.requiredRoleId || null, hostId: data.hostId, hostName: data.hostName || null,
      sponsor: data.sponsor?.trim().slice(0, 200) || null,
      requirement: data.requirement?.trim().slice(0, 300) || null,
      endsAt: data.endsAt,
    },
  });
}

export const getGiveawayById = (id: number) => prisma.discordGiveaway.findUnique({ where: { id } });
export const getGiveawayByMessageId = (messageId: string) => prisma.discordGiveaway.findUnique({ where: { messageId } });

export async function listGiveaways(guildId: string, limit = 15) {
  return prisma.discordGiveaway.findMany({ where: { guildId }, orderBy: { id: "desc" }, take: limit });
}

/** Các giveaway đã tới giờ kết thúc mà còn RUNNING (poller của bot gọi). */
export async function dueGiveaways(now = new Date()) {
  return prisma.discordGiveaway.findMany({
    where: { status: "RUNNING", endsAt: { lte: now } },
    orderBy: { endsAt: "asc" }, take: 10,
  });
}

/** Kết thúc giveaway: chốt trạng thái + danh sách trúng (ghi đè khi
 *  end lần đầu; reroll dùng appendGiveawayWinners). Chỉ chốt được
 *  khi còn RUNNING — hai tiến trình cùng kết thúc thì một bên thắng. */
export async function finishGiveaway(id: number, winners: string[]): Promise<boolean> {
  const r = await prisma.discordGiveaway.updateMany({
    where: { id, status: "RUNNING" },
    data: { status: "ENDED", endedAt: new Date(), winners: JSON.stringify(winners) },
  });
  return r.count === 1;
}

export async function appendGiveawayWinners(id: number, extra: string[]) {
  const g = await getGiveawayById(id);
  if (!g) return null;
  const merged = [...new Set([...giveawayWinnersOf(g), ...extra])];
  return prisma.discordGiveaway.update({ where: { id }, data: { winners: JSON.stringify(merged) } });
}

export async function updateGiveaway(id: number, patch: { prize?: string; winnerCount?: number; endsAt?: Date }) {
  return prisma.discordGiveaway.update({ where: { id }, data: patch });
}

export async function deleteGiveaway(id: number) {
  return prisma.discordGiveaway.delete({ where: { id } }).catch(() => null);
}

/* ---------------- Ban giveaway ---------------- */

export async function banFromGiveaways(data: { guildId: string; discordUserId: string; discordName?: string; reason?: string; modId: string }) {
  return prisma.discordGiveawayBan.upsert({
    where: { guildId_discordUserId: { guildId: data.guildId, discordUserId: data.discordUserId } },
    create: { guildId: data.guildId, discordUserId: data.discordUserId, discordName: data.discordName || null, reason: data.reason || null, modId: data.modId },
    update: { discordName: data.discordName || null, reason: data.reason || null, modId: data.modId },
  });
}

export async function unbanFromGiveaways(guildId: string, discordUserId: string): Promise<boolean> {
  const r = await prisma.discordGiveawayBan.deleteMany({ where: { guildId, discordUserId } });
  return r.count > 0;
}

export async function listGiveawayBans(guildId: string, limit = 25) {
  return prisma.discordGiveawayBan.findMany({ where: { guildId }, orderBy: { id: "desc" }, take: limit });
}

export async function bannedIdSet(guildId: string): Promise<Set<string>> {
  const rows = await prisma.discordGiveawayBan.findMany({ where: { guildId }, select: { discordUserId: true } });
  return new Set(rows.map((r) => r.discordUserId));
}

export async function isBannedFromGiveaways(guildId: string, discordUserId: string): Promise<boolean> {
  const row = await prisma.discordGiveawayBan.findUnique({
    where: { guildId_discordUserId: { guildId, discordUserId } },
    select: { id: true },
  });
  return !!row;
}

/* ---------------- Dữ liệu embed (mẫu Discohook Tín gửi 2026-11-29,
 * chỉnh tiếp theo phản hồi dùng thật 2026-11-29 17:44) ----------------
 * Hàm thuần trả về dữ liệu embed để test được từng chữ; bot/index.ts
 * bọc thành EmbedBuilder (KHÔNG gắn banner/ảnh — lệnh Tín 17:45:
 * bỏ hẳn ảnh giveaway). Khung mẫu (share 41mcVip1):
 *  - Title chạy:  "<a:wingleft:…> Giveaway bắt đầu <a:wingright:…>"
 *    Title đóng: "<a:wingleft:…> Giveaway kết thúc <a:wingright:…>"
 *    Title được ĐỆM TRÁI bằng ký tự trống braille (U+2800) để nằm
 *    giữa thị giác — Discord không có căn giữa title thật, đây là
 *    phương án gần nhất (xem centerGiveawayTitle).
 *  - Màu 14905041 cho cả hai trạng thái; toàn bộ nội dung nằm trong
 *    description (không field), footer mang số người chiến thắng.
 *  - Bản chạy: phần thưởng dạng heading ## (to hơn hẳn dòng thường)
 *    -> "Yêu cầu:" có gạch chân ở phần nội dung -> dòng pinkstar
 *    "Thời gian:" CHỈ mốc tương đối <t:...:R> (bỏ mốc tuyệt đối
 *    dài dòng theo lệnh Tín 17:44) -> dòng pinkstar "Người tài
 *    trợ:" -> câu mời bấm emoji button bên dưới.
 *  - Bản kết thúc: GIỮ tên giải + người tài trợ như bản chạy
 *    (lệnh Tín 2026-11-29 18:46) — heading ## phần thưởng ->
 *    "Đã kết thúc <t:...:R>" (tương đối cho nhất quán; mốc lấy
 *    endedAt thật, thiếu thì endsAt) -> dòng pinkstar "Người tài
 *    trợ:"; người trúng KHÔNG nằm trong embed — bot công bố bằng
 *    tin REPLY vào chính tin giveaway
 *    (buildGiveawayCongratsContent), không gửi tin chúc mừng rời.
 *  - KHÔNG setTimestamp (đồng hồ ở chân embed từng gây nhầm). */
export const GIVEAWAY_COLOR = 14905041;
export const GIVEAWAY_WING_LEFT = "<a:wingleft:1576655471102791750>";
export const GIVEAWAY_WING_RIGHT = "<a:wingright:1576655595619090664>";
export const GIVEAWAY_PINKSTAR = "<a:pinkstar:1576656095844241458>";

/** Ký tự đệm căn giữa title: U+2800 BRAILLE PATTERN BLANK — ký tự
 *  đồ hoạ trống bề rộng ~1 ô chữ, KHÔNG bị client Discord gộp/nén
 *  như dấu cách ASCII (dấu cách thường ở đầu title bị CSS của
 *  client nuốt mất). */
export const GIVEAWAY_TITLE_PAD_CHAR = "⠀";

/** Bề rộng hiển thị đích (số ô chữ) của một dòng title embed khi
 *  căn giữa. Căn giữa tuyệt đối mọi client là KHÔNG thể: bề rộng
 *  embed desktop (~520px) gần gấp đôi mobile (~310px) mà lượng đệm
 *  chỉ có một. Chọn 34 để title vừa một dòng và gần giữa trên
 *  MOBILE (thiết bị chính của Tín — đo render harness thật:
 *  một dòng không rớt, lệch tâm ~26px trong font harness vốn rộng
 *  hơn gg sans của Discord); desktop nhận ít đệm hơn mức giữa
 *  hoàn hảo nên title nằm giữa-trái, vẫn vào trong rõ so với sát
 *  lề cũ. */
export const GIVEAWAY_TITLE_TARGET_WIDTH = 34;

/** Bề rộng hiển thị ước lượng của một chuỗi title: emoji custom
 *  (<a:tên:id> / <:tên:id>) tính ~2 ô, còn lại 1 ô mỗi ký tự. */
export function giveawayTitleDisplayWidth(s: string): number {
  const text = String(s || "");
  const emojis = text.match(/<a?:[A-Za-z0-9_]+:\d+>/g) || [];
  const rest = text.replace(/<a?:[A-Za-z0-9_]+:\d+>/g, "");
  return emojis.length * 2 + [...rest].length;
}

/** Đệm trái để title nằm giữa thị giác: Discord không hỗ trợ căn
 *  giữa title embed, nên đệm (đích − bề rộng)/2 ký tự trống vào
 *  phía trái. Title dài hơn đích thì giữ nguyên (không đệm âm). */
export function centerGiveawayTitle(raw: string): string {
  const deficit = GIVEAWAY_TITLE_TARGET_WIDTH - giveawayTitleDisplayWidth(raw);
  const pads = Math.max(0, Math.round(deficit / 2));
  return GIVEAWAY_TITLE_PAD_CHAR.repeat(pads) + raw;
}

export interface GiveawayEmbedData {
  color: number;
  title: string;
  description: string;
  fields: { name: string; value: string; inline: boolean }[];
  footer: string;
}

/** Nội dung dòng "Yêu cầu:" khi giveaway THẬT SỰ có yêu cầu:
 *  chữ tự do người tạo nhập -> role bắt buộc (suy ra cho khớp sự
 *  thật). Builder chỉ gọi hàm này khi có yêu cầu; trống cả hai thì
 *  bỏ hẳn dòng khỏi embed (lệnh Tín 2026-11-29 17:48) — nhánh
 *  "Không có" chỉ còn là fallback an toàn cho điểm gọi khác. */
export function giveawayRequirementText(g: { requirement?: string | null; requiredRoleId?: string | null }): string {
  const req = String(g.requirement || "").trim();
  if (req) return req;
  if (g.requiredRoleId) return `Có role <@&${g.requiredRoleId}>`;
  return "Không có";
}

/** Dòng "Người tài trợ:": chữ người tạo nhập -> mention người tổ chức. */
export function giveawaySponsorText(g: { sponsor?: string | null; hostId: string }): string {
  const sp = String(g.sponsor || "").trim();
  return sp || `<@${g.hostId}>`;
}

export function buildGiveawayEmbedData(
  g: {
    id: number; prize: string; winnerCount: number; requiredRoleId?: string | null;
    sponsor?: string | null; requirement?: string | null;
    hostId: string; status: string; endsAt: Date | string; endedAt?: Date | string | null; winners: string;
  },
  opts?: { totalEntries?: number; siteName?: string },
): GiveawayEmbedData {
  void opts; // khung mới không còn field tổng lượt/tên web (giữ chữ ký cho các điểm gọi cũ)
  const footer = `Số người chiến thắng: ${g.winnerCount} | Vui lòng tham gia một cách công bằng!`;
  if (g.status !== "ENDED") {
    const sec = Math.floor(new Date(g.endsAt).getTime() / 1000);
    // Dòng "Yêu cầu:" CHỈ hiện khi thật sự có yêu cầu (chữ tự do
    // hoặc role bắt buộc) — trống thì bỏ hẳn dòng (lệnh Tín
    // 2026-11-29 17:48), không hiện "Không có" nữa. Khi hiện thì
    // phần nội dung được gạch chân (điểm 4, lệnh 17:44).
    const hasRequirement = !!String(g.requirement || "").trim() || !!g.requiredRoleId;
    return {
      color: GIVEAWAY_COLOR,
      title: centerGiveawayTitle(`${GIVEAWAY_WING_LEFT} Giveaway bắt đầu ${GIVEAWAY_WING_RIGHT}`),
      description: [
        `## ${g.prize}`,
        ...(hasRequirement ? [`Yêu cầu: __${giveawayRequirementText(g)}__`] : []),
        "",
        `${GIVEAWAY_PINKSTAR} Thời gian: <t:${sec}:R>`,
        "",
        `${GIVEAWAY_PINKSTAR} Người tài trợ: ${giveawaySponsorText(g)}`,
        "",
        `➜ Vui lòng bấm vào emoji ${GIVEAWAY_EMOJI_MENTION} bên dưới để tham gia`,
      ].join("\n"),
      fields: [],
      footer,
    };
  }
  const endSec = Math.floor(new Date(g.endedAt || g.endsAt).getTime() / 1000);
  // Bản kết thúc GIỮ tên giải + người tài trợ như bản chạy (lệnh
  // Tín 2026-11-29 18:46): heading giải -> mốc kết thúc tương đối
  // -> dòng pinkstar tài trợ. Người trúng vẫn chỉ ở tin reply chúc
  // mừng, không vào embed.
  return {
    color: GIVEAWAY_COLOR,
    title: centerGiveawayTitle(`${GIVEAWAY_WING_LEFT} Giveaway kết thúc ${GIVEAWAY_WING_RIGHT}`),
    description: [
      `## ${g.prize}`,
      "",
      `Đã kết thúc <t:${endSec}:R>`,
      "",
      `${GIVEAWAY_PINKSTAR} Người tài trợ: ${giveawaySponsorText(g)}`,
    ].join("\n"),
    fields: [],
    footer,
  };
}

/** Nội dung tin REPLY chúc mừng bot gửi vào chính tin giveaway khi
 *  kết thúc (lệnh Tín 2026-11-29): "Chúc mừng @user đã chiến thắng
 *  giveaway: <phần thưởng>" — nhiều người trúng thì mention tất cả
 *  trong cùng một tin. */
export function buildGiveawayCongratsContent(winnerIds: string[], prize: string): string {
  const mentions = winnerIds.map((id) => `<@${id}>`).join(", ");
  return `Chúc mừng ${mentions} đã chiến thắng giveaway: ${prize}`;
}

/* ---------------- Tin XÁC NHẬN TẠO giveaway (lệnh Tín 2026-11-29 17:44) ----------------
 * Tin "Đã tạo Giveaway #N…" CHỈ người tạo được thấy:
 *  - Đường slash: trả lời ephemeral trong kênh.
 *  - Đường prefix (tin nhắn thường, không có ephemeral): gửi DM
 *    cho người tạo, TUYỆT ĐỐI không đăng gì vào kênh.
 * deliverGiveawayCreateConfirm là tầng logic gửi để test được:
 * theo `via` nó gọi đúng MỘT sink (ephemeral hoặc DM) — không tồn
 * tại sink công khai trong chữ ký, nên không đường nào rò ra kênh. */
export type GiveawayCreateConfirmVia = "slash" | "prefix";

export function giveawayCreateConfirmMode(via: GiveawayCreateConfirmVia): "ephemeral" | "dm" {
  return via === "slash" ? "ephemeral" : "dm";
}

export async function deliverGiveawayCreateConfirm(
  via: GiveawayCreateConfirmVia,
  text: string,
  sinks: {
    ephemeralReply?: (text: string) => Promise<unknown>;
    dmSend?: (text: string) => Promise<unknown>;
  },
): Promise<"ephemeral" | "dm"> {
  const mode = giveawayCreateConfirmMode(via);
  if (mode === "ephemeral") {
    if (sinks.ephemeralReply) await sinks.ephemeralReply(text);
  } else if (sinks.dmSend) {
    await sinks.dmSend(text);
  }
  return mode;
}

/* ---------------- Lệnh PREFIX giveaway (lệnh Tín 2026-11-29) ----------------
 * Cùng họ prefix với lệnh reaction (setting discord_reaction_prefix,
 * mặc định "p"): pga tạo, prerollga quay lại, plistga danh sách,
 * pendga kết thúc, pdelga xoá, pbanga/punbanga cấm/gỡ cấm, peditga
 * sửa. Parser THUẦN ở đây (bot chỉ thực thi bằng ĐÚNG lõi của lệnh
 * slash /giveaway): không khớp verb giveaway -> null (im lặng, để
 * các handler khác xử lý); đúng verb mà sai/thiếu tham số ->
 * { kind: "help" } để bot trả lời hướng dẫn.
 *
 * Cú pháp tạo: pga <thời lượng> [số người trúng] <phần thưởng>
 *   [| yc: <yêu cầu>] [| tt: <nhà tài trợ>] [| role: @Role]
 *   VD: pga 1d 2 Nitro Basic | yc: Có role VIP | tt: Puni Store
 * Cú pháp sửa: peditga <id> [w<số người trúng>] [<thời lượng>] [phần thưởng mới]
 *   VD: peditga 5 w3 | peditga 5 2d | peditga 5 Giải thưởng mới */

export type GiveawayPrefixCommand =
  | { kind: "create"; durationMs: number; winnerCount: number; prize: string; requiredRoleId: string | null; requirement: string | null; sponsor: string | null }
  | { kind: "reroll"; id: number; count: number | null }
  | { kind: "list" }
  | { kind: "end"; id: number }
  | { kind: "delete"; id: number }
  | { kind: "ban"; userId: string; reason: string | null }
  | { kind: "unban"; userId: string }
  | { kind: "edit"; id: number; prize: string | null; winnerCount: number | null; durationMs: number | null }
  | { kind: "help"; verb: string };

const GIVEAWAY_PREFIX_VERBS = new Set(["ga", "rerollga", "listga", "endga", "delga", "banga", "unbanga", "editga"]);

const idToken = (raw: string): number | null => {
  const t = String(raw || "").trim();
  if (!/^\d{1,10}$/.test(t)) return null;
  const n = parseInt(t);
  return n > 0 ? n : null;
};

const userIdFrom = (raw: string): string | null => {
  const m = String(raw || "").match(/<@!?(\d{5,25})>/) || String(raw || "").match(/^(\d{5,25})$/);
  return m ? m[1] : null;
};

export function parseGiveawayPrefixCommand(content: string, prefix: string): GiveawayPrefixCommand | null {
  const text = String(content ?? "").trim();
  if (!text || !prefix) return null;
  if (!text.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const rest = text.slice(prefix.length);
  const vm = rest.match(/^([a-zA-Z]+)(?=$|\s)/);
  if (!vm) return null;
  const verb = vm[1].toLowerCase();
  if (!GIVEAWAY_PREFIX_VERBS.has(verb)) return null;
  const args = rest.slice(vm[1].length).trim();
  const tokens = args ? args.split(/\s+/) : [];
  const help: GiveawayPrefixCommand = { kind: "help", verb };

  if (verb === "listga") return { kind: "list" };

  if (verb === "ga") {
    const segments = args.split("|").map((x) => x.trim());
    const main = segments[0] || "";
    const mt = main ? main.split(/\s+/) : [];
    if (mt.length < 2) return help;
    const durationMs = parseGiveawayDuration(mt[0]);
    if (!durationMs) return help;
    let winnerCount = 1;
    let prizeTokens = mt.slice(1);
    if (prizeTokens.length > 1 && /^\d+$/.test(prizeTokens[0])) {
      winnerCount = Math.max(1, Math.min(20, parseInt(prizeTokens[0])));
      prizeTokens = prizeTokens.slice(1);
    }
    const prize = prizeTokens.join(" ").trim().slice(0, 300);
    if (!prize) return help;
    let requirement: string | null = null;
    let sponsor: string | null = null;
    let requiredRoleId: string | null = null;
    for (const seg of segments.slice(1)) {
      const cm = seg.match(/^([a-zA-Z]+)\s*:\s*([\s\S]+)$/);
      if (!cm) continue;
      const key = cm[1].toLowerCase();
      const value = cm[2].trim();
      if (!value) continue;
      if (key === "yc" || key === "yeucau" || key === "requirement") requirement = value.slice(0, 300);
      else if (key === "tt" || key === "taicho" || key === "sponsor") sponsor = value.slice(0, 200);
      else if (key === "role") { const rm = value.match(/<@&(\d{5,25})>/) || value.match(/^(\d{5,25})$/); if (rm) requiredRoleId = rm[1]; }
    }
    return { kind: "create", durationMs, winnerCount, prize, requiredRoleId, requirement, sponsor };
  }

  if (verb === "rerollga") {
    const id = tokens.length ? idToken(tokens[0]) : null;
    if (!id) return help;
    const count = tokens.length > 1 && /^\d+$/.test(tokens[1]) ? Math.max(1, Math.min(20, parseInt(tokens[1]))) : null;
    return { kind: "reroll", id, count };
  }

  if (verb === "endga") {
    const id = tokens.length ? idToken(tokens[0]) : null;
    return id ? { kind: "end", id } : help;
  }

  if (verb === "delga") {
    const id = tokens.length ? idToken(tokens[0]) : null;
    return id ? { kind: "delete", id } : help;
  }

  if (verb === "banga") {
    const userId = userIdFrom(args);
    if (!userId) return help;
    const mention = args.match(/<@!?\d{5,25}>/);
    const after = mention ? args.slice((mention.index || 0) + mention[0].length) : args.replace(userId, "");
    const reason = after.trim().slice(0, 300) || null;
    return { kind: "ban", userId, reason };
  }

  if (verb === "unbanga") {
    const userId = userIdFrom(args);
    return userId ? { kind: "unban", userId } : help;
  }

  if (verb === "editga") {
    const id = tokens.length ? idToken(tokens[0]) : null;
    if (!id) return help;
    let winnerCount: number | null = null;
    let durationMs: number | null = null;
    let i = 1;
    while (i < tokens.length) {
      const t = tokens[i];
      const wm = t.match(/^w(\d+)$/i);
      if (wm && winnerCount === null) { winnerCount = Math.max(1, Math.min(20, parseInt(wm[1]))); i++; continue; }
      const d = parseGiveawayDuration(t);
      if (d && durationMs === null) { durationMs = d; i++; continue; }
      break;
    }
    const prize = tokens.slice(i).join(" ").trim().slice(0, 300) || null;
    if (!prize && winnerCount === null && durationMs === null) return help;
    return { kind: "edit", id, prize, winnerCount, durationMs };
  }

  return null;
}

/** Văn bản hướng dẫn khi gõ thiếu/sai tham số lệnh prefix giveaway. */
export function giveawayPrefixUsage(verb: string, prefix: string): string {
  const p = prefix || "p";
  switch (verb) {
    case "ga":
      return `Cách tạo giveaway: \`${p}ga <thời lượng> [số người trúng] <phần thưởng>\` — VD: \`${p}ga 1d 2 Nitro Basic\`. Thêm tuỳ chọn sau dấu |: \`yc: <yêu cầu>\`, \`tt: <nhà tài trợ>\`, \`role: @Role\`. Giveaway đăng ngay tại kênh này.`;
    case "rerollga":
      return `Cách quay lại: \`${p}rerollga <mã giveaway> [số người trúng thêm]\` — VD: \`${p}rerollga 5\` (mã xem ở \`${p}listga\`).`;
    case "endga":
      return `Cách kết thúc giveaway: \`${p}endga <mã giveaway>\` — VD: \`${p}endga 5\`.`;
    case "delga":
      return `Cách xoá giveaway: \`${p}delga <mã giveaway>\` — VD: \`${p}delga 5\`.`;
    case "banga":
      return `Cách cấm tham gia giveaway: \`${p}banga @user [lý do]\` — VD: \`${p}banga @user spam\`.`;
    case "unbanga":
      return `Cách gỡ cấm giveaway: \`${p}unbanga @user\`.`;
    case "editga":
      return `Cách sửa giveaway đang chạy: \`${p}editga <mã> [w<số người trúng>] [thời lượng mới] [phần thưởng mới]\` — VD: \`${p}editga 5 w3\`, \`${p}editga 5 2d\`, \`${p}editga 5 Giải mới\`.`;
    default:
      return `Các lệnh giveaway: \`${p}ga\` tạo, \`${p}listga\` danh sách, \`${p}endga <mã>\` kết thúc, \`${p}rerollga <mã>\` quay lại, \`${p}editga\` sửa, \`${p}delga\` xoá, \`${p}banga\`/\`${p}unbanga\` cấm/gỡ cấm.`;
  }
}
