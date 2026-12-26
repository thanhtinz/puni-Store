const fs = require("node:fs"),
  path = require("node:path"),
  data = require("./catalog.json");
const ids = new Set(),
  slugs = new Set();
for (const x of data) {
  const v = x.variants[0];
  if (
    !/^decor-\d+$/.test(x.slug) ||
    slugs.has(x.slug) ||
    !/^https:\/\/cdn\.discordapp\.com\/avatar-decoration-presets\/[a-zA-Z0-9_]+\.png\?size=240$/.test(
      x.imageUrl,
    ) ||
    typeof x.name !== "string" ||
    typeof x.collectionName !== "string" ||
    x.variants.length !== 1 ||
    v.sellable !== false ||
    !Number.isSafeInteger(v.id) ||
    ids.has(v.id) ||
    !Number.isSafeInteger(v.sellPriceUsdCents) ||
    v.sellPriceUsdCents <= 0
  )
    throw Error("unexpected fixture: " + x.slug);
  slugs.add(x.slug);
  ids.add(v.id);
}
const output = process.argv[2] || "Puni.html";
for (const [src, dest] of [
  ["index.html", output],
  ["pricing.html", path.join(path.dirname(output), "Puni-pricing.html")],
]) {
  const html = fs
    .readFileSync(src, "utf8")
    .replace("CATALOG_DATA", () =>
      JSON.stringify(data).replaceAll("<", "\\u003c"),
    );
  new Function(html.split("<script>")[1].split("</script>")[0]);
  fs.writeFileSync(dest, html);
}
