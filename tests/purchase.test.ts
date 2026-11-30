// Test lõi mua hàng — chạy THẬT trên Postgres local (DB puni_test, cổng 5433).
// Chạy: npm run test:shop (cần PG local đã start + đã `prisma db push` vào puni_test).
// Chứng minh fail-closed + nguyên tử:
//  (a) đủ dư + đủ kho -> giao đúng, trừ đúng, đơn DELIVERED, mã PUNI đúng convention
//  (b) thiếu dư -> INSUFFICIENT_BALANCE, kho/tiền/đơn không đổi
//  (c) thiếu kho -> OUT_OF_STOCK, tiền không bị trừ
//  (d) 2 lượt mua tranh StockItem cuối cùng -> đúng 1 thành công, không giao trùng
//  (e) ảnh hoá đơn render được cả 6 trạng thái (PNG thật)
import * as assert from "assert";

process.env.DATABASE_URL = "postgresql://postgres@127.0.0.1:5433/puni_test";
process.env.APP_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

async function main(): Promise<void> {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();
  const { purchase, ShopError, listCatalog } = await import("../src/lib/shop");
  const { encryptSecret } = await import("../src/lib/secret-box");

  // Dọn sạch + gieo dữ liệu mẫu
  await db.balanceLog.deleteMany();
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
  await db.stockItem.deleteMany();
  await db.variant.deleteMany();
  await db.product.deleteMany();
  await db.category.deleteMany();
  await db.discordUser.deleteMany();

  const cat = await db.category.create({ data: { name: "CapCut", slug: "capcut" } });
  const product = await db.product.create({
    data: { name: "CapCut Pro", slug: "capcut-pro", categoryId: cat.id, description: "Tài khoản CapCut Pro" },
  });
  const variant = await db.variant.create({
    data: { productId: product.id, name: "1 tháng", priceVnd: 50_000n },
  });
  const keys = ["KEY-001", "KEY-002", "KEY-003"];
  for (const k of keys) {
    await db.stockItem.create({ data: { variantId: variant.id, dataEnc: encryptSecret(k) } });
    // createdAt cùng mili-giây có thể làm thứ tự FIFO không ổn định khi test — giãn nhẹ.
    await new Promise((r) => setTimeout(r, 5));
  }
  const USER = "111111111111111111";
  await db.discordUser.create({ data: { id: USER, username: "khachtest", balanceVnd: 120_000n } });

  const stockCounts = async () => ({
    available: await db.stockItem.count({ where: { variantId: variant.id, status: "AVAILABLE" } }),
    sold: await db.stockItem.count({ where: { variantId: variant.id, status: "SOLD" } }),
  });
  const balanceOf = async () =>
    (await db.discordUser.findUnique({ where: { id: USER }, select: { balanceVnd: true } }))!.balanceVnd;

  // Catalog đọc được đúng số kho
  const catalog = await listCatalog(db);
  assert.strictEqual(catalog.length, 1);
  assert.strictEqual(catalog[0].variants[0].available, 3);
  console.log("PASS catalog: 1 sản phẩm, variant còn 3 kho");

  // (a) Mua 2 — đủ dư, đủ kho
  const r1 = await purchase(db, { userId: USER, username: "khachtest", variantId: variant.id, quantity: 2 });
  assert.match(r1.orderCode, /^PUNI\d{6}$/);
  assert.strictEqual(r1.totalVnd, 100_000n);
  assert.strictEqual(r1.balanceAfter, 20_000n);
  assert.deepStrictEqual(r1.deliveryItems, ["KEY-001", "KEY-002"]);
  assert.strictEqual(await balanceOf(), 20_000n);
  assert.deepStrictEqual(await stockCounts(), { available: 1, sold: 2 });
  const order1 = await db.order.findUnique({ where: { code: r1.orderCode } });
  assert.strictEqual(order1!.status, "DELIVERED");
  assert.strictEqual(order1!.seq + 100000, Number(r1.orderCode.slice(4)), "mã đơn = PUNI<100000+seq>");
  const log1 = await db.balanceLog.findMany({ where: { userId: USER, kind: "PURCHASE" } });
  assert.strictEqual(log1.length, 1);
  assert.strictEqual(log1[0].deltaVnd, -100_000n);
  assert.strictEqual(log1[0].balanceAfter, 20_000n);
  console.log(`PASS (a) mua đủ: đơn ${r1.orderCode} DELIVERED, giao KEY-001+KEY-002, dư 20.000đ, có BalanceLog`);

  // (b) Thiếu dư — mua 1 (50.000) với dư 20.000
  await assert.rejects(
    purchase(db, { userId: USER, username: "khachtest", variantId: variant.id, quantity: 1 }),
    (e: unknown) => e instanceof ShopError && e.code === "INSUFFICIENT_BALANCE",
  );
  assert.strictEqual(await balanceOf(), 20_000n, "thiếu dư: tiền phải nguyên");
  assert.deepStrictEqual(await stockCounts(), { available: 1, sold: 2 });
  assert.strictEqual(await db.order.count({ where: { userId: USER } }), 1, "thiếu dư: không tạo đơn dở");
  console.log("PASS (b) thiếu dư: chặn INSUFFICIENT_BALANCE, tiền/kho/đơn không đổi");

  // (c) Thiếu kho — nạp dư lên 200.000 rồi mua 2 khi chỉ còn 1
  await db.discordUser.update({ where: { id: USER }, data: { balanceVnd: 200_000n } });
  await assert.rejects(
    purchase(db, { userId: USER, username: "khachtest", variantId: variant.id, quantity: 2 }),
    (e: unknown) => e instanceof ShopError && e.code === "OUT_OF_STOCK",
  );
  assert.strictEqual(await balanceOf(), 200_000n, "thiếu kho: tiền KHÔNG được trừ");
  assert.deepStrictEqual(await stockCounts(), { available: 1, sold: 2 });
  assert.strictEqual(await db.order.count({ where: { userId: USER } }), 1);
  console.log("PASS (c) thiếu kho: chặn OUT_OF_STOCK, tiền nguyên 200.000đ");

  // (d) Tranh mua StockItem cuối: 2 lượt song song, đúng 1 thắng
  const USER2 = "222222222222222222";
  await db.discordUser.create({ data: { id: USER2, username: "khach2", balanceVnd: 200_000n } });
  const results = await Promise.allSettled([
    purchase(db, { userId: USER, username: "khachtest", variantId: variant.id, quantity: 1 }),
    purchase(db, { userId: USER2, username: "khach2", variantId: variant.id, quantity: 1 }),
  ]);
  const ok = results.filter((r) => r.status === "fulfilled");
  const fail = results.filter((r) => r.status === "rejected");
  assert.strictEqual(ok.length, 1, `phải đúng 1 lượt thắng, thực tế ${ok.length}`);
  assert.strictEqual(fail.length, 1);
  const failReason = (fail[0] as PromiseRejectedResult).reason;
  assert.ok(
    failReason instanceof ShopError && failReason.code === "OUT_OF_STOCK",
    `lượt thua phải OUT_OF_STOCK, thực tế: ${String(failReason)}`,
  );
  const winResult = (ok[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof purchase>>>).value;
  assert.deepStrictEqual(winResult.deliveryItems, ["KEY-003"], "mục cuối KEY-003 chỉ giao đúng 1 lần");
  assert.deepStrictEqual(await stockCounts(), { available: 0, sold: 3 });
  assert.strictEqual(await db.order.count(), 2, "tổng đơn = 2 (không đơn ma từ lượt thua)");
  console.log("PASS (d) tranh kho: đúng 1 thắng, KEY-003 giao 1 lần duy nhất, không giao trùng");

  // (e) Ảnh hoá đơn 6 trạng thái render PNG thật
  const { renderSuccessInvoice, invoiceStatusForOrder } = await import("../src/lib/invoice");
  for (const st of ["success", "processing", "failed", "awaiting", "canceled", "refunded"] as const) {
    const png = await renderSuccessInvoice({
      orderCode: r1.orderCode,
      paidAt: new Date(),
      methodLabel: "Số dư tài khoản",
      lines: [{ name: "CapCut Pro — 1 tháng", qty: 2, unitVnd: 50_000 }],
      discountVnd: st === "success" ? 5_000 : 0,
      status: st,
      shopName: "Puni Store",
    });
    assert.ok(png.length > 10_000, `ảnh ${st} quá nhỏ: ${png.length}`);
    assert.strictEqual(png.subarray(0, 4).toString("hex"), "89504e47", `ảnh ${st} không phải PNG`);
  }
  assert.strictEqual(invoiceStatusForOrder("DELIVERED"), "success");
  assert.strictEqual(invoiceStatusForOrder("AWAITING_PAYMENT"), "awaiting");
  assert.strictEqual(invoiceStatusForOrder("REFUNDED"), "refunded");
  console.log("PASS (e) hoá đơn: 6 trạng thái đều render PNG thật (>10KB), ánh xạ trạng thái đúng");

  await db.$disconnect();
  console.log("ALL PURCHASE TESTS PASS");
}

void main().catch((e) => {
  console.error("TEST FAIL:", e);
  process.exit(1);
});
