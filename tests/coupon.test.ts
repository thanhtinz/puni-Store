// Test MÃ GIẢM GIÁ (coupon — Tín lệnh 2026-11-30 + bổ sung phân
// loại đối tượng 15:34) — chạy THẬT trên Postgres local (DB
// puni_test, cổng 5433). Chạy: npm run test:coupon.
// Chứng minh:
//  (a) áp PERCENT / FIXED / trần % / FIXED vượt tổng đơn -> giảm
//      đúng, số phải trả >= 0, redemption RESERVED + discountVnd ghi
//  (b) mã sai/hết hạn/chưa bắt đầu/đang tắt/dưới đơn tối thiểu ->
//      lỗi rõ ràng, KHÔNG redemption, KHÔNG giảm (fail-closed)
//  (c) hết lượt tổng (maxUses) + hết lượt theo user (maxUsesPerUser)
//  (d) áp 2 mã/1 đơn bị chặn; bỏ mã -> RELEASED + giảm về 0, áp lại
//      mã khác được (dùng lại dòng redemption)
//  (e) huỷ đơn (cancelPendingOrder) + hết hạn (expireOrder) -> trả
//      lượt RELEASED; giao đơn (deliverPaidOrder) -> USED + tiền
//      tiết kiệm cộng đúng số giảm đúng 1 lần
//  (f) áp đồng thời vào mã maxUses=1 -> đúng 1 lần thắng
//  (g) đơn Stock Sale + đơn đã khoá checkout BNT Pay -> bị chặn
//  (h) phân loại đối tượng: PRIVATE nhập đúng vẫn dùng được; ROLE
//      sai/thiếu role -> từ chối NHƯ mã không tồn tại, đúng role
//      mới áp được; USER chỉ user được chỉ định mới áp được
import * as assert from "assert";

process.env.DATABASE_URL =
  "postgresql://postgres@localhost:5433/puni_test?connection_limit=10";
process.env.APP_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

