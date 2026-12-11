import { NextRequest, NextResponse } from "next/server";
import { createPuniBoostOrder } from "@/lib/puni-boost";
import { fetchDiscordInvitePreviewCached } from "@/lib/discord-invite";
import { getPubLocale } from "@/lib/locale";
import { requireWebShopUser } from "../_guard";
import { puniUserError } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/user/shop/boost-buy — khách mua gói BOOST
 * trên web: tạo đơn boost (DB web, lõi lib/puni-boost) + hướng dẫn
 * thanh toán trực tiếp qua ĐÚNG cổng duy nhất (SePay QR / Boltcoin
 * USDT như đơn web thường). Tiền về -> webhook cổng chốt PAID ->
 * web fulfil qua API Veyra (mua đúng số thiếu; hết thì chuyển
 * SubSavr — kho token đã bỏ). Chỉ cửa web; khách chỉ mua cho
 * chính mình.
 *
 * Body: { packageId, invite, quantity?, payMethod?, network?,
 * couponCode? } — quantity = số GÓI (server nhân tổng boost +
 * tổng tiền ở lib); couponCode = mã giảm giá (kiểm scope BOOST
 * ở lib, trừ vào số phải trả của đơn).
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
    // TRA LẠI INVITE PHÍA SERVER trước khi tạo đơn (Tín lệnh
    // 2026-12-02): form có lớp review hiển thị cho khách tự xác
    // nhận server, nhưng route KHÔNG tin preview của client —
    // tự tra invite công khai của Discord ngay tại đây; link
    // không tra được (sai/hết hạn/mạng) thì chặn tạo đơn luôn
    // (fail-closed: fulfil phía Veyra/SubSavr vẫn kiểm lại lần
    // cuối khi giao, đây là lớp chặn sớm tránh đơn treo tiền).
    // Dùng bản CÓ CACHE: lần tra ở form ngay trước đó thường
    // còn nóng nên bước này gần như không tốn thêm lượt gọi.
    const inviteCheck = await fetchDiscordInvitePreviewCached(String(body.invite || ""), { timeoutMs: 6000 });
    if (!inviteCheck.ok) {
      return NextResponse.json(
        { ok: false, error: "invite_invalid", message: inviteCheck.message },
        { status: 400 },
      );
    }
    const result = await createPuniBoostOrder({
      discordId: gate.user.discordId,
      username: gate.user.username,
      packageId: Number(body.packageId),
      invite: String(body.invite || ""),
      quantity: Number(body.quantity ?? 1),
      payMethod: typeof body.payMethod === "string" ? body.payMethod : null,
      boltcoinNetwork: typeof body.network === "string" ? body.network : null,
      // Tiền tệ hiển thị khách đã chọn (cookie) — PayMeGate tạo
      // order bằng đúng tiền tệ này như đơn catalog.
      displayCurrency: (await getPubLocale().catch(() => null))?.currency ?? null,
      promoCode: typeof body.couponCode === "string" ? body.couponCode : null,
    });
    return NextResponse.json({ ok: true, order: result });
  } catch (e) {
    return puniUserError(e);
  }
}
