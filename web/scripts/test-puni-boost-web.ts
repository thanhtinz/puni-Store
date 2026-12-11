import "./test-bootstrap";
/**
 * Kiểm chứng BOOST BÁN TRÊN WEB (lib puni-boost — Tín lệnh
 * 2026-12-01: gói boost tự đặt giá ở /tinklh, khách trả tiền trực
 * tiếp qua cổng SePay/Boltcoin của bot, web fulfil qua API Veyra +
 * SubSavr; KHO TOKEN ĐÃ BỎ 2026-12-02 21:31 — fulfil chỉ mua qua
 * API, không bao giờ chạm kho).
 *
 * CÁCH LY TUYỆT ĐỐI: chạy trên DB TEST (bootstrap chặn production).
 * DB của bot được GIẢ LẬP ngay trong DB test: suite trỏ
 * PUNI_STORE_DATABASE_URL vào chính DATABASE_URL (test) rồi dựng
 * bảng "Setting" tối thiểu (key/value) với cấu hình cổng giả +
 * secret mã hoá bằng encryptStockData như bot thật. Veyra được
 * mock bằng HTTP server tại chỗ (đúng shape tài liệu) — KHÔNG gọi
 * Veyra thật, KHÔNG tốn tiền, KHÔNG đụng production ở bất kỳ đâu.
 *
 * Ca kiểm: validate gói (boost lẻ/tháng sai/giá 0); tạo đơn SePay
 * (mã BST, nội dung CK = mã, QR chứa mã, snapshot giá); invite sai
 * bị chặn; webhook SePay (sai secret 401 · sai tiền không PAID ·
 * nội dung PUNI không rẽ nhầm · đúng tiền -> PAID -> fulfil chạy);
 * fulfil BỎ KHO (kho có sẵn 7 token nhưng fulfil VẪN mua qua API
 * đúng số cần, boost qua order= của đơn MUA MỚI, token kho giữ
 * nguyên AVAILABLE); fulfil mua đúng số đúng 1 lần; lỗi MẠNG lúc
 * tạo boost -> FAILED_PENDING + chunk unknown + retry bị chặn
 * RECONCILE_REQUIRED; lỗi HTTP lúc tạo -> FAILED_PENDING + retry
 * được -> FULFILLED; webhook trùng -> idempotent; webhook Boltcoin
 * (chữ ký HMAC đúng -> PAID, sai chữ ký 401, sai số USDT không PAID).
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SEPAY_SECRET = "test-sepay-secret-boost";
const BNT_SECRET = "test-boltcoin-webhook-secret";
const VEYRA_KEY = "vb_live_TESTKEY_boost_web";

/* ---------------- Mock Veyra ---------------- */
type MockState = {
  ordersCalls: { product: string; quantity: number }[];
  boostsCalls: { invite: string; boosts: number; order?: string; product?: string; watermark?: boolean }[];
  boostsMode: "ok" | "http400" | "drop";
  boostSeq: number;
  orderSeq: number;
  boostsById: Map<string, { requested: number; tokens: number }>;
};
const mock: MockState = { ordersCalls: [], boostsCalls: [], boostsMode: "ok", boostSeq: 0, orderSeq: 48000, boostsById: new Map() };

