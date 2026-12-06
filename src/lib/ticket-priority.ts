// Ưu tiên ticket theo RANK của khách (Tín lệnh 2026-11-30 19:07:
// "Ticket sẽ ưu tiên theo mức rank, rank cao thì ticket sẽ nhảy lên
// trước"). Module THUẦN — không chạm Discord gateway hay DB, để test
// harness kiểm được từng chữ; phần đọc DB + gọi API nằm ở ticket.ts.
//
// RANK dùng ĐÚNG nguồn web/bot đang dùng chung:
//  - Bộ bậc: Setting `discord_rank_tiers` (JSON [{name, minSpendVnd,
//    roleId}]) — parser dưới đây port NGUYÊN parseDiscordRankTiers
//    của web (src/lib/discord-rank.ts): loại dòng bẩn ở tầng đọc,
//    mốc 0 hợp lệ (bậc nền "Đồng 0đ"), trùng mốc thì dòng sau thắng,
//    trả danh sách tăng dần theo mốc. Mảng rỗng = rank TẮT.
//  - Tổng chi tiêu: SUM(PremiumOrder.total) của khách trong DB
//    WEB (đơn nguồn DISCORD theo discordUserId), trạng thái được
//    tính = DISCORD_SPEND_STATUSES của web — tầng đọc nằm ở
//    lib/ticket.ts + lib/web-catalog (module này chỉ tính thuần).
//  - Rank của khách = bậc CAO NHẤT có mốc <= tổng chi tiêu.

/** Khoá Setting chứa bộ bậc rank (dùng chung với web). */
export const RANK_TIERS_SETTING_KEY = "discord_rank_tiers";

/** Trạng thái PremiumOrder (DB web) được tính vào tổng chi tiêu
 *  rank — port nguyên DISCORD_SPEND_STATUSES của web
 *  (src/lib/discord-rank.ts): đơn Discord ĐÃ TRẢ TIỀN gồm cả
 *  PENDING (đang xử lý qua nhà cung cấp) + WARRANTY (đang bảo
 *  hành); AWAITING_PAYMENT chưa trả nên không tính. Tầng đọc DB
 *  web dùng bản sao của danh sách này ở lib/web-catalog
 *  (WEB_DISCORD_SPEND_STATUSES) — sửa thì sửa cả hai cho khớp. */
export const RANK_SPEND_STATUSES = ["PAID", "PENDING", "PARTIAL", "DELIVERED", "COMPLETED", "WARRANTY"] as const;

export interface RankTierDef {
  name: string;
  minSpendVnd: number;
  roleId: string; // ID role Discord, "" = không gắn role
}

/** Parse + chuẩn hoá danh sách bậc rank từ setting — port nguyên
 *  parser của web: dữ liệu bẩn (JSON hỏng, thiếu tên, mốc thiếu/
 *  không phải số/mốc âm) bị loại ở tầng đọc; mốc 0 HỢP LỆ. */
