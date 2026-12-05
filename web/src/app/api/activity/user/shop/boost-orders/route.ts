import { NextRequest, NextResponse } from "next/server";
import { listPuniBoostOrders } from "@/lib/puni-boost";
import { requireWebShopUser } from "../_guard";
import { puniUserError } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/shop/boost-orders — đơn boost của CHÍNH
 * khách (mục Đơn hàng ở /user gộp cùng đơn thường của bot).
 */
export async function GET(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  try {
    const orders = await listPuniBoostOrders(gate.user.discordId);
    return NextResponse.json({ ok: true, orders });
  } catch (e) {
    return puniUserError(e);
  }
}
