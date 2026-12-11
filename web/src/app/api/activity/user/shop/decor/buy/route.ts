import { NextRequest, NextResponse } from "next/server";
import { buyWebDecorOrder } from "@/lib/puni-decor-web";
import type { DirectMethodId } from "@/lib/purchase";
import { requireWebShopUser } from "../../_guard";
import { puniUserError } from "../../../_shared";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/user/shop/decor/buy — khách mua 1 món TRANG
 * TRÍ trên web: tạo đơn Discord trực tiếp (PremiumOrder + phiên
 * thanh toán SePay/Boltcoin qua hệ purchase — ĐÚNG luồng đơn
 * Discord đã sống, giao qua fulfillDiscordOrder/SubSavr). Kiểm
 * gói ↔ sản phẩm ↔ bộ sưu tập fail-closed ở lib puni-decor-web.
 * Chỉ cửa web; khách chỉ mua cho chính mình (ID từ phiên).
 *
 * Body: { variantId, qty?, method?, couponCode? } — method:
 * SEPAY | BOLTCOIN. method VẮNG (form mua web mới) = tạo đơn
 * CHƯA chọn cổng, khách chọn ở màn thanh toán (route pay-method);
 * method có mặt (giỏ hàng/luồng cũ) = tạo phiên thanh toán ngay
 * như trước. couponCode = mã giảm giá (chỉ đường không-method;
 * kiểm scope DECOR/kênh DISCORD ở lib discord-shop).
 */
export async function POST(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Body không hợp lệ." }, { status: 400 });
  }
  try {
    const method: DirectMethodId | undefined = body.method === "BOLTCOIN" ? "BOLTCOIN" : body.method === "SEPAY" ? "SEPAY" : undefined;
    const result = await buyWebDecorOrder({
      discordId: gate.user.discordId,
      username: gate.user.username,
      variantId: Number(body.variantId),
      qty: Number(body.qty ?? 1),
      method,
      network: typeof body.network === "string" ? body.network : null,
      promoCode: typeof body.couponCode === "string" ? body.couponCode : null,
    });
    return NextResponse.json({ ok: true, order: result });
  } catch (e) {
    return puniUserError(e);
  }
}
