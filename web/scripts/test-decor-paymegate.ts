import "./test-bootstrap";
/**
 * Kiểm chứng DECOR TRẢ BẰNG PAYMEGATE (nối 2026-12-03 theo lệnh
 * Tín 18:43: panel mua decor báo "Đường thanh toán cho mục này
 * đang tạm đóng" trên production dù PayMeGate đang chạy thật —
 * gốc: decor chỉ tính SePay/Boltcoin của kênh Discord + puni_store,
 * cả hai đều CHƯA cấu hình ở production, trong khi PayMeGate đã
 * cấu hình + bật nhưng decor bị chặn ở mọi lớp).
 *
 * CÁCH LY: DB TEST (bootstrap chặn production); API PayMeGate
 * MOCK bằng global fetch (URL lạ ném lỗi) — không gọi cổng thật.
 *
 * Ca kiểm:
 *  1. webDecorPayMethods: PMG chưa cấu hình -> paymegate=false;
 *     đã cấu hình -> true (sepay/boltcoin vẫn false).
 *  2. buyWebDecorOrder (không method) tạo được đơn khi CHỈ
 *     PayMeGate sẵn sàng (trước sửa: ném "tạm đóng").
 *  3. selectWebDecorPayMethod PAYMEGATE: phiên PurchasePayment
 *     method PAYMEGATE + providerRef khoá orderUUID + payData
 *     provider=paymegate kèm checkoutUrl; getWebDecorPayInfo
 *     thấy method PAYMEGATE.
 *  4. settlePaymegatePurchase: sai tiền -> mismatch (phiên vẫn
 *     PENDING); đúng tiền -> ok, phiên EXECUTED, đơn rời
 *     AWAITING_PAYMENT; gọi lại -> alreadyPaid; uuid lạ ->
 *     not_found.
 */
let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};

