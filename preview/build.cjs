const fs = require("node:fs"),
  path = require("node:path"),
  avatars = require("./catalog.json"),
  feed = require("./media-source.cjs").mergeRelease(
    require("./decor-feed.json"),
  ),
  data = require("./media-source.cjs").catalog(feed, avatars, false);
const services = require("./import-services.cjs").validateServices(
  require("./services.json"),
);
const banners = Object.fromEntries(
  feed.collections.map((x) => [x.slug, x.bannerUrl]),
);
const specs = require("./frame-spec.json");
const { validateFrame } = require("./frame-source.cjs");
const ids = new Set(),
  slugs = new Set();
for (const x of data) {
  const v = x.variants[0];
  if (x.decorType === "FRAME") {
    const spec = validateFrame(specs[x.decorSku]);
    if (!spec.layers.some((l) => x.imageUrl.endsWith("/" + l.id + "/static")))
      throw Error("frame asset mismatch: " + x.slug);
    x.frameSpec = spec;
  }
  if (
    slugs.has(x.slug) ||
    typeof x.name !== "string" ||
    typeof x.collectionName !== "string" ||
    x.variants.length !== 1 ||
    v.sellable !== false ||
    (x.upcoming
      ? v.id !== null || v.sellPriceUsdCents !== null || v.enabled !== false
      : !Number.isSafeInteger(v.id) ||
        ids.has(v.id) ||
        !Number.isSafeInteger(v.sellPriceUsdCents) ||
        v.sellPriceUsdCents <= 0)
  )
    throw Error("unexpected fixture: " + x.slug);
  slugs.add(x.slug);
  if (!x.upcoming) ids.add(v.id);
}
// The same product artwork is served by Puni, without third-party URLs in the customer document.
for (const x of data) {
  if (x.slug === "decor-custom:774cda96ef61ca8e") {
    if (
      x.imageUrl !==
      "https://subsavr.store/static/custom_images/3d2b97bc6108a15d5e7a.png"
    )
      throw Error("Check original product artwork");
    x.imageUrl = require("./store-art.cjs").inline;
  }
  if (
    !x.imageUrl.startsWith("https://cdn.discordapp.com/") &&
    !x.imageUrl.startsWith("data:image/png;base64,")
  )
    throw Error("Unreviewed asset host");
}
const mascot =
  "data:image/svg+xml;base64," +
  fs.readFileSync("puni-cat.svg").toString("base64");
const headphones = "data:image/svg+xml;base64," +
  fs.readFileSync("puni-headphones.svg").toString("base64");
