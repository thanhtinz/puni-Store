import "./test-bootstrap";
/**
 * Kiểm chứng LUỒNG CHỌN CỔNG Ở MÀN THANH TOÁN (Tín lệnh
 * 2026-12-02 22:27): form mua web KHÔNG chọn cổng nữa — tạo đơn
 * KHÔNG kèm method vẫn hợp lệ (đơn chờ thanh toán, chưa chọn
 * cổng), chọn method ở bước thanh toán mới khởi tạo artefacts
 * của cổng đó; chọn lại cùng cổng KHÔNG tạo trùng ở cổng ngoài;
 * đổi cổng vẫn giữ artefacts cũ và webhook của cổng cũ KHỚP thì
 * vẫn chốt (tiền về cổng nào khớp thì chốt cổng đó).
 *
 * Ba hệ đơn:
 *  - CATALOG (createPuniWebOrder/selectPuniWebPayMethod —
 *    DB bot giả lập trong DB test như suite test-puni-qty-web):
 *    tạo không method -> payMethod null + không block + methods
 *    đủ 3 cổng; select SEPAY -> block CK; select BOLTCOIN (mock
 *    gateway) -> artefacts + gateways.BOLTCOIN; select lại -> mock
 *    KHÔNG gọi thêm; select PAYMEGATE (mock fetch) -> artefacts;
 *    webhook Boltcoin ký đúng + đúng số USDT của artefacts cũ ->
 *    PAID dù method hiện tại là PAYMEGATE; webhook trùng ->
 *    alreadyPaid.
 *  - BOOST (createPuniBoostOrder/selectPuniBoostPayMethod):
 *    tạo không method -> DB lưu sentinel NONE, pay info method
 *    null; select BOLTCOIN -> artefacts, chọn lại không trùng;
 *    đổi sang SEPAY rồi webhook Boltcoin -> method_mismatch (đơn
 *    CHƯA từng khởi tạo BOLTCOIN ở ca đối chứng riêng); ca chính:
 *    select BOLTCOIN -> đổi SEPAY -> webhook SEPAY đúng tiền ->
 *    PAID (không còn check method); đơn PMG: select PAYMEGATE
 *    (USD) -> settle sai tiền mismatch, đúng tiền paid.
 *  - DECOR (buyWebDecorOrder/selectWebDecorPayMethod — hệ
 *    purchase): tạo không method -> PremiumOrder AWAITING,
 *    purchasePaymentId null; select SEPAY -> phiên tạo + đơn
 *    trỏ sang phiên; select lại SEPAY -> ĐÚNG phiên cũ; đổi
 *    BOLTCOIN -> phiên cũ CANCELED + phiên mới; settle phiên mới
 *    -> đơn được NHẬN LẠI đúng 1 đơn (không tạo đơn trùng).
 *  - ĐỔI MẠNG USDT (lỗi Tín báo 2026-12-02 23:24 "chọn mạng
 *    nào cũng hiện vậy"): mock cổng giờ TRUNG THỰC — trùng
 *    externalOrderId bị 400 + địa chỉ theo HỌ mạng. Catalog:
 *    cùng 1 đơn chọn TRON rồi BSC -> 2 order riêng ở cổng,
 *    artefacts khác nhau + đúng họ (T…/0x…), payMeta giữ cả 2
 *    mạng, chọn lại TRON dùng lại order TRON; webhook
 *    "<mã>-TRON" chốt đơn dù đang chọn BSC; webhook cho mạng
 *    chưa khởi tạo -> network_mismatch (fail-closed); sai số
 *    -> amount_mismatch. Boost: TRON->BSC + webhook hậu tố
 *    chốt. Decor: select BOLTCOIN theo mạng -> phiên mang ĐÚNG
 *    mạng đó, đổi mạng = phiên mới (phiên cũ CANCELED).
 *  - TRANG CHECKOUT + MỤC ĐƠN HÀNG (chuẩn hoá 2026-12-02
 *    23:27): pay-info của cả 3 hệ mang đủ dữ kiện cho trang
 *    checkout mở lại từ Đơn hàng (catalog: items + expiresAt;
 *    boost: packageName/boosts/months + expiresAt, list có
 *    expiresAt; decor: summary + expiresAt theo phiên + list
 *    đơn chờ đúng chủ); đơn quá hạn -> select bị ORDER_EXPIRED.
 *
 * CÁCH LY TUYỆT ĐỐI: DB TEST qua test-bootstrap (chặn
 * production); cổng ngoài đều mock (Boltcoin = HTTP server tại
 * chỗ, PayMeGate = thay global fetch) — không gọi cổng thật.
 *
 * Chạy qua runner chính thức: bash scripts/run-ci-tests.sh
 */
import { createServer, type Server } from "node:http";
import * as crypto from "node:crypto";
import { Pool } from "pg";

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};

const SEPAY_SECRET = "SepayTestSecret_payflow";
const BNT_SECRET = "BoltcoinTestSecret_payflow";
const PMG_UUID = "pmg-uuid-payflow-1";
const PMG_CHECKOUT = "https://checkout.paymegate.example/payflow-session";

