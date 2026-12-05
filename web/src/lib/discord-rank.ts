import { prisma } from "./db";
import { getSettings } from "./settings";

/** ================================================================
 *  RANK CHI TIÊU DISCORD (lệnh Tín 2026-11-19; chỉnh 2026-11-20:
 *  rank CHỈ là danh hiệu + role, KHÔNG giảm giá — giảm giá chỉ qua
 *  mã giảm giá + reseller) — CHỈ áp cho kênh Discord, không đụng web/Telegram:
 *   - Admin cấu hình các bậc rank ở /admin/discord (setting
 *     discord_rank_tiers dạng JSON): tên rank, tổng chi tiêu tối
 *     thiểu (VNĐ nguyên), ID role Discord sẽ gắn cho khách đạt rank.
 *   - "Chi tiêu" = tổng tiền các đơn DISCORD ĐÃ THANH TOÁN của đúng
 *     Discord ID đó (trạng thái đã trả tiền: PAID/PENDING/PARTIAL/
 *     DELIVERED/COMPLETED/WARRANTY — AWAITING_PAYMENT chưa trả,
 *     CANCELED/REFUNDED không tính).
 *   - Gắn role do tiến trình bot làm (bot/index.ts gọi
 *     getDiscordRankInfo + allRankRoleIds rồi tự đồng bộ role của
 *     member) — lib này chỉ tính, không gọi Discord API.
 *  Chưa cấu hình bậc nào (mảng rỗng) = hệ thống rank TẮT: không
 *  BXH, không gắn role.
 *  ================================================================ */

export type DiscordRankTier = {
  name: string;
  minSpendVnd: number;
  roleId: string; // ID role Discord, "" = không gắn role
};

export const DISCORD_SPEND_STATUSES = ["PAID", "PENDING", "PARTIAL", "DELIVERED", "COMPLETED", "WARRANTY"] as const;

/** Parse + chuẩn hoá danh sách bậc rank từ setting. Mọi dữ liệu bẩn
 *  (JSON hỏng, thiếu tên, mốc thiếu/không phải số/mốc âm) đều bị loại
 *  ở TẦNG ĐỌC — admin lưu sai cũng không làm bot/web gãy. Mốc 0 HỢP
 *  LỆ: đó là bậc NỀN mọi khách đều đạt (vd "Đồng 0đ" — Tín chốt bộ
 *  bậc khởi điểm 2026-11-30). Trả danh sách tăng dần theo mốc. */
export function parseDiscordRankTiers(raw: string | null | undefined): DiscordRankTier[] {
  let arr: any;
  try { arr = JSON.parse(raw || "[]"); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  const byMin = new Map<number, DiscordRankTier>();
  for (const t of arr) {
    const name = String(t?.name || "").trim().slice(0, 40);
    const rawMin = t?.minSpendVnd;
    const minSpendVnd = rawMin === null || rawMin === undefined ? NaN : Math.floor(Number(rawMin));
    const roleRaw = String(t?.roleId || "").trim();
    const roleId = /^\d{5,25}$/.test(roleRaw) ? roleRaw : "";
    if (!name || !Number.isFinite(minSpendVnd) || minSpendVnd < 0) continue;
    byMin.set(minSpendVnd, { name, minSpendVnd, roleId }); // cùng mốc: dòng sau thắng
  }
  return [...byMin.values()].sort((a, b) => a.minSpendVnd - b.minSpendVnd);
}

/** Bậc rank của một mức chi tiêu: bậc CAO NHẤT có mốc <= chi tiêu. */
export function rankTierForSpend(tiers: DiscordRankTier[], spendVnd: number): DiscordRankTier | null {
  let cur: DiscordRankTier | null = null;
  for (const t of tiers) if (spendVnd >= t.minSpendVnd) cur = t;
  return cur;
}

/** Bậc tiếp theo chưa đạt (để hiện tiến độ), null nếu đã cao nhất. */
export function nextTierForSpend(tiers: DiscordRankTier[], spendVnd: number): DiscordRankTier | null {
  return tiers.find((t) => spendVnd < t.minSpendVnd) || null;
}

/** Mọi role ID đã cấu hình cho rank (bot dùng để gỡ role cũ khi đổi bậc). */
export function allRankRoleIds(tiers: DiscordRankTier[]): string[] {
  return [...new Set(tiers.map((t) => t.roleId).filter(Boolean))];
}

/** Tổng chi tiêu Discord ĐÃ THANH TOÁN của một Discord ID (VNĐ). */
export async function getDiscordSpendVnd(discordId: string): Promise<number> {
  if (!discordId) return 0;
  const agg = await prisma.premiumOrder.aggregate({
    where: { source: "DISCORD", discordUserId: discordId, status: { in: [...DISCORD_SPEND_STATUSES] } },
    _sum: { total: true },
  });
  return agg._sum.total ?? 0;
}

export type DiscordRankInfo = {
  tiers: DiscordRankTier[];
  spendVnd: number;
  tier: DiscordRankTier | null;
  nextTier: DiscordRankTier | null;
};

export async function getDiscordRankInfo(discordId: string, settings?: Record<string, string>): Promise<DiscordRankInfo> {
  const s = settings || (await getSettings());
  const tiers = parseDiscordRankTiers(s.discord_rank_tiers);
  const spendVnd = await getDiscordSpendVnd(discordId);
  return { tiers, spendVnd, tier: rankTierForSpend(tiers, spendVnd), nextTier: nextTierForSpend(tiers, spendVnd) };
}

export type DiscordLeaderboardRow = {
  discordId: string;
  name: string;
  spendVnd: number;
  orders: number;
  tier: DiscordRankTier | null;
};

/** Bảng xếp hạng chi tiêu Discord: tổng tiền đã trả giảm dần. */
export async function getDiscordLeaderboard(limit = 10, settings?: Record<string, string>): Promise<DiscordLeaderboardRow[]> {
  const s = settings || (await getSettings());
  const tiers = parseDiscordRankTiers(s.discord_rank_tiers);
  const grouped = await prisma.premiumOrder.groupBy({
    by: ["discordUserId"],
    where: { source: "DISCORD", discordUserId: { not: null }, status: { in: [...DISCORD_SPEND_STATUSES] } },
    _sum: { total: true },
    _count: { _all: true },
    orderBy: { _sum: { total: "desc" } },
    take: Math.max(1, Math.min(50, limit)),
  });
  const rows: DiscordLeaderboardRow[] = [];
  for (const g of grouped) {
    if (!g.discordUserId) continue;
    const latest = await prisma.premiumOrder.findFirst({
      where: { source: "DISCORD", discordUserId: g.discordUserId },
      orderBy: { id: "desc" },
      select: { discordName: true },
    });
    const spendVnd = g._sum.total ?? 0;
    rows.push({ discordId: g.discordUserId, name: latest?.discordName || "", spendVnd, orders: g._count._all, tier: rankTierForSpend(tiers, spendVnd) });
  }
  return rows;
}

/** Thứ hạng của một khách trong BXH (1 = cao nhất); 0 nếu chưa có chi tiêu. */
export async function getDiscordRankPosition(discordId: string): Promise<number> {
  const mine = await getDiscordSpendVnd(discordId);
  if (mine <= 0) return 0;
  const grouped = await prisma.premiumOrder.groupBy({
    by: ["discordUserId"],
    where: { source: "DISCORD", discordUserId: { not: null }, status: { in: [...DISCORD_SPEND_STATUSES] } },
    _sum: { total: true },
  });
  return grouped.filter((g) => (g._sum.total ?? 0) > mine).length + 1;
}