const output = process.argv[2] || "Puni.html";
for (const [src, dest] of [
  ["index.html", output],
  ["pricing.html", path.join(path.dirname(output), "Puni-pricing.html")],
]) {
  const html = fs
    .readFileSync(src, "utf8")
    .replace("PUNI_MASCOT", mascot)
    .replace(
      "/*DECOR_QUERY*/",
      () => fs.readFileSync("decor-query.js", "utf8").split("/*NODE_ONLY*/")[0],
    )
    .replace("/*BROWSE_COMPONENT*/", () => fs.readFileSync("browse.js", "utf8"))
    .replace("/*BROWSE_STYLES*/", () => fs.readFileSync("browse.css", "utf8"))
    .replace("/*CART_COMPONENT*/", () => fs.readFileSync("cart.js", "utf8"))
    .replace("/*CART_STYLES*/", () => fs.readFileSync("cart.css", "utf8"))
    .replace("/*STORE_COMPONENT*/", () =>
      fs.readFileSync("storefront.js", "utf8"),
    )
    .replace("/*STORE_STYLES*/", () =>
      fs.readFileSync("storefront.css", "utf8"),
    )
    .replace("/*SHOP_FILTERS*/", () =>
      fs.readFileSync("store-filters.js", "utf8"),
    )
    .replace("/*SHOP_FILTER_STYLES*/", () =>
      fs.readFileSync("store-filters.css", "utf8"),
    )
    .replace(
      "/*SHOPPING*/",
      () =>
        fs.readFileSync("decor-pick.cjs", "utf8").split("/*NODE_ONLY*/")[0] +
        "\n" +
        fs.readFileSync("surprise.js", "utf8") +
        "\n" +
        fs.readFileSync("motion.js", "utf8") + "\n" +
        fs.readFileSync("discover.js", "utf8") + "\n" +
        fs.readFileSync("shopping.js", "utf8") +
        "\n" +
        fs.readFileSync("decor-check.js", "utf8") +
        "\n" +
        fs.readFileSync("gift.js", "utf8") +
        "\n" +
        fs.readFileSync("journey.js", "utf8") +
        "\n" +
        fs.readFileSync("boost-invite.cjs", "utf8").split("/*NODE_ONLY*/")[0] +
        "\n" +
        fs.readFileSync("boost.js", "utf8"),
    )
    .replace(
      "/*SHOPPING_CSS*/",
      () =>
        fs.readFileSync("shopping.css", "utf8") +
        "\n" +
        fs.readFileSync("boost.css", "utf8") +
        "\n" +
        fs.readFileSync("surprise.css", "utf8") +
        "\n" +
        fs.readFileSync("responsive.css", "utf8") +
        "\n" +
        fs.readFileSync("gift.css", "utf8") + "\n" +
        fs.readFileSync("studio.css", "utf8") + "\n" +
        fs.readFileSync("purchase.css", "utf8") + "\n" +
        fs.readFileSync("controls.css","utf8") + "\n" +
        fs.readFileSync("motion.css","utf8") + "\n" +
        fs.readFileSync("discover.css","utf8"),
    )
    .replace("/*THEME_ART*/",()=>fs.readFileSync("day-switch.html","utf8"))
    .replace("PUNI_HEADPHONES", headphones)
    .replace("SERVICE_DATA", () =>
      JSON.stringify(services).replaceAll("<", "\\u003c"),
    )
    .replace("COLLECTION_ART", () => JSON.stringify(banners))
    .replace("CATALOG_DATA", () =>
      JSON.stringify(src === "index.html" ? data : avatars, (key, value) =>
        ["stock", "enabled", "sellable"].includes(key) ? undefined : value,
      ).replaceAll("<", "\\u003c"),
    );
  if (
    /cheapcord|subsavr|veyraboosts|unit_eur_cents|providerOpen|supplier|available_boosts|"stock":/i.test(
      html,
    )
  )
    throw Error("Private fields in storefront");
  new Function(html.split("<script>")[1].split("</script>")[0]);
  fs.writeFileSync(dest, html);
  if (src === "index.html") {
    fs.writeFileSync(
      path.join(path.dirname(output), "Puni-compare.html"),
      html.replace(
        "/*DETAIL_ENTRY*/",
        'if(!location.hash)history.replaceState(null,"","#compare");',
      ),
    );
    fs.writeFileSync(
      path.join(path.dirname(output), "Puni-products.html"),
      html.replace(
        "/*DETAIL_ENTRY*/",
        'if(!location.hash)history.replaceState(null,"","#products");',
      ),
    );
    fs.writeFileSync(
      path.join(path.dirname(output), "Puni-catalog.html"),
      html.replace(
        "/*DETAIL_ENTRY*/",
        'if(!location.hash)history.replaceState(null,"","#catalog");',
      ),
    );
    fs.writeFileSync(
      path.join(path.dirname(output), "Puni-Boost.html"),
      html.replace(
        "/*DETAIL_ENTRY*/",
        'if(!location.hash)history.replaceState(null,"","#server-boost?variant=1");',
      ),
    );
    fs.writeFileSync(
      path.join(path.dirname(output), "Puni-Decor-Moi.html"),
      html.replace(
        "/*DETAIL_ENTRY*/",
        'if(!location.hash)history.replaceState(null,"","#new-decor");',
      ),
    );
    fs.writeFileSync(
      path.join(path.dirname(output), "Puni-Random.html"),
      html.replace(
        "/*DETAIL_ENTRY*/",
        'if(!location.hash)history.replaceState(null,"","#random");',
      ),
    );
    const sample = data.find((p) => p.name === "Frost Bloom") ?? data[0];
    fs.writeFileSync(
      path.join(path.dirname(output), "Puni-detail.html"),
      html.replace(
        "/*DETAIL_ENTRY*/",
        'if(!location.hash)history.replaceState(null,"","#' +
          sample.slug +
          '");',
      ),
    );
  }
}