async function main(): Promise<void> {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();
  const shop = await import("../src/lib/shop");
  const coupon = await import("../src/lib/coupon");
  const { encryptSecret } = await import("../src/lib/secret-box");
  const { PAY_KEYS } = await import("../src/lib/pay-config");

  // Dọn sạch (FK: redemption -> coupon/order; couponUser -> coupon)
  await db.couponRedemption.deleteMany();
  await db.couponUser.deleteMany();
  await db.coupon.deleteMany();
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

  const setPay = async () => {
    const rows: [string, string][] = [
      [PAY_KEYS.enabled, "1"],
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
  await setPay();

  const cat = await db.category.create({ data: { name: "CapCut", slug: "capcut" } });
  const product = await db.product.create({ data: { name: "CapCut Pro", slug: "capcut-pro", categoryId: cat.id } });
  const variant = await db.variant.create({ data: { productId: product.id, name: "1 tháng", priceVnd: 50_000n } });
  for (let i = 1; i <= 30; i++) {
    await db.stockItem.create({ data: { variantId: variant.id, dataEnc: encryptSecret(`KEY-${String(i).padStart(3, "0")}`) } });
    await new Promise((r) => setTimeout(r, 3));
  }

  let seq = 0;
  const mkOrder = async (userId: string) => {
    seq += 1;
    return shop.createPendingOrder(db, {
      userId,
      username: `khach_${userId}`,
      variantId: variant.id,
      quantity: 1,
    });
  };
  const mkCoupon = async (data: Record<string, unknown>) =>
    db.coupon.create({
      data: {
        code: String(data.code),
        kind: (data.kind as "PERCENT" | "FIXED") ?? "PERCENT",
        value: BigInt((data.value as number) ?? 10),
        maxDiscountVnd: data.maxDiscountVnd != null ? BigInt(data.maxDiscountVnd as number) : null,
        minOrderVnd: BigInt((data.minOrderVnd as number) ?? 0),
        maxUses: (data.maxUses as number) ?? null,
        maxUsesPerUser: (data.maxUsesPerUser as number) ?? null,
        startsAt: (data.startsAt as Date) ?? null,
        expiresAt: (data.expiresAt as Date) ?? null,
        active: (data.active as boolean) ?? true,
        audience: (data.audience as "PUBLIC" | "PRIVATE" | "ROLE" | "USER") ?? "PUBLIC",
        roleId: (data.roleId as string) ?? null,
      },
    });
  const redemptionOf = async (orderId: string) => db.couponRedemption.findUnique({ where: { orderId } });
  const orderOf = async (orderId: string) => db.order.findUnique({ where: { id: orderId } });
  const expectErr = async (p: Promise<unknown>, code: string, step: string) => {
    try {
      await p;
    } catch (e) {
      assert.strictEqual((e as { code?: string }).code, code, `${step}: sai mã lỗi (${(e as Error).message})`);
      return;
    }
    assert.fail(`${step}: phải ném lỗi ${code} nhưng lại thành công`);
  };

  // ---- Thuần: chuẩn hoá mã + tính giảm ----
  assert.strictEqual(coupon.normalizeCouponCode(" giảm-10 "), "GIAM-10");
  assert.strictEqual(coupon.normalizeCouponCode("ab"), null);
  assert.strictEqual(coupon.normalizeCouponCode("mã đẹp"), "MADEP");
  assert.strictEqual(coupon.computeCouponDiscount({ kind: "PERCENT", value: 10n, maxDiscountVnd: null }, 50_000n), 5_000n);
  assert.strictEqual(coupon.computeCouponDiscount({ kind: "PERCENT", value: 33n, maxDiscountVnd: null }, 50_000n), 16_500n);
  assert.strictEqual(coupon.computeCouponDiscount({ kind: "PERCENT", value: 50n, maxDiscountVnd: 10_000n }, 50_000n), 10_000n);
  assert.strictEqual(coupon.computeCouponDiscount({ kind: "FIXED", value: 999_999n, maxDiscountVnd: null }, 50_000n), 50_000n);
  console.log("PASS thuần: chuẩn hoá mã + tính giảm (%, trần, cố định vượt tổng)");

  // ---- (a) Áp PERCENT hợp lệ ----
  await mkCoupon({ code: "GIAM10", kind: "PERCENT", value: 10 });
  const o1 = await mkOrder("user-a");
  const applied = await coupon.applyCouponToOrder(db, { orderId: o1.orderId, code: "giam10" });
  assert.strictEqual(applied.discountVnd, 5_000n);
  assert.strictEqual(applied.payableVnd, 45_000n);
  assert.strictEqual((await orderOf(o1.orderId))?.discountVnd, 5_000n);
  assert.strictEqual((await redemptionOf(o1.orderId))?.status, "RESERVED");
  console.log("PASS (a) áp PERCENT 10% -> giảm 5.000đ, RESERVED");

  // ---- (d1) Áp mã thứ 2 vào cùng đơn -> chặn ----
  await mkCoupon({ code: "GIAM20", kind: "PERCENT", value: 20 });
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o1.orderId, code: "GIAM20" }), "ORDER_HAS_COUPON", "áp 2 mã");
  console.log("PASS (d) áp 2 mã/1 đơn bị chặn");

  // ---- (d2) Bỏ mã -> RELEASED + giảm về 0; áp lại mã khác được ----
  const removed = await coupon.removeCouponFromOrder(db, o1.orderId);
  assert.strictEqual(removed.discountVnd, 5_000n);
  assert.strictEqual((await orderOf(o1.orderId))?.discountVnd, 0n);
  assert.strictEqual((await redemptionOf(o1.orderId))?.status, "RELEASED");
  const reapplied = await coupon.applyCouponToOrder(db, { orderId: o1.orderId, code: "GIAM20" });
  assert.strictEqual(reapplied.discountVnd, 10_000n);
  const reused = await redemptionOf(o1.orderId);
  assert.strictEqual(reused?.status, "RESERVED");
  assert.strictEqual(reused?.discountVnd, 10_000n);
  await coupon.removeCouponFromOrder(db, o1.orderId);
  await expectErr(coupon.removeCouponFromOrder(db, o1.orderId), "NO_COUPON", "bỏ mã khi chưa áp");
  console.log("PASS (d) bỏ mã -> RELEASED + 0đ; áp lại mã khác dùng lại dòng; bỏ tiếp -> NO_COUPON");

  // ---- (a2) FIXED + FIXED vượt tổng ----
  await mkCoupon({ code: "FIX20K", kind: "FIXED", value: 20_000 });
  const o2 = await mkOrder("user-a");
  assert.strictEqual((await coupon.applyCouponToOrder(db, { orderId: o2.orderId, code: "FIX20K" })).discountVnd, 20_000n);
  await mkCoupon({ code: "FIXBIG", kind: "FIXED", value: 999_999 });
  const o3 = await mkOrder("user-a");
  const big = await coupon.applyCouponToOrder(db, { orderId: o3.orderId, code: "FIXBIG" });
  assert.strictEqual(big.discountVnd, 50_000n);
  assert.strictEqual(big.payableVnd, 0n);
  console.log("PASS (a) FIXED 20.000đ; FIXED vượt tổng -> giảm bằng giá đơn, phải trả 0đ");

  // ---- (b) Các mã không dùng được -> fail-closed ----
  await mkCoupon({ code: "HETHAN", expiresAt: new Date(Date.now() - 60_000) });
  await mkCoupon({ code: "CHUABATDAU", startsAt: new Date(Date.now() + 3_600_000) });
  await mkCoupon({ code: "DANGTAT", active: false });
  await mkCoupon({ code: "DONTOITHIEU", minOrderVnd: 100_000 });
  const o4 = await mkOrder("user-b");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o4.orderId, code: "HETHAN" }), "EXPIRED", "hết hạn");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o4.orderId, code: "CHUABATDAU" }), "NOT_STARTED", "chưa bắt đầu");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o4.orderId, code: "DANGTAT" }), "INACTIVE", "đang tắt");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o4.orderId, code: "DONTOITHIEU" }), "MIN_ORDER", "dưới tối thiểu");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o4.orderId, code: "KHONGCO" }), "NOT_FOUND", "không tồn tại");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o4.orderId, code: "!!" }), "INVALID_CODE", "sai định dạng");
  assert.strictEqual(await redemptionOf(o4.orderId), null);
  assert.strictEqual((await orderOf(o4.orderId))?.discountVnd, 0n);
  console.log("PASS (b) hết hạn/chưa bắt đầu/tắt/dưới tối thiểu/không tồn tại/sai định dạng -> fail-closed sạch");

  // ---- (c1) maxUses = 1: hết lượt tổng + huỷ đơn trả lượt ----
  await mkCoupon({ code: "CHI1LUOT", maxUses: 1 });
  const o5 = await mkOrder("user-a");
  await coupon.applyCouponToOrder(db, { orderId: o5.orderId, code: "CHI1LUOT" });
  const o6 = await mkOrder("user-b");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o6.orderId, code: "CHI1LUOT" }), "EXHAUSTED", "hết lượt tổng");
  assert.strictEqual(await shop.cancelPendingOrder(db, o5.orderId), true);
  assert.strictEqual((await redemptionOf(o5.orderId))?.status, "RELEASED");
  assert.strictEqual((await orderOf(o5.orderId))?.discountVnd, 0n);
  await coupon.applyCouponToOrder(db, { orderId: o6.orderId, code: "CHI1LUOT" });
  console.log("PASS (c1)+(e) maxUses=1 chặn người thứ 2; huỷ đơn -> RELEASED, lượt được trả");

  // ---- (c2) maxUsesPerUser = 1 ----
  await mkCoupon({ code: "MOINGUOI1", maxUsesPerUser: 1 });
  const o7 = await mkOrder("user-c");
  await coupon.applyCouponToOrder(db, { orderId: o7.orderId, code: "MOINGUOI1" });
  const o8 = await mkOrder("user-c");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o8.orderId, code: "MOINGUOI1" }), "USER_LIMIT", "trần theo user");
  const o8b = await mkOrder("user-d");
  await coupon.applyCouponToOrder(db, { orderId: o8b.orderId, code: "MOINGUOI1" });
  console.log("PASS (c2) maxUsesPerUser=1 chặn cùng user, user khác vẫn áp được");

  // ---- (e2) Giao đơn -> USED + tiền tiết kiệm cộng đúng số giảm 1 lần ----
  const o9 = await mkOrder("user-save");
  await coupon.applyCouponToOrder(db, { orderId: o9.orderId, code: "GIAM10" });
  await db.order.update({ where: { id: o9.orderId }, data: { status: "PAID", paidAt: new Date() } });
  const delivered = await shop.deliverPaidOrder(db, o9.orderId);
  assert.ok(delivered);
  assert.strictEqual(delivered?.savingsCreditedVnd, 5_000n);
  assert.strictEqual((await redemptionOf(o9.orderId))?.status, "USED");
  const saver = await db.discordUser.findUnique({ where: { id: "user-save" } });
  assert.strictEqual(saver?.savingsVnd, 5_000n);
  assert.strictEqual(await shop.deliverPaidOrder(db, o9.orderId), null);
  assert.strictEqual((await db.discordUser.findUnique({ where: { id: "user-save" } }))?.savingsVnd, 5_000n);
  console.log("PASS (e) giao đơn -> redemption USED + tiết kiệm +5.000đ đúng 1 lần");

  // ---- (e3) Hết hạn -> RELEASED ----
  const o10 = await mkOrder("user-a");
  await coupon.applyCouponToOrder(db, { orderId: o10.orderId, code: "GIAM10" });
  await db.order.update({ where: { id: o10.orderId }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.strictEqual(await shop.expireOrder(db, o10.orderId), true);
  assert.strictEqual((await redemptionOf(o10.orderId))?.status, "RELEASED");
  assert.strictEqual((await orderOf(o10.orderId))?.discountVnd, 0n);
  console.log("PASS (e) đơn hết hạn -> RELEASED + giảm về 0");

  // ---- (f) Áp đồng thời, maxUses = 1 -> đúng 1 thắng ----
  await mkCoupon({ code: "DUA1LUOT", maxUses: 1 });
  const o11 = await mkOrder("user-x");
  const o12 = await mkOrder("user-y");
  const race = await Promise.allSettled([
    coupon.applyCouponToOrder(db, { orderId: o11.orderId, code: "DUA1LUOT" }),
    coupon.applyCouponToOrder(db, { orderId: o12.orderId, code: "DUA1LUOT" }),
  ]);
  assert.strictEqual(race.filter((r) => r.status === "fulfilled").length, 1);
  const raceLoser = race.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.strictEqual((raceLoser.reason as { code?: string }).code, "EXHAUSTED");
  const raceUses = await db.couponRedemption.count({
    where: { coupon: { code: "DUA1LUOT" }, status: { in: ["RESERVED", "USED"] } },
  });
  assert.strictEqual(raceUses, 1);
  console.log("PASS (f) áp đồng thời maxUses=1 -> đúng 1 thắng, 1 EXHAUSTED");

  // ---- (g1) Đơn Stock Sale -> chặn ----
  const campaign = await db.stockCampaign.create({
    data: {
      name: "Sale test", guildId: "g1", variantId: variant.id,
      productName: product.name, variantName: variant.name,
      originalPriceVnd: 60_000n, discountPriceVnd: 50_000n,
      totalStock: 10, availableStock: 10,
      startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 3_600_000),
      status: "ACTIVE", createdBy: "tester",
    },
  });
  const o13 = await mkOrder("user-a");
  const pickLog = await db.stockPickLog.create({
    data: { campaignId: campaign.id, discordId: "user-a", qty: 1, status: "ALLOCATED", orderId: o13.orderId },
  });
  await db.stockOrder.create({
    data: {
      orderNumber: "PUNISALE-2026-000001", orderId: o13.orderId, campaignId: campaign.id,
      pickLogId: pickLog.id, discordId: "user-a", qty: 1, unitPriceVnd: 50_000n, totalVnd: 50_000n,
    },
  });
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o13.orderId, code: "GIAM10" }), "STOCK_ORDER", "đơn stock");
  console.log("PASS (g) đơn Stock Sale -> chặn STOCK_ORDER");

  // ---- (g2) Đơn đã khoá checkout BNT Pay -> chặn ----
  const o14 = await mkOrder("user-a");
  await db.order.update({
    where: { id: o14.orderId },
    data: { payMethod: "BNTPAY", payMeta: JSON.stringify({ cryptoAmount: "20.5" }) },
  });
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o14.orderId, code: "GIAM10" }), "PAYMENT_LOCKED", "khoá USDT");
  console.log("PASS (g) đơn đã tạo checkout USDT -> chặn PAYMENT_LOCKED");

  // ---- (h1) PRIVATE: nhập đúng mã vẫn dùng được ----
  await mkCoupon({ code: "BIMAT", audience: "PRIVATE", kind: "FIXED", value: 7_000 });
  const o15 = await mkOrder("user-a");
  assert.strictEqual((await coupon.applyCouponToOrder(db, { orderId: o15.orderId, code: "BIMAT" })).discountVnd, 7_000n);
  console.log("PASS (h) PRIVATE nhập đúng mã -> dùng được");

  // ---- (h2) ROLE: sai/thiếu role -> NHƯ mã không tồn tại; đúng role -> được ----
  await mkCoupon({ code: "MAVIP", audience: "ROLE", roleId: "role-vip", kind: "PERCENT", value: 30 });
  const o16 = await mkOrder("user-a");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o16.orderId, code: "MAVIP" }), "NOT_FOUND", "ROLE thiếu role");
  await expectErr(
    coupon.applyCouponToOrder(db, { orderId: o16.orderId, code: "MAVIP", memberRoleIds: ["role-thuong"] }),
    "NOT_FOUND", "ROLE sai role",
  );
  const vip = await coupon.applyCouponToOrder(db, { orderId: o16.orderId, code: "MAVIP", memberRoleIds: ["role-vip"] });
  assert.strictEqual(vip.discountVnd, 15_000n);
  console.log("PASS (h) ROLE: thiếu/sai role -> NOT_FOUND (không lộ loại mã); đúng role -> giảm 30%");

  // ---- (h3) USER: chỉ user được chỉ định ----
  const userCoupon = await mkCoupon({ code: "RIENG-A", audience: "USER", kind: "FIXED", value: 9_000 });
  await db.couponUser.create({ data: { couponId: userCoupon.id, userId: "user-a" } });
  const o17 = await mkOrder("user-b");
  await expectErr(coupon.applyCouponToOrder(db, { orderId: o17.orderId, code: "RIENG-A" }), "NOT_FOUND", "USER sai người");
  const o18 = await mkOrder("user-a");
  assert.strictEqual((await coupon.applyCouponToOrder(db, { orderId: o18.orderId, code: "RIENG-A" })).discountVnd, 9_000n);
  console.log("PASS (h) USER: user khác -> NOT_FOUND; đúng user được chỉ định -> dùng được");

  await db.$disconnect();
  console.log("\nALL COUPON TESTS PASS");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
