// Test lõi bán hàng — THANH TOÁN TRỰC TIẾP (không số dư) — chạy THẬT trên
// Postgres local (DB puni_test, cổng 5433). Chạy: npm run test:shop.
// Chứng minh fail-closed:
//  (a) tạo đơn -> AWAITING_PAYMENT + kho RESERVED, CHƯA giao gì
//  (b) chưa PAID -> deliverPaidOrder bỏ qua (null), kho/nguyên trạng
//  (c) PAID (mô phỏng webhook/admin xác nhận) -> giao đúng 1 lần, kho SOLD,
//      gọi giao lần 2 -> bỏ qua, không giao trùng
//  (d) đơn quá hạn -> expireOrder huỷ + nhả kho về AVAILABLE
//  (e) cổng chưa bật -> tạo đơn bị chặn PAY_NOT_CONFIGURED
//  (f) 2 đơn tranh StockItem cuối -> đúng 1 đơn giữ được kho
//  (g) ảnh hoá đơn render được các trạng thái awaiting/success/failed
import * as assert from "assert";

process.env.DATABASE_URL = "postgresql://postgres@127.0.0.1:5433/puni_test";
process.env.APP_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

async function main(): Promise<void> {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();
  const shop = await import("../src/lib/shop");
  const { encryptSecret } = await import("../src/lib/secret-box");
  const { renderSuccessInvoice } = await import("../src/lib/invoice");
  const { PAY_KEYS } = await import("../src/lib/pay-config");

  // Dọn sạch + gieo dữ liệu mẫu (gồm họ Stock Sale đợt 5 — FK
  // StockCampaign -> Variant phải dọn trước khi xoá variant)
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
  const product = await db.product.create({
    data: { name: "CapCut Pro", slug: "capcut-pro", categoryId: cat.id, description: "Tài khoản CapCut Pro" },
  });
  const variant = await db.variant.create({
    data: { productId: product.id, name: "1 tháng", priceVnd: 50_000n },
  });
  for (const k of ["KEY-001", "KEY-002", "KEY-003"]) {
    await db.stockItem.create({ data: { variantId: variant.id, dataEnc: encryptSecret(k) } });
    await new Promise((r) => setTimeout(r, 5));
  }
  const buyer = { userId: "111222333", username: "khach_test", variantId: variant.id, quantity: 2 };

  const avail = () => db.stockItem.count({ where: { variantId: variant.id, status: "AVAILABLE" } });
  const reserved = () => db.stockItem.count({ where: { variantId: variant.id, status: "RESERVED" } });

  // (a) tạo đơn chờ thanh toán
  const pending = await shop.createPendingOrder(db, buyer);
  assert.match(pending.orderCode, /^PUNI\d+$/);
  assert.strictEqual(await avail(), 1, "kho AVAILABLE còn 1 sau khi giữ 2");
  assert.strictEqual(await reserved(), 2, "kho RESERVED = 2");
  let order = await db.order.findUnique({ where: { id: pending.orderId }, include: { items: true } });
  assert.strictEqual(order?.status, "AWAITING_PAYMENT");
  assert.strictEqual(order?.items[0]?.deliveryData ?? null, null, "chưa giao: item chưa có deliveryData");
  console.log("PASS (a) tạo đơn AWAITING_PAYMENT + giữ kho, chưa giao");

  // (b) chưa PAID thì không giao
  const early = await shop.deliverPaidOrder(db, pending.orderId);
  assert.strictEqual(early, null);
  assert.strictEqual(await db.stockItem.count({ where: { status: "SOLD" } }), 0);
  console.log("PASS (b) chưa xác nhận tiền -> không giao");

  // (c) PAID -> giao đúng 1 lần
  await db.order.update({ where: { id: pending.orderId }, data: { status: "PAID", paidAt: new Date(), paymentRef: "TEST-SEPAY-1" } });
  const delivered = await shop.deliverPaidOrder(db, pending.orderId);
  assert.ok(delivered, "phải giao được sau PAID");
  assert.deepStrictEqual([...delivered!.deliveryItems].sort(), ["KEY-001", "KEY-002"]);
  order = await db.order.findUnique({ where: { id: pending.orderId }, include: { items: true } });
  assert.strictEqual(order?.status, "DELIVERED");
  assert.ok(order?.items[0]?.deliveryData?.startsWith("v1."), "deliveryData đã mã hoá");
  assert.strictEqual(await db.stockItem.count({ where: { status: "SOLD" } }), 2);
  const again = await shop.deliverPaidOrder(db, pending.orderId);
  assert.strictEqual(again, null, "giao lần 2 phải bị bỏ qua");
  assert.strictEqual(await db.orderItem.count({ where: { orderId: pending.orderId } }), 1);
  console.log("PASS (c) PAID -> giao đúng 1 lần, không giao trùng");

  // (d) hết hạn -> huỷ + nhả kho
  const p2 = await shop.createPendingOrder(db, { ...buyer, quantity: 1 });
  assert.strictEqual(await avail(), 0);
  await db.order.update({ where: { id: p2.orderId }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.strictEqual(await shop.expireOrder(db, p2.orderId), true);
  const o2 = await db.order.findUnique({ where: { id: p2.orderId } });
  assert.strictEqual(o2?.status, "CANCELED");
  assert.strictEqual(await avail(), 1, "kho được nhả lại sau huỷ");
  assert.strictEqual(await shop.expireOrder(db, p2.orderId), false, "huỷ lần 2 bỏ qua");
  console.log("PASS (d) hết hạn -> CANCELED + nhả kho");

  // (e) cổng tắt -> chặn tạo đơn
  await setPay(false);
  await assert.rejects(
    () => shop.createPendingOrder(db, { ...buyer, quantity: 1 }),
    (e: unknown) => (e as { code?: string })?.code === "PAY_NOT_CONFIGURED",
  );
  await setPay(true);
  console.log("PASS (e) cổng chưa bật -> PAY_NOT_CONFIGURED");

  // (f) tranh kho cuối: 2 đơn cùng lúc, đúng 1 giữ được
  const race = await Promise.allSettled([
    shop.createPendingOrder(db, { ...buyer, userId: "u-race-1", username: "r1", quantity: 1 }),
    shop.createPendingOrder(db, { ...buyer, userId: "u-race-2", username: "r2", quantity: 1 }),
  ]);
  const winners = race.filter((r) => r.status === "fulfilled");
  assert.strictEqual(winners.length, 1, `đúng 1 đơn thắng, thực tế ${winners.length}`);
  console.log("PASS (f) tranh kho cuối -> đúng 1 đơn giữ được");

  // (g) hoá đơn 3 trạng thái liên quan luồng mới
  for (const st of ["awaiting", "success", "failed"] as const) {
    const png = await renderSuccessInvoice({
      orderCode: pending.orderCode,
      paidAt: new Date(),
      methodLabel: "Chuyển khoản (SePay)",
      lines: [{ name: "CapCut Pro — 1 tháng", qty: 2, unitVnd: 50_000 }],
      discountVnd: 0,
      status: st,
    });
    assert.ok(png.length > 10_000, `hoá đơn ${st} phải là PNG thật`);
  }
  console.log("PASS (g) hoá đơn awaiting/success/failed render PNG thật");

  await db.$disconnect();
  console.log("\nALL PAYMENT-FLOW TESTS PASS");
}

main().catch((e) => {
  console.error("TEST FAIL", e);
  process.exit(1);
});