const PMG_UUID = "pmg-uuid-decor-test-1";
const PMG_CHECKOUT = "https://checkout.paymegate.example/decor-session";

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  if (!/test|127\.0\.0\.1:5433|localhost:5433/.test(dbUrl)) {
    console.error("⛔ DATABASE_URL không phải DB test — dừng.");
    process.exit(1);
  }

  const { prisma } = await import("../src/lib/db");
  const { setSetting, getSettings } = await import("../src/lib/settings");
  const decorWeb = await import("../src/lib/puni-decor-web");
  const purchase = await import("../src/lib/purchase");

  // Mock fetch: chỉ API PayMeGate; URL lạ -> lỗi (không gọi thật).
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    if (u === "https://api.paymegate.com/v1/orders" && (init?.method || "GET") === "POST") {
      const body = JSON.parse(String(init.body || "{}"));
      return new Response(JSON.stringify({
        success: true,
        data: {
          orderUUID: PMG_UUID, status: "PENDING",
          amount: body.amount, currency: body.currency,
          externalId: body.externalId, checkoutUrl: PMG_CHECKOUT,
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`fetch lạ bị chặn trong test: ${u}`);
  }) as any;

  const savedSettings = await getSettings();
  const restoreKeys = ["paymegate_enabled", "paymegate_api_key", "paymegate_signing_secret", "paymegate_methods"];
  const sfx = `dpmg${Date.now().toString(36)}`;
  let providerId = 0, categoryId = 0, productId = 0, variantId = 0;
  const buyerDiscord = `9${Math.floor(100000000 + Math.random() * 899999999)}`;

  try {
    // Fixture decor: provider + bộ sưu tập (slug cc-) + sản phẩm
    // API + gói. fulfilment MANUAL để settle không gọi provider.
    const provider = await prisma.provider.create({
      data: { name: `DPMG Source ${sfx}`, apiUrl: "https://example.invalid/api", apiKey: "test", driver: "STANDARD" },
    });
    providerId = provider.id;
    const cat = await prisma.premiumCategory.create({
      data: { name: `DPMG Col ${sfx}`, slug: `cc-dpmg-${sfx}`, sort: 99, active: true },
    });
    categoryId = cat.id;
    const product = await prisma.premiumProduct.create({
      data: {
        categoryId: cat.id, name: `DPMG Decor ${sfx}`, slug: `dpmg-decor-${sfx}`,
        fulfillment: "MANUAL", providerId: provider.id, providerProductId: `dpmg-${sfx}`, active: true,
      },
    });
    productId = product.id;
    const variant = await prisma.premiumVariant.create({
      data: { productId: product.id, name: "Gói DPMG", price: 50000, active: true },
    });
    variantId = variant.id;

    // 1) PMG chưa cấu hình -> paymegate=false.
    await setSetting("paymegate_enabled", "0");
    await setSetting("paymegate_api_key", "");
    let methods = await decorWeb.webDecorPayMethods();
    check("1a chưa cấu hình: paymegate=false", methods.paymegate === false, JSON.stringify(methods));

    // Đã cấu hình + bật -> true; sepay/boltcoin kênh Discord vẫn false.
    await setSetting("paymegate_enabled", "1");
    await setSetting("paymegate_api_key", "test-api-key");
    await setSetting("paymegate_signing_secret", "test-signing-secret");
    methods = await decorWeb.webDecorPayMethods();
    check("1b đã cấu hình: paymegate=true", methods.paymegate === true, JSON.stringify(methods));

    // 2) Tạo đơn không method khi chỉ PMG sẵn sàng.
    const bought = await decorWeb.buyWebDecorOrder({
      discordId: buyerDiscord, username: "dpmg-buyer", variantId, qty: 1,
    });
    check("2 tạo đơn decor được với chỉ PayMeGate", !!bought.code && bought.method === null, bought.code);

    // 3) Chọn cổng PAYMEGATE ở màn thanh toán.
    const sel = await decorWeb.selectWebDecorPayMethod({
      discordId: buyerDiscord, code: bought.code, method: "PAYMEGATE",
    });
    const pd: any = sel?.payData || {};
    check("3a chọn PAYMEGATE: payData provider=paymegate + checkoutUrl",
      sel?.method === "PAYMEGATE" && pd.provider === "paymegate" && pd.checkoutUrl === PMG_CHECKOUT,
      JSON.stringify({ method: sel?.method, provider: pd.provider, checkoutUrl: pd.checkoutUrl }));
    const order1 = await prisma.premiumOrder.findFirst({ where: { code: bought.code } });
    const pp = order1?.purchasePaymentId
      ? await prisma.purchasePayment.findUnique({ where: { id: order1.purchasePaymentId } })
      : null;
    check("3b phiên: method PAYMEGATE + providerRef khoá orderUUID + amount 50000",
      !!pp && pp.method === "PAYMEGATE" && pp.providerRef === `Paymegate:${PMG_UUID}` && pp.amount === 50000,
      pp ? `${pp.method} ${pp.providerRef} ${pp.amount}` : "no-session");
    const info = await decorWeb.getWebDecorPayInfo(buyerDiscord, bought.code);
    check("3c pay-info thấy method PAYMEGATE + methods.paymegate", info?.method === "PAYMEGATE" && info?.methods?.paymegate === true);

    // 4) Settle: sai tiền -> mismatch; đúng -> EXECUTED + đơn rời AWAITING; lại -> alreadyPaid; lạ -> not_found.
    const bad = await purchase.settlePaymegatePurchase({ orderUUID: PMG_UUID, currency: "VND", amount: "49000", ref: "tx-bad" });
    check("4a sai tiền -> mismatch", bad.kind === "mismatch", bad.kind);
    const ppAfterBad = await prisma.purchasePayment.findUnique({ where: { id: pp!.id } });
    check("4b phiên vẫn PENDING sau mismatch", ppAfterBad?.status === "PENDING", ppAfterBad?.status);
    const ok = await purchase.settlePaymegatePurchase({ orderUUID: PMG_UUID, currency: "VND", amount: "50000", ref: "tx-ok-1" });
    check("4c đúng tiền -> ok", ok.kind === "ok", ok.kind + (ok.detail ? ` (${ok.detail})` : ""));
    const ppDone = await prisma.purchasePayment.findUnique({ where: { id: pp!.id } });
    check("4d phiên EXECUTED", ppDone?.status === "EXECUTED", ppDone?.status);
    // Đơn rời AWAITING_PAYMENT ở bước quét kích hoạt riêng (đúng
    // thiết kế hiện hành cho mọi cổng decor: settle chỉ EXECUTED
    // phiên; activateSettledDiscordOrders mới fulfill đơn).
    const { activateSettledDiscordOrders } = await import("../src/lib/discord-shop");
    await activateSettledDiscordOrders();
    const orderDone = await prisma.premiumOrder.findFirst({ where: { code: bought.code } });
    check("4e đơn được kích hoạt rời AWAITING_PAYMENT sau quét", orderDone?.status !== "AWAITING_PAYMENT", orderDone?.status);
    const again = await purchase.settlePaymegatePurchase({ orderUUID: PMG_UUID, currency: "VND", amount: "50000", ref: "tx-ok-1" });
    check("4f gọi lại -> alreadyPaid", again.kind === "alreadyPaid", again.kind);
    const missing = await purchase.settlePaymegatePurchase({ orderUUID: "uuid-la-khong-co", currency: "VND", amount: "50000", ref: "tx-x" });
    check("4g uuid lạ -> not_found", missing.kind === "not_found", missing.kind);
  } finally {
    globalThis.fetch = realFetch;
    // Dọn fixture + khôi phục Setting.
    await prisma.premiumOrder.deleteMany({ where: { variantId } }).catch(() => {});
    await prisma.purchasePayment.deleteMany({ where: { providerRef: `Paymegate:${PMG_UUID}` } }).catch(() => {});
    if (variantId) await prisma.premiumVariant.deleteMany({ where: { id: variantId } }).catch(() => {});
    if (productId) await prisma.premiumProduct.deleteMany({ where: { id: productId } }).catch(() => {});
    if (categoryId) await prisma.premiumCategory.deleteMany({ where: { id: categoryId } }).catch(() => {});
    if (providerId) await prisma.provider.deleteMany({ where: { id: providerId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { discordId: buyerDiscord } }).catch(() => {});
    for (const k of restoreKeys) {
      await setSetting(k, savedSettings[k] ?? "").catch(() => {});
    }
    await prisma.$disconnect();
  }

  console.log(`\n== test-decor-paymegate: ${pass} PASS / ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error("FATAL", e); process.exit(1); });
