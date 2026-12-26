const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { catalog, types } = require("./media-source.cjs");
const { connect } = require("./decor-connect.cjs");
const { details, compare, renderReview } = require("./decor-review.cjs");
const local = catalog(require("./decor-feed.json"), require("./catalog.json"));
const file = process.argv[2] || "Puni.html";
const toType = new Map(Object.entries(types).map(([id, label]) => [label, id]));
const demo = (id, variant) => ({
  sku_id: id,
  name: "Two styles",
  type: "nameplate",
  variant,
  collection: { name: "Ocean", url: "private-value" },
  image:
    "https://cdn.discordapp.com/media/v1/collectibles-shop/" + id + "/static",
  slug: "private-variant-" + variant.toLowerCase(),
  price_usd: "1.41",
  url: "private-value",
});
const a = demo("9000000000000000011", "Blue"),
  b = demo("9000000000000000012", "Red");
function asRow(x) {
  return { sku: x.sku_id, type: types[x.type], detail: details(x) };
}
const bad = {
  ...a,
  sku_id: "9000000000000000023",
  name: "</script><script>private-value</script>",
  variant: "cc_live_private",
  collection: { name: "https://private-value.invalid" },
};
assert.deepEqual(details(bad), {
  name: "",
  variant: "",
  group: "",
  image: null,
});
for (const url of [
  "https://private-value.invalid",
  "https://cdn.discordapp.com.evil.invalid/",
  "javascript:alert(1)",
  a.image + "?token=private-value",
  b.image,
])
  assert.equal(details({ ...a, image: url }).image, null);
assert.throws(() => compare([], [asRow(a), asRow(a)]));
assert.throws(() => compare([], [asRow({ ...a, sku_id: Number(a.sku_id) })]));
assert.throws(() => compare([local[0], local[0]], []));
const marker = renderReview({
  total: 1,
  matched: 0,
  rows: [{ name: "</script>$&" }],
});
assert(marker.includes("\\u003c/script>$&"));
const samples = local
  .filter((x) => /^\d+$/.test(x.decorSku))
  .map((x, i) => ({
    type: toType.get(x.decorType),
    sku_id: x.decorSku,
    slug: "private-variant-" + i,
    name: x.name,
    price_usd: "1.41",
    image: x.imageUrl,
  }));
const conflict = samples.pop(),
  missing = samples.pop();
conflict.type = conflict.type === "bundle" ? "nameplate" : "bundle";
const page = [...samples, conflict, a, b];
const privateFields =
  /cc_test_|cc_live_|cheapcord|private-value|private-variant|price_usd|subsavr|authorization|bearer/i;
async function run() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "puni-review-"));
  const fixture = path.join(tmp, "Puni.html");
  fs.copyFileSync(file, fixture);
  try {
    for (const mode of ["disabled", "partial", "ready"]) {
      let calls = 0,
        reads = 0;
      const fake = async (url, o) => {
        assert.equal(o.method, "GET");
        assert.equal(o.redirect, "error");
        const u = new URL(url);
        assert.equal(u.origin, "https://api.cheapcord.com");
        calls++;
        if (u.pathname === "/v1/products") {
          const offset = Number(u.searchParams.get("offset")),
            limit = 500;
          assert.equal(offset, reads++ * limit);
          return Response.json({
            total: page.length,
            limit,
            offset,
            products: page.slice(offset, offset + limit),
          });
        }
        const one = page.find((x) => u.pathname === "/v1/products/" + x.sku_id);
        assert(one);
        if (mode === "partial" && one === samples[0])
          return new Response("private-value", { status: 502 });
        return Response.json(one);
      };
      const { result, server } = await connect(
        "cc_test_local_only_example",
        fixture,
        fake,
        mode !== "disabled",
      );
      try {
        assert.equal(result.status, mode === "partial" ? "partial" : "ready");
        assert.equal(result.matched, samples.length);
        assert.equal(reads, Math.ceil(page.length / 500));
        assert.equal(calls, reads + 5);
        assert(!privateFields.test(JSON.stringify(result)));
        if (mode !== "ready") {
          assert(!Object.hasOwn(result, "report"));
          assert.deepEqual(fs.readdirSync(tmp), ["Puni.html"]);
          continue;
        }
        assert.match(result.report, /^Puni-Decor-Review-[a-f0-9]{8}\.html$/);
        const report = fs.readFileSync(path.join(tmp, result.report), "utf8");
        assert(!privateFields.test(report));
        assert(!report.includes("__REPORT__"));
        const data = JSON.parse(
          report.match(
            /<script id="payload" type="application\/json">([\s\S]*?)<\/script>/,
          )[1],
        );
        assert.equal(data.publicList, false);
        assert.equal(data.total, page.length);
        assert.equal(data.matched, samples.length);
        assert.equal(data.rows.length, 5);
        assert.deepEqual(
          data.rows
            .filter((x) => x.state === "new")
            .map((x) => [x.sku, x.variant, x.image]),
          [a, b].map((x) => [x.sku_id, x.variant, x.image]),
        );
        assert.equal(
          data.rows.find((x) => x.state === "conflict").sku,
          conflict.sku_id,
        );
        assert.equal(
          data.rows.find((x) => x.state === "missing").sku,
          missing.sku_id,
        );
        assert(
          data.rows.find((x) => x.state === "custom").sku.startsWith("custom:"),
        );
        assert.equal(
          data.rows.find((x) => x.state === "custom").image,
          require("./store-art.cjs").inline,
        );
        for (const route of [
          "/" + result.report,
          "/decor-review.html",
          "/api/decor/review",
          "/api/decor/products/" + a.sku_id,
        ]) {
          const res = await fetch(server.url + route);
          assert.equal(res.status, 404);
          assert(!privateFields.test(await res.text()));
        }
        const out = await fetch(
          server.url + "/api/decor/products?q=" + a.sku_id,
        );
        assert.equal((await out.json()).total, 0);
      } finally {
        server?.close();
      }
    }
  } finally {
    for (const item of fs.readdirSync(tmp)) {
      if (
        item === "Puni.html" ||
        /^Puni-Decor-Review-[a-f0-9]{8}\.html$/.test(item)
      )
        fs.unlinkSync(path.join(tmp, item));
    }
    fs.rmdirSync(tmp);
  }
  console.log(
    "PASS opt-in comparison, 4 pages, no extra requests, partial failure, mismatched types, missing and custom products, distinct variants, privacy and HTTP isolation",
  );
}
run().catch((e) => {
  console.error(
    e.name,
    e.stack
      ?.split("\n")
      .filter((x) => x.includes("decor-review-test.cjs"))
      .slice(-1),
  );
  process.exitCode = 1;
});
