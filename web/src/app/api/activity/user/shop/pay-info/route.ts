import { NextRequest, NextResponse } from "next/server";
import { getPuniWebPayInfo } from "@/lib/puni-store-db";
import { getWebDecorPayInfo, webPayShapeFromPremiumInfo } from "@/lib/puni-decor-web";
import { requireWebShopUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/shop/pay-info?code=PUNI... — hướng dẫn
 * thanh toán + trạng thái hiện tại của 1 đơn CỦA CHÍNH KHÁCH
 * (trang mua hàng hỏi lại sau khi tạo đơn và khi khách quay lại
 * đơn đang chờ). Đơn của người khác/không tồn tại = 404 như
 * nhau. Chỉ cửa web (xem _guard).
 */
export async function GET(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  const code = req.nextUrl.searchParams.get("code") || "";
  try {
    const nc = puniUserNotConfigured();
    const info = nc ? null : await getPuniWebPayInfo(gate.user.discordId, code).catch(() => null);
    if (info) return NextResponse.json({ ok: true, ...info });
    /* Đơn thuộc catalog HỢP NHẤT là PremiumOrder ở DB web —
     * đọc qua đường generic của PremiumOrder rồi đổi shape. */
    const prem = await getWebDecorPayInfo(gate.user.discordId, code).catch(() => null);
    if (prem) return NextResponse.json({ ok: true, ...webPayShapeFromPremiumInfo(prem) });
    if (nc) return nc;
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  } catch (e) {
    return puniUserError(e);
  }
}
