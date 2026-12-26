const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const items = new Map();
for (let i = 1; i <= 24; i++) {
  const html = fs.readFileSync(
    path.join(process.argv[2], "avatars" + (i === 1 ? "" : i) + ".html"),
    "utf8",
  );
  const before = items.size;
  const s = Array.from(
    html.matchAll(/self.__next_f.push\((\[1,.*?\])\)<\/script>/gs),
    (m) => JSON.parse(m[1])[1],
  ).join("");
  for (const m of s.matchAll(
    /\{"id":\d+,"family":"DECOR".*?"variants":\[.*?\],"fromPriceUsdCents"/g,
  )) {
    const { slug, name, imageUrl, collectionName, variants, decorType } =
      JSON.parse(m[0] + ":0}");
    assert.equal(decorType, "AVATAR_DECORATION");
    assert(!items.has(slug));
    items.set(slug, {
      slug,
      name,
      imageUrl,
      collectionName,
      variants: variants.map(
        ({ id, name, sellPriceUsdCents, sellable, stock, enabled }) => ({
          id,
          name,
          sellPriceUsdCents,
          sellable,
          stock,
          enabled,
        }),
      ),
    });
  }
  assert.equal(
    items.size - before,
    html.match(/class="card product-card/g).length,
  );
}
assert.equal(items.size, 694);
assert.equal(
  new Set([...items.values()].map((x) => x.collectionName)).size,
  93,
);
assert.deepStrictEqual(
  [...items.values()].sort((a, b) => a.slug.localeCompare(b.slug)),
  require("./catalog.json").sort((a, b) => a.slug.localeCompare(b.slug)),
);
console.log("PASS 694 / 93");
