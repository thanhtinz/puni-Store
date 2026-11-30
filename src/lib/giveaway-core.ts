// Lõi THUẦN của GIVEAWAY (đợt 6 — đưa qua nguyên vẹn cơ chế bot cũ):
// không chạm Discord client/DB, chỉ logic để test được:
//  - Emoji tham gia = emoji ĐỘNG "button" của server; giveaway đời
//    trước dùng 🎉 nên đầu đọc tính GỘP cả hai emoji.
//  - pickWinners: Fisher–Yates bằng crypto.randomInt, loại ban +
//    exclude (reroll), không trùng.
//  - Khung embed Discohook Tín duyệt: màu 14905041, title 2 emoji
//    cánh đệm giữa bằng U+2800, prize heading ##, dòng Yêu cầu gạch
//    chân (ẩn hẳn khi không có yêu cầu), thời gian CHỈ tương đối
//    <t:...:R>, footer cố định, KHÔNG ảnh/banner.
import { randomInt } from "crypto";

export const GIVEAWAY_EMOJI_ID = "1576656803159220326";
export const GIVEAWAY_EMOJI_NAME = "button";
export const GIVEAWAY_EMOJI_MENTION = `<a:${GIVEAWAY_EMOJI_NAME}:${GIVEAWAY_EMOJI_ID}>`;
export const GIVEAWAY_LEGACY_EMOJI = "🎉";

export const GIVEAWAY_COLOR = 14905041;
export const GIVEAWAY_WING_LEFT = "<a:wingleft:1576655471102791750>";
export const GIVEAWAY_WING_RIGHT = "<a:wingright:1576655595619090664>";
export const GIVEAWAY_PINKSTAR = "<a:pinkstar:1576656095844241458>";
export const GIVEAWAY_TITLE_PAD_CHAR = "⠀"; // U+2800 BRAILLE BLANK
export const GIVEAWAY_TITLE_TARGET_WIDTH = 34;

/** Một reaction có phải emoji tham gia giveaway không (khớp theo ID
 *  emoji custom; 🎉 cũ khớp theo tên vì emoji unicode không có ID). */
export function giveawayEmojiMatches(emoji: { id?: string | null; name?: string | null } | null | undefined): boolean {
  if (!emoji) return false;
  if (emoji.id) return emoji.id === GIVEAWAY_EMOJI_ID;
  return emoji.name === GIVEAWAY_LEGACY_EMOJI;
}

type ReactionLike = {
  emoji?: { id?: string | null; name?: string | null } | null;
  users: {
    fetch: (opts: { limit: number; after?: string }) => Promise<{
      size: number;
      values: () => Iterable<{ id: string; bot?: boolean }>;
    } | null>;
  };
};

/** Các reaction tham gia giveaway trên một tin. QUAN TRỌNG:
 *  `message.reactions.cache` là discord.js Collection — phải duyệt
 *  `.values()`; duyệt trực tiếp cho ra cặp [key, value] và từng làm
 *  giveaway production kẹt RUNNING (bài học 2026-11-29). */
export function giveawayEntryReactions(message: { reactions?: { cache?: unknown } } | null | undefined): ReactionLike[] {
  const cache = (message as { reactions?: { cache?: unknown } } | null | undefined)?.reactions?.cache as
    | { values?: () => Iterable<ReactionLike> }
    | ReactionLike[]
    | undefined;
  if (!cache) return [];
  const all: ReactionLike[] = typeof (cache as { values?: unknown }).values === "function"
    ? [...(cache as { values: () => Iterable<ReactionLike> }).values()]
    : (Array.isArray(cache) ? cache : []);
  return all.filter((r) => giveawayEmojiMatches(r?.emoji));
}

/** Gom id user (trừ bot) đã thả MỘT reaction, phân trang theo cursor
 *  `after` (tối đa 20 trang × 100 user). */
export async function fetchReactionUserIds(reaction: ReactionLike): Promise<string[]> {
  const ids: string[] = [];
  let after: string | undefined;
  for (let page = 0; page < 20; page++) {
    const users = await reaction.users.fetch({ limit: 100, after }).catch(() => null);
    if (!users || !users.size) break;
    for (const u of users.values()) {
      if (!u.bot) ids.push(u.id);
      after = u.id;
    }
    if (users.size < 100) break;
  }
  return ids;
}

/** Gom toàn bộ entries hợp lệ của một tin giveaway: gộp cả 2 emoji,
 *  trừ bot, khử trùng. */
