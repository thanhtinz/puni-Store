import "./test-bootstrap";
/**
 * Kiểm chứng BOOST 2 NGUỒN Veyra + SubSavr (Tín lệnh 2026-12-02
 * 20:56): seed giá bộ 3 tháng, failover khi nguồn chính hết stock,
 * recovery đơn SubSavr khi POST rớt mạng (không đặt trùng), giao
 * một phần thì đặt tiếp phần thiếu, CẢ HAI nguồn hết -> tạo đơn bị
 * chặn OUT_OF_STOCK, có hàng lại -> bán lại được.
 *
 * CÁCH LY TUYỆT ĐỐI: DB TEST (bootstrap chặn production). Veyra và
 * SubSavr đều mock bằng HTTP server tại chỗ đúng shape tài liệu —
 * KHÔNG gọi nhà cung cấp thật, KHÔNG tốn tiền.
 *
 * Chạy qua runner chính thức: bash scripts/run-ci-tests.sh
 */
import { createServer, type Server } from "node:http";
import { Pool } from "pg";

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};

const VEYRA_KEY = "vb_live_TESTKEY_dual_source";
const SS_KEY = "ss_test_mock";

/* ---------------- Mock Veyra ---------------- */
const veyra = {
  ordersMode: "ok" as "ok" | "out_of_stock",
  ordersCalls: [] as { product: string; quantity: number }[],
  boostsCalls: [] as { boosts: number; order?: string }[],
  orderSeq: 49000,
  boostSeq: 0,
  boostsById: new Map<string, { requested: number; tokens: number }>(),
};

function startMockVeyra(): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      let body: Record<string, unknown> = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>; } catch { /* rỗng */ }
      const url = req.url || "";
      const send = (status: number, obj: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(obj));
      };
      if (req.headers.authorization !== `Bearer ${VEYRA_KEY}`) {
        return send(401, { error: { code: "unauthorized", message: "Invalid API key" } });
      }
      if (req.method === "POST" && url === "/orders") {
        veyra.ordersCalls.push({ product: String(body.product), quantity: Number(body.quantity) || 0 });
        if (veyra.ordersMode === "out_of_stock") {
          return send(409, { error: { code: "out_of_stock", message: "Not enough tokens in stock" } });
        }
        veyra.orderSeq += 1;
        const quantity = Number(body.quantity) || 0;
        const tokens = Array.from({ length: quantity }, (_, i) => `MOCKTOKEN${veyra.orderSeq}_${i}.fake.part`);
        return send(201, {
          id: `order-uuid-${veyra.orderSeq}`, number: veyra.orderSeq, product: body.product,
          quantity, unit_price: 0.32, total: Math.round(quantity * 0.32 * 100) / 100,
          currency: "EUR", tokens, balance: 6.5,
        });
      }
      if (req.method === "POST" && url === "/boosts") {
        veyra.boostsCalls.push({ boosts: Number(body.boosts), order: body.order ? String(body.order) : undefined });
        veyra.boostSeq += 1;
        const id = `boost-uuid-${veyra.boostSeq}`;
        const requested = Number(body.boosts) || 0;
        veyra.boostsById.set(id, { requested, tokens: Math.ceil(requested / 2) });
        return send(201, {
          id, status: "boosting", invite: body.invite, boosts_requested: requested,
          boosts_applied: 0, tokens: Math.ceil(requested / 2), watermark: true,
          source: "order", order_id: body.order ?? null, fee: requested * 0.02, currency: "EUR",
          provider_status: "processing", error: null, accounts: [],
          created_at: new Date().toISOString(), finished_at: null, balance: 6.4,
        });
      }
      const m = url.match(/^\/boosts\/(.+)$/);
      if (req.method === "GET" && m) {
        const rec = veyra.boostsById.get(decodeURIComponent(m[1]));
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
      resolve({ server, base: `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}` });
    });
  });
}

