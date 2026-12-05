import { nextTierForSpend, parseDiscordRankTiers, rankTierForSpend } from "./discord-rank";

/**
 * RANK CHI TIÊU cho Mini App người dùng (/user) của bot Puni Store
 * — port NGUYÊN cơ chế rank của bot cũ (kiểm kê B17 + lib cũ
 * src/lib/discord-rank.ts):
 *  - Bậc rank do ADMIN cấu hình ĐỘNG trong Setting web
 *    `discord_rank_tiers` (JSON [{name, minSpendVnd, roleId}], tối
 *    đa 50 bậc) — đọc bằng ĐÚNG parser của lib cũ
 *    (parseDiscordRankTiers: loại dòng bẩn, sắp tăng dần theo mốc,
 *    trùng mốc thì dòng sau thắng). Mảng rỗng = rank TẮT.
 *  - Rank của khách = bậc CAO NHẤT có mốc <= tổng chi tiêu
 *    (rankTierForSpend), bậc kế tiếp = bậc đầu tiên có mốc > chi
 *    tiêu (nextTierForSpend) — dùng lại nguyên 2 hàm của lib cũ.
 *  - Rank CHỈ là danh hiệu (+ role phía bot), KHÔNG giảm giá
 *    (luật cứng 2026-11-20).
 * Khác bản cũ ở NGUỒN CHI TIÊU: bản cũ cộng từ PremiumOrder phía
 * web; bot mới cộng từ Order trong DB puni_store của CHÍNH khách,
 * chỉ đơn ĐÃ CHỐT (PAID/DELIVERED/COMPLETED — cùng tập trạng thái
 * của getPuniSelfProfile trong lib/puni-store-db).
 *
 * TIẾN ĐỘ: theo đúng thẻ thành viên cũ (lib/member-card +
 * discord-profile): thanh tiến độ = tỉ lệ chi tiêu trên MỐC TIẾP
 * THEO (demo đã duyệt của Tín: chi tiêu 2.480.000đ, mốc kế
 * 3.000.000đ -> 82,7%); đã ở bậc cao nhất -> đầy thanh (1).
 */

export type PuniRankView = {
  /** Có ít nhất 1 bậc được cấu hình (false = hệ thống rank tắt). */
  enabled: boolean;
  /** Tên rank hiện tại; null = chưa đạt bậc đầu tiên. */
  tierName: string | null;
  /** Mốc chi tiêu của rank hiện tại (VNĐ); null khi chưa có rank. */
  tierMinVnd: number | null;
  /** ID role Discord gắn với rank hiện tại ("" ở cấu hình = null)
   *  — route profile dùng để lấy ĐÚNG icon của role đó (Tín lệnh
   *  2026-11-30). */
  tierRoleId: string | null;
  /** Tên rank tiếp theo; null khi đã cao nhất hoặc rank tắt. */
  nextTierName: string | null;
  /** ID role Discord gắn với rank tiếp theo (null như trên). */
  nextTierRoleId: string | null;
  /** Mốc chi tiêu của rank tiếp theo (VNĐ). */
  nextTierMinVnd: number | null;
  /** Số tiền còn thiếu để lên rank tiếp theo (VNĐ). */
  remainVnd: number | null;
  /** Tiến độ 0..1 tới mốc tiếp theo (1 = rank cao nhất). */
  progressPct: number;
  /** Đang ở rank cao nhất (có rank và không còn bậc trên). */
  maxRank: boolean;
  /** Tổng chi tiêu đã chốt dùng để tính rank (VNĐ). */
  spendVnd: number;
};

/** Tính rank từ JSON setting thô + tổng chi tiêu. Hàm thuần —
 *  test trực tiếp không cần DB. */
export function computePuniRank(rawTiers: string | null | undefined, spendVnd: number): PuniRankView {
  const spend = Math.max(0, Math.floor(Number(spendVnd) || 0));
  const tiers = parseDiscordRankTiers(rawTiers);
  if (!tiers.length) {
    return {
      enabled: false, tierName: null, tierMinVnd: null, tierRoleId: null,
      nextTierName: null, nextTierRoleId: null, nextTierMinVnd: null, remainVnd: null,
      progressPct: 0, maxRank: false, spendVnd: spend,
    };
  }
  const tier = rankTierForSpend(tiers, spend);
  const next = nextTierForSpend(tiers, spend);
  return {
    enabled: true,
    tierName: tier?.name ?? null,
    tierMinVnd: tier?.minSpendVnd ?? null,
    tierRoleId: tier?.roleId || null,
    nextTierName: next?.name ?? null,
    nextTierRoleId: next?.roleId || null,
    nextTierMinVnd: next?.minSpendVnd ?? null,
    remainVnd: next ? Math.max(0, next.minSpendVnd - spend) : null,
    progressPct: next ? Math.min(1, spend / next.minSpendVnd) : 1,
    maxRank: !!tier && !next,
    spendVnd: spend,
  };
}
