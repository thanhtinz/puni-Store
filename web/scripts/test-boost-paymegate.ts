import "./test-bootstrap";
/**
 * Kiểm chứng BOOST WEB TRẢ BẰNG PAYMEGATE (sửa lỗi 2026-12-02:
 * shop báo "Cổng thanh toán đang tạm đóng" dù PayMeGate đã cấu
 * hình + bật, vì điều kiện mở cổng chỉ tính SePay + Boltcoin và
 * đường boost chưa hề hỗ trợ method PAYMEGATE).
 *
 * CÁCH LY TUYỆT ĐỐI: DB TEST (bootstrap chặn production). API
 * PayMeGate được MOCK bằng cách thay global fetch trong tiến
 * trình test (mọi URL lạ đều ném lỗi) — KHÔNG gọi cổng thật,
 * KHÔNG tốn tiền. FX dùng snapshot seed sẵn trong Setting test
 * (1 USD = 26.170 VNĐ) nên số tiền quy đổi xác định.
 *
 * Ca kiểm:
 *  1. PMG chưa cấu hình -> tạo đơn boost PAYMEGATE bị chặn
 *     PAY_NOT_CONFIGURED (không tạo dòng đơn nào).
 *  2. PMG đã cấu hình -> tạo đơn được: payMethod PAYMEGATE,
 *     payMeta snapshot {provider, orderUUID, currency, amount},
 *     số USD = giá VNĐ / tỉ giá; getPuniBoostPayInfo trả khối
 *     paymegate (không rơi xuống thông tin SePay).
 *  3. settlePuniBoostOrderPaidByPaymegate: sai tiền -> mismatch
 *     (đơn vẫn AWAITING_PAYMENT); sai tiền tệ -> mismatch; đúng
 *     -> paid + paymentRef PAYMEGATE:<ref>; gọi lại -> alreadyPaid;
 *     mã lạ -> not_found; đơn SePay -> mismatch method.
 *
 * Chạy qua runner chính thức: bash scripts/run-ci-tests.sh
 */
import { Pool } from "pg";

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};

