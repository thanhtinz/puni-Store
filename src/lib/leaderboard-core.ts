// Lõi THUẦN của Bảng xếp hạng kênh Discord (Tín lệnh 2026-11-30
// 19:06 EST: "Cái bxh vẫn phải gửi đến kênh bxh nha") — ngoài BXH
// trong app /user, bot còn ĐĂNG 1 tin duy nhất lên kênh BXH và SỬA
// đúng tin đó khi dữ liệu đổi (luật sửa-tin-cũ của Tín).
// File này không chạm DB/Discord: parse bậc rank (PORT NGUYÊN
// parseDiscordRankTiers + rankTierForSpend của web — lib
// discord-rank.ts — để bậc hiện trong kênh KHỚP bậc trong app),
// dựng dữ liệu embed, và vân tay (fingerprint) của bảng để tầng
// đồng bộ biết khi nào dữ liệu THẬT SỰ đổi mới sửa tin.
import { createHash } from "crypto";
import { formatVnd, formatVnDateTime } from "./format";

/** Khoá Setting (bảng Setting của bot) chứa ID kênh BXH — admin
 *  đặt trong Mini App admin (khu Góp ý & AI), web ghi vào đúng
 *  bảng Setting này như feedback_channel_id. */
export const LEADERBOARD_CHANNEL_SETTING_KEY = "leaderboard_channel_id";
/** Khoá Setting lưu ID tin BXH đã đăng (tin DUY NHẤT — sửa tin này). */
export const LEADERBOARD_MESSAGE_ID_SETTING_KEY = "leaderboard_message_id";
/** Khoá Setting lưu vân tay dữ liệu của bản BXH đã đăng. */
export const LEADERBOARD_FINGERPRINT_SETTING_KEY = "leaderboard_fingerprint";
/** Khoá Setting chứa JSON bậc rank — BẢN GƯƠNG của setting web
 *  discord_rank_tiers (web ghi gương mỗi lần admin lưu rank;
 *  bot chỉ đọc bản gương này, định dạng y hệt bản gốc). */
export const RANK_TIERS_SETTING_KEY = "rank_tiers";

/** Màu tím thương hiệu Puni — cùng FEEDBACK_EMBED_COLOR. */
export const LEADERBOARD_EMBED_COLOR = 0x7c5cff;

export interface RankTier {
  name: string;
  minSpendVnd: number;
  roleId: string;
}

/** PORT NGUYÊN parseDiscordRankTiers của web (src/lib/discord-rank.ts):
 *  JSON [{name, minSpendVnd, roleId}] — loại dòng bẩn, mốc trùng thì
 *  dòng sau thắng, sắp tăng dần theo mốc. Chuỗi hỏng -> []. */
export function parseRankTiers(raw: string | null | undefined): RankTier[] {
  let arr: unknown;
  try {
    arr = JSON.parse(raw || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  const byMin = new Map<number, RankTier>();
  for (const t of arr as Array<Record<string, unknown> | null>) {
    const name = String(t?.name || "").trim().slice(0, 40);
    const rawMin = t?.minSpendVnd;
    const minSpendVnd = rawMin === null || rawMin === undefined ? NaN : Math.floor(Number(rawMin));
    const roleRaw = String(t?.roleId || "").trim();
    const roleId = /^\d{5,25}$/.test(roleRaw) ? roleRaw : "";
    if (!name || !Number.isFinite(minSpendVnd) || minSpendVnd < 0) continue;
    byMin.set(minSpendVnd, { name, minSpendVnd, roleId });
  }
  return [...byMin.values()].sort((a, b) => a.minSpendVnd - b.minSpendVnd);
}

/** PORT NGUYÊN rankTierForSpend của web: bậc CAO NHẤT có mốc <= chi tiêu. */
export function rankTierForSpend(tiers: RankTier[], spendVnd: number): RankTier | null {
  let cur: RankTier | null = null;
  for (const t of tiers) if (spendVnd >= t.minSpendVnd) cur = t;
  return cur;
}

export interface LeaderboardEntry {
  rank: number;
  discordId: string;
  /** Tên hiển thị (globalName thắng username — cùng chuẩn app). */
  name: string;
  /** Tổng chi tiêu đã chốt (VNĐ, dạng chuỗi số nguyên như DB trả). */
  spentVnd: string;
  /** Tên bậc rank theo chi tiêu; null = rank tắt/chưa đạt bậc nào. */
  tierName: string | null;
}

const PODIUM_MEDALS = ["🥇", "🥈", "🥉"] as const;

/** Một dòng BXH trong embed. Bục 1-2-3: huy chương + in đậm cả
 *  dòng; hạng 4-10: số thứ hạng thường. Có bậc rank thì chèn
 *  "· <bậc>" trước số tiền. */
export function formatLeaderboardLine(entry: LeaderboardEntry): string {
  const money = formatVnd(BigInt(entry.spentVnd || "0"));
  const tier = entry.tierName ? ` · ${entry.tierName}` : "";
  if (entry.rank >= 1 && entry.rank <= 3) {
    return `${PODIUM_MEDALS[entry.rank - 1]} **#${entry.rank} · ${entry.name}**${tier} · **${money}**`;
  }
  return `**${entry.rank}.** ${entry.name}${tier} · ${money}`;
}

export interface LeaderboardEmbedData {
  title: string;
  description: string;
  color: number;
  footerText: string;
}

/** Dựng embed BXH: bục 1-2-3 ở đầu (cách 1 dòng trống), 4-10 nối
 *  tiếp bên dưới. Bảng trống -> câu mời gọi, không để description
 *  rỗng (Discord từ chối embed rỗng). */
export function buildLeaderboardEmbedData(
  entries: LeaderboardEntry[],
  updatedAt: Date,
): LeaderboardEmbedData {
  let description: string;
  if (entries.length === 0) {
    description = "Chưa có khách nào lên bảng — hãy là người đầu tiên! 🛍️";
  } else {
    const podium = entries.filter((e) => e.rank <= 3).map(formatLeaderboardLine);
    const rest = entries.filter((e) => e.rank > 3).map(formatLeaderboardLine);
    description = rest.length ? `${podium.join("\n")}\n\n${rest.join("\n")}` : podium.join("\n");
  }
  return {
    title: "🏆 Bảng xếp hạng chi tiêu — Puni Store",
    description,
    color: LEADERBOARD_EMBED_COLOR,
    footerText: `Cập nhật ${formatVnDateTime(updatedAt)} · Tự động cập nhật khi có thay đổi`,
  };
}

/** Vân tay ổn định của bảng: hash trên đúng dữ liệu SẼ HIỂN THỊ
 *  (hạng, tên, bậc, chi tiêu theo thứ tự) — dữ liệu hiển thị không
 *  đổi thì vân tay không đổi, tầng đồng bộ bỏ qua không sửa tin. */
export function leaderboardFingerprint(entries: LeaderboardEntry[]): string {
  const canonical = entries
    .map((e) => `${e.rank}|${e.discordId}|${e.name}|${e.tierName ?? ""}|${e.spentVnd}`)
    .join("\n");
  return createHash("sha256").update(canonical).digest("hex");
}