/* ---------------- Mock SubSavr ---------------- */
type SsOrderRec = { requestId: string; amount: number; status: string; applied: number; failed: number };
const ss = {
  balanceCents: 100_00,
  catalogue: [] as Record<string, unknown>[],
  orders: new Map<string, SsOrderRec>(),
  postCalls: [] as { requestId: string; amount: number }[],
  dropNextPost: false,
  partialNextBigOrder: false,
};
const SS_PREFIX = "/api/reseller/v1";
const ssCatalogueEntry = (duration: "1m" | "3m", active: boolean, availBoosts: number, priceCents = 27) => ({
  id: `own-boosts:${duration}`,
  duration,
  status: active ? "active" : "paused",
  unit_boosts: 2,
  unit_price_eur_cents: active ? priceCents : null,
  available_boosts: availBoosts,
  available: active && availBoosts >= 2,
});

function startMockSubsavr(): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      let body: Record<string, unknown> = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>; } catch { /* rỗng */ }
      const url = (req.url || "").replace(SS_PREFIX, "");
      const send = (status: number, obj: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(obj));
      };
      if (req.headers.authorization !== `Bearer ${SS_KEY}`) {
        return send(401, { error: "unauthorized", message: "Invalid API key" });
      }
      if (req.method === "GET" && url === "/balance") {
        return send(200, { balance_eur_cents: ss.balanceCents });
      }
      if (req.method === "GET" && url === "/boosts/catalogue") {
        return send(200, { products: ss.catalogue });
      }
      if (req.method === "POST" && url === "/boosts/quote") {
        const amount = Number(body.amount) || 0;
        const entry = ss.catalogue.find((p) => p.duration === body.duration);
        if (!entry || entry.available !== true || Number(entry.available_boosts ?? 0) < amount) {
          return send(409, { error: "insufficient_boost_stock", message: "Not enough boosts in stock" });
        }
        const unit = Number(entry.unit_price_eur_cents) || 27;
        return send(200, {
          amount, duration: body.duration, unit_price_eur_cents: unit,
          total_eur_cents: Math.ceil(amount / 2) * unit,
          server_preview: { guild: { id: "1505404647924564091", name: "Test Guild" } },
        });
      }
      if (req.method === "POST" && url === "/boosts/orders") {
        const requestId = String(body.request_id || "");
        const amount = Number(body.amount) || 0;
        ss.postCalls.push({ requestId, amount });
        if (!ss.orders.has(requestId)) {
          let rec: SsOrderRec = { requestId, amount, status: "delivered", applied: amount, failed: 0 };
          if (ss.partialNextBigOrder && amount >= 14) {
            rec = { requestId, amount, status: "partial", applied: 8, failed: amount - 8 };
            ss.partialNextBigOrder = false;
          }
          ss.orders.set(requestId, rec);
        }
        if (ss.dropNextPost) {
          ss.dropNextPost = false;
          req.socket.destroy(); // đơn ĐÃ ghi phía họ nhưng response mất — ca "kết quả chưa rõ"
          return;
        }
        const rec = ss.orders.get(requestId)!;
        return send(201, {
          request_id: rec.requestId, order_number: "SSB-1", status: "processing",
          amount: rec.amount, applied_boosts: 0, failed_boosts: null,
          total_eur_cents: 27 * Math.ceil(rec.amount / 2), mode: "live", test_mode: false,
        });
      }
      const m = url.match(/^\/boosts\/orders\/(.+)$/);
      if (req.method === "GET" && m) {
        const rec = ss.orders.get(decodeURIComponent(m[1]));
        if (!rec) return send(404, { error: "not_found", message: "Order not found" });
        return send(200, {
          request_id: rec.requestId, order_number: "SSB-1", status: rec.status,
          amount: rec.amount, applied_boosts: rec.applied, failed_boosts: rec.failed,
          total_eur_cents: 27 * Math.ceil(rec.amount / 2), mode: "live", test_mode: false,
        });
      }
      return send(404, { error: "not_found", message: "Route not found" });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, base: `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}${SS_PREFIX}` });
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
  process.env.PUNI_STORE_DATABASE_URL = dbUrl;

  const { prisma } = await import("../src/lib/db");
  const boost = await import("../src/lib/puni-boost");
  const stock = await import("../src/lib/boost-stock");
  const { setSetting } = await import("../src/lib/settings");

  // DB bot giả lập: cấu hình cổng (createPuniBoostOrder đọc qua đây).
  const pool = new Pool({ connectionString: dbUrl });
  await pool.query(`CREATE TABLE IF NOT EXISTS "Setting" (key text PRIMARY KEY, value text)`);
  const botSettings: Record<string, string> = {
    pay_enabled: "1", pay_provider: "sepay", pay_bank_code: "TCB",
    pay_bank_account: "190399999999", pay_bank_holder: "PUNI TEST SHOP",
    pay_session_minutes: "30", pay_webhook_secret: "test-secret-dual",
  };
  for (const [k, v] of Object.entries(botSettings)) {
    await pool.query(`INSERT INTO "Setting" (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [k, v]);
  }
  await pool.end();

  // Dọn dữ liệu test cũ + trạng thái stock.
  await prisma.puniBoostOrder.deleteMany({});
  await prisma.puniBoostPackage.deleteMany({});
  await prisma.vaultToken.deleteMany({});
  await prisma.veyraTokenOrder.deleteMany({});
  await prisma.veyraBoostRecord.deleteMany({});
  await prisma.provider.deleteMany({ where: { driver: "SUBSAVR" } });
  await setSetting(stock.BOOST_STOCK_SETTING_KEY, "");

  const vMock = await startMockVeyra();
  const sMock = await startMockSubsavr();
  const vcfg = { apiKey: VEYRA_KEY, baseUrl: vMock.base };
  await prisma.provider.create({
    data: { driver: "SUBSAVR", name: "SubSavr Mock", apiUrl: sMock.base, apiKey: SS_KEY },
  });
  ss.catalogue = [ssCatalogueEntry("1m", true, 260), ssCatalogueEntry("3m", false, 0)];

  const USER = "999000111222333";
  const mkPaidOrder = async (packageId: number) => {
    const created = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId, invite: "discord.gg/testserver", payMethod: "SEPAY",
    });
    await prisma.puniBoostOrder.update({ where: { code: created.orderCode }, data: { status: "PAID" } });
    return created.orderCode;
  };

  try {
    /* ---- A. Seed giá bộ 3 tháng (đúng bảng Tín chốt, qua savePuniBoostPackage) ---- */
    const TABLE3 = [
      { boosts: 2, priceVnd: 35000 }, { boosts: 8, priceVnd: 138000 },
      { boosts: 14, priceVnd: 242000 }, { boosts: 20, priceVnd: 346000 },
      { boosts: 24, priceVnd: 415000 },
    ];
    for (const [i, t] of TABLE3.entries()) {
      await boost.savePuniBoostPackage({
        name: `${t.boosts} Boost · 3 tháng`, boosts: t.boosts, months: 3, priceVnd: t.priceVnd, active: true, sort: 6 + i,
      });
    }
    const pkgs3 = (await boost.listPuniBoostPackages(true)).filter((p) => p.months === 3);
    check("A1 đủ 5 gói 3 tháng active", pkgs3.length === 5, `count=${pkgs3.length}`);
    check("A2 giá 3 tháng khớp bảng chốt", TABLE3.every((t) => pkgs3.some((p) => p.boosts === t.boosts && p.priceVnd === t.priceVnd)),
      JSON.stringify(pkgs3.map((p) => [p.boosts, p.priceVnd])));
    const pkg1m = await boost.savePuniBoostPackage({ name: "14 Boost · 1 tháng", boosts: 14, months: 1, priceVnd: 102000, active: true, sort: 3 });
    const pkg1m8 = await boost.savePuniBoostPackage({ name: "8 Boost · 1 tháng", boosts: 8, months: 1, priceVnd: 58000, active: true, sort: 2 });

    /* ---- B. Nguồn rẻ hơn (SubSavr) gánh đơn 1 tháng; Veyra
     * đang hết token nhưng KHÔNG bị gọi tới vì SubSavr rẻ hơn
     * và còn hàng (hệ chọn nguồn theo giá gốc 2026-12-04). ---- */
    veyra.ordersMode = "out_of_stock";
    const codeB = await mkPaidOrder(pkg1m.id);
    const rB = await boost.fulfilPuniBoostOrder(codeB, vcfg);
    const rowB = await prisma.puniBoostOrder.findUnique({ where: { code: codeB } });
    check("B1 đơn failover hoàn tất FULFILLED", rB.done === true && rowB?.status === "FULFILLED", `status=${rowB?.status} err=${rowB?.error ?? ""}`);
    const chunksB = JSON.parse(rowB?.chunksJson || "[]") as { source: string; state: string }[];
    check("B2 chunk SubSavr completed", chunksB.some((c) => c.source === "subsavr" && c.state === "completed"), JSON.stringify(chunksB));
    check("B3 SubSavr nhận đúng 1 POST tạo đơn (14 boost)", ss.postCalls.length === 1 && ss.postCalls[0].amount === 14, JSON.stringify(ss.postCalls));
    // Hệ chọn nguồn tự động (2026-12-04): SubSavr rẻ hơn (27c <
    // 32c/2 boost) + còn hàng -> gánh TRƯỚC, Veyra không bị gọi
    // mua token at all (khác hành vi cũ Veyra-trước-học-out).
    check("B4 nguồn rẻ hơn (SubSavr) gánh trước — Veyra không bị gọi mua token", veyra.ordersCalls.length === 0, JSON.stringify(veyra.ordersCalls));

    /* ---- C. POST SubSavr rớt mạng -> unknown -> recovery không đặt trùng ---- */
    ss.dropNextPost = true;
    const postsBeforeC = ss.postCalls.length;
    const codeC = await mkPaidOrder(pkg1m8.id);
    const rC1 = await boost.fulfilPuniBoostOrder(codeC, vcfg);
    const rowC1 = await prisma.puniBoostOrder.findUnique({ where: { code: codeC } });
    const chunksC1 = JSON.parse(rowC1?.chunksJson || "[]") as { source: string; state: string }[];
    check("C1 rớt mạng -> FAILED_PENDING + chunk unknown", rC1.done === false && rowC1?.status === "FAILED_PENDING"
      && chunksC1.some((c) => c.source === "subsavr" && c.state === "unknown"), `status=${rowC1?.status}`);
    // Đường recovery ĐÚNG của hệ: chủ shop bấm chạy lại
    // (retryPuniBoostOrder — giữ chunk unknown của SubSavr, đưa
    // đơn về PAID rồi fulfil tiếp nối bằng GET theo request_id).
    const rC2 = await boost.retryPuniBoostOrder(codeC, vcfg);
    const rowC2 = await prisma.puniBoostOrder.findUnique({ where: { code: codeC } });
    check("C2 recovery qua retry đọc lại theo request_id -> FULFILLED", rC2.done === true && rowC2?.status === "FULFILLED", `status=${rowC2?.status}`);
    check("C3 KHÔNG đặt trùng phía SubSavr (POST vẫn 1 lần cho đơn này)",
      ss.postCalls.length === postsBeforeC + 1, `posts=${ss.postCalls.length} (trước ${postsBeforeC})`);

    /* ---- F. SubSavr giao một phần -> đặt tiếp phần thiếu ---- */
    ss.partialNextBigOrder = true;
    const postsBeforeF = ss.postCalls.length;
    const codeF = await mkPaidOrder(pkg1m.id);
    const rF = await boost.fulfilPuniBoostOrder(codeF, vcfg);
    const rowF = await prisma.puniBoostOrder.findUnique({ where: { code: codeF } });
    const fPosts = ss.postCalls.slice(postsBeforeF);
    check("F1 partial 14->8 rồi đơn 6 -> FULFILLED", rF.done === true && rowF?.status === "FULFILLED", `status=${rowF?.status} err=${rowF?.error ?? ""}`);
    check("F2 hai POST SubSavr: 14 rồi 6, request_id khác nhau",
      fPosts.length === 2 && fPosts[0].amount === 14 && fPosts[1].amount === 6 && fPosts[0].requestId !== fPosts[1].requestId,
      JSON.stringify(fPosts));

    /* ---- D. Cả hai nguồn hết -> availability chặn + tạo đơn bị chặn ---- */
    ss.catalogue = [ssCatalogueEntry("1m", false, 0), ssCatalogueEntry("3m", false, 0)];
    const stD = await stock.refreshBoostStock({ veyraCfg: vcfg, force: true });
    check("D1 refresh: SubSavr 1m = out", stD.subsavr["1m"]?.state === "out", JSON.stringify(stD.subsavr));
    const availD = await stock.getBoostAvailability(1, 2);
    check("D2 availability 1 tháng = hết hàng", availD.available === false, JSON.stringify(availD));
    const blocked = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg1m.id, invite: "discord.gg/testserver", payMethod: "SEPAY",
    }).catch((e) => e);
    check("D3 tạo đơn bị chặn OUT_OF_STOCK", blocked instanceof boost.PuniBoostError && blocked.code === "OUT_OF_STOCK",
      blocked instanceof Error ? blocked.message : String(blocked));

    /* ---- E. SubSavr có hàng lại -> tự hồi, bán lại được ---- */
    ss.catalogue = [ssCatalogueEntry("1m", true, 260), ssCatalogueEntry("3m", false, 0)];
    const stE = await stock.refreshBoostStock({ veyraCfg: vcfg, force: true });
    check("E1 refresh: SubSavr 1m hồi = in", stE.subsavr["1m"]?.state === "in", JSON.stringify(stE.subsavr));
    const availE = await stock.getBoostAvailability(1, 2);
    check("E2 availability 1 tháng bán lại được", availE.available === true, JSON.stringify(availE));
    const okE = await boost.createPuniBoostOrder({
      discordId: USER, username: "khach_test", packageId: pkg1m.id, invite: "discord.gg/testserver", payMethod: "SEPAY",
    }).catch((e) => e);
    check("E3 tạo đơn lại thành công", !(okE instanceof Error) && boost.isPuniBoostCode((okE as { orderCode: string }).orderCode),
      okE instanceof Error ? okE.message : JSON.stringify(okE));

    /* ---- G. Đảo giá: SubSavr ĐẮT hơn Veyra -> Veyra gánh
     * trước, Veyra hết token (409) -> học "out" + failover
     * ngược về SubSavr giao nốt (chọn nguồn theo giá gốc +
     * failover 2 chiều, 2026-12-04). ---- */
    ss.catalogue = [ssCatalogueEntry("1m", true, 260, 90), ssCatalogueEntry("3m", false, 0)];
    veyra.ordersMode = "out_of_stock";
    const ordersCallsBeforeG = veyra.ordersCalls.length;
    const postsBeforeG = ss.postCalls.length;
    await stock.refreshBoostStock({ veyraCfg: vcfg, force: true });
    const codeG = await mkPaidOrder(pkg1m.id);
    const rG = await boost.fulfilPuniBoostOrder(codeG, vcfg);
    const rowG = await prisma.puniBoostOrder.findUnique({ where: { code: codeG } });
    check("G1 đảo giá + Veyra 409 -> failover SubSavr, đơn FULFILLED", rG.done === true && rowG?.status === "FULFILLED", `status=${rowG?.status} err=${rowG?.error ?? ""}`);
    check("G2 Veyra được thử TRƯỚC (rẻ hơn theo giá đã probe)", veyra.ordersCalls.length === ordersCallsBeforeG + 1, `calls=${veyra.ordersCalls.length} (trước ${ordersCallsBeforeG})`);
    const stG = await stock.readBoostStockState();
    check("G3 Veyra 1month học = out sau 409", stG?.veyra["1month"]?.state === "out", JSON.stringify(stG?.veyra));
    const gPosts = ss.postCalls.slice(postsBeforeG);
    check("G4 SubSavr giao nốt đúng 1 POST 14 boost", gPosts.length === 1 && gPosts[0].amount === 14, JSON.stringify(gPosts));
  } finally {
    vMock.server.close();
    sMock.server.close();
    await prisma.puniBoostOrder.deleteMany({});
    await prisma.puniBoostPackage.deleteMany({});
    await prisma.vaultToken.deleteMany({});
    await prisma.veyraTokenOrder.deleteMany({});
    await prisma.veyraBoostRecord.deleteMany({});
    await prisma.provider.deleteMany({ where: { driver: "SUBSAVR" } });
    await setSetting(stock.BOOST_STOCK_SETTING_KEY, "");
    await prisma.$disconnect();
  }

  console.log(`\n== test-puni-boost-dual-source: ${pass} PASS / ${fail} FAIL ==`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
