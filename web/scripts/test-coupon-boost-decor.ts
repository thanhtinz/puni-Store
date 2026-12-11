import "./test-bootstrap";
/**
 * Kiểm chứng MÃ GIẢM GIÁ Ở FORM MUA — MỞ RỘNG BOOST + TRANG TRÍ
 * (Tín lệnh 2026-12-04: "Mã giảm giá form mua đâu" — hàng mã phải
 * có ở MỌI form mua và áp THẬT ở tầng tạo đơn).
 *
 * Hai họ dùng ĐÚNG engine mã web (lib/promo checkPromo/consumePromo,
 * bảng DiscountCode) với PHẠM VI theo họ:
 * - BOOST: scope BOOST, kênh WEB, chốt ở createPuniBoostOrder —
 *   kiểm TRƯỚC khi sinh đơn, ghi nhận lượt dùng trong CÙNG
 *   transaction tạo đơn, số phải trả = priceVnd - discountVnd ở
 *   mọi bề mặt (kết quả tạo đơn, getPuniBoostPayInfo, webhook
 *   SePay đối soát). Đơn HUỶ (tạo cổng lỗi) / HẾT HẠN -> HOÀN
 *   lượt đúng 1 lần (cờ promoReleased trên đơn).
 * - DECOR: scope DECOR, kênh DISCORD (đơn decor chạy lõi
 *   Discord như luật tách kênh), chốt ở createDiscordPendingOrder
 *   qua buyWebDecorOrder — tổng đơn đã trừ mã; lượt dùng ghi
 *   nhận ở fulfill như MỌI đơn Discord hiện hành (đơn huỷ/hết
 *   hạn trước thanh toán = chưa từng ghi lượt -> không cần hoàn).
 *
 * CÁCH LY TUYỆT ĐỐI: DB TEST (bootstrap chặn production); DB bot
 * giả lập trong DB test như test-puni-boost-web (bảng Setting +
 * PUNI_STORE_DATABASE_URL trỏ vào DB test). Không gọi cổng/Veyra
 * thật: đơn boost chỉ tạo ở trạng thái chờ + webhook SePay giả
 * chữ ký bằng secret test; fulfil nền sau PAID fail-closed vì
 * thiếu key Veyra (đúng hành vi production khi thiếu cấu hình).
 *
 * Chạy qua runner chính thức: bash scripts/run-ci-tests.sh
 */
