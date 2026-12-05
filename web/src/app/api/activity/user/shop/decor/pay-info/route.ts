import { NextRequest, NextResponse } from "next/server";
import { getWebDecorPayInfo } from "@/lib/puni-decor-web";
import { requireWebShopUser } from "../../_guard";
import { puniUserError } from "../../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/shop/decor/pay-info?code=... — trạng
 * thái + dữ kiện thanh toán của 1 đơn decor CỦA CHÍNH KHÁCH
 * (poll trong lúc chờ tiền về). Đơn của người khác = 404.
 */
export async function GET(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  const code = req.nextUrl.searchParams.get("code") || "";
  try {
    const info = await getWebDecorPayInfo(gate.user.discordId, code);
    if (!info) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...info });
  } catch (e) {
    return puniUserError(e);
  }
}
