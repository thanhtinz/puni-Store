const assert = require("node:assert/strict");
const { createRouter } = require("./decor-routing.cjs");
const { createFeed } = require("./discord-feed.cjs");
const { createLab } = require("./lab-core.cjs");
const { createDecorApi } = require("./decor-api.cjs");
const { startDiscord } = require("./discord-server.cjs");
const { pickPool, draw } = require("./decor-pick.cjs");
const rows = require("./media-source.cjs").catalog(
  require("./decor-feed.json"),
  require("./catalog.json"),
);
const prices = (x) => x.variants[0].sellPriceUsdCents;
const options = {
  quantity: 2,
  bands: [3],
  groups: ["the-mandalorian-and-grogu"],
  kinds: ["BUNDLE"],
  skip: [],
};
const gifts = pickPool(rows, options, prices),
  item = gifts[0],
  sku = item.decorSku;
const safe = (x) =>
  assert.doesNotMatch(
    JSON.stringify(x),
    /private|primary|secondary|channel|cost|cheapcord|subsavr|fee_eur_cents|unit_eur_cents/i,
  );
async function routing() {
  assert.equal(gifts.length, 2);
  assert.equal(new Set(draw(gifts.slice(), 3)).size, 2);
  const all = pickPool(
    rows,
    { ...options, bands: [0, 1, 2, 3, 4], groups: [], kinds: [] },
    prices,
  );
  assert.equal(all.length, 1730);
  for (const bad of [
    { bands: [6] },
    { bands: [] },
    { bands: [1, 1] },
    { groups: ["<script>"] },
    { quantity: 0 },
    { quantity: 11 },
    { quantity: "1" },
    { channel: "a" },
    { skip: [sku, sku] },
    { skip: [false] },
  ])
    assert.throws(() => pickPool(rows, { ...options, ...bad }, prices));
  let stock = null,
    fee = 0,
    unit = 119,
    type = "Bundle",
    badQuote = false,
    api = "open",
    usd = 150,
    fxCalls = 0,
    now = Date.now(),
    reqs = 0;
  const time = () => now;
  const request = async (url, init) => {
    if (url === "https://open.er-api.com/v6/latest/USD") {
      assert.equal(init.headers, undefined);
      fxCalls++;
      return Response.json({
        result: "success",
        base_code: "USD",
        time_last_update_unix: Math.floor(now / 1000),
        rates: { EUR: 0.8 },
      });
    }
    reqs++;
    assert.equal(init.redirect, "error");
    if (url.endsWith("/status"))
      return Response.json({ status: api, api: "up" });
    assert.equal(init.headers.Authorization, "Bearer private");
    if (url.endsWith("/catalog/" + sku))
      return Response.json({
        currency: "EUR",
        item: { id: sku, stock, available: true, type, unit_eur_cents: unit },
      });
    assert(url.endsWith("/quote"));
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body), { cart: [{ id: sku, qty: 1 }] });
    return Response.json({
      currency: "EUR",
      items: [{ id: sku, qty: 1, unit_eur_cents: unit }],
      subtotal_eur_cents: unit,
      fee_eur_cents: fee,
      total_eur_cents: unit + fee + Number(badQuote),
    });
  };
  const secondary = createFeed({ request, apiKey: "private", now: time });
  const primary = {
    verify: async (x) =>
      usd ? { sku: x.decorSku, type: x.decorType, cents: usd } : null,
  };
  const router = createRouter({ primary, secondary, request, now: time });
  const choose = () => router.verify(item);
  assert.deepEqual(await choose(), {
    sku,
    type: "BUNDLE",
    channel: "secondary",
    cents: 149,
  });
  fee = 1;
  assert.equal((await choose()).channel, "primary");
  fee = 5;
  assert.equal((await choose()).channel, "primary");
  assert.equal(fxCalls, 1);
  stock = 0;
  unit = 10;
  assert.equal((await choose()).channel, "primary");
  stock = 1;
  type = "Frame";
  assert.equal((await choose()).channel, "primary");
  type = "Bundle";
  badQuote = true;
  assert.equal((await choose()).channel, "primary");
  usd = null;
  assert.equal(await choose(), null);
  badQuote = false;
  assert.equal((await choose()).channel, "secondary");
  const stale = createRouter({
    primary,
    secondary,
    now: time,
    request: async () =>
      Response.json({
        base_code: "USD",
        result: "success",
        time_last_update_unix: Math.floor(now / 1000) - 86401,
        rates: { EUR: 0.8 },
      }),
  });
  assert.equal(await stale.verify(item), null);
  usd = 100;
  assert.equal((await stale.verify(item)).channel, "primary");
  now += 31000;
  api = "closed";
  assert.equal((await choose()).channel, "primary");
  const before = reqs;
  assert.equal(await router.verify({ ...item, upcoming: true }), null);
  assert.equal(reqs, before);
  const retail = async (url) => {
    const row = gifts.find(
      (x) => url === "https://punistore.com/product/" + x.slug,
    );
    const product = {
      ...row,
      family: "DECOR",
      decorAvailable: true,
      variants: [
        {
          ...row.variants[0],
          enabled: true,
          sellable: true,
          manual: false,
          minQuantity: 1,
          quantityUnit: 1,
        },
      ],
    };
    return new Response(
      "<script>self.__next_f.push(" +
        JSON.stringify([1, JSON.stringify({ product })]) +
        ")</script>",
    );
  };
  const decor = createDecorApi({ request: retail, source: router });
  const web = await startDiscord(process.argv[2], {
    decor,
    feed: { snapshot: async () => ({}) },
  });
  try {
    const post = (data, origin = web.url) =>
      fetch(web.url + "/api/decor/pick", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "x-puni-review": "1",
        },
        body: JSON.stringify(data),
      });
    assert.equal((await post(options, "https://invalid.example")).status, 403);
    assert.equal((await post({ ...options, quantity: 0 })).status, 409);
    assert.equal((await post({ ...options, price: 1 })).status, 409);
    assert.equal((await post({ ...options, skip: [sku] })).status, 409);
    const res = await post(options);
    assert.equal(res.status, 200);
    const result = await res.json();
    safe(result);
    assert.equal(result.items.length, 2);
    assert(result.items.every((x) => x.cents === 527));
    assert.deepEqual(
      new Set(result.items.map((x) => x.sku)),
      new Set(gifts.map((x) => x.decorSku)),
    );
    assert(result.until > Date.now());
    usd = 600;
    assert.equal(
      await createDecorApi({ request: retail, source: router }).pick(options),
      null,
    );
  } finally {
    web.close();
  }
}
function sandbox() {
  const key = item.slug;
  let offers = [
    { channel: "slow", packages: 1, cost: 310 },
    { channel: "quick", packages: 1, cost: 100 },
    { channel: "empty", packages: 0, cost: 1 },
  ].map((x) => ({ ...x, sku: key, price: 527 }));
  const lab = createLab(Date.now, () => offers);
  const user = (id, action, data) =>
    lab.handle({ id, role: "customer" }, action, data);
  const stats = () => lab.handle({ id: "qa", role: "admin" }, "dashboard");
  const body = {
    request: "random-order-001",
    keys: [key],
    total: 527,
    surprises: [key],
  };
  const choose = (id) => user(id, "pickDecor", { ...options, quantity: 1 });
  try {
    safe(choose("a"));
    const order = user("a", "reserve", body);
    safe(order);
    assert.throws(() => choose("a"));
    assert.throws(() =>
      user("a", "reserve", { ...body, request: "random-order-002" }),
    );
    assert.deepEqual(user("a", "reserve", body), order);
    assert.throws(() => user("a", "reserve", { ...body, surprises: [] }));
    const fallback = user("b", "reserve", body);
    assert.throws(() => user("c", "reserve", body));
    user("b", "cancel", { id: fallback.id });
    safe(choose("b"));
    const last = user("c", "reserve", body);
    offers = offers.map((x) => ({ ...x, cost: 5 }));
    assert.throws(() => choose("d"));
    const payment = lab.fixtureEvent(order.id, 527);
    assert.equal(lab.accept(payment, true).status, "delivered");
    assert.equal(lab.accept(payment, true).status, "delivered");
    assert.equal(stats().stats.profit, 427);
    assert.throws(() => choose("a"));
    lab.accept(lab.fixtureEvent(last.id, 527), true);
    assert.equal(stats().stats.profit, 644);
    assert.equal(stats().anomalies, 0);
  } finally {
    lab.close();
  }
}
routing().then(() => {
  sandbox();
  console.log(
    "PASS multi-source costs, fees, FX expiry, inventory, private quotes, budget/CSRF, duplicate exclusion, reservation fallback, route pinning and delivery replay",
  );
});
