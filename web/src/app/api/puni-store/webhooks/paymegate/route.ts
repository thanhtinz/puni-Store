// WEBHOOK PAYMEGATE (cổng thẻ/crypto của WEB) — route CÔNG KHAI
// nhưng xác thực bằng chữ ký HMAC của PayMeGate. Luồng chốt an
// toàn như các cổng khác của shop:
//   1. Verify chữ ký trên RAW BODY (trước khi parse) + cửa sổ
//      timestamp 5 phút (luật shop tự chọn — docs không cho số).
//   2. Claim event id vào WebhookReceipt (dedupe nguyên tử): sự
//      kiện trùng -> 200 ngay, không xử lý lại.
//   3. ĐỌC LẠI order từ API PayMeGate theo orderUUID — chỉ chốt
//      khi status = PAID và amount/currency KHỚP snapshot của đơn
//      (tiền tệ + số tiền đã dùng lúc tạo order ở cổng).
//   4. Chốt PAID: đơn PUNI trong DB puni_store
//      (settlePuniOrderPaidByGateway — poller của bot giao hàng
//      như mọi đường tiền khác); đơn BOOST (mã BST, DB web) rẽ
//      sang settlePuniBoostOrderPaidByPaymegate — đối soát theo
//      snapshot tiền trong payMeta của đơn boost rồi kích fulfil;
//      PHIÊN MUA… (đơn decor, nối 2026-12-03) rẽ sang
//      settlePaymegatePurchase — tra phiên theo orderUUID khoá ở
//      providerRef, đối soát snapshot tiền trong providerData.
// Trả ĐÚNG HTTP 200 khi đã ghi nhận (kể cả trùng/chênh lệch cần
// người xem); lỗi tạm thời (đọc API lỗi, order chưa PAID) -> 500
// + nhả claim để PayMeGate gửi lại xử lý tiếp.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  getPaymegateConfig, pmgAmountMatches, pmgGetOrder, pmgVerifyWebhook,
} from "@/lib/paymegate";
import { getPuniOrderMoneyByCode, settlePuniOrderPaidByGateway } from "@/lib/puni-store-db";
import { isPuniBoostCode, settlePuniBoostOrderPaidByPaymegate } from "@/lib/puni-boost";
import { settlePaymegatePurchase } from "@/lib/purchase";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const cfg = await getPaymegateConfig().catch(() => null);
  if (!cfg || !cfg.signingSecret) {
    return NextResponse.json({ ok: false, error: "webhook_secret_not_configured" }, { status: 503 });
  }
  const rawBody = await req.text();
  const check = pmgVerifyWebhook(cfg.signingSecret, rawBody, {
    event: req.headers.get("x-paymegate-event"),
    eventId: req.headers.get("x-paymegate-event-id"),
    timestamp: req.headers.get("x-paymegate-timestamp"),
    signature: req.headers.get("x-paymegate-signature"),
  });
  if (!check.ok || !check.eventId) {
    return NextResponse.json({ ok: false, error: check.reason || "verify_failed" }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  const orderUUID = typeof payload.orderUUID === "string" ? payload.orderUUID : "";
  const externalId = typeof payload.externalId === "string" ? payload.externalId : "";
  // externalId hợp lệ: mã đơn catalog PUNI…, mã đơn boost
  // BST…, hoặc mã PHIÊN MUA… (phiên PurchasePayment — đơn
  // decor trả qua PayMeGate từ 2026-12-03).
  if (!orderUUID || (!/^PUNI\d{6,}$/.test(externalId) && !isPuniBoostCode(externalId) && !/^MUA\d{6,}$/.test(externalId))) {
    return NextResponse.json({ ok: false, error: "bad_payload" }, { status: 400 });
  }

  // Dedupe: claim event id trước khi xử lý.
  const receiptRef = `PMG:${check.eventId}`;
  try {
    await prisma.webhookReceipt.create({ data: { ref: receiptRef } });
  } catch {
    return NextResponse.json({ ok: true, dedup: true });
  }
  const releaseClaim = async () => {
    await prisma.webhookReceipt.delete({ where: { ref: receiptRef } }).catch(() => {});
  };

  try {
    // Đọc lại trạng thái THẬT từ API — không tin payload webhook.
    const order = await pmgGetOrder(cfg, orderUUID);
    if (order.status !== "PAID") {
      await releaseClaim();
      return NextResponse.json({ ok: false, error: "order_not_paid_yet", status: order.status }, { status: 500 });
    }
    const paidCurrency = typeof order.currency === "string" ? order.currency : "";
    const paidAmount = typeof order.amount === "string" ? order.amount : "";
    const txRef = typeof order.transactionRef === "string" && order.transactionRef ? order.transactionRef : orderUUID;
    // Đơn BOOST (mã BST): chốt ở DB web theo snapshot payMeta.
    if (isPuniBoostCode(externalId)) {
      const r = await settlePuniBoostOrderPaidByPaymegate({
        code: externalId, currency: paidCurrency, amount: paidAmount, ref: txRef,
      });
      if (r.kind === "not_found") {
        console.error(`[paymegate-webhook] order.paid cho đơn boost không tồn tại: ${externalId}`);
        return NextResponse.json({ ok: true, ignored: "order_not_found" });
      }
      if (r.kind === "mismatch") {
        console.error(`[paymegate-webhook] LỆCH TIỀN đơn boost ${externalId}: ${r.detail} — KHÔNG chốt, cần người kiểm tra.`);
        return NextResponse.json({ ok: true, ignored: "amount_mismatch" });
      }
      if (r.kind === "not_payable") {
        return NextResponse.json({ ok: true, ignored: "order_not_payable", status: r.status });
      }
      return NextResponse.json({ ok: true, status: "PAID", alreadyPaid: r.kind === "alreadyPaid" });
    }
    // Phiên MUA… (decor qua PurchasePayment): chốt theo
    // orderUUID đã khoá ở providerRef của phiên + đối soát
    // snapshot tiền trong providerData của phiên.
    if (/^MUA\d{6,}$/.test(externalId)) {
      const r = await settlePaymegatePurchase({
        orderUUID, currency: paidCurrency, amount: paidAmount, ref: txRef,
      });
      if (r.kind === "not_found") {
        console.error(`[paymegate-webhook] order.paid cho phiên không tồn tại: ${externalId} / ${orderUUID}`);
        return NextResponse.json({ ok: true, ignored: "session_not_found" });
      }
      if (r.kind === "mismatch") {
        console.error(`[paymegate-webhook] LỆCH TIỀN phiên ${externalId}: ${r.detail} — KHÔNG chốt, cần người kiểm tra.`);
        return NextResponse.json({ ok: true, ignored: "amount_mismatch" });
      }
      if (r.kind === "not_payable") {
        console.error(`[paymegate-webhook] phiên ${externalId} không chốt được: ${r.detail || r.status} — cần người kiểm tra.`);
        return NextResponse.json({ ok: true, ignored: "session_not_payable", status: r.status });
      }
      return NextResponse.json({ ok: true, status: "PAID", alreadyPaid: r.kind === "alreadyPaid" });
    }
    const mine = await getPuniOrderMoneyByCode(externalId);
    if (!mine) {
      console.error(`[paymegate-webhook] order.paid cho đơn không tồn tại: ${externalId}`);
      return NextResponse.json({ ok: true, ignored: "order_not_found" });
    }
    // Số tiền kỳ vọng: snapshot ngoại tệ nếu đơn tạo bằng ngoại
    // tệ, ngược lại số VNĐ phải trả.
    const expectedCurrency = mine.displayCurrency || "VND";
    const expectedAmount = mine.displayCurrency && mine.displayAmount
      ? mine.displayAmount
      : mine.payableVnd;
    if (paidCurrency !== expectedCurrency || !pmgAmountMatches(paidAmount, expectedAmount, expectedCurrency)) {
      console.error(
        `[paymegate-webhook] LỆCH TIỀN đơn ${externalId}: cổng báo ${paidAmount} ${paidCurrency}, kỳ vọng ${expectedAmount} ${expectedCurrency} — KHÔNG chốt, cần người kiểm tra.`,
      );
      return NextResponse.json({ ok: true, ignored: "amount_mismatch" });
    }
    const ref = `PAYMEGATE:${txRef}`;
    const settled = await settlePuniOrderPaidByGateway(externalId, ref);
    return NextResponse.json({ ok: true, status: settled.status, alreadyPaid: settled.alreadyPaid });
  } catch (e) {
    await releaseClaim();
    console.error("[paymegate-webhook] xử lý lỗi:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