export function parseRankTiers(raw: string | null | undefined): RankTierDef[] {
  let arr: unknown;
  try {
    arr = JSON.parse(raw || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  const byMin = new Map<number, RankTierDef>();
  for (const t of arr as Array<Record<string, unknown> | null>) {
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

/** Chỉ số bậc (0 = thấp nhất) của một mức chi tiêu; -1 = chưa đạt
 *  bậc nào (hoặc rank tắt). Bậc = bậc CAO NHẤT có mốc <= chi tiêu. */
export function rankTierIndexForSpend(tiers: readonly RankTierDef[], spendVnd: number): number {
  let idx = -1;
  for (let i = 0; i < tiers.length; i++) if (spendVnd >= tiers[i].minSpendVnd) idx = i;
  return idx;
}

export interface OpenerRankInfo {
  /** Có ít nhất 1 bậc được cấu hình (false = hệ thống rank tắt). */
  enabled: boolean;
  /** Tên bậc hiện tại; null = chưa đạt bậc nào / rank tắt. */
  tierName: string | null;
  /** Chỉ số bậc (0 = thấp nhất); -1 = chưa có bậc. Dùng để sắp xếp. */
  tierIndex: number;
  /** Tổng số bậc đang cấu hình. */
  tierCount: number;
  /** Thuộc nhóm bậc cao được gắn nhãn "Ưu tiên" (2 bậc cao nhất,
   *  không bao giờ là bậc nền thấp nhất). */
  priority: boolean;
  /** Tổng chi tiêu đã chốt dùng để tính rank (VNĐ). */
  spendVnd: number;
}

/** Tính rank của người mở ticket từ bộ bậc + tổng chi tiêu. Hàm thuần. */
export function computeOpenerRank(tiers: readonly RankTierDef[], spendVnd: number): OpenerRankInfo {
  const spend = Math.max(0, Math.floor(Number(spendVnd) || 0));
  const tierIndex = rankTierIndexForSpend(tiers, spend);
  const tierCount = tiers.length;
  return {
    enabled: tierCount > 0,
    tierName: tierIndex >= 0 ? tiers[tierIndex].name : null,
    tierIndex,
    tierCount,
    priority: tierIndex >= Math.max(1, tierCount - 2),
    spendVnd: spend,
  };
}

/** Giá trị hiện ở field "Rank của khách" trong tin mở ticket.
 *  Trả null khi rank TẮT (không hiện field — không bịa thông tin). */
export function buildRankFieldValue(info: OpenerRankInfo): string | null {
  if (!info.enabled) return null;
  if (!info.tierName) return "Chưa có rank";
  return info.priority ? `**${info.tierName}** ⭐ Ưu tiên` : `**${info.tierName}**`;
}

// ---------- Sắp xếp hàng đợi ticket ----------

export interface PriorityTicketRow {
  channelId: string;
  /** Chỉ số bậc rank của người mở (-1 = thấp nhất/chưa có). */
  rankIndex: number;
  /** Thời điểm mở ticket. */
  createdAt: Date | string | number;
  /** Số ticket (ổn định thứ tự khi trùng cả rank lẫn giờ mở). */
  number: number;
}

function timeOf(v: Date | string | number): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") return v;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : 0;
}

/** So sánh ưu tiên: rank CAO trước; cùng rank thì mở TRƯỚC trước;
 *  trùng nữa thì số ticket nhỏ trước. */
export function compareTicketPriority(a: PriorityTicketRow, b: PriorityTicketRow): number {
  if (a.rankIndex !== b.rankIndex) return b.rankIndex - a.rankIndex;
  const dt = timeOf(a.createdAt) - timeOf(b.createdAt);
  if (dt !== 0) return dt;
  return a.number - b.number;
}

/** Sắp xếp danh sách ticket đang mở theo ưu tiên (không sửa mảng gốc). */
export function sortTicketsByPriority<T extends PriorityTicketRow>(rows: readonly T[]): T[] {
  return [...rows].sort(compareTicketPriority);
}

export interface CategoryChannelSlot {
  channelId: string;
  position: number;
}

/**
 * Lập thứ tự mong muốn cho MỌI kênh con trong category chứa ticket:
 *   1) Kênh ticket ĐANG MỞ — sắp theo ưu tiên rank (cao trước, cùng
 *      rank theo giờ mở);
 *   2) Kênh ticket ĐÃ ĐÓNG còn tồn tại — giữ nguyên thứ tự tương đối
 *      hiện tại (nằm sau hàng đợi đang mở);
 *   3) Kênh khác (không phải ticket) — giữ nguyên thứ tự tương đối.
 * `current` là các kênh con hiện tại (bất kỳ thứ tự đầu vào — hàm tự
 * xếp theo position). Ticket mở không còn kênh trong category (đã bị
 * xoá tay) bị bỏ qua. Trả mảng channelId theo thứ tự mong muốn; tầng
 * gọi so với thứ tự hiện tại, chỉ gọi API khi KHÁC.
 */
export function planCategoryOrder(
  current: readonly CategoryChannelSlot[],
  openRows: readonly PriorityTicketRow[],
  closedChannelIds: ReadonlySet<string>,
): string[] {
  const ordered = [...current].sort((a, b) => a.position - b.position);
  const present = new Set(ordered.map((c) => c.channelId));
  const openSorted = sortTicketsByPriority(openRows.filter((r) => present.has(r.channelId)));
  const openIds = new Set(openSorted.map((r) => r.channelId));
  const head = openSorted.map((r) => r.channelId);
  const closed = ordered
    .map((c) => c.channelId)
    .filter((id) => !openIds.has(id) && closedChannelIds.has(id));
  const rest = ordered
    .map((c) => c.channelId)
    .filter((id) => !openIds.has(id) && !closedChannelIds.has(id));
  return [...head, ...closed, ...rest];
}

/** Hai thứ tự kênh có giống hệt nhau không (để khỏi gọi API thừa). */
export function channelOrdersEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