import { Pool } from "pg";

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SEPAY_SECRET = "test-sepay-secret-coupon-boost-decor";
const BNT_SECRET = "test-bnt-secret-coupon-boost-decor";

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  if (!/test|127\.0\.0\.1:5433|localhost:5433/.test(dbUrl)) {
    console.error("⛔ DATABASE_URL không phải DB test — dừng.");
    process.exit(1);
  }
  process.env.PUNI_STORE_DATABASE_URL = dbUrl;

  const { prisma } = await import("../src/lib/db");
  const puniDb = await import("../src/lib/puni-store-db");
  const boost = await import("../src/lib/puni-boost");
  const decorWeb = await import("../src/lib/puni-decor-web");
  const { setSetting, getSettings } = await import("../src/lib/settings");

  // Bảng Setting tối thiểu của bot + cấu hình SePay giả (như
  // test-puni-boost-web) để tạo đơn boost + webhook chạy được.
  const pool = new Pool({ connectionString: dbUrl });
  await pool.query(`CREATE TABLE IF NOT EXISTS "Setting" (key text PRIMARY KEY, value text)`);
  const botSettings: Record<string, string> = {
    pay_enabled: "1",
    pay_provider: "sepay",
    pay_bank_code: "TCB",
    pay_bank_account: "190399999999",
    pay_bank_holder: "PUNI TEST SHOP",
    pay_session_minutes: "30",
    pay_webhook_secret: puniDb.encryptStockData(SEPAY_SECRET),
    pay_boltcoin_webhook_secret: puniDb.encryptStockData(BNT_SECRET),
  };
  for (const [k, v] of Object.entries(botSettings)) {
    await pool.query(`INSERT INTO "Setting" (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [k, v]);
  }
  await pool.end();

  const sfx = `cb${Date.now().toString(36)}`;
  const USER = "999000111222444";
  const usedOf = async (code: string) =>
    (await prisma.discountCode.findUnique({ where: { code }, select: { usedCount: true } }))?.usedCount ?? -1;

  // Dọn dữ liệu test cũ + nạp mã kiểm.
  await prisma.puniBoostOrder.deleteMany({});
  await prisma.puniBoostPackage.deleteMany({});
  await prisma.discountCode.deleteMany({ where: { code: { startsWith: "CB" } } });
  const C = {
    BST20: `CB-BST20-${sfx}`.toUpperCase(),
    PREM10: `CB-PREM10-${sfx}`.toUpperCase(),
    ALL5: `CB-ALL5-${sfx}`.toUpperCase(),
    BSTONE: `CB-BSTONE-${sfx}`.toUpperCase(),
    BSTMIN: `CB-BSTMIN-${sfx}`.toUpperCase(),
    DEC20: `CB-DEC20-${sfx}`.toUpperCase(),
    BSTDIS: `CB-BSTDIS-${sfx}`.toUpperCase(),
    DECWEB: `CB-DECWEB-${sfx}`.toUpperCase(),
    ALLDIS: `CB-ALLDIS-${sfx}`.toUpperCase(),
    DECMIN: `CB-DECMIN-${sfx}`.toUpperCase(),
  };
  await prisma.discountCode.createMany({
    data: [
      { code: C.BST20, channel: "WEB", type: "PERCENT", value: 20, scope: "BOOST" },
      { code: C.PREM10, channel: "WEB", type: "PERCENT", value: 10, scope: "PREMIUM" },
      { code: C.ALL5, channel: "WEB", type: "FIXED", value: 5000, scope: "ALL" },
      { code: C.BSTONE, channel: "WEB", type: "PERCENT", value: 10, scope: "BOOST", usageLimit: 1 },
      { code: C.BSTMIN, channel: "WEB", type: "PERCENT", value: 10, scope: "BOOST", minOrder: 999999999 },
      { code: C.DEC20, channel: "DISCORD", type: "PERCENT", value: 20, scope: "DECOR" },
      { code: C.BSTDIS, channel: "DISCORD", type: "PERCENT", value: 30, scope: "BOOST" },
      { code: C.DECWEB, channel: "WEB", type: "PERCENT", value: 20, scope: "DECOR" },
      { code: C.ALLDIS, channel: "DISCORD", type: "FIXED", value: 7000, scope: "ALL" },
      { code: C.DECMIN, channel: "DISCORD", type: "PERCENT", value: 10, scope: "DECOR", minOrder: 999999999 },
    ] as any,
  });

  const pkg = await boost.savePuniBoostPackage({ name: "14 Boost · 1 tháng", boosts: 14, months: 1, priceVnd: 150000, sort: 1 });
  const boostOrderCount = () => prisma.puniBoostOrder.count();

  try {
    /* ============ BOOST ============ */
    // 1) Mã đúng họ: trừ đúng %, ghi lên đơn, ghi nhận lượt.
    const o1 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id,
      invite: "discord.gg/testserver", payMethod: "SEPAY", promoCode: C.BST20,
    });
    check("B1 boost: tổng gốc giữ nguyên", o1.totalVnd === "150000", o1.totalVnd);
    check("B1 boost: giảm 20% = 30.000", o1.discountVnd === "30000", o1.discountVnd);
    check("B1 boost: phải trả 120.000", o1.payableVnd === "120000", o1.payableVnd);
    const row1 = await prisma.puniBoostOrder.findUnique({ where: { code: o1.orderCode } });
    check("B1 boost: đơn ghi discountVnd + promoCode", row1?.discountVnd === 30000 && row1?.promoCode === C.BST20);
    check("B1 boost: lượt dùng +1 ngay khi tạo đơn", (await usedOf(C.BST20)) === 1);
    const info1 = await boost.getPuniBoostPayInfo(USER, o1.orderCode);
    check("B1 boost: payInfo khớp số đã giảm", info1?.discountVnd === "30000" && info1?.payableVnd === "120000");

    // 2) Webhook SePay đối soát theo số PHẢI TRẢ: trả đủ giá gốc
    //    (chưa trừ mã) = mismatch; trả đúng số sau giảm = PAID.
    const wh = (amount: number, content: string) => ({ content, code: "", transferAmount: amount, referenceCode: "FT-CB-1", id: 777 });
    const gross = await boost.handleBoostSepayWebhook(`Apikey ${SEPAY_SECRET}`, wh(150000, o1.orderCode));
    check("B2 boost: webhook trả giá gốc -> amount_mismatch", gross.payload.error === "amount_mismatch");
    const paid = await boost.handleBoostSepayWebhook(`Apikey ${SEPAY_SECRET}`, wh(120000, o1.orderCode));
    check("B2 boost: webhook trả số sau giảm -> paid", paid.payload.paid === true);
    await sleep(2500); // chờ fulfil nền fail-closed (thiếu key Veyra)
    check("B2 boost: đơn đã trả KHÔNG hoàn lượt mã", (await usedOf(C.BST20)) === 1);
    const rowPaid = await prisma.puniBoostOrder.findUnique({ where: { code: o1.orderCode } });
    check("B2 boost: promoReleased vẫn false sau trả", rowPaid?.promoReleased === false, rowPaid?.status);

    // 3) Mã của họ khác (PREMIUM) áp cho boost -> chặn, không sinh đơn.
    const before3 = await boostOrderCount();
    const e3 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id,
      invite: "discord.gg/testserver", payMethod: "SEPAY", promoCode: C.PREM10,
    }).catch((e) => e);
    check("B3 boost: mã scope PREMIUM bị chặn rõ", e3 instanceof Error && String(e3.message).includes("không áp dụng cho loại đơn này"), String(e3?.message || e3));
    check("B3 boost: không sinh đơn khi mã sai họ", (await boostOrderCount()) === before3);

    // 4) Mã scope ALL áp được cho boost.
    const o4 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id,
      invite: "discord.gg/testserver", promoCode: C.ALL5,
    });
    check("B4 boost: mã ALL giảm cố định 5.000", o4.discountVnd === "5000" && o4.payableVnd === "145000", o4.payableVnd);
    check("B4 boost: lượt mã ALL = 1", (await usedOf(C.ALL5)) === 1);

    // 5) Mã không tồn tại -> chặn, không sinh đơn.
    const before5 = await boostOrderCount();
    const e5 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id,
      invite: "discord.gg/testserver", promoCode: "CB-KHONG-CO-THAT",
    }).catch((e) => e);
    check("B5 boost: mã sai bị chặn", e5 instanceof Error && String(e5.message).includes("không hợp lệ"), String(e5?.message || e5));
    check("B5 boost: không sinh đơn khi mã sai", (await boostOrderCount()) === before5);

    // 6) Hết lượt: mã giới hạn 1 lượt — đơn 1 qua, đơn 2 chặn.
    const o6 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id,
      invite: "discord.gg/testserver", promoCode: C.BSTONE,
    });
    check("B6 boost: lượt đầu dùng được", o6.discountVnd === "15000" && (await usedOf(C.BSTONE)) === 1);
    const before6 = await boostOrderCount();
    const e6 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id,
      invite: "discord.gg/testserver", promoCode: C.BSTONE,
    }).catch((e) => e);
    check("B6 boost: lượt 2 bị chặn hết lượt", e6 instanceof Error && String(e6.message).includes("hết lượt"), String(e6?.message || e6));
    check("B6 boost: không sinh đơn khi hết lượt", (await boostOrderCount()) === before6);

    // 7) Đơn tối thiểu chưa đạt -> chặn.
    const e7 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id,
      invite: "discord.gg/testserver", promoCode: C.BSTMIN,
    }).catch((e) => e);
    check("B7 boost: chưa đạt đơn tối thiểu bị chặn", e7 instanceof Error && String(e7.message).includes("chỉ áp dụng cho đơn từ"), String(e7?.message || e7));

    // 8) HẾT HẠN -> hoàn lượt đúng 1 lần (đọc lại không hoàn nữa).
    await prisma.puniBoostOrder.update({ where: { code: o4.orderCode }, data: { expiresAt: new Date(Date.now() - 60000) } });
    const info8 = await boost.getPuniBoostPayInfo(USER, o4.orderCode);
    check("B8 boost: quá hạn -> EXPIRED", info8?.status === "EXPIRED", String(info8?.status));
    check("B8 boost: lượt mã được hoàn về 0", (await usedOf(C.ALL5)) === 0);
    const row8 = await prisma.puniBoostOrder.findUnique({ where: { code: o4.orderCode } });
    check("B8 boost: cờ promoReleased đã chốt", row8?.promoReleased === true);
    await boost.getPuniBoostPayInfo(USER, o4.orderCode);
    check("B8 boost: đọc lại không hoàn lượt lần 2", (await usedOf(C.ALL5)) === 0);

    /* ============ DECOR ============ */
    // Fixture decor như test-decor-paymegate: provider + bộ
    // sưu tập cc- + sản phẩm API + gói MANUAL 50.000.
    const savedSettings = await getSettings();
    const restoreKeys = ["paymegate_enabled", "paymegate_api_key", "paymegate_signing_secret", "paymegate_methods"];
    const provider = await prisma.provider.create({
      data: { name: `CB Source ${sfx}`, apiUrl: "https://example.invalid/api", apiKey: "test", driver: "STANDARD" },
    });
    const cat = await prisma.premiumCategory.create({
      data: { name: `CB Col ${sfx}`, slug: `cc-cb-${sfx}`, sort: 99, active: true },
    });
    const product = await prisma.premiumProduct.create({
      data: {
        categoryId: cat.id, name: `CB Decor ${sfx}`, slug: `cb-decor-${sfx}`,
        fulfillment: "MANUAL", providerId: provider.id, providerProductId: `cb-${sfx}`, active: true,
      },
    });
    const variant = await prisma.premiumVariant.create({
      data: { productId: product.id, name: "Gói CB", price: 50000, active: true },
    });
    const decorOrderCount = () => prisma.premiumOrder.count({ where: { discordUserId: USER } });
    try {
      await setSetting("paymegate_enabled", "1");
      await setSetting("paymegate_api_key", "test-api-key");
      await setSetting("paymegate_signing_secret", "test-signing-secret");

      // D1) Mã đúng họ DECOR (kênh DISCORD): tổng trừ đúng.
      const d1 = await decorWeb.buyWebDecorOrder({
        discordId: USER, username: "khach_test", variantId: variant.id, qty: 1, promoCode: C.DEC20,
      });
      check("D1 decor: tổng sau giảm 20% = 40.000", d1.total === 40000, String(d1.total));
      const dRow1 = await prisma.premiumOrder.findUnique({ where: { code: d1.code } });
      check("D1 decor: đơn ghi promoCode + promoDiscount", dRow1?.promoCode === C.DEC20 && dRow1?.promoDiscount === 10000);
      check("D1 decor: lượt ghi ở fulfill (luật đơn Discord) — tạo đơn chưa ghi", (await usedOf(C.DEC20)) === 0);

      // D2) Mã scope BOOST (kênh DISCORD) áp cho decor -> chặn.
      const beforeD2 = await decorOrderCount();
      const eD2 = await decorWeb.buyWebDecorOrder({
        discordId: USER, username: "khach_test", variantId: variant.id, qty: 1, promoCode: C.BSTDIS,
      }).catch((e) => e);
      check("D2 decor: mã scope BOOST bị chặn rõ", eD2 instanceof Error && String(eD2.message).includes("không áp dụng cho loại đơn này"), String(eD2?.message || eD2));
      check("D2 decor: không sinh đơn khi mã sai họ", (await decorOrderCount()) === beforeD2);

      // D3) Mã scope ALL (kênh DISCORD) áp được.
      const d3 = await decorWeb.buyWebDecorOrder({
        discordId: USER, username: "khach_test", variantId: variant.id, qty: 1, promoCode: C.ALLDIS,
      });
      check("D3 decor: mã ALL giảm cố định 7.000", d3.total === 43000, String(d3.total));

      // D4) Mã kho WEB áp cho decor (kênh DISCORD) -> chặn như mã sai.
      const beforeD4 = await decorOrderCount();
      const eD4 = await decorWeb.buyWebDecorOrder({
        discordId: USER, username: "khach_test", variantId: variant.id, qty: 1, promoCode: C.DECWEB,
      }).catch((e) => e);
      check("D4 decor: mã kênh WEB bị chặn (tách kênh)", eD4 instanceof Error && String(eD4.message).includes("không hợp lệ"), String(eD4?.message || eD4));
      check("D4 decor: không sinh đơn khi sai kênh", (await decorOrderCount()) === beforeD4);

      // D5) Đơn tối thiểu chưa đạt -> chặn.
      const eD5 = await decorWeb.buyWebDecorOrder({
        discordId: USER, username: "khach_test", variantId: variant.id, qty: 1, promoCode: C.DECMIN,
      }).catch((e) => e);
      check("D5 decor: chưa đạt đơn tối thiểu bị chặn", eD5 instanceof Error && String(eD5.message).includes("chỉ áp dụng cho đơn từ"), String(eD5?.message || eD5));
    } finally {
      for (const k of restoreKeys) await setSetting(k, (savedSettings as any)[k] ?? "");
      await prisma.premiumOrder.deleteMany({ where: { discordUserId: USER } });
      await prisma.premiumVariant.delete({ where: { id: variant.id } }).catch(() => {});
      await prisma.premiumProduct.delete({ where: { id: product.id } }).catch(() => {});
      await prisma.premiumCategory.delete({ where: { id: cat.id } }).catch(() => {});
      await prisma.provider.delete({ where: { id: provider.id } }).catch(() => {});
    }
  } finally {
    await prisma.discountCode.deleteMany({ where: { code: { in: Object.values(C) } } });
    await prisma.puniBoostOrder.deleteMany({});
    await prisma.puniBoostPackage.deleteMany({});
    await prisma.$disconnect();
  }

  console.log(`\n== test-coupon-boost-decor: ${pass} PASS / ${fail} FAIL ==`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("test-coupon-boost-decor CRASH:", e);
  process.exit(1);
});