export async function collectGiveawayEntries(message: { reactions?: { cache?: unknown } }): Promise<string[]> {
  const out = new Set<string>();
  for (const reaction of giveawayEntryReactions(message)) {
    for (const id of await fetchReactionUserIds(reaction)) out.add(id);
  }
  return [...out];
}

/** Gộp pool tham gia giveaway từ 2 nguồn: reaction trên tin Discord
 *  + join từ Mini App (bảng GiveawayJoin). Khử trùng theo userId —
 *  1 người chỉ tính 1 suất dù vào cả 2 đường. Ban + role bắt buộc
 *  KHÔNG lọc ở đây: chúng áp sau trên pool gộp này (pickWinners loại
 *  ban, filterByRequiredRole lọc role) cho cả 2 nguồn như nhau. */
export function mergeGiveawayEntries(reactionIds: string[], appJoinIds: string[]): string[] {
  const out = new Set<string>();
  for (const id of reactionIds) if (id) out.add(id);
  for (const id of appJoinIds) if (id) out.add(id);
  return [...out];
}

export const GIVEAWAY_MAX_MS = 30 * 24 * 3600 * 1000; // tối đa 30 ngày
const UNIT_MS: Record<string, number> = { s: 1000, m: 60_000, h: 3600_000, d: 86400_000 };

/** Parse thời lượng "30m" | "2h" | "1d12h" | "1h30m" -> mili-giây.
 *  Chuỗi phải được tiêu thụ HẾT bởi các cặp số+đơn vị (s/m/h/d);
 *  tổng > 0 và <= 30 ngày. Sai -> null. */
export function parseGiveawayDuration(raw: string): number | null {
  const text = String(raw || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!text) return null;
  const re = /(\d+)([smhd])/g;
  let total = 0;
  let consumed = "";
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    total += parseInt(m[1], 10) * UNIT_MS[m[2]];
    consumed += m[0];
  }
  if (consumed !== text || total <= 0 || total > GIVEAWAY_MAX_MS) return null;
  return total;
}

/** Chọn ngẫu nhiên `count` người trúng, loại banned + exclude,
 *  không trùng lặp. */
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

export function giveawayWinnersOf(g: { winners: string }): string[] {
  try {
    const a = JSON.parse(g.winners || "[]");
    return Array.isArray(a) ? a.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Bề rộng hiển thị ước lượng của title: emoji custom tính ~2 ô. */
export function giveawayTitleDisplayWidth(s: string): number {
  const text = String(s || "");
  const emojis = text.match(/<a?:[A-Za-z0-9_]+:\d+>/g) || [];
  const rest = text.replace(/<a?:[A-Za-z0-9_]+:\d+>/g, "");
  return emojis.length * 2 + [...rest].length;
}

/** Đệm trái bằng U+2800 để title gần giữa (ưu tiên mobile). */
export function centerGiveawayTitle(raw: string): string {
  const deficit = GIVEAWAY_TITLE_TARGET_WIDTH - giveawayTitleDisplayWidth(raw);
  const pads = Math.max(0, Math.round(deficit / 2));
  return GIVEAWAY_TITLE_PAD_CHAR.repeat(pads) + raw;
}

/** Nội dung dòng "Yêu cầu:" — chỉ gọi khi thật sự có yêu cầu. */
export function giveawayRequirementText(g: { requirement?: string | null; requiredRoleId?: string | null }): string {
  const req = String(g.requirement || "").trim();
  if (req) return req;
  if (g.requiredRoleId) return `Có role <@&${g.requiredRoleId}>`;
  return "Không có";
}

/** Dòng "Người tài trợ:": chữ nhập -> mention người tổ chức. */
export function giveawaySponsorText(g: { sponsor?: string | null; hostId: string }): string {
  const sp = String(g.sponsor || "").trim();
  return sp || `<@${g.hostId}>`;
}

export interface GiveawayEmbedData {
  color: number;
  title: string;
  description: string;
  footer: string;
}

export type GiveawayLike = {
  prize: string;
  winnersCount: number;
  requiredRoleId?: string | null;
  sponsor?: string | null;
  requirement?: string | null;
  hostId: string;
  status: string;
  endsAt: Date | string;
  endedAt?: Date | string | null;
  winners: string;
};

/** Khung embed giveaway theo mẫu Discohook Tín duyệt — bản đang chạy
 *  và bản kết thúc. KHÔNG ảnh/banner ở cả hai bản. */
export function buildGiveawayEmbedData(g: GiveawayLike): GiveawayEmbedData {
  const footer = `Số người chiến thắng: ${g.winnersCount} | Vui lòng tham gia một cách công bằng!`;
  if (g.status !== "ENDED") {
    const sec = Math.floor(new Date(g.endsAt).getTime() / 1000);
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
      footer,
    };
  }
  const endSec = Math.floor(new Date(g.endedAt || g.endsAt).getTime() / 1000);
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
    footer,
  };
}

