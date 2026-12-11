import { NextRequest, NextResponse } from "next/server";
import { createPuniWebOrder } from "@/lib/puni-store-db";
import { buyWebCatalogOrder, getWebDecorPayInfo, webPayShapeFromPremiumInfo } from "@/lib/puni-decor-web";
import type { DirectMethodId } from "@/lib/purchase";
import { getPuniDiscordIdentity } from "@/lib/puni-discord-user";
import { getPubLocale } from "@/lib/locale";
import { requireWebShopUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/user/shop/buy — khách mua TRỰC TIẾP trên
 * web: tạo đơn THẬT trong hệ đơn của bot (DB puni_store, lõi
 * createPuniWebOrder) + trả ngay hướng dẫn thanh toán trực tiếp
 * của đơn (SePay: ngân hàng + nội dung = mã đơn + QR; Boltcoin:
 * trang thanh toán/địa chỉ ví + số USDT chính xác). KHÔNG ví,
 * KHÔNG số dư — tiền đi thẳng qua cổng của từng đơn; webhook
 * cổng chốt PAID rồi bot giao hàng như đơn bot tạo. Chỉ cửa web
 * (xem _guard); khách chỉ mua cho CHÍNH MÌNH (ID từ phiên).
 *
 * Body: { variantId, quantity?, couponCode?, payMethod?, network? }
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
    /* CATALOG HỢP NHẤT: variantId là số nguyên = gói thuộc hệ
     * PremiumVariant (DB web) — tạo PremiumOrder qua lõi đơn
     * Discord trực tiếp như decor, trả về shape thanh toán
     * catalog quen thuộc. variantId dạng chuỗi cuid (catalog
     * bot cũ) vẫn đi đường cũ ở dưới. */
    const rawVariant = String(body.variantId || "");
    if (/^\d+$/.test(rawVariant)) {
      const method: DirectMethodId | undefined =
        body.payMethod === "BOLTCOIN" ? "BOLTCOIN" : body.payMethod === "SEPAY" ? "SEPAY" : body.payMethod === "PAYMEGATE" ? "PAYMEGATE" : undefined;
      const made = await buyWebCatalogOrder({
        discordId: gate.user.discordId,
        username: gate.user.username,
        variantId: Number(rawVariant),
        qty: Number(body.quantity ?? 1),
        method: method ?? null,
        network: typeof body.network === "string" ? body.network : null,
        promoCode: typeof body.couponCode === "string" ? body.couponCode : null,
        custom: body.custom && typeof body.custom === "object" && !Array.isArray(body.custom) ? (body.custom as Record<string, unknown>) : null,
      });
      const info = await getWebDecorPayInfo(gate.user.discordId, made.code).catch(() => null);
      const shaped = info
        ? webPayShapeFromPremiumInfo(info)
        : {
            orderCode: made.code, status: made.status, payMethod: made.method,
            methods: made.methods, totalVnd: String(made.total + made.discount), discountVnd: String(made.discount),
            payableVnd: String(made.total), expiresAt: null, sepay: null, boltcoin: null, display: null, paymegate: null,
            items: [{ productName: made.summary.productName, variantName: made.summary.variantName, quantity: made.summary.quantity }],
            productName: made.summary.productName, variantName: made.summary.variantName, quantity: made.summary.quantity,
          };
      return NextResponse.json({ ok: true, order: shaped });
    }
    const nc = puniUserNotConfigured();
    if (nc) return nc;
    const identity = await getPuniDiscordIdentity(gate.user.discordId).catch(() => null);
    const result = await createPuniWebOrder({
      discordId: gate.user.discordId,
      username: gate.user.username,
      globalName: identity?.globalName ?? null,
      variantId: String(body.variantId || ""),
      quantity: Number(body.quantity ?? 1),
      couponCode: typeof body.couponCode === "string" ? body.couponCode : null,
      memberRoleIds: identity?.roles ?? [],
      payMethod: typeof body.payMethod === "string" ? body.payMethod : null,
      boltcoinNetwork: typeof body.network === "string" ? body.network : null,
      // Trường tuỳ chỉnh khách điền trên form mua (Tín lệnh
      // 2026-12-03 19:38) — lib lọc về đúng định nghĩa của gói
      // + chặn thiếu trường bắt buộc, không tin client.
      custom: body.custom && typeof body.custom === "object" && !Array.isArray(body.custom) ? (body.custom as Record<string, unknown>) : null,
      // Tiền tệ hiển thị khách đã chọn (cookie) — server tự quy
      // đổi + lưu snapshot vào đơn, client không tự khai số tiền.
      displayCurrency: (await getPubLocale().catch(() => null))?.currency ?? null,
    });
    return NextResponse.json({ ok: true, order: result });
  } catch (e) {
    return puniUserError(e);
  }
}
