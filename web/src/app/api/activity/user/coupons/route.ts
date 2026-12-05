import { NextRequest, NextResponse } from "next/server";
import { listPuniAwaitingOrderCodes, listPuniMyCoupons } from "@/lib/puni-store-db";
import { getPuniDiscordIdentity } from "@/lib/puni-discord-user";
import { requireActivityUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/coupons — "Mã giảm giá của tôi": các mã
 * khách ĐƯỢC dùng (PUBLIC + ROLE khớp role hiện tại trong guild +
 * USER được chỉ định đích danh; PRIVATE không bao giờ xuất hiện)
 * kèm danh sách mã đơn đang chờ thanh toán của chính khách để nút
 * "Dùng" áp thẳng. Role lấy từ dữ liệu member Discord — cùng
 * nguồn với hồ sơ/chip role (puni-discord-user).
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const identity = await getPuniDiscordIdentity(gate.user.discordId);
    const [coupons, awaitingOrders] = await Promise.all([
      listPuniMyCoupons(gate.user.discordId, identity.roles),
      listPuniAwaitingOrderCodes(gate.user.discordId),
    ]);
    return NextResponse.json({ ok: true, coupons, awaitingOrders });
  } catch (e) {
    return puniUserError(e);
  }
}
