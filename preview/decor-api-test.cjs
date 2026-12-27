const assert = require("node:assert/strict");
const { createDecorSource, usd } = require("./decor-source.cjs");
const { createDecorApi } = require("./decor-api.cjs");
const { discordSku } = require("./decor-query.js");
const { startDiscord } = require("./discord-server.cjs");
const sku = "1556807371660206281";
const gift = require("./catalog.json").find((x) => x.slug === "decor-" + sku);
const item = { ...gift, decorSku: sku, decorType: "AVATAR_DECORATION" };
const path = "/api/decor/products";
const listing = {
  sku_id: sku,
  type: "avatar_decoration",
  slug: "verified-item",
  price_usd: "1.41",
  image: "https://invalid.example/replacement",
  url: "private-value",
  name: "not the storefront name",
};
const link = "https://discord.com/shop#itemSkuId=" + sku;
const noPrivate =
  /private-value|cc_test_|cc_live_|cheapcord|subsavr|verified-item|price_usd|list_price|replacement|supplier|providerOpen|1\.41/;
function setup(opt = {}) {
  let time = Date.now(),
    count = 0,
    detail = 0,
    catalog = 0,
    orders = 0;
  const now = () => time;
  const key = opt.key ?? "cc_test_fixture";
  const pages = Array.from({ length: 501 }, (_, i) =>
    i
      ? {
          ...listing,
          slug: "row-" + i,
          sku_id: String(2000000000000000000n + BigInt(i)),
        }
      : listing,
  );
  const calls = [];
  async function request(url, init) {
    calls.push({
      url,
      method: init.method,
      redirect: init.redirect,
      auth: init.headers?.Authorization === "Bearer " + key,
    });
    if (url === "https://punistore.com/product/" + gift.slug) {
      count++;
      const product = {
        slug: gift.slug,
        decorSku: sku,
        decorType: item.decorType,
        family: "DECOR",
        decorAvailable: true,
        variants: [
          {
            ...gift.variants[0],
            sellable: true,
            manual: false,
            minQuantity: 1,
            quantityUnit: 1,
            ...opt.variant,
          },
        ],
        ...opt.product,
      };
      const payload = JSON.stringify([1, JSON.stringify({ product })]);
      return new Response(
        "<script>self.__next_f.push(" + payload + ")</script>",
      );
    }
    if (opt.status)
      return new Response("private-value", {
        status: opt.status,
        headers: { "retry-after": "60" },
      });
    const u = new URL(url);
    assert.equal(u.origin, "https://api.cheapcord.com");
    if (u.pathname === "/v1/products") {
      catalog++;
      const offset = Number(u.searchParams.get("offset")),
        limit = Number(u.searchParams.get("limit"));
      const products = pages.slice(offset, offset + limit);
      if (opt.repeat && offset) products[0] = listing;
      return Response.json({
        total: opt.total ?? pages.length,
        offset,
        limit,
        products,
      });
    }
    if (u.pathname === "/v1/products/" + sku) {
      detail++;
      return Response.json({ ...listing, ...opt.single });
    }
    if (u.pathname === "/v1/orders") {
      orders++;
      const body = JSON.parse(init.body);
      assert.deepEqual(body, {
        client_ref: "QA-1",
        max_total_usd: "1.41",
        items: [{ slug: listing.slug, quantity: 1 }],
      });
      return Response.json({
        test: true,
        status: "delivered",
        client_ref: body.client_ref,
        ref: "TEST-123",
        duplicate: orders > 1,
        items: [{ ...body.items[0], unit_price_usd: "1.41" }],
        total_usd: "1.41",
        gifts: [{ gift_url: "private-value" }],
        ...opt.reply,
      });
    }
    throw Error("unexpected request");
  }
  const source = createDecorSource({ key, now, request });
  const api = createDecorApi({ request, source, now });
  const get = (url) => api.handle(url, (code, data) => ({ code, data }));
  const check = () => get(path + "/" + sku + "/availability");
  return {
    api,
    source,
    check,
    get,
    advance: (ms) => (time += ms),
    stats: () => ({ count, detail, catalog, orders }),
    calls,
  };
}
async function run() {
  for (const val of [
    0.1,
    null,
    "0.00",
    "-1.02",
    "2.2",
    "12.001",
    "1e2",
    "1.00 USD",
  ])
    assert.throws(() => usd(val));
  assert.equal(usd("4.06"), 406);
  assert.equal(discordSku(link), sku);
  for (const url of [
    "https://notdiscord.com/shop#itemSkuId=" + sku,
    link + "&x=y",
    "https://discord.com@evil.invalid/shop#itemSkuId=" + sku,
  ])
    assert.equal(discordSku(url), null);
  const test = setup();
  const result = await test.get(path + "?q=" + encodeURIComponent(link));
  assert.equal(result.data.total, 1);
  const row = result.data.products[0];
  assert.equal(row.image, gift.imageUrl);
  assert.equal(row.priceUsdCents, 185);
  assert.equal(row.name, "Bloodweb");
  assert.equal(
    (
      await test.get(
        path + "?q=Bloodweb&type=avatar_decoration&collection=dead-by-daylight",
      )
    ).data.total,
    1,
  );
  assert.equal(
    (await test.get(path + "?q=" + sku + "&type=bundle")).data.total,
    0,
  );
  const all = new Set();
  for (let i = 0; i < 1747; i += 100) {
    const data = (await test.get(path + "?limit=100&offset=" + i)).data;
    assert.equal(data.total, 1747);
    for (const x of data.products) {
      assert(!noPrivate.test(JSON.stringify(x)));
      assert(
        x.image.startsWith("https://cdn.discordapp.com/") ||
          x.image.startsWith("/art/"),
      );
      all.add(x.sku);
    }
  }
  assert.equal(all.size, 1747);
  const release = require("./decor-release.json").flatMap(
    (group) => group.items,
  );
  assert.equal(release.length, 18);
  for (const item of release) {
    const row = (await test.get(path + "/" + item.sku)).data;
    assert.equal(row.sku, item.sku);
    assert.equal(row.name, item.name);
    assert.equal(row.image, item.imageUrl);
    assert(!noPrivate.test(JSON.stringify(row)));
    if (item.retail) {
      assert.equal(row.priceUsdCents, 527);
      continue;
    }
    assert.equal(row.upcoming, true);
    assert.equal(row.priceUsdCents, null);
    assert.equal(
      (await test.get(path + "/" + item.sku + "/availability?priceUsdCents=1"))
        .code,
      409,
    );
  }
  for (const bad of [
    "?limit=-1",
    "?offset=2.5",
    "?type=toString",
    "?limit=101",
    "?type=unknown",
    "?url=anything",
    "?q=a&q=b",
  ])
    assert.equal((await test.get(path + bad)).code, 400);
  assert.equal((await test.get(path + "/123/availability")).code, 404);
  assert.equal(test.calls.length, 0);
  const updated = setup({ variant: { sellPriceUsdCents: 220 } });
  const checkUrl = path + "/" + sku + "/availability?priceUsdCents=";
  for (const input of [
    "",
    "1.85",
    "-1",
    "0001",
    "0",
    "100000001",
    "185&priceUsdCents=220",
    "185&key=value",
  ]) {
    assert.equal((await updated.get(checkUrl + input)).code, 400);
  }
  assert.equal(updated.calls.length, 0);
  const changed = (await updated.get(checkUrl + "185")).data;
  assert.deepEqual(changed, {
    sku,
    state: "changed",
    priceUsdCents: 220,
    until: changed.until,
  });
  assert.equal(updated.stats().detail, 0);
  assert.equal((await updated.get(checkUrl + "1")).data.priceUsdCents, 220);
  const accepted = await Promise.all([
    updated.get(checkUrl + "220"),
    updated.get(checkUrl + "220"),
  ]);
  assert(
    accepted.every(
      (x) =>
        x.data.state === "available" && !noPrivate.test(JSON.stringify(x.data)),
    ),
  );
  assert.equal(updated.stats().count, 1);
  assert.equal(updated.stats().detail, 1);
  assert.equal((await updated.get(checkUrl + "185")).data.state, "changed");
  assert.equal(
    (await setup({ variant: { sellPriceUsdCents: 110 } }).get(checkUrl + "110"))
      .data.state,
    "paused",
  );
  console.log(
    "PASS customer price confirmation, rejecting fake prices and cache isolation",
  );
  const pair = await Promise.all([test.api.sync(), test.api.sync()]);
  assert.deepEqual(pair, [
    { matched: 1, total: 501 },
    { matched: 1, total: 501 },
  ]);
  const replies = await Promise.all(
    Array.from({ length: 10 }, () => test.check()),
  );
  for (const r of replies)
    assert.deepEqual(r, {
      code: 200,
      data: { sku, state: "available", until: replies[0].data.until },
    });
  assert.deepEqual(test.stats(), {
    count: 1,
    detail: 1,
    catalog: 2,
    orders: 0,
  });
  for (const c of test.calls) {
    assert.equal(c.redirect, "error");
    assert.equal(c.method, "GET");
    assert.equal(c.auth, c.url.startsWith("https://api.cheapcord.com/v1/"));
  }
  test.advance(31000);
  await test.check();
  assert.equal(test.stats().detail, 2);
  assert.equal(test.stats().catalog, 2);
  test.advance(300000);
  await test.check();
  assert.equal(test.stats().catalog, 4);
  for (const [patch, state] of [
    [{ variant: { sellable: false } }, "paused"],
    [{ variant: { stock: 0 } }, "paused"],
    [{ variant: { sellPriceUsdCents: 999 } }, "changed"],
  ]) {
    const closed = setup(patch);
    assert.equal((await closed.check()).data.state, state);
    assert.equal(closed.stats().detail, 0);
  }
  for (const patch of [
    { status: 403 },
    { status: 429 },
    { key: "" },
    { single: { sku_id: "1556807371660206282" } },
    { single: { type: "profile_frame" } },
    { single: { price_usd: "1.99" } },
    { single: { available: false } },
    { single: { stock: 0 } },
    { repeat: true },
    { product: { decorType: "FRAME" } },
    { variant: { id: 777 } },
    { total: 52000 },
  ]) {
    const t = setup(patch);
    assert.equal((await t.check()).code, 503);
    if (patch.key === "") assert.equal(t.stats().catalog, 0);
    if (patch.status) {
      t.advance(20000);
      await t.check();
      assert.equal(t.calls.filter((x) => x.auth).length, 1);
    }
  }
  const live = setup({ key: "cc_live_fixture" });
  await assert.rejects(live.source.testOrder(item, "QA-1"));
  assert.equal(live.calls.length, 0);
  assert.deepEqual(await test.source.testOrder(item, "QA-1"), {
    confirmed: true,
    duplicate: false,
  });
  assert.deepEqual(await test.source.testOrder(item, "QA-1"), {
    confirmed: true,
    duplicate: true,
  });
  for (const reply of [
    { test: false },
    { client_ref: "other" },
    { total_usd: "1.42" },
    { status: "failed" },
  ])
    await assert.rejects(setup({ reply }).source.testOrder(item, "QA-1"));
  const server = await startDiscord(process.argv[2] || "Puni.html", {
    decor: test.api,
  });
  try {
    const r = await fetch(server.url + path + "/" + sku);
    assert.deepEqual(await r.json(), row);
    const resp = await fetch(server.url + path + "/" + sku + "/availability");
    const status = await resp.json();
    assert(Number.isSafeInteger(status.until));
    assert.deepEqual(status, { sku, state: "available", until: status.until });
    assert.equal(
      (await fetch(server.url + path, { method: "POST" })).status,
      404,
    );
    assert.equal(
      (await fetch(server.url + "/api/decor/orders", { method: "POST" }))
        .status,
      404,
    );
  } finally {
    server.close();
  }
  console.log(
    "PASS Decor: 1747 SKUs, 5 types, exact ID and collection, 501-item pagination, cache, refresh, blocked/changed stock, USD cents, test-only orders, privacy",
  );
}
if (require.main === module)
  run().catch((e) => {
    console.error(e.stack.slice(0, 430));
    process.exitCode = 1;
  });
module.exports = { setup, sku, link };
