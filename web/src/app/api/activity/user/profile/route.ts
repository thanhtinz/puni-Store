import { NextRequest, NextResponse } from "next/server";
import { getPuniSelfProfile, getPuniSelfSavings } from "@/lib/puni-store-db";
import { getPuniDiscordIdentity, getPuniRoleVisual } from "@/lib/puni-discord-user";
import { getStoredPuniProfileEffectRender } from "@/lib/puni-profile-effect";
import { computePuniRank } from "@/lib/puni-rank";
import { getSettings } from "@/lib/settings";
import { requireActivityUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/profile — hồ sơ Mini App của CHÍNH khách
 * mang phiên:
 *  - profile: DiscordUser trong DB bot (ngày bot ghi nhận lần
 *    đầu) + thống kê của chính họ — CHỈ 2 số: tổng số đơn (mọi
 *    trạng thái) và tổng chi tiêu đã chốt (Tín lệnh 2026-11-30:
 *    bỏ hẳn số đơn thành công khỏi bề mặt API người dùng); TÊN
 *    hiển thị + username
 *    luôn ghi đè bằng dữ liệu Discord thật (khối discord bên
 *    dưới) vì tên lưu trong DB/phiên có thể cũ/sai. Khách chưa
 *    từng có dòng trong DB bot -> hồ sơ rỗng dựng từ phiên
 *    (không bịa số).
 *  - discord: avatar + banner THẬT từ Discord API (token bot phía
 *    server, cache danh tính 60 giây — lib/puni-discord-user) +
 *    avatarDecorationUrl = ảnh DECO khách đang đeo (CDN
 *    avatar-decoration-presets, null khi không đeo — Tín lệnh
 *    2026-11-30); role ID guild
 *    dùng nội bộ để tính lượt pick, còn `roles` (tên + màu, bỏ
 *    @everyone) trả ra để hồ sơ hiện chip role của chính khách
 *    (Tín lệnh 2026-11-30).
 *  - rank: rank chi tiêu theo cơ chế bot cũ (bậc admin cấu hình ở
 *    Setting discord_rank_tiers, chi tiêu = đơn đã chốt trong DB
 *    bot) — lib/puni-rank; kèm tierIcon/nextTierIcon = icon THẬT
 *    của role gắn với bậc (CDN role-icons / unicode_emoji qua
 *    lib/puni-discord-user), null khi bậc chưa gắn role hoặc role
 *    không có icon.
 *  - savings: TIỀN TIẾT KIỆM của chính khách (số dư
 *    DiscordUser.savingsVnd + lần cộng gần nhất từ SavingsLog —
 *    hạ tầng phía bot đang dựng; chưa có dữ liệu/bảng thì 0đ +
 *    lịch sử rỗng, getPuniSelfSavings tự fail-closed).
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const discordId = gate.user.discordId;
    const [self, identity, settings, savings, profileEffect] = await Promise.all([
      getPuniSelfProfile(discordId),
      getPuniDiscordIdentity(discordId),
      getSettings().catch(() => null),
      getPuniSelfSavings(discordId),
      // Hiệu ứng hồ sơ: cache bắt tại OAuth callback (bot token
      // bị Discord chặn ở endpoint profile) — chưa từng bắt
      // được thì null sạch, UI không phủ lớp hiệu ứng.
      getStoredPuniProfileEffectRender(discordId),
    ]);
    const profile = self ?? {
      id: discordId,
      username: gate.user.username,
      globalName: null,
      memberSince: null,
      orderCount: 0,
      spentVnd: "0",
    };
    // TÊN HIỂN THỊ + USERNAME: chuẩn là dữ liệu Discord THẬT mới
    // nhất (GET /users/{id} ở lib/puni-discord-user) — tên lưu
    // trong DB bot (DiscordUser do bot ghi lúc tạo đơn) và tên
    // trong phiên (user bóng web) đều có thể cũ/sai (sự cố tên
    // "probe-prefix" Tín báo 2026-11-30: DB web giữ tên rác của
    // một lần probe cũ, phiên ký theo tên đó rồi tự giữ mãi).
    // Lấy được từ Discord thì GHI ĐÈ cả hai trường; Discord lỗi
    // (identity.username null) mới giữ giá trị cũ làm dự phòng.
    if (identity.username) {
      profile.username = identity.username;
      profile.globalName = identity.globalName;
    }
    const rank = computePuniRank(settings?.discord_rank_tiers, Number(profile.spentVnd) || 0);
    // ICON RANK = ĐÚNG ICON CỦA ROLE Discord gắn với bậc (Tín
    // lệnh 2026-11-30): bậc có roleId -> tra role trong guild,
    // có icon ảnh thì URL CDN role-icons, có unicode_emoji thì
    // emoji đó; bậc chưa gắn role / role không icon -> null (UI
    // lùi về icon medal mặc định). Rank kế cũng tra sẵn để thẻ
    // rank hiện icon ở dòng "lên rank X".
    const [tierIcon, nextTierIcon] = await Promise.all([
      rank.tierRoleId ? getPuniRoleVisual(rank.tierRoleId) : Promise.resolve(null),
      rank.nextTierRoleId ? getPuniRoleVisual(rank.nextTierRoleId) : Promise.resolve(null),
    ]);
    // no-store tường minh: hồ sơ (gồm deco đang đeo) không được
    // lớp HTTP nào giữ bản cũ — khách đổi deco là mở lại phải
    // thấy bản mới (Tín báo 2026-11-30).
    return NextResponse.json({
      ok: true,
      profile,
      discord: { avatarUrl: identity.avatarUrl, bannerUrl: identity.bannerUrl, avatarDecorationUrl: identity.avatarDecorationUrl, displayNameStyle: identity.displayNameStyle, roles: identity.guildRoles },
      profileEffect,
      rank: { ...rank, tierIcon, nextTierIcon },
      savings,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return puniUserError(e);
  }
}
