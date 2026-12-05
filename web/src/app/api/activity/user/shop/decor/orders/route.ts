import { NextRequest, NextResponse } from "next/server";
import { listWebDecorPendingOrders } from "@/lib/puni-decor-web";
import { requireWebShopUser } from "../../_guard";
import { puniUserError } from "../../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/shop/decor/orders — đơn Trang trí
 * đang CHỜ THANH TOÁN của CHÍNH khách (cho dải đơn chờ ở mục
 * Đơn hàng cửa web: bấm vào là mở lại trang checkout của đơn
 * tới khi hết giờ chờ). Chỉ cửa web (requireWebShopUser).
 */
export async function GET(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  try {
    const orders = await listWebDecorPendingOrders(gate.user.discordId);
    return NextResponse.json({ ok: true, orders });
  } catch (e) {
    return puniUserError(e);
  }
}
