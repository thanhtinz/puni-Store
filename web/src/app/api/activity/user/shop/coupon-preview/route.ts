import { NextRequest, NextResponse } from "next/server";
import { previewPuniCoupon } from "@/lib/puni-store-db";
import { getPuniDiscordIdentity } from "@/lib/puni-discord-user";
import { requireWebShopUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/user/shop/coupon-preview — XEM TRƯỚC mã
 * giảm giá ngay trong FORM MUA (Tín lệnh 2026-12-03 20:30):
 * kiểm đúng luật của lõi áp mã (đối tượng / đang bật / thời
 * hạn / mức đơn tối thiểu / lượt dùng) + tính số tiền giảm
 * cho tổng khách đang chọn trong panel. CHỈ ĐỌC — không giữ
 * lượt, không tạo/ghi đơn; số giảm THẬT chốt ở tầng tạo đơn
 * (buy route áp lại bằng applyPuniCouponToOrder, fail-closed
 * nếu lệch). Cùng cổng phiên web như route buy.
 *
 * Body: { code, totalVnd }
 */
export async function POST(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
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
  try {
    const identity = await getPuniDiscordIdentity(gate.user.discordId).catch(() => null);
    const result = await previewPuniCoupon(
      gate.user.discordId,
      typeof body.code === "string" ? body.code : "",
      totalVnd,
      identity?.roles ?? [],
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return puniUserError(e);
  }
}