/* ---------- Mock Boltcoin gateway (hợp đồng API của cổng) ---------- */
// Mock TRUNG THỰC theo hợp đồng cổng thật (lib/boltcoin.ts +
// scripts/mock-boltcoin.mjs): (1) mỗi externalOrderId chỉ tạo
// được ĐÚNG 1 order — tạo trùng bị HTTP 400 "externalOrderId
// already exists" (đây chính là lớp gãy khiến đổi mạng crypto
// không được trước 2026-12-02: externalOrderId = mã đơn trần
// nên mạng thứ hai không bao giờ tạo được order riêng);
// (2) địa chỉ nạp theo HỌ MẠNG: TRC20 "T…", EVM "0x…", SOLANA
// base58 — ổn định theo externalOrderId.
let bntCreateCalls = 0;
const bntCreatedIds = new Set<string>();
function mockBntAddress(network: unknown, externalOrderId: unknown): string {
  const net = String(network || "TRC20").toUpperCase();
  const hex = crypto.createHash("sha256").update(`${net}:${String(externalOrderId)}`).digest("hex");
  if (net === "TRC20") return `T${hex.slice(0, 33).toUpperCase()}`;
  if (net === "SOLANA") {
    const alpha = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let s = "";
    for (let i = 0; i < 40; i++) s += alpha[parseInt(hex.slice(i * 2, i * 2 + 2), 16) % 58];
    return s;
  }
  return `0x${hex.slice(0, 40)}`;
}
function startMockBoltcoin(): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      let body: Record<string, unknown> = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>; } catch { /* rỗng */ }
      if (req.method === "POST" && req.url === "/api/v1/order/create") {
        bntCreateCalls++;
        const extId = String(body.externalOrderId || "");
        if (bntCreatedIds.has(extId)) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ code: 400, message: "externalOrderId already exists", data: null }));
          return;
        }
        bntCreatedIds.add(extId);
        const n = bntCreateCalls;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          code: 200,
          data: {
            orderToken: `mock-token-${n}`,
            checkoutUrl: `https://boltcoin.example/checkout/${n}`,
            payment: { address: mockBntAddress(body.network, extId), amount: body.amount },
          },
        }));
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: 404, message: "not found" }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, base: `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}` });
    });
  });
}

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
  const purchase = await import("../src/lib/purchase");
  const { setSetting } = await import("../src/lib/settings");
  const { FX_SETTING_KEY } = await import("../src/lib/fx");

  const { server: bntServer, base: bntBase } = await startMockBoltcoin();

  /* ---------- Cấu hình cổng giả: bot (DB puni giả lập) ---------- */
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
    pay_boltcoin_enabled: "1",
    pay_boltcoin_api_url: bntBase,
    pay_boltcoin_api_key: puniDb.encryptStockData("BoltcoinApiKey_payflow"),
    pay_boltcoin_webhook_secret: puniDb.encryptStockData(BNT_SECRET),
    pay_boltcoin_networks: "TRON,BSC",
    pay_boltcoin_rate_vnd: "26000",
  };
  for (const [k, v] of Object.entries(botSettings)) {
    await pool.query(`INSERT INTO "Setting" (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [k, v]);
  }

  /* ---------- Bảng bot tối thiểu cho đơn catalog ---------- */
  await pool.query(`DROP TABLE IF EXISTS "OrderItem", "StockItem", "Order", "Variant", "Product", "DiscordUser" CASCADE`);
  await pool.query(`CREATE TABLE "DiscordUser" (id text PRIMARY KEY, username text, "globalName" text, "createdAt" timestamptz DEFAULT now(), "updatedAt" timestamptz DEFAULT now())`);
  await pool.query(`CREATE TABLE "Product" (id text PRIMARY KEY, name text, active boolean DEFAULT true)`);
  await pool.query(`CREATE TABLE "Variant" (id text PRIMARY KEY, "productId" text, name text, "priceVnd" bigint, active boolean DEFAULT true, "customFields" text)`);
  await pool.query(`CREATE TABLE "Order" (id text PRIMARY KEY, seq serial, code text, "userId" text, status text, "totalVnd" bigint, "discountVnd" bigint DEFAULT 0, "expiresAt" timestamptz, "payMethod" text, "payMeta" text, "displayCurrency" text, "displayAmount" text, "fxRateVndPerUnit" text, "paidAt" timestamptz, "paymentRef" text, "customData" text, "infoRequestedAt" timestamptz, "infoChannelId" text, "infoCompletedAt" timestamptz, "createdAt" timestamptz DEFAULT now(), "updatedAt" timestamptz DEFAULT now())`);
  await pool.query(`CREATE TABLE "StockItem" (id text PRIMARY KEY, "variantId" text, status text, "orderId" text, "createdAt" timestamptz DEFAULT now(), "updatedAt" timestamptz DEFAULT now())`);
  await pool.query(`CREATE TABLE "OrderItem" (id text PRIMARY KEY, "orderId" text, "variantId" text, "productName" text, "variantName" text, "priceVnd" bigint, quantity int)`);
  await pool.query(`INSERT INTO "Product" (id, name, active) VALUES ('prod-pf', 'CapCut Pro (test payflow)', true)`);
  await pool.query(`INSERT INTO "Variant" (id, "productId", name, "priceVnd", active) VALUES ('var-pf', 'prod-pf', '1 tháng', 50000, true)`);
  for (let i = 1; i <= 8; i++) {
    await pool.query(`INSERT INTO "StockItem" (id, "variantId", status, "createdAt") VALUES ($1, 'var-pf', 'AVAILABLE', now() + ($2 || ' seconds')::interval)`, [`stock-pf-${i}`, String(i)]);
  }

  /* ---------- Cấu hình web: PayMeGate + FX + cổng Discord ---------- */
  await setSetting("paymegate_enabled", "1");
  await setSetting("paymegate_api_key", "pmg_live_TESTKEY_payflow");
  await setSetting("paymegate_signing_secret", "test-signing-secret-payflow");
  await setSetting("paymegate_methods", "*");
  await setSetting(FX_SETTING_KEY, JSON.stringify({
    base: "USD", fetchedAt: Date.now(), stale: false,
    rates: {
      USD: 1, VND: 26170, EUR: 0.92, GBP: 0.79, CNY: 7.24, JPY: 155,
      KRW: 1470, THB: 34.5, IDR: 15900, PHP: 58.7, RUB: 100, INR: 84.5,
      AED: 3.67, BRL: 6.05, TRY: 34.7,
    },
  }));
  // Cổng trực tiếp của kênh Discord (cho decor): SePay + Boltcoin.
  await setSetting("direct_sepay_enabled", "1");
  await setSetting("sepay_enabled", "1");
  await setSetting("sepay_secret", "test-secret");
  await setSetting("discord_pay_enabled", "1");
  await setSetting("discord_pay_secret", "test-secret");
  await setSetting("discord_pay_bank_name", "TestBank");
  await setSetting("discord_pay_bank_account", "0123456789");
  await setSetting("discord_pay_bank_holder", "TEST HOLDER");
  await setSetting("discord_boltcoin_enabled", "1");
  await setSetting("discord_boltcoin_api_key", "BoltcoinApiKey_payflow");
  await setSetting("discord_boltcoin_webhook_secret", BNT_SECRET);
  await setSetting("discord_boltcoin_api_url", bntBase);
  await setSetting("discord_boltcoin_networks", "TRON,BSC");
  await setSetting("fx_manual_usd", "26000");
  await setSetting("fx_lock_usdt", "1");
  await setSetting("usd_rate", "26000");
  await setSetting("discord_pay_usd_vnd_rate", "26000");

  /* ---------- Mock PayMeGate qua global fetch ---------- */
  const realFetch = globalThis.fetch;
  let pmgCreateCalls = 0;
  globalThis.fetch = (async (url: unknown, init?: { method?: string; body?: string }) => {
    const u = String(url);
    if (u.includes("paymegate") && init?.method === "POST" && u.endsWith("/v1/orders")) {
      pmgCreateCalls++;
      const body = JSON.parse(init.body || "{}") as Record<string, unknown>;
      return new Response(JSON.stringify({
        success: true,
        data: { orderUUID: PMG_UUID, status: "PENDING", amount: body.amount, currency: body.currency, externalId: body.externalId, checkoutUrl: PMG_CHECKOUT },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(url as never, init as never);
  }) as typeof fetch;

  const USER = "999000111222777";
  try {
    /* ================= CATALOG ================= */
    const c1 = await puniDb.createPuniWebOrder({
      discordId: USER, username: "khach_pf", variantId: "var-pf", quantity: 1, memberRoleIds: [],
    });
    check("catalog: tạo đơn KHÔNG method -> payMethod null", c1.payMethod === null, `payMethod=${c1.payMethod}`);
    check("catalog: chưa chọn cổng -> không block nào", c1.sepay === null && c1.boltcoin === null && c1.paymegate === null);
    check("catalog: methods đủ 3 cổng sẵn sàng", !!c1.methods && c1.methods.sepay && c1.methods.boltcoin && c1.methods.paymegate && c1.methods.networks.includes("BSC"));
    const c1row = await pool.query(`SELECT "payMethod" FROM "Order" WHERE code = $1`, [c1.orderCode]);
    check("catalog: DB lưu sentinel NONE", c1row.rows[0]?.payMethod === "NONE", `db=${c1row.rows[0]?.payMethod}`);

    const c1info = await puniDb.getPuniWebPayInfo(USER, c1.orderCode);
    check("catalog: pay-info chưa chọn cổng -> method null + methods có", !!c1info && c1info.payMethod === null && !!c1info.methods && c1info.sepay === null);

    const c1sepay = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c1.orderCode, method: "SEPAY" });
    check("catalog: select SEPAY -> block CK, nội dung = mã đơn", !!c1sepay && c1sepay.payMethod === "SEPAY" && c1sepay.sepay?.content === c1.orderCode);

    const bntBefore = bntCreateCalls;
    const c1bnt = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c1.orderCode, method: "BOLTCOIN", network: "BSC" });
    check("catalog: select BOLTCOIN -> artefacts USDT mạng BSC", !!c1bnt && c1bnt.payMethod === "BOLTCOIN" && !!c1bnt.boltcoin?.paymentAddress && c1bnt.boltcoin?.network === "BSC", `calls=${bntCreateCalls - bntBefore}`);
    check("catalog: select BOLTCOIN gọi cổng đúng 1 lần", bntCreateCalls - bntBefore === 1);
    const c1bnt2 = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c1.orderCode, method: "BOLTCOIN", network: "BSC" });
    check("catalog: select LẠI BOLTCOIN -> dùng lại artefacts, cổng không gọi thêm", bntCreateCalls - bntBefore === 1 && c1bnt2?.boltcoin?.paymentAddress === c1bnt?.boltcoin?.paymentAddress);
    const c1meta = await pool.query(`SELECT "payMeta" FROM "Order" WHERE code = $1`, [c1.orderCode]);
    const c1metaJ = JSON.parse(c1meta.rows[0]?.payMeta || "{}") as { gateways?: { BOLTCOIN?: { network?: string } } };
    check("catalog: payMeta có kho gateways.BOLTCOIN", c1metaJ.gateways?.BOLTCOIN?.network === "BSC");

    const pmgBefore = pmgCreateCalls;
    const c1pmg = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c1.orderCode, method: "PAYMEGATE" });
    check("catalog: select PAYMEGATE -> link checkout", !!c1pmg && c1pmg.payMethod === "PAYMEGATE" && c1pmg.paymegate?.checkoutUrl === PMG_CHECKOUT, `calls=${pmgCreateCalls - pmgBefore}`);
    const c1pmg2 = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c1.orderCode, method: "PAYMEGATE" });
    check("catalog: select LẠI PAYMEGATE -> dùng lại order ở cổng, không tạo trùng", pmgCreateCalls - pmgBefore === 1 && c1pmg2?.paymegate?.checkoutUrl === PMG_CHECKOUT);

    // Webhook Boltcoin cho đơn đang chọn PAYMEGATE: tiền về cổng
    // cũ (đã có artefacts) KHỚP số USDT -> vẫn chốt PAID.
    const usdtAmt = Number(c1bnt?.boltcoin?.cryptoAmount);
    const whBody = { eventId: "evt-pf-1", externalOrderId: c1.orderCode, status: "CONFIRMED", paidAmount: usdtAmt, txHash: "txpf1" };
    const whRaw = JSON.stringify(whBody);
    const whTs = String(Date.now());
    const whSig = crypto.createHmac("sha256", BNT_SECRET).update(`${whTs}.${whRaw}`).digest("hex");
    const wh1 = await puniDb.handlePuniBoltcoinWebhook({ timestamp: whTs, signature: whSig, rawBody: whRaw, body: whBody });
    check("catalog: webhook Boltcoin chốt đơn đang chọn cổng khác (artefacts khớp)", wh1.payload.ok === true && wh1.payload.paid === true, JSON.stringify(wh1.payload));
    const wh2 = await puniDb.handlePuniBoltcoinWebhook({ timestamp: whTs, signature: whSig, rawBody: whRaw, body: whBody });
    check("catalog: webhook trùng -> alreadyPaid", wh2.payload.alreadyPaid === true);

    const cWrongUser = await puniDb.selectPuniWebPayMethod({ discordId: "111", code: c1.orderCode, method: "SEPAY" }).catch((e) => e);
    check("catalog: select đơn của người khác -> null (không lộ đơn)", cWrongUser === null);

    /* ---- ĐỔI MẠNG USDT TRÊN CÙNG 1 ĐƠN (lỗi 2026-12-02) ---- */
    const c2 = await puniDb.createPuniWebOrder({
      discordId: USER, username: "khach_pf", variantId: "var-pf", quantity: 1, memberRoleIds: [],
    });
    check("mạng: methods chỉ liệt kê mạng ĐÃ cấu hình (TRON+BSC, không có SOLANA)",
      !!c2.methods && c2.methods.networks.includes("TRON") && c2.methods.networks.includes("BSC") && !c2.methods.networks.includes("SOLANA"),
      JSON.stringify(c2.methods?.networks));
    const netBefore = bntCreateCalls;
    const c2tron = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c2.orderCode, method: "BOLTCOIN", network: "TRON" });
    const tronAddr = c2tron?.boltcoin?.paymentAddress || "";
    check("mạng: select TRON -> artefacts mạng TRON, địa chỉ họ T…",
      !!c2tron && c2tron.boltcoin?.network === "TRON" && tronAddr.startsWith("T"), tronAddr);
    const c2bsc = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c2.orderCode, method: "BOLTCOIN", network: "BSC" });
    const bscAddr = c2bsc?.boltcoin?.paymentAddress || "";
    check("mạng: ĐỔI sang BSC trên cùng đơn -> cổng tạo THÊM đúng 1 order (không đụng externalOrderId của TRON)",
      bntCreateCalls - netBefore === 2, `calls=${bntCreateCalls - netBefore}`);
    check("mạng: artefacts BSC khác TRON + đúng họ 0x…",
      !!c2bsc && c2bsc.boltcoin?.network === "BSC" && bscAddr.startsWith("0x") && bscAddr !== tronAddr, bscAddr);
    const c2meta = await pool.query(`SELECT "payMeta" FROM "Order" WHERE code = $1`, [c2.orderCode]);
    const c2metaJ = JSON.parse(c2meta.rows[0]?.payMeta || "{}") as {
      gateways?: { BOLTCOIN?: { network?: string }; BOLTCOIN_NETWORKS?: Record<string, { paymentAddress?: string }> };
    };
    check("mạng: payMeta giữ artefacts CẢ 2 mạng, BOLTCOIN = mạng đang chọn (BSC)",
      c2metaJ.gateways?.BOLTCOIN_NETWORKS?.TRON?.paymentAddress === tronAddr
      && c2metaJ.gateways?.BOLTCOIN_NETWORKS?.BSC?.paymentAddress === bscAddr
      && c2metaJ.gateways?.BOLTCOIN?.network === "BSC");
    const c2tron2 = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c2.orderCode, method: "BOLTCOIN", network: "TRON" });
    check("mạng: chọn LẠI TRON -> dùng lại order TRON đã tạo, cổng không gọi thêm",
      bntCreateCalls - netBefore === 2 && c2tron2?.boltcoin?.paymentAddress === tronAddr);
    // Đang chọn BSC mà tiền về order TRON: webhook mang hậu tố
    // mạng TRON + đúng số USDT của order TRON -> vẫn chốt.
    await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c2.orderCode, method: "BOLTCOIN", network: "BSC" });
    const c2whBody = { eventId: "evt-pf-net1", externalOrderId: `${c2.orderCode}-TRON`, status: "CONFIRMED", paidAmount: Number(c2tron?.boltcoin?.cryptoAmount), txHash: "txpfnet1" };
    const c2whRaw = JSON.stringify(c2whBody);
    const c2whTs = String(Date.now());
    const c2whSig = crypto.createHmac("sha256", BNT_SECRET).update(`${c2whTs}.${c2whRaw}`).digest("hex");
    const c2wh = await puniDb.handlePuniBoltcoinWebhook({ timestamp: c2whTs, signature: c2whSig, rawBody: c2whRaw, body: c2whBody });
    check("mạng: webhook <mã>-TRON đúng số của order TRON -> PAID dù mạng đang chọn là BSC",
      c2wh.payload.ok === true && c2wh.payload.paid === true, JSON.stringify(c2wh.payload));

    // Âm tính: đơn chỉ khởi tạo BSC — webhook xưng mạng TRON
    // (chưa từng có order TRON) phải fail-closed, không chốt.
    const c3 = await puniDb.createPuniWebOrder({
      discordId: USER, username: "khach_pf", variantId: "var-pf", quantity: 1, memberRoleIds: [],
    });
    const c3bsc = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c3.orderCode, method: "BOLTCOIN", network: "BSC" });
    const signWh = (b: Record<string, unknown>) => {
      const raw = JSON.stringify(b);
      const ts = String(Date.now());
      return { rawBody: raw, timestamp: ts, signature: crypto.createHmac("sha256", BNT_SECRET).update(`${ts}.${raw}`).digest("hex"), body: b };
    };
    const c3whNet = await puniDb.handlePuniBoltcoinWebhook(signWh({ eventId: "evt-pf-net2", externalOrderId: `${c3.orderCode}-TRON`, status: "CONFIRMED", paidAmount: Number(c3bsc?.boltcoin?.cryptoAmount), txHash: "txpfnet2" }));
    check("mạng: webhook cho mạng CHƯA khởi tạo -> network_mismatch, KHÔNG chốt",
      c3whNet.payload.ok === false && c3whNet.payload.error === "network_mismatch", JSON.stringify(c3whNet.payload));
    const c3whAmt = await puniDb.handlePuniBoltcoinWebhook(signWh({ eventId: "evt-pf-net3", externalOrderId: `${c3.orderCode}-BSC`, status: "CONFIRMED", paidAmount: 999, txHash: "txpfnet3" }));
    check("mạng: webhook đúng mạng nhưng SAI số USDT -> amount_mismatch, KHÔNG chốt",
      c3whAmt.payload.ok === false && c3whAmt.payload.error === "amount_mismatch", JSON.stringify(c3whAmt.payload));
    const c3row = await pool.query(`SELECT status FROM "Order" WHERE code = $1`, [c3.orderCode]);
    check("mạng: đơn vẫn AWAITING sau 2 webhook không khớp", c3row.rows[0]?.status === "AWAITING_PAYMENT", `status=${c3row.rows[0]?.status}`);

    /* ================= BOOST ================= */
    await prisma.puniBoostOrder.deleteMany({});
    await prisma.puniBoostPackage.deleteMany({});
    const pkg = await boost.savePuniBoostPackage({ name: "14 Boost · 1 tháng", boosts: 14, months: 1, priceVnd: 150000, sort: 1 });

    const b1 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_pf", packageId: pkg.id, invite: "discord.gg/testserver",
    });
    check("boost: tạo đơn KHÔNG method -> payMethod null", b1.payMethod === null);
    check("boost: chưa chọn cổng -> không block + methods có", b1.sepay === null && b1.boltcoin === null && b1.paymegate === null && !!b1.methods);
    const b1row = await prisma.puniBoostOrder.findUnique({ where: { code: b1.orderCode } });
    check("boost: DB lưu sentinel NONE", b1row?.payMethod === "NONE", `db=${b1row?.payMethod}`);

    const bntBeforeB = bntCreateCalls;
    const b1bnt = await boost.selectPuniBoostPayMethod({ discordId: USER, code: b1.orderCode, method: "BOLTCOIN" });
    check("boost: select BOLTCOIN -> artefacts", !!b1bnt && b1bnt.payMethod === "BOLTCOIN" && !!b1bnt.boltcoin?.paymentAddress && bntCreateCalls - bntBeforeB === 1);
    const b1bnt2 = await boost.selectPuniBoostPayMethod({ discordId: USER, code: b1.orderCode, method: "BOLTCOIN" });
    check("boost: select LẠI BOLTCOIN -> không tạo trùng ở cổng", bntCreateCalls - bntBeforeB === 1 && b1bnt2?.boltcoin?.paymentAddress === b1bnt?.boltcoin?.paymentAddress);

    const b1sepay = await boost.selectPuniBoostPayMethod({ discordId: USER, code: b1.orderCode, method: "SEPAY" });
    check("boost: đổi sang SEPAY -> block CK theo mã BST", !!b1sepay && b1sepay.payMethod === "SEPAY" && b1sepay.sepay?.content === b1.orderCode);
    const bSepayWh = await boost.handleBoostSepayWebhook(`Apikey ${SEPAY_SECRET}`, {
      content: `CK mua boost ${b1.orderCode}`, transferAmount: 150000, referenceCode: "FTPF1",
    });
    check("boost: webhook SEPAY chốt đơn (không check method)", bSepayWh.payload.ok === true && bSepayWh.payload.paid === true, JSON.stringify(bSepayWh.payload));

    // Đối chứng: đơn CHƯA từng khởi tạo BOLTCOIN -> webhook BNT
    // Pay vẫn method_mismatch như luật cũ.
    const b2 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_pf", packageId: pkg.id, invite: "discord.gg/testserver",
    });
    const b2body = { eventId: "evt-pf-2", externalOrderId: b2.orderCode, status: "CONFIRMED", paidAmount: 5.7, txHash: "txpf2" };
    const b2raw = JSON.stringify(b2body);
    const b2ts = String(Date.now());
    const b2sig = crypto.createHmac("sha256", BNT_SECRET).update(`${b2ts}.${b2raw}`).digest("hex");
    const b2wh = await boost.handleBoostBoltcoinWebhook({ timestamp: b2ts, signature: b2sig, rawBody: b2raw, body: b2body });
    check("boost: webhook Boltcoin khi chưa từng khởi tạo BOLTCOIN -> method_mismatch", b2wh.payload.ok === false && b2wh.payload.error === "method_mismatch", JSON.stringify(b2wh.payload));

    // PMG: chọn ở bước thanh toán bằng USD (tỉ giá seed 26.170).
    const b3 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_pf", packageId: pkg.id, invite: "discord.gg/testserver",
    });
    const pmgBeforeB = pmgCreateCalls;
    const b3pmg = await boost.selectPuniBoostPayMethod({ discordId: USER, code: b3.orderCode, method: "PAYMEGATE", displayCurrency: "USD" });
    check("boost: select PAYMEGATE -> order ở cổng bằng USD", !!b3pmg && b3pmg.payMethod === "PAYMEGATE" && b3pmg.paymegate?.currency === "USD" && b3pmg.paymegate?.checkoutUrl === PMG_CHECKOUT, `calls=${pmgCreateCalls - pmgBeforeB}`);
    const b3pmg2 = await boost.selectPuniBoostPayMethod({ discordId: USER, code: b3.orderCode, method: "PAYMEGATE", displayCurrency: "USD" });
    check("boost: select LẠI PAYMEGATE -> không tạo trùng", pmgCreateCalls - pmgBeforeB === 1 && b3pmg2?.paymegate?.checkoutUrl === PMG_CHECKOUT);
    const b3amt = b3pmg?.paymegate?.amount || "";
    const b3wrong = await boost.settlePuniBoostOrderPaidByPaymegate({ code: b3.orderCode, currency: "USD", amount: "999.99", ref: "pmg-pf-wrong" });
    check("boost: settle PMG sai tiền -> mismatch, đơn vẫn chờ", b3wrong.kind === "mismatch");
    const b3paid = await boost.settlePuniBoostOrderPaidByPaymegate({ code: b3.orderCode, currency: "USD", amount: b3amt, ref: "pmg-pf-1" });
    check("boost: settle PMG đúng snapshot -> paid", b3paid.kind === "paid", JSON.stringify(b3paid));
    const b3again = await boost.settlePuniBoostOrderPaidByPaymegate({ code: b3.orderCode, currency: "USD", amount: b3amt, ref: "pmg-pf-1" });
    check("boost: settle PMG trùng -> alreadyPaid", b3again.kind === "alreadyPaid");

    /* ---- BOOST: ĐỔI MẠNG USDT TRÊN CÙNG 1 ĐƠN ---- */
    const b4 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_pf", packageId: pkg.id, invite: "discord.gg/testserver",
    });
    const bNetBefore = bntCreateCalls;
    const b4tron = await boost.selectPuniBoostPayMethod({ discordId: USER, code: b4.orderCode, method: "BOLTCOIN", network: "TRON" });
    const b4bsc = await boost.selectPuniBoostPayMethod({ discordId: USER, code: b4.orderCode, method: "BOLTCOIN", network: "BSC" });
    const b4tronAddr = b4tron?.boltcoin?.paymentAddress || "";
    const b4bscAddr = b4bsc?.boltcoin?.paymentAddress || "";
    check("boost mạng: TRON -> BSC trên cùng đơn -> 2 order riêng, địa chỉ khác họ (T…/0x…)",
      bntCreateCalls - bNetBefore === 2 && b4tronAddr.startsWith("T") && b4bscAddr.startsWith("0x") && b4tronAddr !== b4bscAddr,
      `tron=${b4tronAddr} bsc=${b4bscAddr}`);
    const b4tron2 = await boost.selectPuniBoostPayMethod({ discordId: USER, code: b4.orderCode, method: "BOLTCOIN", network: "TRON" });
    check("boost mạng: chọn LẠI TRON -> dùng lại order TRON, cổng không gọi thêm",
      bntCreateCalls - bNetBefore === 2 && b4tron2?.boltcoin?.paymentAddress === b4tronAddr);
    const b4whBody = { eventId: "evt-pf-net4", externalOrderId: `${b4.orderCode}-BSC`, status: "CONFIRMED", paidAmount: Number(b4bsc?.boltcoin?.cryptoAmount), txHash: "txpfnet4" };
    const b4whRaw = JSON.stringify(b4whBody);
    const b4whTs = String(Date.now());
    const b4whSig = crypto.createHmac("sha256", BNT_SECRET).update(`${b4whTs}.${b4whRaw}`).digest("hex");
    const b4wh = await boost.handleBoostBoltcoinWebhook({ timestamp: b4whTs, signature: b4whSig, rawBody: b4whRaw, body: b4whBody });
    check("boost mạng: webhook <mã>-BSC đúng số của order BSC -> PAID (dù mạng đang chọn là TRON)",
      b4wh.payload.ok === true && b4wh.payload.paid === true, JSON.stringify(b4wh.payload));

    /* ================= DECOR ================= */
    // Dọn fixture của lượt chạy trước (suite chạy lại được).
    await prisma.premiumOrder.deleteMany({ where: { discordUserId: "999000111222555" } });
    const shadowOld = await prisma.user.findUnique({ where: { username: "dc_999000111222555" } }).catch(() => null);
    if (shadowOld) await prisma.purchasePayment.deleteMany({ where: { userId: shadowOld.id } });
    await prisma.premiumVariant.deleteMany({ where: { product: { slug: "payflow-decor-item" } } });
    await prisma.premiumProduct.deleteMany({ where: { slug: "payflow-decor-item" } });
    await prisma.premiumCategory.deleteMany({ where: { slug: "ss-payflow-test" } });
    await prisma.provider.deleteMany({ where: { name: "Payflow Test Provider" } });
    const provider = await prisma.provider.create({
      data: { name: "Payflow Test Provider", apiUrl: "https://example.invalid/api", apiKey: "test-key", kind: "BOTH" } as never,
    });
    const cat = await prisma.premiumCategory.create({
      data: { name: "Bộ Payflow", slug: "ss-payflow-test", active: true } as never,
    });
    const dprod = await prisma.premiumProduct.create({
      data: {
        name: "Payflow Decor Item", slug: "payflow-decor-item", categoryId: cat.id,
        providerId: provider.id, active: true, fulfillment: "MANUAL",
      } as never,
    });
    const dvar = await prisma.premiumVariant.create({
      data: { productId: dprod.id, name: "Bản thường", price: 120000, active: true } as never,
    });
    const DUSER = "999000111222555";

    const d1 = await decorWeb.buyWebDecorOrder({ discordId: DUSER, username: "khach_pf", variantId: dvar.id, qty: 1 });
    // paymegate: decor ĐÃ nối PayMeGate 2026-12-03 (trước đó khoá
    // false theo thiết kế Phase 3) — suite này có cấu hình PMG nên
    // methods.paymegate phải true.
    check("decor: tạo đơn KHÔNG method -> chưa phiên, method null", d1.payData === null && d1.method === null && d1.methods.sepay === true && d1.methods.paymegate === true, JSON.stringify(d1.methods));
    const d1order = await prisma.premiumOrder.findFirst({ where: { code: d1.code } });
    check("decor: đơn AWAITING + purchasePaymentId null + tổng đúng giá gói", !!d1order && d1order.status === "AWAITING_PAYMENT" && d1order.purchasePaymentId === null && d1order.total === 120000);

    const d1sel = await decorWeb.selectWebDecorPayMethod({ discordId: DUSER, code: d1.code, method: "SEPAY" });
    const d1pd = (d1sel?.payData || {}) as { content?: string; vndAmount?: number; sepayIntent?: boolean };
    check("decor: select SEPAY -> phiên CK đúng tổng + có nội dung CK", !!d1sel && d1sel.method === "SEPAY" && d1pd.sepayIntent === true && d1pd.vndAmount === 120000 && typeof d1pd.content === "string" && d1pd.content.length > 0, JSON.stringify(d1pd).slice(0, 120));
    const d1order2 = await prisma.premiumOrder.findFirst({ where: { code: d1.code } });
    check("decor: đơn trỏ sang phiên SEPAY", !!d1order2?.purchasePaymentId && d1order2.purchasePaymentId === (await prisma.purchasePayment.findFirst({ where: { id: d1order2.purchasePaymentId }, select: { id: true } }))?.id);
    const ppCountBefore = await prisma.purchasePayment.count({ where: { userId: d1order2!.userId } });
    const d1sel2 = await decorWeb.selectWebDecorPayMethod({ discordId: DUSER, code: d1.code, method: "SEPAY" });
    const ppCountAfter = await prisma.purchasePayment.count({ where: { userId: d1order2!.userId } });
    check("decor: select LẠI SEPAY -> dùng lại phiên, không tạo phiên mới", ppCountAfter === ppCountBefore && (d1sel2?.payData as { content?: string })?.content === d1pd.content);
    const sepayPpId = d1order2!.purchasePaymentId!;

    const d1bnt = await decorWeb.selectWebDecorPayMethod({ discordId: DUSER, code: d1.code, method: "BOLTCOIN" });
    const d1bntPd = (d1bnt?.payData || {}) as { paymentAddress?: string };
    check("decor: đổi sang BOLTCOIN -> phiên mới có địa chỉ USDT", !!d1bnt && d1bnt.method === "BOLTCOIN" && !!d1bntPd.paymentAddress, JSON.stringify(d1bntPd).slice(0, 120));
    const oldPp = await prisma.purchasePayment.findUnique({ where: { id: sepayPpId } });
    check("decor: phiên SEPAY cũ bị CANCELED khi đổi cổng", oldPp?.status === "CANCELED", `status=${oldPp?.status}`);
    const d1order3 = await prisma.premiumOrder.findFirst({ where: { code: d1.code } });
    const bntPpId = d1order3!.purchasePaymentId!;
    check("decor: đơn trỏ sang phiên BOLTCOIN mới", bntPpId !== sepayPpId);

    // Settle phiên BOLTCOIN: đơn phải được NHẬN LẠI theo khoá
    // (không tạo đơn trùng) và phiên EXECUTED; kích hoạt kiểu
    // Discord (activateSettledDiscordOrders — poller/webhook
    // gọi ngoài đời thật) mới lật đơn sang PAID.
    const ordersBefore = await prisma.premiumOrder.count({ where: { discordUserId: DUSER } });
    const bntPp = await prisma.purchasePayment.findUnique({ where: { id: bntPpId } });
    const sr = await purchase.settlePurchasePayment(bntPpId, { paidVnd: bntPp!.amount, paidTxRef: "TX-PAYFLOW-1", finalIfUnderpaid: "wallet" });
    check("decor: settle ok", sr.ok, sr.reason);
    const ppAfter = await prisma.purchasePayment.findUnique({ where: { id: bntPpId } });
    const linked = await prisma.premiumOrder.count({ where: { purchasePaymentId: bntPpId } });
    const ordersAfter = await prisma.premiumOrder.count({ where: { discordUserId: DUSER } });
    check("decor: settle -> phiên EXECUTED", ppAfter?.status === "EXECUTED", `status=${ppAfter?.status}`);
    check("decor: settle NHẬN LẠI đúng 1 đơn theo khoá, không tạo đơn trùng", linked === 1 && ordersAfter === ordersBefore, `linked=${linked} orders=${ordersBefore}->${ordersAfter}`);
    const { activateSettledDiscordOrders } = await import("../src/lib/discord-shop");
    const act = await activateSettledDiscordOrders();
    const mine = act.find((o: { code?: string }) => o.code === d1.code);
    check("decor: kích hoạt sau settle -> đơn PAID (giao tay)", !!mine && mine.status === "PAID", `status=${mine?.status}`);

    const dInfo = await decorWeb.getWebDecorPayInfo(DUSER, d1.code);
    check("decor: pay-info trả method của phiên + methods", !!dInfo && dInfo.method === "BOLTCOIN" && dInfo.methods.paymegate === true);

    /* ---- DECOR: CHỌN/ĐỔI MẠNG USDT (phiên mang đúng mạng) ---- */
    const d2 = await decorWeb.buyWebDecorOrder({ discordId: DUSER, username: "khach_pf", variantId: dvar.id, qty: 1 });
    check("decor mạng: methods.networks = mạng đang bật của cổng Discord (TRON+BSC)",
      d2.methods.networks.includes("TRON") && d2.methods.networks.includes("BSC"), JSON.stringify(d2.methods.networks));
    const d2bsc = await decorWeb.selectWebDecorPayMethod({ discordId: DUSER, code: d2.code, method: "BOLTCOIN", network: "BSC" });
    const d2bscPd = (d2bsc?.payData || {}) as { network?: string; paymentAddress?: string };
    check("decor mạng: select BOLTCOIN mạng BSC -> phiên mang mạng BSC + địa chỉ họ 0x…",
      d2bscPd.network === "BSC" && String(d2bscPd.paymentAddress || "").startsWith("0x"), JSON.stringify(d2bscPd).slice(0, 140));
    const d2order1 = await prisma.premiumOrder.findFirst({ where: { code: d2.code } });
    const d2bscPpId = d2order1!.purchasePaymentId!;
    const d2selAgain = await decorWeb.selectWebDecorPayMethod({ discordId: DUSER, code: d2.code, method: "BOLTCOIN", network: "BSC" });
    const d2order1b = await prisma.premiumOrder.findFirst({ where: { code: d2.code } });
    check("decor mạng: chọn LẠI BSC -> dùng lại ĐÚNG phiên BSC",
      d2order1b!.purchasePaymentId === d2bscPpId && (d2selAgain?.payData as { paymentAddress?: string })?.paymentAddress === d2bscPd.paymentAddress);
    const d2tron = await decorWeb.selectWebDecorPayMethod({ discordId: DUSER, code: d2.code, method: "BOLTCOIN", network: "TRON" });
    const d2tronPd = (d2tron?.payData || {}) as { network?: string; paymentAddress?: string };
    check("decor mạng: ĐỔI sang TRON -> phiên mang mạng TRON + địa chỉ họ T… khác địa chỉ BSC",
      d2tronPd.network === "TRON" && String(d2tronPd.paymentAddress || "").startsWith("T") && d2tronPd.paymentAddress !== d2bscPd.paymentAddress,
      JSON.stringify(d2tronPd).slice(0, 140));
    const d2order2 = await prisma.premiumOrder.findFirst({ where: { code: d2.code } });
    const d2oldPp = await prisma.purchasePayment.findUnique({ where: { id: d2bscPpId } });
    check("decor mạng: đơn trỏ sang phiên TRON mới + phiên BSC cũ CANCELED",
      !!d2order2?.purchasePaymentId && d2order2.purchasePaymentId !== d2bscPpId && d2oldPp?.status === "CANCELED",
      `old=${d2oldPp?.status}`);

    /* ============ TRANG CHECKOUT + MỤC ĐƠN HÀNG (2026-12-02 23:27) ============
     * Chuẩn hoá luồng mua: tạo đơn -> TRANG CHECKOUT của đơn
     * (/user/checkout/<mã>) -> chọn cổng ở đó -> giao hàng; lỡ
     * mất trang thì mục Đơn hàng mở lại đúng checkout tới khi
     * hết giờ chờ. Kiểm các DỮ KIỆN trang checkout + dải đơn
     * chờ tiêu thụ từ pay-info/list của cả 3 hệ đơn, và khoá
     * fail-closed khi đơn quá hạn. */
    // CATALOG: pay-info mang đủ tóm tắt cho checkout (món + hạn).
    const c4 = await puniDb.createPuniWebOrder({
      discordId: USER, username: "khach_pf", variantId: "var-pf", quantity: 2, memberRoleIds: [],
    });
    const c4info = await puniDb.getPuniWebPayInfo(USER, c4.orderCode);
    check("checkout catalog: pay-info có items (tên SP + gói + SL) cho thẻ tóm tắt",
      !!c4info && Array.isArray(c4info.items) && c4info.items.length === 1
      && c4info.items[0].productName === "CapCut Pro (test payflow)" && c4info.items[0].variantName === "1 tháng" && c4info.items[0].quantity === 2,
      JSON.stringify(c4info?.items));
    check("checkout catalog: pay-info có expiresAt trong tương lai (đồng hồ đếm ngược)",
      !!c4info?.expiresAt && new Date(c4info.expiresAt).getTime() > Date.now(), String(c4info?.expiresAt));
    // Rời trang rồi quay lại: chọn cổng ở checkout, hỏi lại
    // pay-info vẫn thấy ĐÚNG block của cổng đã chọn + tóm tắt.
    await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c4.orderCode, method: "SEPAY" });
    const c4back = await puniDb.getPuniWebPayInfo(USER, c4.orderCode);
    check("checkout catalog: mở lại đơn -> block SEPAY còn nguyên + items còn đủ",
      !!c4back && c4back.payMethod === "SEPAY" && c4back.sepay?.content === c4.orderCode && c4back.items.length === 1);
    // Quá hạn chờ: ép expiresAt về quá khứ -> chọn cổng bị
    // chặn ORDER_EXPIRED (checkout khoá — fail-closed).
    const c5 = await puniDb.createPuniWebOrder({
      discordId: USER, username: "khach_pf", variantId: "var-pf", quantity: 1, memberRoleIds: [],
    });
    await pool.query(`UPDATE "Order" SET "expiresAt" = now() - interval '1 minute' WHERE code = $1`, [c5.orderCode]);
    const c5sel = await puniDb.selectPuniWebPayMethod({ discordId: USER, code: c5.orderCode, method: "SEPAY" }).catch((e: any) => e);
    check("checkout catalog: đơn quá hạn -> select bị chặn ORDER_EXPIRED",
      c5sel instanceof Error && (c5sel as any).code === "ORDER_EXPIRED", String((c5sel as any)?.code || c5sel));

    // BOOST: pay-info mang tóm tắt gói + list có expiresAt cho
    // dải đơn chờ ở mục Đơn hàng.
    const b5 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_pf", packageId: pkg.id, invite: "discord.gg/testserver",
    });
    const b5info = await boost.getPuniBoostPayInfo(USER, b5.orderCode);
    check("checkout boost: pay-info có packageName/boosts/months + expiresAt",
      !!b5info && b5info.packageName === "14 Boost · 1 tháng" && b5info.boosts === 14 && b5info.months === 1 && !!b5info.expiresAt,
      JSON.stringify({ p: b5info?.packageName, b: b5info?.boosts, m: b5info?.months }));
    const bList = await boost.listPuniBoostOrders(USER);
    const b5row = bList.find((o) => o.code === b5.orderCode);
    check("checkout boost: list đơn cho mục Đơn hàng có expiresAt của đơn chờ",
      !!b5row && b5row.status === "AWAITING_PAYMENT" && !!b5row.expiresAt, JSON.stringify(b5row));

    // DECOR: pay-info có summary + expiresAt theo phiên; list
    // đơn chờ cho dải ở mục Đơn hàng.
    const d3 = await decorWeb.buyWebDecorOrder({ discordId: DUSER, username: "khach_pf", variantId: dvar.id, qty: 1 });
    const d3info0 = await decorWeb.getWebDecorPayInfo(DUSER, d3.code);
    check("checkout decor: chưa chọn cổng -> summary có món + expiresAt null (chưa có phiên)",
      !!d3info0 && d3info0.summary?.productName === "Payflow Decor Item" && d3info0.summary?.variantName === "Bản thường"
      && d3info0.summary?.quantity === 1 && d3info0.expiresAt === null, JSON.stringify(d3info0?.summary));
    await decorWeb.selectWebDecorPayMethod({ discordId: DUSER, code: d3.code, method: "SEPAY" });
    const d3info1 = await decorWeb.getWebDecorPayInfo(DUSER, d3.code);
    check("checkout decor: đã chọn cổng -> expiresAt = hạn phiên (checkout đếm ngược được)",
      !!d3info1?.expiresAt && new Date(d3info1.expiresAt).getTime() > Date.now(), String(d3info1?.expiresAt));
    const dPending = await decorWeb.listWebDecorPendingOrders(DUSER);
    const d3row = dPending.find((o) => o.code === d3.code);
    check("checkout decor: list đơn chờ có đơn vừa tạo + summary + hạn phiên",
      !!d3row && d3row.summary?.productName === "Payflow Decor Item" && !!d3row.expiresAt, JSON.stringify(d3row));
    const dPendingOther = await decorWeb.listWebDecorPendingOrders("000000000000000");
    check("checkout decor: list đơn chờ của người khác -> rỗng (không lộ đơn)", dPendingOther.length === 0);
  } finally {
    globalThis.fetch = realFetch;
    bntServer.close();
    await pool.end();
    await prisma.$disconnect();
  }

  console.log(`\n== test-pay-at-payment-step: ${pass} PASS, ${fail} FAIL ==`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
