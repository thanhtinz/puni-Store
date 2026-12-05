import { NextRequest, NextResponse } from "next/server";
import { getPuniLeaderboard } from "@/lib/puni-store-db";
import { discordDefaultAvatarUrl, getPuniDiscordIdentity, getPuniRoleVisual, type PuniRoleVisual } from "@/lib/puni-discord-user";
import { computePuniRank } from "@/lib/puni-rank";
import { getSettings } from "@/lib/settings";
import { requireActivityUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/** Số lời gọi Discord đồng thời tối đa khi nạp danh tính top 10:
 *  đủ nhanh (3 đợt cho 10 người) mà không dồn dập Discord API. */
const IDENTITY_CONCURRENCY = 4;

/** Chạy fn trên từng phần tử với tối đa `limit` lời gọi đồng
 *  thời, giữ nguyên thứ tự kết quả. */
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * GET /api/activity/user/leaderboard — BXH chi tiêu cộng đồng bot
 * cho bố cục BỤC VINH DANH (Tín duyệt mockup 2026-11-30): TOP 10
 * theo tổng tiền các đơn đã chốt (định nghĩa tổng chi tiêu giữ
 * nguyên của getPuniLeaderboard) + hạng của chính khách mang
 * phiên. Mỗi dòng top 10 kèm:
 *  - avatar + DECO Discord THẬT của chính khách đó (lib
 *    puni-discord-user, cache danh tính 60 giây — nạp song song
 *    giới hạn 4 để route không chậm); không lấy được danh tính
 *    thì lib tự lùi về avatar mặc định theo ID + deco null, tên
 *    giữ theo dữ liệu shop.
 *  - tên hiển thị: ưu tiên tên Discord THẬT (ghi đè như route
 *    profile), lùi về globalName/username trong DB shop.
 *  - bậc rank theo tổng chi tiêu (lib puni-rank, bộ bậc trong
 *    Setting discord_rank_tiers đọc 1 lần cho cả bảng) + icon
 *    THẬT của role gắn với bậc (tra 1 lần cho mỗi role — map
 *    role guild có cache 10 phút).
 * Dữ liệu công khai kiểu BXH thông thường: không kèm mã đơn /
 * nội dung giao / dữ liệu cá nhân nào khác của người khác.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const [board, settings] = await Promise.all([
      getPuniLeaderboard(10, gate.user.discordId),
      getSettings().catch(() => null),
    ]);
    const tiersRaw = settings?.discord_rank_tiers;
    // Icon role của từng bậc: nhiều khách chung 1 bậc — tra mỗi
    // role đúng 1 lần trong request này.
    const visualByRole = new Map<string, Promise<PuniRoleVisual | null>>();
    const visualFor = (roleId: string | null): Promise<PuniRoleVisual | null> => {
      if (!roleId) return Promise.resolve(null);
      let p = visualByRole.get(roleId);
      if (!p) {
        p = getPuniRoleVisual(roleId).catch(() => null);
        visualByRole.set(roleId, p);
      }
      return p;
    };
    const top = await mapWithConcurrency(board.top, IDENTITY_CONCURRENCY, async (row) => {
      const [identity, rank] = await Promise.all([
        getPuniDiscordIdentity(row.discordId).catch(() => null),
        Promise.resolve(computePuniRank(tiersRaw, Number(row.spentVnd) || 0)),
      ]);
      const tierIcon = await visualFor(rank.tierRoleId);
      return {
        rank: row.rank,
        discordId: row.discordId,
        // Tên Discord thật (nếu lấy được) thắng tên lưu trong DB
        // shop — cùng chuẩn ghi đè của route profile.
        name: identity?.globalName || identity?.username || row.globalName || row.username,
        username: identity?.username || row.username,
        avatarUrl: identity?.avatarUrl ?? discordDefaultAvatarUrl(row.discordId),
        avatarDecorationUrl: identity?.avatarDecorationUrl ?? null,
        tierName: rank.enabled ? rank.tierName : null,
        tierIcon,
        spentVnd: row.spentVnd,
        paidOrderCount: row.paidOrderCount,
        isSelf: row.isSelf,
      };
    });
    // no-store như route profile: deco/avatar của top thay đổi
    // là mở lại phải thấy bản mới, không để lớp HTTP nào giữ cũ.
    return NextResponse.json(
      { ok: true, top, self: board.self },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return puniUserError(e);
  }
}
