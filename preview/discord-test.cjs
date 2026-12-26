const assert = require("node:assert/strict");
const { createFeed, publicVariants } = require("./discord-feed.cjs");
const { startDiscord } = require("./discord-server.cjs");
const service = require("./services.json")[0];
const sku = require("./catalog.json")[0].slug.slice(6);
const guild = { id: "100000000000000000", name: "Guild <script>" };
const command = {
  sku: "svc-1",
  quantity: 6,
  price: 65,
  link: "https://discord.gg/check-qa?event=1",
  quote: true,
};
function page(patch = {}) {
  const variants = service.variants.map((item, i) => ({
    id: item.id,
    name: item.name,
    durationMonths: i ? 3 : 1,
    quantityUnit: 2,
    minQuantity: 2,
    maxQuantity: 200,
    quantityStep: 2,
    stock: null,
    manual: false,
    enabled: true,
    sellable: true,
    sellPriceUsdCents: i ? 140 : 65,
    ...patch,
  }));
  const data = JSON.stringify({
    product: {
      slug: "server-boost",
      family: "BOOST",
      description: '}"',
      variants,
    },
    private: "should-not-appear",
  });
  return (
    "<script>self.__next_f.push(" + JSON.stringify([1, data]) + ")</script>"
  );
}
function mock(config = {}) {
  let now = Date.now(),
    posts = 0,
    reads = 0,
    auth = 0,
    bad = 0;
  const request = async (url, opts) => {
    reads++;
    const u = new URL(url);
    if (opts.redirect !== "error" || opts.credentials !== "omit") bad++;
    const isSupplier =
      u.origin === "https://subsavr.store" &&
      u.pathname.startsWith("/api/reseller/v1/");
    const needsKey = isSupplier && !u.pathname.endsWith("/status");
    if (needsKey) auth++;
    if (
      needsKey
        ? opts.headers?.Authorization !== "Bearer fake-private"
        : opts.headers?.Authorization !== undefined
    )
      bad++;
    if (
      opts.method !== "GET" &&
      !(
        isSupplier &&
        u.pathname.endsWith("/boosts/quote") &&
        opts.method === "POST"
      )
    )
      bad++;
    if (
      u.origin === "https://punistore.com" &&
      u.pathname.startsWith("/product/")
    )
      return new Response(
        u.pathname.endsWith("/server-boost") ? page(config.variants) : "",
      );
    if (
      u.origin === "https://discord.com" &&
      u.pathname === "/api/v10/invites/check-qa"
    )
      return Response.json({
        guild,
        expires_at: null,
        code: "check-qa",
        type: 0,
      });
    if (!isSupplier) {
      bad++;
      throw Error();
    }
    const route = u.pathname.slice("/api/reseller/v1".length);
    switch (route) {
      case "/status":
        return Response.json({
          status: config.paused ? "paused" : "open",
          api: "up",
        });
      case "/boosts/catalogue": {
        const p = {
          duration: "1m",
          available: true,
          unit_price_eur_cents: 20,
          unit_boosts: 2,
          status: "active",
          available_boosts: 8,
          ...config.product,
        };
        if (config.noauth) return new Response("fake-private", { status: 401 });
        return Response.json({
          currency: config.currency || "EUR",
          products: config.duplicate
            ? [p, p]
            : [
                p,
                {
                  ...p,
                  duration: "3m",
                  status: "paused",
                  available: false,
                  available_boosts: null,
                },
              ],
        });
      }
      case "/catalog": {
        const next = u.searchParams.has("cursor");
        if (next && u.searchParams.get("cursor") !== "next+?&/") bad++;
        return Response.json({
          items: next
            ? [
                {
                  id: sku,
                  available: true,
                  stock: config.unknown ? null : 8,
                  unit_eur_cents: 8,
                },
                { id: "junk", stock: 5 },
              ]
            : [],
          next_cursor: next && !config.loop ? null : "next+?&/",
        });
      }
      case "/boosts/quote": {
        posts++;
        const body = JSON.parse(opts.body);
        if (
          JSON.stringify(body) !==
          JSON.stringify({
            amount: 6,
            duration: "1m",
            invite: "https://discord.gg/check-qa",
          })
        )
          bad++;
        return Response.json({
          total_eur_cents: 60,
          server_preview: { guild },
          other: "fake-private",
          ...config.reply,
        });
      }
      default:
        bad++;
        throw Error();
    }
  };
  const feed = createFeed({
    request,
    apiKey: config.public ? "" : "fake-private",
    now: () => now,
  });
  return {
    feed,
    advance: (ms) => {
      now += ms;
    },
    stats: () => ({ posts, reads, auth, bad }),
  };
}
async function tests() {
  assert.equal(publicVariants(page(), service)[0][1].price, 65);
  for (const x of [
    { id: 3 },
    { durationMonths: 3 },
    { quantityStep: 1 },
    { quantityUnit: 1 },
    { sellPriceUsdCents: -1 },
    { stock: -2 },
  ])
    assert.throws(() => publicVariants(page(x), service));
  const m = mock(),
    f = m.feed;
  const [first, other] = await Promise.all([f.snapshot(), f.snapshot()]);
  assert.deepEqual(first, other);
  assert.equal(m.stats().reads, 16);
  assert.deepEqual(first.stock, {
    "svc-1": 8,
    "svc-2": 0,
    ["decor-" + sku]: true,
  });
  assert.equal(first.offers["svc-1"].price, 65);
  assert.equal(first.offers["svc-6"], undefined);
  const proof = await f.review(command);
  assert.equal(proof.quoted, true);
  assert.equal(proof.total, 195);
  assert.equal(proof.guildId, guild.id);
  for (const patch of [
    { price: 60 },
    { quantity: 3 },
    { quantity: 10 },
    { sku: "svc-6" },
    { sku: "svc-2", price: 140 },
    { link: "https://example.org" },
    { quote: "yes" },
  ])
    await assert.rejects(f.review({ ...command, ...patch }));
  assert.equal(m.stats().posts, 1);
  assert.equal(m.stats().bad, 0);
  assert.doesNotMatch(
    JSON.stringify([first, proof]),
    /cost|unit_eur|fake-private|should-not-appear|check-qa/,
  );
  const anon = mock({ public: true });
  const pub = await anon.feed.snapshot();
  assert.deepEqual(pub.stock, {});
  assert.equal(
    (await anon.feed.review({ ...command, quote: false })).quoted,
    false,
  );
  await assert.rejects(anon.feed.review(command));
  assert.equal(anon.stats().auth, 0);
  assert.equal(anon.stats().bad, 0);
  for (const data of [
    { reply: { total_eur_cents: 61 } },
    { reply: { test_mode: true } },
    { reply: { server_preview: { guild: { id: "9999" } } } },
    { reply: { error: "no_stock" } },
    { paused: true },
    { product: { available_boosts: null } },
    { product: { unit_boosts: 1 } },
    { variants: { sellable: false } },
    { variants: { manual: true } },
    { duplicate: true },
    { currency: "USD" },
    { noauth: true },
  ]) {
    const k = mock(data);
    await assert.rejects(k.feed.review(command));
    assert.equal(k.stats().bad, 0);
  }
  assert.equal(
    (await mock({ unknown: true }).feed.snapshot()).stock["decor-" + sku],
    null,
  );
  assert.equal((await mock({ loop: true }).feed.snapshot()).decorAt, null);
  const params = {},
    k = mock(params);
  await k.feed.snapshot();
  params.noauth = true;
  params.paused = true;
  k.advance(31000);
  const stale = await k.feed.snapshot();
  assert.deepEqual(stale.stock, {});
  assert.equal(stale.boostAt, null);
  await assert.rejects(k.feed.review(command));
  console.log(
    "PASS stock, prices, redaction, quote binding, consent, pagination, cache",
  );
  return f;
}
async function httpTests(feed) {
  const s = await startDiscord(process.argv[2] || "Puni.html", { feed });
  try {
    const url = s.url;
    const resp = await fetch(url);
    const html = await resp.text();
    const privateInfo =
      /fake-private|should-not-appear|unit_price_eur_cents|available_boosts|subsavr|veyraboosts|supplier|providerOpen|"boostAt"|"decorAt"|"statusAt"|"stock":/i;
    assert(!privateInfo.test(html));
    assert(!privateInfo.test(JSON.stringify([...resp.headers])));
    const offerResponse = await (await fetch(url + "/api/discord")).json();
    assert.deepEqual(Object.keys(offerResponse).sort(), ["offers", "retailAt"]);
    assert.deepEqual(offerResponse.offers["svc-1"], { price: 65, open: true });
    assert.deepEqual(offerResponse.offers["svc-2"], {
      price: 140,
      open: false,
    });
    assert(!privateInfo.test(JSON.stringify(offerResponse)));
    for (const path of ["/admin", "/lab", "/manage", "/api/discord/orders"])
      assert.equal((await fetch(url + path)).status, 404);
    const headers = {
      "Content-Type": "application/json",
      "X-Puni-Review": "1",
      Origin: url,
    };
    const post = (cmd, h = headers) =>
      fetch(url + "/api/discord/review", {
        method: "POST",
        headers: h,
        body: JSON.stringify(cmd),
      });
    assert.equal(
      (await post(command, { ...headers, Origin: "https://other.invalid" }))
        .status,
      403,
    );
    assert.equal(
      (await post(command, { ...headers, "X-Puni-Review": "0" })).status,
      403,
    );
    assert.equal((await post({ ...command, guildId: guild.id })).status, 400);
    assert.equal(
      (await post({ ...command, link: "z".repeat(2200) })).status,
      413,
    );
    const r = await post(command);
    assert.equal(r.status, 200);
    const proof = await r.json();
    assert.equal(proof.total, 195);
    assert(!privateInfo.test(JSON.stringify(proof)));
    assert.deepEqual(Object.keys(proof).sort(), [
      "guildId",
      "icon",
      "members",
      "name",
      "quoted",
      "total",
      "until",
    ]);
    const bad = await post({ ...command, price: 1 });
    assert.equal(bad.status, 409);
    assert.equal(await bad.text(), "null");
    for (let i = 0; i < 9; i++) await post({ price: 0 });
    assert.equal((await post(command)).status, 429);
    console.log(
      "PASS loopback, request limits, cross-origin rejection, no admin/checkout routes",
    );
  } finally {
    s.close();
  }
}
if (require.main === module)
  tests()
    .then(httpTests)
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
module.exports = { mock, command };
