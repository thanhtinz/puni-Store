import { NextRequest, NextResponse } from "next/server";
import { checkPromo, type PromoScope } from "@/lib/promo";
import { requireWebShopUser } from "../_guard";
import { puniUserError } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/user/shop/promo-preview — XEM TRƯỚC mã
 * giảm giá của kho MÃ WEB (bảng DiscountCode) trong FORM MUA
 * BOOST / TRANG TRÍ (Tín lệnh 2026-12-04: form mua 2 họ này
 * phải có hàng mã như Premium). Khác coupon-preview (coupon
 * của bot, chỉ áp đơn catalog): route này kiểm bằng checkPromo
 * — ĐÚNG engine sẽ chốt ở tầng tạo đơn (createPuniBoostOrder
 * scope BOOST/kênh WEB; createDiscordPendingOrder scope
 * DECOR/kênh DISCORD — đơn decor web chạy qua lõi Discord nên
 * mã của nó thuộc kênh DISCORD theo luật tách kênh).
 * CHỈ ĐỌC — không ghi nhận lượt; số giảm THẬT chốt ở tầng
 * tạo đơn (fail-closed nếu mã đổi trạng thái giữa preview và
 * tạo đơn).
 *
 * Phiên: khách CHƯA đăng nhập bấm áp mã nhận 401 kèm message
 * mời đăng nhập (panel tự mở popup đăng nhập); phiên không
 * phải cửa web nhận 403 kèm message rõ — không trả mã lỗi thô
 * no_session/web_door_required như các route mua.
 *
 * Body: { code, totalVnd, scope: "BOOST" | "DECOR" }
 */
export async function POST(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) {
    const status = gate.res.status;
    return NextResponse.json(
      {
        ok: false,
        error: status === 401 ? "Bạn cần đăng nhập để áp mã giảm giá." : "Mã giảm giá chỉ áp dụng khi mua trực tiếp trên website.",
      },
      { status },
    );
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Body không hợp lệ." }, { status: 400 });
  }
  const totalVnd = Number(body.totalVnd);
  if (!Number.isFinite(totalVnd) || totalVnd <= 0 || totalVnd > 1_000_000_000_000) {
    return NextResponse.json({ ok: false, error: "Tổng tiền không hợp lệ." }, { status: 400 });
  }
  const scope: PromoScope | null = body.scope === "BOOST" ? "BOOST" : body.scope === "DECOR" ? "DECOR" : null;
  if (!scope) {
    return NextResponse.json({ ok: false, error: "Phạm vi mã không hợp lệ." }, { status: 400 });
  }
  try {
    const promo = await checkPromo(
      typeof body.code === "string" ? body.code : "",
      scope,
      Math.floor(totalVnd),
      scope === "BOOST" ? "WEB" : "DISCORD",
    );
    if (!promo) {
      return NextResponse.json({ ok: false, error: "Chưa nhập mã giảm giá." }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      couponCode: promo.row.code,
      discountVnd: promo.discount,
      totalVnd: Math.floor(totalVnd),
      payableVnd: Math.floor(totalVnd) - promo.discount,
    });
  } catch (e) {
    return puniUserError(e);
  }
}