function startMockVeyra(): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body: Record<string, unknown> = {};
      try { body = JSON.parse(raw) as Record<string, unknown>; } catch { /* body rỗng */ }
      const url = req.url || "";
      const send = (status: number, obj: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(obj));
      };
      if (req.headers.authorization !== `Bearer ${VEYRA_KEY}`) {
        return send(401, { error: { code: "unauthorized", message: "Invalid API key" } });
      }
      if (req.method === "POST" && url === "/orders") {
        const quantity = Number(body.quantity) || 0;
        mock.ordersCalls.push({ product: String(body.product), quantity });
        mock.orderSeq += 1;
        const tokens = Array.from({ length: quantity }, (_, i) => `MOCKTOKEN${mock.orderSeq}_${i}.fake.part`);
        return send(201, {
          id: `order-uuid-${mock.orderSeq}`, number: mock.orderSeq, product: body.product,
          quantity, unit_price: 0.32, total: Math.round(quantity * 0.32 * 100) / 100,
          currency: "EUR", tokens, balance: 6.5,
        });
      }
      if (req.method === "POST" && url === "/boosts") {
        if (mock.boostsMode === "drop") { req.socket.destroy(); return; }
        if (mock.boostsMode === "http400") {
          return send(400, { error: { code: "invite_invalid", message: "Invite is invalid or expired" } });
        }
        mock.boostsCalls.push({
          invite: String(body.invite), boosts: Number(body.boosts),
          order: body.order ? String(body.order) : undefined,
          product: body.product ? String(body.product) : undefined,
          watermark: body.watermark === true,
        });
        mock.boostSeq += 1;
        const id = `boost-uuid-${mock.boostSeq}`;
        const requested = Number(body.boosts) || 0;
        mock.boostsById.set(id, { requested, tokens: Math.ceil(requested / 2) });
        return send(201, {
          id, status: "boosting", invite: body.invite, boosts_requested: requested,
          boosts_applied: 0, tokens: Math.ceil(requested / 2), watermark: body.watermark === true,
          source: "order", order_id: body.order ?? null, fee: requested * 0.02, currency: "EUR",
          provider_status: "processing", error: null, accounts: [],
          created_at: new Date().toISOString(), finished_at: null, balance: 6.4,
        });
      }
      const m = url.match(/^\/boosts\/(.+)$/);
      if (req.method === "GET" && m) {
        const rec = mock.boostsById.get(decodeURIComponent(m[1]));
        if (!rec) return send(404, { error: { code: "not_found", message: "Boost not found" } });
        return send(200, {
          id: decodeURIComponent(m[1]), status: "completed", invite: "discord.gg/testserver",
          boosts_requested: rec.requested, boosts_applied: rec.requested, tokens: rec.tokens,
          watermark: true, source: "order", order_id: null, fee: rec.requested * 0.02, currency: "EUR",
          provider_status: "done", error: null,
          accounts: Array.from({ length: rec.tokens }, () => ({ token: "MTk5MD••••Pz3k", watermark: "humanized", boost: "joined", boosts: 2, note: null })),
          created_at: new Date().toISOString(), finished_at: new Date().toISOString(),
        });
      }
      return send(404, { error: { code: "not_found", message: "Route not found" } });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

