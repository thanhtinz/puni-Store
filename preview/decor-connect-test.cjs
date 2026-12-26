const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { connect, readOnlyRequest } = require("./decor-connect.cjs");
const { catalog, types } = require("./media-source.cjs");
const items = catalog(require("./decor-feed.json"), require("./catalog.json"));
const samples = Object.entries(types).map(([type, label], i) => {
  const row = items.find(
    (x) => x.decorType === label && /^\d+$/.test(x.decorSku),
  );
  assert(row);
  return {
    type,
    sku_id: row.decorSku,
    price_usd: "1.61",
    slug: "demo-variant-" + i,
    url: "private-value",
  };
});
const base = "https://api.cheapcord.com/v1/products";
const file = process.argv[2] || "Puni.html";
const privateFields =
  /cc_test_|cc_live_|private-value|price_usd|cheapcord|demo-variant|authorization|bearer/i;
async function test() {
  const credential = "cc_test_local_only_example";
  const fake = ({ code, detailFailure, products = samples } = {}) => {
    const calls = [];
    async function request(url, o) {
      assert.equal(o.headers.Authorization, "Bearer " + credential);
      assert.equal(o.method, "GET");
      assert.equal(o.redirect, "error");
      assert.equal(o.credentials, "omit");
      assert(!o.body);
      calls.push(url);
      if (code) return new Response("private-value", { status: code });
      if (url === base + "?limit=500&offset=0")
        return Response.json({
          total: products.length,
          offset: 0,
          limit: 500,
          products,
        });
      const row = products.find((x) => url === base + "/" + x.sku_id);
      assert(row);
      if (detailFailure && row === products[0])
        return new Response("private-value", { status: 502 });
      return Response.json(row);
    }
    return { request, calls };
  };
  for (const [url, method] of [
    [base, "POST"],
    [base + "/123?other=1", "GET"],
    ["https://api.cheapcord.com/v1/orders", "POST"],
    ["https://example.invalid/v1/products/1556807371660206281", "GET"],
    [base + "?limit=500&offset=0", "POST"],
  ]) {
    assert.throws(() => readOnlyRequest(url, { method, redirect: "error" }));
  }
  const invalid = fake();
  assert.equal(
    (await connect("not-a-key", file, invalid.request)).result.status,
    "format",
  );
  assert.equal(invalid.calls.length, 0);
  for (const [code, status] of [
    [401, "unauthorized"],
    [403, "denied"],
    [429, "limited"],
    [502, "http"],
  ]) {
    const f = fake({ code });
    const run = await connect(credential, file, f.request);
    assert.deepEqual(run.result, { status });
    assert.equal(f.calls.length, 1);
    assert(!run.server);
  }
  for (const [products, expected] of [
    [[], "unmatched"],
    [[samples[0], samples[0]], "schema"],
  ]) {
    const f = fake({ products });
    const run = await connect(credential, file, f.request);
    assert.equal(run.result.status, expected);
    assert(!run.server);
  }
  for (const detailFailure of [false, true]) {
    const f = fake({ detailFailure });
    const { result, server } = await connect(credential, file, f.request);
    try {
      assert.equal(result.status, detailFailure ? "partial" : "ready");
      assert.equal(result.matched, 5);
      assert.equal(result.verified, detailFailure ? 4 : 5);
      assert.equal(result.groups, 5);
      assert.equal(f.calls.length, 6);
      assert(!privateFields.test(JSON.stringify(result)));
      const res = await fetch(
        server.url + "/api/decor/products/" + samples[0].sku_id,
      );
      assert.equal(res.status, 200);
      assert(!privateFields.test(await res.text()));
      assert.equal(
        (await fetch(server.url + "/api/decor/orders", { method: "POST" }))
          .status,
        404,
      );
      assert.equal((await fetch(server.url + "/admin")).status, 404);
    } finally {
      server?.close();
    }
  }
  const run = spawnSync(process.execPath, ["decor-connect.cjs", file], {
    input: "invalid-private-value",
    encoding: "utf8",
  });
  assert.equal(run.status, 1);
  assert.equal(run.stderr, "");
  assert.deepEqual(JSON.parse(run.stdout), { status: "format" });
  console.log(
    "PASS private input, masked errors, catalog matching across 5 types, exact item reads, customer boundary, GET-only allowlist",
  );
}
test().catch(() => {
  console.error("Connection self-test failed");
  process.exitCode = 1;
});
