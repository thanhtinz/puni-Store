import { NextRequest, NextResponse } from "next/server";
import { selectPuniWebPayMethod } from "@/lib/puni-store-db";
import { isPuniBoostCode, selectPuniBoostPayMethod } from "@/lib/puni-boost";
import { selectWebDecorPayMethod, webPayShapeFromPremiumInfo } from "@/lib/puni-decor-web";
import { getPubLocale } from "@/lib/locale";
import { requireWebShopUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/user/shop/pay-method — CHỌN CỔNG Ở MÀN
 * THANH TOÁN (Tín lệnh 2026-12-02): form mua không chọn cổng
 * nữa; đơn tạo xong (AWAITING_PAYMENT, chưa chọn cổng) khách mới
 * chọn cổng ở màn thanh toán — route này khởi tạo thanh toán của
 * ĐÚNG cổng đó ngay (SePay: nội dung CK = mã đơn; Boltcoin: yêu
 * cầu USDT; PayMeGate: order hosted) và trả về ĐÚNG shape của
 * pay-info GET tương ứng để client thay panel ngay. Đổi cổng khi
 * đơn còn chờ thanh toán: gọi lại với method khác; chọn lại cùng
 * cổng thì lib dùng lại artefacts đã lưu, không tạo trùng.
 *
 * Body: { code, kind: "catalog" | "boost" | "decor", method,
 * network? } — kind do client đang xem đơn nào quyết định (mã
 * PUNI của catalog và decor nằm ở 2 DB khác nhau nên không suy
 * từ mã được); lib vẫn tự kiểm đơn thuộc CHÍNH khách của phiên.
 * Decor nhận SEPAY/BOLTCOIN (kênh Discord) + PAYMEGATE (nối
 * 2026-12-03 qua phiên PurchasePayment).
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
  const code = typeof body.code === "string" ? body.code : "";
  const method = typeof body.method === "string" ? body.method.toUpperCase() : "";
  const network = typeof body.network === "string" ? body.network : null;
  if (method !== "SEPAY" && method !== "BOLTCOIN" && method !== "PAYMEGATE") {
    return NextResponse.json({ ok: false, error: "invalid_method", message: "Cổng thanh toán không hợp lệ." }, { status: 400 });
  }
  const kind = body.kind === "boost" || body.kind === "decor" ? body.kind : "catalog";
  try {
    if (kind === "boost") {
      if (!isPuniBoostCode(code)) {
        return NextResponse.json({ ok: false, error: "order_not_found", message: "Không tìm thấy đơn." }, { status: 404 });
      }
      const info = await selectPuniBoostPayMethod({
        discordId: gate.user.discordId,
        code,
        method,
        network,
        displayCurrency: (await getPubLocale().catch(() => null))?.currency ?? null,
      });
      if (!info) return NextResponse.json({ ok: false, error: "order_not_found", message: "Không tìm thấy đơn." }, { status: 404 });
      return NextResponse.json({ ok: true, ...info });
    }
    if (kind === "decor") {
      const info = await selectWebDecorPayMethod({
        discordId: gate.user.discordId,
        code,
        method,
        network,
      });
      if (!info) return NextResponse.json({ ok: false, error: "order_not_found", message: "Không tìm thấy đơn." }, { status: 404 });
      return NextResponse.json({
        ok: true,
        orderCode: info.code,
        status: info.status,
        total: info.total,
        payData: info.payData,
        method: info.method,
        methods: info.methods,
      });
    }
    const nc = puniUserNotConfigured();
    const info = nc ? null : await selectPuniWebPayMethod({
      discordId: gate.user.discordId,
      code,
      method,
      network,
    }).catch(() => null);
    if (info) return NextResponse.json({ ok: true, ...info });
    /* Đơn thuộc catalog HỢP NHẤT là PremiumOrder ở DB web —
     * chọn cổng qua đường generic của PremiumOrder. */
    const prem = await selectWebDecorPayMethod({
      discordId: gate.user.discordId,
      code,
      method,
      network,
    }).catch(() => null);
    if (prem) {
      return NextResponse.json({
        ok: true,
        ...webPayShapeFromPremiumInfo({
          orderCode: prem.code, status: prem.status, total: prem.total, payData: prem.payData,
          method: prem.method, methods: prem.methods, expiresAt: null, promoDiscount: 0, summary: null,
        }),
      });
    }
    if (nc) return nc;
    return NextResponse.json({ ok: false, error: "order_not_found", message: "Không tìm thấy đơn." }, { status: 404 });
  } catch (e) {
    return puniUserError(e);
  }
}
