import "./test-bootstrap";
/**
 * Test hồi quy THANH TOÁN TRỰC TIẾP giỏ hàng (PurchasePayment) qua cổng
 * Boltcoin — SePay đã gỡ hẳn 2026-11-15 nên suite chuyển sang đường
 * production còn lại: tạo phiên BOLTCOIN qua mock gateway
 * (scripts/mock-boltcoin.mjs, :3997) + webhook Boltcoin đã ký đúng:
 *   npx tsx scripts/test-purchase-payment.ts   (cần server chạy ở :3000)
 *  1) Tạo phiên BOLTCOIN -> webhook CONFIRMED đủ tiền -> EXECUTED, đúng 1
 *     đơn Premium, ví KHÔNG bị trừ (externalPaid).
 *  2) Webhook TRÙNG (cùng eventId) -> dedupe bằng WebhookReceipt: vẫn 1 đơn.
 *  3) Trả thiếu (CONFIRMED nhưng paidAmount thiếu) -> semantics "wallet"
 *     của Boltcoin: phiên FAILED, 0 đơn, phần đã nhận hoàn vào ví khách.
 *  4) P1-01: phiên PROCESSING kẹt quá lease -> settle tiếp quản chạy nốt
 *     dòng còn lại, KHÔNG tạo trùng; PROCESSING còn tươi -> bị chặn.
 *  5) Hết hạn: expireStalePurchases -> EXPIRED, 0 đơn.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import { createPurchasePayment, expireStalePurchases, settlePurchasePayment } from "../src/lib/purchase";
import { createPremiumOrder } from "../src/lib/orders";

const BASE = process.env.TEST_BASE || "http://127.0.0.1:3000"; // runner cách ly DB: TEST_BASE trỏ vào server test (DB test), không phải production :3000
const MOCK = "http://127.0.0.1:3997";
const SECRET = "Boltcoinwhsec_test";
let failures = 0;
const ok = (cond: boolean, label: string) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
  if (!cond) failures++;
};
const usdOf = (vnd: number) => vnd / 26000; // GĐ3: tiền hệ thống là VNĐ nguyên; cổng Boltcoin tính USDT — quy đổi tại cổng theo tỉ giá khoá 26.000

async function control(body: any) {
  await fetch(`${MOCK}/__control`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
async function emit(externalOrderId: string) {
  const r = await fetch(`${MOCK}/__emit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: `${BASE}/api/webhooks/boltcoin`, externalOrderId }) });
  return r.json() as Promise<any>;
}

async function main() {
  const mock: ChildProcess = spawn("node", ["scripts/mock-boltcoin.mjs"], { stdio: "ignore" });
  try {
    for (let i = 0; i < 40; i++) { try { const r = await fetch(`${MOCK}/__log`); if (r.ok) break; } catch { /* chờ mock lên */ } await new Promise((r) => setTimeout(r, 250)); }

    const demo = await prisma.user.findUnique({ where: { username: "demo" } });
    if (!demo) throw new Error("Chưa seed demo user");
    const startBalance = demo.balance;
    const s0 = await getSettings();
    const prev: Record<string, string> = {};
    for (const k of ["boltcoin_api_key", "boltcoin_webhook_secret", "boltcoin_api_url", "direct_boltcoin_enabled", "usdt_min", "fx_manual_usdt", "fx_lock_usdt"]) prev[k] = s0[k] || "";

    const variant = await prisma.premiumVariant.findFirst({
      where: { product: { slug: "youtube-premium" }, active: true },
      orderBy: { price: "asc" },
    });
    if (!variant) throw new Error("Thiếu variant youtube-premium trong seed");

    await setSetting("boltcoin_api_key", "Boltcoin_test_key");
    await setSetting("boltcoin_webhook_secret", SECRET);
    await setSetting("boltcoin_api_url", MOCK);
    await setSetting("direct_boltcoin_enabled", "1");
    await setSetting("usdt_min", "1");
    await setSetting("fx_manual_usdt", "26000"); // GĐ3: cổng Crypto cần tỉ giá USDT thật (trước đây tỉ giá giả 100 không cần cấu hình)
    await setSetting("fx_lock_usdt", "1");

    const createdPP: number[] = [];
    const createdCodes: string[] = [];
    const createdOrders: string[] = [];
    try {
      /* 1) Phiên đủ tiền qua webhook Boltcoin */
      const pp1: any = await createPurchasePayment({ userId: demo.id, method: "BOLTCOIN", lines: [{ variantId: variant.id, qty: 1, custom: {}, buyerInfo: demo.email }], promoCode: "" });
      createdPP.push(pp1.id); createdCodes.push(pp1.code);
      ok(pp1.status === "PENDING" && pp1.amount === variant.price && pp1.providerRef === `Boltcoin:${pp1.code}`, `phiên tạo: ${pp1.code} amount=${pp1.amount}`);
      const balBefore = (await prisma.user.findUnique({ where: { id: demo.id } }))!.balance;
      await control({ externalOrderId: pp1.code, status: "CONFIRMED", paidAmount: usdOf(pp1.amount) });
      const e1 = await emit(pp1.code);
      ok(e1.webhookStatus === 200, `webhook đủ tiền -> HTTP 200: ${JSON.stringify(e1).slice(0, 120)}`);
      const pp1After = await prisma.purchasePayment.findUnique({ where: { id: pp1.id } });
      const codes1: string[] = JSON.parse(pp1After!.orderCodes || "[]");
      createdOrders.push(...codes1);
      ok(pp1After!.status === "EXECUTED" && codes1.length === 1, `phiên EXECUTED + đúng 1 mã đơn: ${JSON.stringify(codes1)}`);
      ok(await prisma.premiumOrder.count({ where: { code: { in: codes1 } } }) === 1, "đúng 1 PremiumOrder được tạo");
      ok((await prisma.user.findUnique({ where: { id: demo.id } }))!.balance === balBefore, "ví KHÔNG bị trừ (trả qua cổng)");

      /* 2) Webhook trùng eventId -> không thực thi lần hai */
      const e2 = await emit(pp1.code);
      ok(e2.webhookStatus === 200, `webhook trùng -> HTTP 200 (dedupe): ${JSON.stringify(e2).slice(0, 120)}`);
      ok(await prisma.premiumOrder.count({ where: { code: { in: codes1 } } }) === 1, "vẫn đúng 1 đơn sau webhook trùng");
      ok((await prisma.purchasePayment.findUnique({ where: { id: pp1.id } }))!.status === "EXECUTED", "phiên vẫn EXECUTED sau webhook trùng");

      /* 3) Trả thiếu -> FAILED + hoàn phần đã nhận vào ví, 0 đơn */
      const pp2: any = await createPurchasePayment({ userId: demo.id, method: "BOLTCOIN", lines: [{ variantId: variant.id, qty: 1, custom: {}, buyerInfo: demo.email }], promoCode: "" });
      createdPP.push(pp2.id); createdCodes.push(pp2.code);
      const half = Math.floor(pp2.amount / 2);
      const balBefore2 = (await prisma.user.findUnique({ where: { id: demo.id } }))!.balance;
      await control({ externalOrderId: pp2.code, status: "CONFIRMED", paidAmount: usdOf(half) });
      const e3 = await emit(pp2.code);
      ok(e3.webhookStatus === 200, `webhook trả thiếu -> HTTP 200: ${JSON.stringify(e3).slice(0, 120)}`);
      const pp2Now = await prisma.purchasePayment.findUnique({ where: { id: pp2.id } });
      ok(pp2Now!.status === "FAILED" && !pp2Now!.orderCodes, `phiên trả thiếu -> FAILED, chưa có đơn nào: ${pp2Now!.status}`);
      ok((await prisma.user.findUnique({ where: { id: demo.id } }))!.balance === balBefore2 + half, `phần đã nhận ${half} hoàn vào ví`);

      /* 4) P1-01: phiên chết giữa chừng ở PROCESSING (đã xong dòng 1/2) ->
         tiếp quản chạy nốt dòng còn lại, KHÔNG tạo trùng đơn dòng đã xong;
         phiên PROCESSING còn tươi -> không luồng nào được chen vào. */
      const pp4: any = await createPurchasePayment({ userId: demo.id, method: "BOLTCOIN", lines: [{ variantId: variant.id, qty: 1, custom: {}, buyerInfo: demo.email }, { variantId: variant.id, qty: 1, custom: {}, buyerInfo: demo.email }], promoCode: "" });
      createdPP.push(pp4.id); createdCodes.push(pp4.code);
      const firstOrder: any = await createPremiumOrder({ user: demo as any, variantId: variant.id, quantity: 1, buyerInfo: demo.email, externalPaid: { method: "BOLTCOIN", ref: pp4.code } });
      createdOrders.push(firstOrder.code);
      await prisma.purchasePayment.update({
        where: { id: pp4.id },
        data: {
          status: "PROCESSING",
          paidAt: new Date(Date.now() - 15 * 60000),
          updatedAt: new Date(Date.now() - 15 * 60000), // quá lease 10' (P1-03 nâng từ 3')
          orderCodes: JSON.stringify([firstOrder.code]),
          providerData: JSON.stringify({ receivedVnd: pp4.amount, execution: [{ variantId: variant.id, ok: true, code: firstOrder.code }], creditedTotal: 0 }),
        },
      });
      const balBeforeResume = (await prisma.user.findUnique({ where: { id: demo.id } }))!.balance;
      const r5 = await settlePurchasePayment(pp4.id);
      ok(r5.ok && r5.reason === "executed_resumed", `tiếp quản phiên kẹt -> executed_resumed: ${JSON.stringify(r5)}`);
      const pp4Now = await prisma.purchasePayment.findUnique({ where: { id: pp4.id } });
      const codes4: string[] = JSON.parse(pp4Now!.orderCodes || "[]");
      createdOrders.push(...codes4.filter((c) => c !== firstOrder.code));
      ok(pp4Now!.status === "EXECUTED" && codes4.length === 2 && codes4[0] === firstOrder.code, `phiên kẹt EXECUTED + đủ 2 mã đơn, đơn đầu giữ nguyên: ${JSON.stringify(codes4)}`);
      ok(await prisma.premiumOrder.count({ where: { code: { in: codes4 } } }) === 2, "đúng 2 PremiumOrder (không tạo trùng dòng đã xong)");
      ok((await prisma.user.findUnique({ where: { id: demo.id } }))!.balance === balBeforeResume, "tiếp quản không trừ/hoàn ví sai");
      const pp5: any = await createPurchasePayment({ userId: demo.id, method: "BOLTCOIN", lines: [{ variantId: variant.id, qty: 1, custom: {}, buyerInfo: demo.email }], promoCode: "" });
      createdPP.push(pp5.id); createdCodes.push(pp5.code);
      await prisma.purchasePayment.update({ where: { id: pp5.id }, data: { status: "PROCESSING", providerData: JSON.stringify({ receivedVnd: pp5.amount }) } });
      const r5b = await settlePurchasePayment(pp5.id);
      ok(!r5b.ok && r5b.reason === "processing", `PROCESSING còn tươi -> bị chặn đúng: ${JSON.stringify(r5b)}`);
      ok(!(await prisma.purchasePayment.findUnique({ where: { id: pp5.id } }))!.orderCodes, "phiên còn tươi không sinh đơn nào");

      /* 5) Hết hạn -> EXPIRED, không đơn */
      const pp3: any = await createPurchasePayment({ userId: demo.id, method: "BOLTCOIN", lines: [{ variantId: variant.id, qty: 1, custom: {}, buyerInfo: demo.email }], promoCode: "" });
      createdPP.push(pp3.id); createdCodes.push(pp3.code);
      await prisma.purchasePayment.update({ where: { id: pp3.id }, data: { expiresAt: new Date(Date.now() - 60000) } });
      const n = await expireStalePurchases();
      const pp3Now = await prisma.purchasePayment.findUnique({ where: { id: pp3.id } });
      ok(n >= 1 && pp3Now!.status === "EXPIRED" && !pp3Now!.orderCodes, `phiên quá hạn -> EXPIRED (expire trả ${n}), 0 đơn — giỏ của khách không bị đụng`);
    } finally {
      // Dọn fixture + khôi phục
      for (const code of createdOrders) {
        const o = await prisma.premiumOrder.findUnique({ where: { code }, select: { id: true } });
        if (o) await prisma.premiumOrder.delete({ where: { id: o.id } }).catch(() => {});
      }
      await prisma.webhookReceipt.deleteMany({ where: { ref: { startsWith: "boltcoin:evt_mock_" } } });
      await prisma.purchasePayment.deleteMany({ where: { id: { in: createdPP } } });
      await prisma.apiLog.deleteMany({ where: { kind: "Boltcoin_webhook", ref: { in: createdCodes } } });
      for (const [k, v] of Object.entries(prev)) await setSetting(k, v);
      // Ví có thể lệch nếu có hoàn thừa/chênh lệch — khôi phục số dư seed
      await prisma.user.update({ where: { id: demo.id }, data: { balance: startBalance } });
    }
    ok((await prisma.user.findUnique({ where: { id: demo.id } }))!.balance === startBalance, "số dư demo khôi phục");
    console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAIL`);
    if (failures > 0) process.exitCode = 1;
  } finally {
    mock.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
