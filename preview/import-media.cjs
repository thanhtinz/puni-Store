// Import a public V2 catalog snapshot. No logins, order data or private API responses.
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const { catalog, sourceMedia, banner, types } = require("./media-source.cjs");
const avatars = require("./catalog.json");
const root = process.argv[2];
const files = fs
  .readdirSync(root)
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
const groups = new Map(),
  bySlug = new Map(avatars.map((x) => [x.slug, x])),
  extra = [];
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
for (const f of files.filter((f) => /^COLLECTION-\d+\.html$/.test(f))) {
  const html = read(f);
  for (const [, slug, art, count] of html.matchAll(
    /href="\/decor\/([^"?]+)"><div class="collection-banner">([\s\S]*?)<\/div><span class="coll-body"><span><b>[^<]+<\/b><small>(\d+)/g,
  )) {
    assert(!groups.has(slug));
    const bannerUrl = banner(art.match(/^<img src="([^"]+)"/)?.[1]);
    assert(bannerUrl || slug === "custom", slug);
    groups.set(slug, { slug, count: +count, bannerUrl, skus: [] });
  }
}
for (const type of Object.values(types)) {
  const pages = files.filter(
    (f) => f.startsWith(type + "-") && f.endsWith(".html"),
  );
  assert(pages.length);
  for (const f of pages) {
    const html = read(f);
    const s = Array.from(
      html.matchAll(/self.__next_f.push\((\[1,.*?\])\)<\/script>/gs),
      (m) => JSON.parse(m[1])[1],
    ).join("");
    let count = 0;
    for (const m of s.matchAll(
      /\{"id":\d+,"family":"DECOR".*?"variants":\[.*?\],"fromPriceUsdCents"/g,
    )) {
      const row = JSON.parse(m[0] + ":0}");
      const {
        slug,
        decorSku,
        decorType,
        collectionName,
        collectionSlug,
        name,
      } = row;
      assert.equal(decorType, type);
      const imageUrl = sourceMedia(row);
      assert(imageUrl, slug);
      const group = groups.get(collectionSlug);
      assert(group && (!group.name || group.name === collectionName));
      group.name = collectionName;
      group.skus.push(decorSku);
      const variants = row.variants.map(
        ({ id, name, sellPriceUsdCents, sellable, stock, enabled }) => ({
          id,
          name,
          sellPriceUsdCents,
          sellable,
          stock,
          enabled,
        }),
      );
      assert(
        variants.length === 1 &&
          variants[0].sellable === false &&
          variants[0].stock === null,
      );
      if (type === "AVATAR_DECORATION")
        assert.deepEqual(bySlug.get(slug), {
          slug,
          name,
          imageUrl,
          collectionName,
          variants,
        });
      else extra.push({ slug, name, decorType, imageUrl, variants });
      count++;
    }
    assert.equal(count, html.match(/class="card product-card/g)?.length, f);
  }
}
const collections = [...groups.values()].map(({ count, ...g }) => {
  assert.equal(g.skus.length, count, g.slug);
  return g;
});
const feed = { collections, extra };
const data = catalog(feed, avatars,false);
const dest = path.join(__dirname, "decor-feed.json");
if (process.argv[3] === "--write") {
  const lines = (rows) => rows.map((x) => "  " + JSON.stringify(x)).join(",\n");
  fs.writeFileSync(
    dest,
    '{\n "collections":[\n' +
      lines(collections) +
      '\n ],\n "extra":[\n' +
      lines(extra) +
      "\n ]\n}\n",
  );
} else assert.deepEqual(feed, require(dest));
console.log(
  "Verified",
  data.length,
  "SKUs,",
  collections.length,
  "collections,",
  collections.filter((x) => x.bannerUrl).length,
  "Discord banners",
);
