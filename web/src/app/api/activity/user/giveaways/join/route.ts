import { NextRequest, NextResponse } from "next/server";
import { joinPuniGiveaway } from "@/lib/puni-store-db";
import { getPuniDiscordIdentity } from "@/lib/puni-discord-user";
import { blockWebDoor, requireActivityUser } from "../../_guard";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/** Ánh xạ lý do chặn join -> HTTP status (message là MÃ ổn định
 *  để UI dịch sang tiếng Việt; không lộ chi tiết nội bộ). */
const REASON_STATUS: Record<string, number> = {
  not_found: 404,
  ended: 409,
  banned: 403,
  role_required: 403,
  not_ready: 503,
};

/**
 * POST /api/activity/user/giveaways/join { giveawayId } — tham
 * gia giveaway NGAY trong Mini App (giai đoạn 2, Tín lệnh
 * 2026-11-30). Người tham gia CHỈ lấy từ phiên Activity — body
 * không có trường định danh nào được tin (không join hộ được).
 * Ghi GiveawayJoin source 'APP' phía DB bot; bot gộp nguồn này
 * với reaction khi quay. Cổng ban/role/hạn chạy ở lib
 * (joinPuniGiveaway) theo đúng cơ chế giveaway của bot.
 */
export async function POST(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const blocked = await blockWebDoor(req);
  if (blocked) return blocked;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const body = (await req.json().catch(() => null)) as { giveawayId?: unknown } | null;
    const giveawayId = typeof body?.giveawayId === "string" ? body.giveawayId : "";
    if (!giveawayId) {
      return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
    }
    const identity = await getPuniDiscordIdentity(gate.user.discordId);
    const r = await joinPuniGiveaway(gate.user.discordId, giveawayId, identity.roles);
    if (!r.ok) {
      return NextResponse.json({ ok: false, error: r.reason }, { status: REASON_STATUS[r.reason] ?? 400 });
    }
    return NextResponse.json({ ok: true, joined: true, alreadyJoined: r.alreadyJoined });
  } catch (e) {
    return puniUserError(e);
  }
}
