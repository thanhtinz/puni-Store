// Mock SubSavr API cho test-subsavr.ts — bám tài liệu
// subsavr.store/reseller-api-docs: base /api/reseller/v1, Bearer key,
// tiền EUR cents, lỗi { error, message }, POST /orders có request_id
// chống trùng (GET lại theo request_id), gift sẵn sàng theo kịch bản.
// Cổng 3997, key ss_test_mock. Điều khiển qua /__state.
import http from "node:http";

const KEY = "ss_test_mock";
let balance = 100000; // EUR cents
let createCount = 0;
const orders = new Map(); // request_id -> order

const ITEMS = [
  { id: "ss-bloodweb", name: "Bloodweb Decor", category: "Dead by Daylight", type: "avatar_decoration", unit_eur_cents: 177, image_url: "https://cdn.discordapp.com/bloodweb.png", available: true },
  { id: "ss-sakura-fx", name: "Sakura FX", category: "Sakura", type: "profile_effect", unit_eur_cents: 376, image_url: "https://cdn.discordapp.com/sakura.png", available: true },
  { id: "ss-hidden", name: "Hidden Item", category: "Sakura", type: "nameplate", unit_eur_cents: 100, image_url: null, available: false },
  { id: "ss-nolink", name: "NoLink FX", category: "Sakura", type: "profile_effect", unit_eur_cents: 200, image_url: null, available: true },
  { id: "ss-cancel", name: "Cancel Decor", category: "Sakura", type: "avatar_decoration", unit_eur_cents: 150, image_url: null, available: true },
];

function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}
const err = (res, code, e, m) => send(res, code, { error: e, message: m });

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/__state") return send(res, 200, { orders: orders.size, createCount, balance });
  if (req.headers.authorization !== `Bearer ${KEY}`) return err(res, 401, "invalid_key", "Missing or wrong API key");
  const base = "/api/reseller/v1";

  if (u.pathname === `${base}/balance`) return send(res, 200, { balance_eur_cents: balance });

  if (u.pathname === `${base}/catalog` && req.method === "GET") {
    const limit = Math.min(100, parseInt(u.searchParams.get("limit") || "100"));
    const cursor = u.searchParams.get("cursor") || "";
    const start = cursor ? parseInt(cursor) : 0;
    const page = ITEMS.slice(start, start + limit);
    const next = start + limit < ITEMS.length ? String(start + limit) : null;
    return send(res, 200, { items: page, next_cursor: next });
  }

  const readBody = (cb) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => cb(JSON.parse(b || "{}"))); };

  if (u.pathname === `${base}/quote` && req.method === "POST") {
    return readBody((body) => {
      let total = 0;
      for (const line of body.cart || []) {
        const it = ITEMS.find((x) => x.id === line.id);
        if (!it) return err(res, 404, "not_found", "Item not found");
        total += it.unit_eur_cents * Math.max(1, line.qty || 1);
      }
      return send(res, 200, { total_eur_cents: total });
    });
  }

  if (u.pathname === `${base}/orders` && req.method === "POST") {
    return readBody((body) => {
      const rid = String(body.request_id || "");
      if (!rid) return err(res, 400, "bad_request", "request_id required");
      if (orders.has(rid)) return send(res, 200, orders.get(rid)); // replay: không tạo mới
      let total = 0;
      for (const line of body.cart || []) {
        const it = ITEMS.find((x) => x.id === line.id);
        if (!it) return err(res, 404, "not_found", "Item not found");
        total += it.unit_eur_cents * Math.max(1, line.qty || 1);
      }
      if (total > balance) return err(res, 402, "insufficient_balance", "Store balance does not cover the order");
      if (Number(body.expected_total_eur_cents) !== total) return err(res, 409, "total_mismatch", "Expected total mismatch");
      balance -= total;
      createCount += 1;
      const first = (body.cart || [])[0];
      const item = ITEMS.find((x) => x.id === first?.id);
      const qty = Math.max(1, first?.qty || 1);
      let order;
      if (item?.id === "ss-cancel") {
        order = { status: "cancelled", request_id: rid, gift_links: [] };
      } else if (item?.id === "ss-nolink") {
        order = { status: "completed", request_id: rid, gift_links: [] };
      } else {
        order = { status: "completed", request_id: rid, gift_links: Array.from({ length: qty }, (_, i) => `https://discord.gift/SSMOCK-${rid.slice(0, 8)}-${i + 1}`) };
      }
      orders.set(rid, order);
      return send(res, 200, order);
    });
  }

  const m = u.pathname.match(new RegExp(`^${base.replace(/\//g, "\\/")}/orders/(.+)$`));
  if (m && req.method === "GET") {
    const order = orders.get(decodeURIComponent(m[1]));
    if (!order) return err(res, 404, "not_found", "Order not found");
    return send(res, 200, order);
  }

  return err(res, 404, "not_found", "Not found");
});

server.listen(3997, "127.0.0.1", () => console.log("mock-subsavr on 3997"));