const PMG_UUID = "pmg-uuid-boost-test-1";
const PMG_CHECKOUT = "https://checkout.paymegate.example/test-session";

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
  const { setSetting } = await import("../src/lib/settings");
  const { FX_SETTING_KEY } = await import("../src/lib/fx");

  // DB bot giả lập trong DB test (cổng SePay sẵn sàng như suite cũ).
  const pool = new Pool({ connectionString: dbUrl });
  await pool.query(`CREATE TABLE IF NOT EXISTS "Setting" (key text PRIMARY KEY, value text)`);
  const botSettings: Record<string, string> = {
    pay_enabled: "1",
    pay_provider: "sepay",
    pay_bank_code: "TCB",
    pay_bank_account: "190399999999",
    pay_bank_holder: "PUNI TEST SHOP",
    pay_session_minutes: "30",
    pay_webhook_secret: puniDb.encryptStockData("test-sepay-secret-boost-pmg"),
  };
  for (const [k, v] of Object.entries(botSettings)) {
    await pool.query(`INSERT INTO "Setting" (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [k, v]);
  }
  await pool.end();

  await prisma.puniBoostOrder.deleteMany({});
  await prisma.puniBoostPackage.deleteMany({});
  const pkg = await boost.savePuniBoostPackage({ name: "14 Boost · 1 tháng", boosts: 14, months: 1, priceVnd: 261700, sort: 1 });
  check("tạo gói boost cho test", pkg.id > 0);
  const USER = "999000111222444";

  /* ---- 1. PMG chưa cấu hình -> chặn ---- */
  await setSetting("paymegate_enabled", "0");
  await setSetting("paymegate_api_key", "");
  const blocked = await boost.createPuniBoostOrder({
    discordId: USER, username: "khach_test", packageId: pkg.id, invite: "discord.gg/testserver", payMethod: "PAYMEGATE",
  }).catch((e) => e);
  check("PMG chưa cấu hình -> PAY_NOT_CONFIGURED", blocked instanceof boost.PuniBoostError && blocked.code === "PAY_NOT_CONFIGURED",
    blocked instanceof Error ? blocked.message : String(blocked));
  const countAfterBlock = await prisma.puniBoostOrder.count();
  check("không tạo dòng đơn nào khi bị chặn", countAfterBlock === 0, `count=${countAfterBlock}`);

  /* ---- 2. PMG đã cấu hình + FX seed + mock fetch ---- */
  await setSetting("paymegate_enabled", "1");
  await setSetting("paymegate_api_key", "pmg_live_TESTKEY_boost");
  await setSetting("paymegate_signing_secret", "test-signing-secret-boost");
  await setSetting("paymegate_methods", "*");
  // parseFxSnapshot đòi ĐỦ tỉ giá mọi tiền tệ shop hỗ trợ — seed
  // đủ 15 mã (chỉ USD/VND dùng cho khẳng định, còn lại giá trị
  // dương bất kỳ cho hợp lệ).
  await setSetting(FX_SETTING_KEY, JSON.stringify({
    base: "USD", fetchedAt: Date.now(), stale: false,
    rates: {
      USD: 1, VND: 26170, EUR: 0.92, GBP: 0.79, CNY: 7.24, JPY: 155,
      KRW: 1470, THB: 34.5, IDR: 15900, PHP: 58.7, RUB: 100, INR: 84.5,
      AED: 3.67, BRL: 6.05, TRY: 34.7,
    },
  }));

  const realFetch = globalThis.fetch;
  const pmgCalls: { url: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (url: unknown, init?: { method?: string; body?: string }) => {
    const u = String(url);
    if (u.includes("paymegate") && init?.method === "POST" && u.endsWith("/v1/orders")) {
      const body = JSON.parse(init.body || "{}") as Record<string, unknown>;
      pmgCalls.push({ url: u, body });
      return new Response(JSON.stringify({
        success: true,
        data: { orderUUID: PMG_UUID, status: "PENDING", amount: body.amount, currency: body.currency, externalId: body.externalId, checkoutUrl: PMG_CHECKOUT },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`fetch lạ trong test: ${u}`);
  }) as typeof fetch;

  try {
    const created = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id, invite: "discord.gg/testserver",
      payMethod: "PAYMEGATE", displayCurrency: "USD",
    });
    check("tạo đơn boost PMG được", boost.isPuniBoostCode(created.orderCode), created.orderCode);
    check("kết quả trả khối paymegate (USD 10.00)", created.paymegate?.currency === "USD" && created.paymegate?.amount === "10.00"
      && created.paymegate?.checkoutUrl === PMG_CHECKOUT, JSON.stringify(created.paymegate));
    check("sepay/boltcoin null cho đơn PMG", created.sepay === null && created.boltcoin === null);
    check("PMG API được gọi đúng 1 lần với externalId = mã đơn", pmgCalls.length === 1 && pmgCalls[0].body.externalId === created.orderCode,
      JSON.stringify(pmgCalls[0]?.body ?? null));
    const row = await prisma.puniBoostOrder.findUnique({ where: { code: created.orderCode } });
    const meta = JSON.parse(row?.payMeta || "{}") as Record<string, unknown>;
    check("DB: payMethod PAYMEGATE + snapshot khớp", row?.payMethod === "PAYMEGATE" && meta.provider === "paymegate"
      && meta.orderUUID === PMG_UUID && meta.currency === "USD" && meta.amount === "10.00", JSON.stringify(meta));

    const info = await boost.getPuniBoostPayInfo(USER, created.orderCode);
    check("getPuniBoostPayInfo trả khối paymegate", info?.paymegate?.checkoutUrl === PMG_CHECKOUT
      && info?.paymegate?.currency === "USD" && info?.paymegate?.amount === "10.00" && info?.sepay === null,
      JSON.stringify(info?.paymegate));

    /* ---- 3. settle qua webhook PMG ---- */
    const wrongAmount = await boost.settlePuniBoostOrderPaidByPaymegate({ code: created.orderCode, currency: "USD", amount: "9.99", ref: "tx-wrong" });
    check("sai số tiền -> mismatch", wrongAmount.kind === "mismatch", JSON.stringify(wrongAmount));
    let after = await prisma.puniBoostOrder.findUnique({ where: { code: created.orderCode } });
    check("sai tiền: đơn vẫn chờ thanh toán", after?.status === "AWAITING_PAYMENT" && !after?.paidAt);

    const wrongCur = await boost.settlePuniBoostOrderPaidByPaymegate({ code: created.orderCode, currency: "EUR", amount: "10.00", ref: "tx-wrong2" });
    check("sai tiền tệ -> mismatch", wrongCur.kind === "mismatch", JSON.stringify(wrongCur));

    const ok = await boost.settlePuniBoostOrderPaidByPaymegate({ code: created.orderCode, currency: "USD", amount: "10.00", ref: "tx-test-1" });
    check("đúng tiền -> paid", ok.kind === "paid", JSON.stringify(ok));
    after = await prisma.puniBoostOrder.findUnique({ where: { code: created.orderCode } });
    check("đơn ghi paymentRef PAYMEGATE:<ref> + paidAt", after?.paymentRef === "PAYMEGATE:tx-test-1" && !!after?.paidAt,
      `ref=${after?.paymentRef ?? ""} status=${after?.status ?? ""}`);

    const again = await boost.settlePuniBoostOrderPaidByPaymegate({ code: created.orderCode, currency: "USD", amount: "10.00", ref: "tx-test-1" });
    check("webhook trùng -> alreadyPaid", again.kind === "alreadyPaid", JSON.stringify(again));

    const notFound = await boost.settlePuniBoostOrderPaidByPaymegate({ code: "BST999999999", currency: "USD", amount: "1.00", ref: "tx-x" });
    check("mã lạ -> not_found", notFound.kind === "not_found", JSON.stringify(notFound));

    const sepayOrder = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id, invite: "discord.gg/testserver", payMethod: "SEPAY",
    });
    const wrongMethod = await boost.settlePuniBoostOrderPaidByPaymegate({ code: sepayOrder.orderCode, currency: "USD", amount: "10.00", ref: "tx-y" });
    check("đơn SePay bị settle kiểu PMG -> mismatch", wrongMethod.kind === "mismatch", JSON.stringify(wrongMethod));
    const sepayRow = await prisma.puniBoostOrder.findUnique({ where: { code: sepayOrder.orderCode } });
    check("đơn SePay không bị đụng", sepayRow?.status === "AWAITING_PAYMENT" && !sepayRow?.paidAt);
  } finally {
    globalThis.fetch = realFetch;
    // Dọn cấu hình test khỏi Setting web để không ảnh hưởng suite khác.
    await setSetting("paymegate_enabled", "0");
    await setSetting("paymegate_api_key", "");
    await setSetting("paymegate_signing_secret", "");
    await prisma.$disconnect();
  }

  console.log(`\n== test-boost-paymegate: ${pass} PASS / ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error("SUITE ERROR", e);
  process.exit(1);
});
