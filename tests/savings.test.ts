// Test TIỀN TIẾT KIỆM (Tín chốt 2026-11-30) — chạy THẬT trên Postgres
// local (DB puni_test, cổng 5433). Chạy: npm run test:savings.
// Chứng minh:
//  (a) đơn chốt (PAID -> deliverPaidOrder) có discountVnd > 0 ->
//      savingsVnd cộng đúng số đó + 1 dòng SavingsLog CREDIT
//  (b) poller chạy lặp / gọi giao lại / gọi thẳng hook lần 2 ->
//      KHÔNG cộng lần 2 (idempotent theo orderId)
//  (c) đơn không giảm giá -> không cộng, không log
//  (d) đơn có giảm nhưng bị huỷ trước khi chốt -> không cộng
//  (e) refund sau khi đã cộng -> reverseSavingsForRefund trừ lại
//      đúng 1 lần + 1 dòng REFUND số âm; chạy lại -> không trừ nữa;
//      đơn chưa từng cộng -> reverse trả false, không ghi gì
//  (f) đối soát: savingsVnd == SUM(SavingsLog.amountVnd) mọi lúc
import * as assert from "assert";

process.env.DATABASE_URL = "postgresql://postgres@127.0.0.1:5433/puni_test";
process.env.APP_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

async function main(): Promise<void> {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();
  const shop = await import("../src/lib/shop");
  const savings = await import("../src/lib/savings");
  const { encryptSecret } = await import("../src/lib/secret-box");
  const { PAY_KEYS } = await import("../src/lib/pay-config");

  // Dọn sạch (SavingsLog FK -> Order/DiscordUser: dọn trước)
  await db.savingsLog.deleteMany();
  await db.stockTicketJob.deleteMany();
  await db.stockOrder.deleteMany();
  await db.stockPickLog.deleteMany();
  await db.stockInventoryLog.deleteMany();
  await db.stockPickBan.deleteMany();
  await db.stockUserQuota.deleteMany();
  await db.stockRoleQuota.deleteMany();
  await db.stockCampaign.deleteMany();
  await db.stockOrderCounter.deleteMany();
  await db.balanceLog.deleteMany();
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
  await db.stockItem.deleteMany();
  await db.variant.deleteMany();
  await db.product.deleteMany();
  await db.category.deleteMany();
  await db.discordUser.deleteMany();
  await db.setting.deleteMany();

  const setPay = async (enabled: boolean) => {
    const rows: [string, string][] = [
      [PAY_KEYS.enabled, enabled ? "1" : "0"],
      [PAY_KEYS.provider, "SePay"],
      [PAY_KEYS.bankCode, "MB"],
      [PAY_KEYS.bankAccount, "0123456789"],
      [PAY_KEYS.bankHolder, "PUNI STORE"],
      [PAY_KEYS.sessionMinutes, "15"],
    ];
    for (const [key, value] of rows) {
      await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
  };
  await setPay(true);

  const cat = await db.category.create({ data: { name: "CapCut", slug: "capcut" } });
  const product = await db.product.create({ data: { name: "CapCut Pro", slug: "capcut-pro", categoryId: cat.id } });
  const variant = await db.variant.create({ data: { productId: product.id, name: "1 tháng", priceVnd: 50_000n } });
  for (let i = 1; i <= 8; i++) {
    await db.stockItem.create({ data: { variantId: variant.id, dataEnc: encryptSecret(`KEY-00${i}`) } });
    await new Promise((r) => setTimeout(r, 5));
  }
  const buyer = { userId: "sav-user-1", username: "khach_tiet_kiem", variantId: variant.id, quantity: 1 };

  const balance = async () => (await db.discordUser.findUnique({ where: { id: buyer.userId } }))?.savingsVnd ?? null;
  const logSum = async () => {
    const rows = await db.savingsLog.findMany({ where: { userId: buyer.userId } });
    return rows.reduce((s, r) => s + r.amountVnd, 0n);
  };
  const assertReconciled = async (step: string) => {
    assert.strictEqual(await balance(), await logSum(), `${step}: savingsVnd phải bằng SUM(SavingsLog)`);
  };
  const payAndDeliver = async (orderId: string) => {
    await db.order.update({ where: { id: orderId }, data: { status: "PAID", paidAt: new Date(), paymentRef: "TEST" } });
    return shop.deliverPaidOrder(db, orderId);
  };

  // (a) đơn có giảm 7.000đ -> chốt -> cộng đúng 7.000
  const oA = await shop.createPendingOrder(db, buyer);
  await db.order.update({ where: { id: oA.orderId }, data: { discountVnd: 7_000n } });
  const dA = await payAndDeliver(oA.orderId);
  assert.ok(dA, "đơn PAID phải giao được");
  assert.strictEqual(dA!.savingsCreditedVnd, 7_000n, "kết quả giao báo số tiết kiệm đã cộng");
  assert.strictEqual(await balance(), 7_000n);
  const logsA = await db.savingsLog.findMany({ where: { orderId: oA.orderId } });
  assert.strictEqual(logsA.length, 1);
  assert.strictEqual(logsA[0].kind, "CREDIT");
  assert.strictEqual(logsA[0].amountVnd, 7_000n);
  assert.strictEqual(logsA[0].userId, buyer.userId);
  await assertReconciled("(a)");
  console.log("PASS (a) đơn chốt có giảm -> cộng đúng discountVnd + 1 dòng CREDIT");

  // (b) chạy lặp: giao lại -> null; gọi thẳng hook lần 2 trong tx -> 0
  assert.strictEqual(await shop.deliverPaidOrder(db, oA.orderId), null, "giao lần 2 bị bỏ qua như cũ");
  const again = await db.$transaction((tx) =>
    savings.creditSavingsForOrder(tx, { id: oA.orderId, userId: buyer.userId, discountVnd: 7_000n }),
  );
  assert.strictEqual(again, 0n, "hook chạy lại cho cùng orderId không cộng nữa");
  assert.strictEqual(await balance(), 7_000n);
  assert.strictEqual(await db.savingsLog.count({ where: { orderId: oA.orderId } }), 1);
  await assertReconciled("(b)");
  console.log("PASS (b) poller lặp / hook lặp -> không cộng 2 lần");

  // (c) đơn không giảm giá -> không cộng
  const oB = await shop.createPendingOrder(db, buyer);
  const dB = await payAndDeliver(oB.orderId);
  assert.ok(dB);
  assert.strictEqual(dB!.savingsCreditedVnd, 0n);
  assert.strictEqual(await db.savingsLog.count({ where: { orderId: oB.orderId } }), 0);
  assert.strictEqual(await balance(), 7_000n);
  await assertReconciled("(c)");
  console.log("PASS (c) đơn không giảm giá -> không cộng, không log");

  // (d) đơn có giảm nhưng huỷ trước khi chốt -> không cộng
  const oD = await shop.createPendingOrder(db, buyer);
  await db.order.update({ where: { id: oD.orderId }, data: { discountVnd: 5_000n, expiresAt: new Date(Date.now() - 1000) } });
  assert.strictEqual(await shop.expireOrder(db, oD.orderId), true);
  assert.strictEqual(await db.savingsLog.count({ where: { orderId: oD.orderId } }), 0);
  assert.strictEqual(await balance(), 7_000n);
  await assertReconciled("(d)");
  console.log("PASS (d) đơn huỷ trước chốt -> không cộng");

  // (e) đơn thứ hai giảm 3.000 -> cộng tiếp; refund đơn A -> trừ lại
  const oC = await shop.createPendingOrder(db, buyer);
  await db.order.update({ where: { id: oC.orderId }, data: { discountVnd: 3_000n } });
  const dC = await payAndDeliver(oC.orderId);
  assert.strictEqual(dC!.savingsCreditedVnd, 3_000n);
  assert.strictEqual(await balance(), 10_000n);
  await assertReconciled("(e1)");

  assert.strictEqual(await savings.reverseSavingsForRefund(db, oA.orderId), true, "refund đơn đã cộng -> trừ lại");
  assert.strictEqual(await balance(), 3_000n);
  const logsA2 = await db.savingsLog.findMany({ where: { orderId: oA.orderId }, orderBy: { createdAt: "asc" } });
  assert.strictEqual(logsA2.length, 2);
  assert.strictEqual(logsA2[1].kind, "REFUND");
  assert.strictEqual(logsA2[1].amountVnd, -7_000n, "dòng REFUND ghi số ÂM đúng số đã cộng");
  assert.strictEqual(await savings.reverseSavingsForRefund(db, oA.orderId), false, "refund lần 2 -> không trừ nữa");
  assert.strictEqual(await balance(), 3_000n);
  assert.strictEqual(await savings.reverseSavingsForRefund(db, oB.orderId), false, "đơn chưa từng cộng -> reverse bỏ qua");
  assert.strictEqual(await db.savingsLog.count({ where: { orderId: oB.orderId } }), 0);
  await assertReconciled("(e2)");
  console.log("PASS (e) refund -> trừ lại đúng 1 lần kèm log âm; lặp lại không trừ thêm");

  await db.$disconnect();
  console.log("\nALL SAVINGS TESTS PASS");
}

main().catch((e) => {
  console.error("TEST FAIL", e);
  process.exit(1);
});
