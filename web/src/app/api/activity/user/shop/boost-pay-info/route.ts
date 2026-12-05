import { NextRequest, NextResponse } from "next/server";
import { getPuniBoostPayInfo } from "@/lib/puni-boost";
import { requireWebShopUser } from "../_guard";
import { puniUserError } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/shop/boost-pay-info?code=BST... — trạng
 * thái + hướng dẫn thanh toán của 1 đơn boost CỦA CHÍNH KHÁCH
 * (trang mua hàng poll trong lúc chờ tiền về / chờ boost xong).
 * Đơn đã PAID thì lần đọc này cũng khẽ kích hoạt fulfil phía web.
 */
export async function GET(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  const code = req.nextUrl.searchParams.get("code") || "";
  try {
    const info = await getPuniBoostPayInfo(gate.user.discordId, code);
    if (!info) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...info });
  } catch (e) {
    return puniUserError(e);
  }
}