/* ---------------- Main ---------------- */
async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  if (!/test|127\.0\.0\.1:5433|localhost:5433/.test(dbUrl)) {
    console.error("⛔ DATABASE_URL không phải DB test — dừng.");
    process.exit(1);
  }
  // DB bot GIẢ LẬP trong DB test: pool của puni-store-db đọc env
  // này ở lần gọi đầu tiên — đặt TRƯỚC mọi import động bên dưới.
  process.env.PUNI_STORE_DATABASE_URL = dbUrl;

  const { prisma } = await import("../src/lib/db");
  const puniDb = await import("../src/lib/puni-store-db");
  const boost = await import("../src/lib/puni-boost");
  const veyra = await import("../src/lib/veyra-boost");
  const vault = await import("../src/lib/veyra-vault");

  // Bảng Setting tối thiểu của bot + cấu hình cổng giả.
  const pool = new Pool({ connectionString: dbUrl });
  await pool.query(`CREATE TABLE IF NOT EXISTS "Setting" (key text PRIMARY KEY, value text)`);
  const settings: Record<string, string> = {
    pay_enabled: "1",
    pay_provider: "sepay",
    pay_bank_code: "TCB",
    pay_bank_account: "190399999999",
    pay_bank_holder: "PUNI TEST SHOP",
    pay_session_minutes: "30",
    pay_webhook_secret: puniDb.encryptStockData(SEPAY_SECRET),
    pay_boltcoin_webhook_secret: puniDb.encryptStockData(BNT_SECRET),
  };
  for (const [k, v] of Object.entries(settings)) {
    await pool.query(`INSERT INTO "Setting" (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [k, v]);
  }
  await pool.end();

  // Dọn dữ liệu test cũ.
  await prisma.puniBoostOrder.deleteMany({});
  await prisma.puniBoostPackage.deleteMany({});
  await prisma.vaultToken.deleteMany({});
  await prisma.veyraTokenOrder.deleteMany({});
  await prisma.veyraBoostRecord.deleteMany({});

  const { server, base } = await startMockVeyra();
  const vcfg = { apiKey: VEYRA_KEY, baseUrl: base };
  const USER = "999000111222333";

  try {
    /* ---- 1. Validate gói ---- */
    const badOdd = await boost.savePuniBoostPackage({ name: "Lẻ", boosts: 13, months: 1, priceVnd: 100000 }).catch((e) => e);
    check("gói boost lẻ bị chặn", badOdd instanceof boost.PuniBoostError && badOdd.code === "INVALID_INPUT");
    const badMonths = await boost.savePuniBoostPackage({ name: "Sai tháng", boosts: 14, months: 2, priceVnd: 100000 }).catch((e) => e);
    check("gói tháng != 1|3 bị chặn", badMonths instanceof boost.PuniBoostError);
    const badPrice = await boost.savePuniBoostPackage({ name: "Giá 0", boosts: 14, months: 1, priceVnd: 0 }).catch((e) => e);
    check("gói giá 0 bị chặn", badPrice instanceof boost.PuniBoostError);
    const pkg = await boost.savePuniBoostPackage({ name: "14 Boost · 1 tháng", boosts: 14, months: 1, priceVnd: 150000, sort: 1 });
    check("tạo gói hợp lệ", pkg.id > 0);
    const activePkgs = await boost.listPuniBoostPackages(true);
    check("gói hiện trong danh sách đang bán", activePkgs.some((p) => p.id === pkg.id));

    /* ---- 2. Tạo đơn SePay ---- */
    const created = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id,
      invite: "discord.gg/testserver", payMethod: "SEPAY",
    });
    check("mã đơn dạng BST", boost.isPuniBoostCode(created.orderCode), created.orderCode);
    check("nội dung CK = mã đơn", created.sepay?.content === created.orderCode);
    check("QR chứa mã đơn", !!created.sepay?.qrUrl && created.sepay.qrUrl.includes(created.orderCode));
    const row1 = await prisma.puniBoostOrder.findUnique({ where: { code: created.orderCode } });
    check("đơn chờ thanh toán + snapshot giá", row1?.status === "AWAITING_PAYMENT" && row1.priceVnd === 150000);
    check("isPuniBoostCode phân biệt mã PUNI", boost.isPuniBoostCode("PUNI100123") === false && boost.isPuniBoostCode("bst100123"));

    // Validate invite theo ĐÚNG luật driver Veyra (validateCreate-
    // BoostInput): chỉ chặn invite TRỐNG / chứa khoảng trắng / quá
    // 200 ký tự — định dạng invite lạ được Veyra phán ở bước tạo
    // boost (đường FAILED_PENDING đã kiểm ở ca 9 bên dưới).
    const badInvite = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id, invite: "discord.gg/test server", payMethod: "SEPAY",
    }).catch((e) => e);
    check("invite chứa khoảng trắng bị chặn khi tạo đơn", badInvite instanceof boost.PuniBoostError);
    const emptyInvite = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id, invite: "  ", payMethod: "SEPAY",
    }).catch((e) => e);
    check("invite trống bị chặn khi tạo đơn", emptyInvite instanceof boost.PuniBoostError);

    /* ---- 3. Webhook SePay: sai secret / sai tiền / mã PUNI ---- */
    const whBody = (amount: number, content: string) => ({
      content, code: "", transferAmount: amount, referenceCode: "FT-TEST-1", id: 12345,
    });
    const wrongSecret = await boost.handleBoostSepayWebhook(`Apikey sai-secret`, whBody(150000, created.orderCode));
    check("webhook sai secret -> 401", wrongSecret.httpStatus === 401);
    const wrongAmount = await boost.handleBoostSepayWebhook(`Apikey ${SEPAY_SECRET}`, whBody(149000, created.orderCode));
    check("webhook sai tiền -> amount_mismatch", wrongAmount.payload.error === "amount_mismatch");
    const afterWrong = await prisma.puniBoostOrder.findUnique({ where: { code: created.orderCode } });
    check("sai tiền thì đơn vẫn chờ (không PAID)", afterWrong?.status === "AWAITING_PAYMENT");
    const puniContent = await boost.handleBoostSepayWebhook(`Apikey ${SEPAY_SECRET}`, whBody(150000, "Thanh toan PUNI100123"));
    check("nội dung mã PUNI không rẽ vào boost", puniContent.payload.ignored === true && puniContent.payload.reason === "no_boost_code");

    /* ---- 4. Nạp kho của mình: 7 token (đơn Veyra đã mua) ----
     * Kho vẫn còn dữ liệu (bảng VaultToken inert) — ca 5 chứng
     * minh fulfil KHÔNG dùng tới kho nữa. Nạp thẳng qua hàm kho
     * (saveTokenOrderRecord không còn tự ghi kho). */
    const seeded = await veyra.createVeyraOrder({ product: "1month", quantity: 7 }, vcfg);
    await veyra.saveTokenOrderRecord(seeded.order, seeded.tokens, "test-seed");
    await vault.addOrderTokensToVault(seeded.order, seeded.tokens, "test-seed");
    const availBefore = await vault.vaultOrderAvailability();
    const seedRef = String(seeded.order.number);
    check("kho có 7 token sẵn sàng", availBefore.some((a) => a.ref === seedRef && a.available === 7 && a.product === "1month"));
    const ordersCallsBefore = mock.ordersCalls.length;

    /* ---- 4b. Mã nguồn: fulfil + tầng stock KHÔNG còn chạm kho ---- */
    const { readFileSync } = await import("node:fs");
    check("mã nguồn: puni-boost không import veyra-vault", !readFileSync("src/lib/puni-boost.ts", "utf8").includes("veyra-vault"));
    check("mã nguồn: boost-stock không import veyra-vault", !readFileSync("src/lib/boost-stock.ts", "utf8").includes("veyra-vault"));

    /* ---- 5. Webhook đúng tiền -> PAID -> fulfil MUA QUA API (bỏ kho) ---- */
    const paid = await boost.handleBoostSepayWebhook(`Apikey ${SEPAY_SECRET}`, whBody(150000, `CK ${created.orderCode}`));
    check("webhook đúng tiền -> paid", paid.payload.paid === true);
    // Webhook khẽ kích hoạt fulfil NỀN bằng cấu hình settings (DB
    // test không có API key Veyra -> lượt nền dừng ở FAILED_PENDING
    // vì driver báo thiếu key; đó là hành vi fail-closed đúng).
    // Chờ lượt nền kết thúc rồi ĐẶT LẠI đơn về PAID (xoá sổ chunk
    // của lượt nền) và chạy fulfil CÓ KIỂM SOÁT bằng mock cfg để
    // kiểm chứng trọn luồng mua-qua-API một cách xác định.
    let finalRow = await prisma.puniBoostOrder.findUnique({ where: { code: created.orderCode } });
    for (let i = 0; i < 40 && finalRow && (finalRow.status === "PAID" || finalRow.status === "FULFILLING"); i++) {
      await sleep(500);
      finalRow = await prisma.puniBoostOrder.findUnique({ where: { code: created.orderCode } });
    }
    check("lượt fulfil nền fail-closed khi thiếu key Veyra", finalRow?.status === "FAILED_PENDING", `status=${finalRow?.status}`);
    await prisma.puniBoostOrder.update({
      where: { code: created.orderCode },
      data: { status: "PAID", chunksJson: null, error: null },
    });
    const ctl = await boost.fulfilPuniBoostOrder(created.orderCode, vcfg);
    finalRow = await prisma.puniBoostOrder.findUnique({ where: { code: created.orderCode } });
    check("fulfil có kiểm soát chạy xong", ctl.done === true, `reason=${ctl.reason}`);
    check("đơn boost hoàn tất (FULFILLED)", finalRow?.status === "FULFILLED", `status=${finalRow?.status} err=${finalRow?.error ?? ""}`);
    check("fulfil VẪN mua qua API dù kho có sẵn token (đúng 1 lần, 7 token)", mock.ordersCalls.length === ordersCallsBefore + 1
      && mock.ordersCalls[mock.ordersCalls.length - 1].quantity === 7,
      `ordersCalls=${mock.ordersCalls.length} (trước ${ordersCallsBefore})`);
    const boughtSeed = await prisma.veyraTokenOrder.findFirst({ where: { createdBy: `web:${created.orderCode}` } });
    const boostCall = mock.boostsCalls[mock.boostsCalls.length - 1];
    check("boost tạo qua order= của đơn MUA MỚI (không phải đơn kho) + watermark",
      !!boostCall && !!boughtSeed && boostCall.order === String(boughtSeed.number) && boostCall.order !== seedRef
      && boostCall.boosts === 14 && boostCall.watermark === true,
      JSON.stringify(boostCall));
    const availAfter = await vault.vaultOrderAvailability();
    check("token kho GIỮ NGUYÊN AVAILABLE sau fulfil (fulfil không chạm kho)",
      availAfter.some((a) => a.ref === seedRef && a.available === 7));

    /* ---- 6. Webhook trùng -> idempotent ---- */
    const dup = await boost.handleBoostSepayWebhook(`Apikey ${SEPAY_SECRET}`, whBody(150000, created.orderCode));
    check("webhook trùng -> alreadyPaid", dup.payload.alreadyPaid === true);

    /* ---- 7. Đơn tiếp theo: mua đúng số cần đúng 1 lần ---- */
    const created2 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id, invite: "discord.gg/testserver", payMethod: "SEPAY",
    });
    await prisma.puniBoostOrder.update({ where: { code: created2.orderCode }, data: { status: "PAID", paidAt: new Date() } });
    const ordersBefore2 = mock.ordersCalls.length;
    const r2 = await boost.fulfilPuniBoostOrder(created2.orderCode, vcfg);
    const row2 = await prisma.puniBoostOrder.findUnique({ where: { code: created2.orderCode } });
    check("đơn 2: fulfil xong", r2.done === true && row2?.status === "FULFILLED", `reason=${r2.reason} status=${row2?.status}`);
    const newBuys = mock.ordersCalls.slice(ordersBefore2);
    check("chỉ mua đúng số cần (7 token) đúng 1 lần", newBuys.length === 1 && newBuys[0].quantity === 7 && newBuys[0].product === "1month",
      JSON.stringify(newBuys));
    const boughtRow = await prisma.veyraTokenOrder.findFirst({ where: { createdBy: `web:${created2.orderCode}` } });
    check("đơn mua ghi sổ VeyraTokenOrder với createdBy của đơn web", !!boughtRow);

    /* ---- 8. Lỗi MẠNG lúc tạo boost -> unknown + chặn retry ---- */
    const created3 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id, invite: "discord.gg/testserver", payMethod: "SEPAY",
    });
    await prisma.puniBoostOrder.update({ where: { code: created3.orderCode }, data: { status: "PAID", paidAt: new Date() } });
    mock.boostsMode = "drop";
    const r3 = await boost.fulfilPuniBoostOrder(created3.orderCode, vcfg);
    const row3 = await prisma.puniBoostOrder.findUnique({ where: { code: created3.orderCode } });
    check("lỗi mạng -> FAILED_PENDING (không mất tiền, không báo giao)", r3.reason === "failed_pending" && row3?.status === "FAILED_PENDING");
    const chunks3 = JSON.parse(row3?.chunksJson || "[]") as { state: string }[];
    check("chunk đánh dấu unknown", chunks3.some((c) => c.state === "unknown"));
    const retryBlocked = await boost.retryPuniBoostOrder(created3.orderCode).catch((e) => e);
    check("retry bị chặn khi có chunk unknown", retryBlocked instanceof boost.PuniBoostError && retryBlocked.code === "RECONCILE_REQUIRED");
    mock.boostsMode = "ok";

    /* ---- 9. Lỗi HTTP lúc tạo -> FAILED_PENDING, retry được ---- */
    const created4 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id, invite: "discord.gg/testserver", payMethod: "SEPAY",
    });
    await prisma.puniBoostOrder.update({ where: { code: created4.orderCode }, data: { status: "PAID", paidAt: new Date() } });
    mock.boostsMode = "http400";
    const r4 = await boost.fulfilPuniBoostOrder(created4.orderCode, vcfg);
    const row4 = await prisma.puniBoostOrder.findUnique({ where: { code: created4.orderCode } });
    check("Veyra từ chối HTTP -> FAILED_PENDING", r4.reason === "failed_pending" && row4?.status === "FAILED_PENDING");
    mock.boostsMode = "ok";
    const r4b = await boost.retryPuniBoostOrder(created4.orderCode, vcfg);
    const row4b = await prisma.puniBoostOrder.findUnique({ where: { code: created4.orderCode } });
    check("retry sau lỗi HTTP -> FULFILLED", r4b.done === true && row4b?.status === "FULFILLED", `reason=${r4b.reason} status=${row4b?.status}`);

    /* ---- 10. Webhook Boltcoin ---- */
    const created5 = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id, invite: "discord.gg/testserver", payMethod: "SEPAY",
    });
    await prisma.puniBoostOrder.update({
      where: { code: created5.orderCode },
      data: { payMethod: "BOLTCOIN", payMeta: JSON.stringify({ cryptoAmount: "5.25", network: "TRON" }) },
    });
    const bntCall = async (paidAmount: number, secret: string) => {
      const rawBody = JSON.stringify({ externalOrderId: created5.orderCode, status: "CONFIRMED", paidAmount, eventId: "evt-test-9" });
      const ts = String(Date.now());
      const sig = crypto.createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
      return boost.handleBoostBoltcoinWebhook({ timestamp: ts, signature: sig, rawBody, body: JSON.parse(rawBody) as Record<string, unknown> });
    };
    const bntBadSig = await bntCall(5.25, "secret-sai");
    check("Boltcoin sai chữ ký -> 401", bntBadSig.httpStatus === 401);
    const bntBadAmount = await bntCall(4.0, BNT_SECRET);
    check("Boltcoin sai số USDT -> amount_mismatch", bntBadAmount.payload.error === "amount_mismatch");
    const bntOk = await bntCall(5.25, BNT_SECRET);
    check("Boltcoin đúng -> paid", bntOk.payload.paid === true);
    const row5 = await prisma.puniBoostOrder.findUnique({ where: { code: created5.orderCode } });
    check("đơn Boltcoin ghi paymentRef + paidAt", row5?.paymentRef === "BOLTCOIN:evt-test-9" && !!row5?.paidAt && row5.status !== "AWAITING_PAYMENT",
      `status=${row5?.status} ref=${row5?.paymentRef ?? ""}`);

    /* ---- 11. Gói tắt bán ---- */
    await boost.togglePuniBoostPackage(pkg.id, false);
    const inactiveBuy = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg.id, invite: "discord.gg/testserver", payMethod: "SEPAY",
    }).catch((e) => e);
    check("gói tắt bán -> không tạo đơn", inactiveBuy instanceof boost.PuniBoostError && inactiveBuy.code === "PACKAGE_INACTIVE");
  } finally {
    server.close();
    await prisma.$disconnect();
  }

  console.log(`\n== test-puni-boost-web: ${pass} PASS / ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error("SUITE ERROR", e);
  process.exit(1);
});