/** Nội dung tin REPLY chúc mừng vào chính tin giveaway khi kết thúc. */
export function buildGiveawayCongratsContent(winnerIds: string[], prize: string): string {
  const mentions = winnerIds.map((id) => `<@${id}>`).join(", ");
  return `Chúc mừng ${mentions} đã chiến thắng giveaway: ${prize}`;
}

/* ---------------- Lệnh PREFIX họ "p" ----------------
 * pga tạo / prerollga / plistga / pendga / pdelga / pbanga /
 * punbanga / peditga — dùng CHUNG lõi với slash. Parser thuần:
 * không khớp verb -> null (im lặng cho handler khác); đúng verb mà
 * sai/thiếu tham số -> { kind: "help" }.
 * Tạo: pga <thời lượng> [số người trúng] <phần thưởng>
 *      [| yc: <yêu cầu>] [| tt: <nhà tài trợ>] [| role: @Role]
 * Sửa: peditga <id> [w<số người trúng>] [<thời lượng>] [phần thưởng] */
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
  const n = parseInt(t, 10);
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
      winnerCount = Math.max(1, Math.min(20, parseInt(prizeTokens[0], 10)));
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
      else if (key === "role") {
        const rm = value.match(/<@&(\d{5,25})>/) || value.match(/^(\d{5,25})$/);
        if (rm) requiredRoleId = rm[1];
      }
    }
    return { kind: "create", durationMs, winnerCount, prize, requiredRoleId, requirement, sponsor };
  }

  if (verb === "rerollga") {
    const id = tokens.length ? idToken(tokens[0]) : null;
    if (!id) return help;
    const count = tokens.length > 1 && /^\d+$/.test(tokens[1]) ? Math.max(1, Math.min(20, parseInt(tokens[1], 10))) : null;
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
      if (wm && winnerCount === null) {
        winnerCount = Math.max(1, Math.min(20, parseInt(wm[1], 10)));
        i++;
        continue;
      }
      const d = parseGiveawayDuration(t);
      if (d && durationMs === null) {
        durationMs = d;
        i++;
        continue;
      }
      break;
    }
    const prize = tokens.slice(i).join(" ").trim().slice(0, 300) || null;
    if (!prize && winnerCount === null && durationMs === null) return help;
    return { kind: "edit", id, prize, winnerCount, durationMs };
  }

  return null;
}

/** Hướng dẫn khi gõ thiếu/sai tham số lệnh prefix giveaway. */
export function giveawayPrefixUsage(verb: string, prefix: string): string {
  const p = prefix || "p";
  switch (verb) {
    case "ga":
      return `Cách dùng: \`${p}ga <thời lượng> [số người trúng] <phần thưởng> [| yc: yêu cầu] [| tt: nhà tài trợ] [| role: @Role]\`\nVí dụ: \`${p}ga 1d 2 Nitro Basic | yc: Có role VIP | tt: Puni Store\``;
    case "rerollga":
      return `Cách dùng: \`${p}rerollga <id giveaway> [số người quay lại]\``;
    case "endga":
      return `Cách dùng: \`${p}endga <id giveaway>\``;
    case "delga":
      return `Cách dùng: \`${p}delga <id giveaway>\``;
    case "banga":
      return `Cách dùng: \`${p}banga @user [lý do]\``;
    case "unbanga":
      return `Cách dùng: \`${p}unbanga @user\``;
    case "editga":
      return `Cách dùng: \`${p}editga <id> [w<số người trúng>] [<thời lượng mới>] [phần thưởng mới]\``;
    default:
      return `Các lệnh giveaway: \`${p}ga\`, \`${p}rerollga\`, \`${p}listga\`, \`${p}endga\`, \`${p}delga\`, \`${p}banga\`, \`${p}unbanga\`, \`${p}editga\`.`;
  }
}
