// Media only. Keep payment, stock and supplier credentials out of the browser.
const assert = require("node:assert/strict");
const types = Object.freeze({
  avatar_decoration: "AVATAR_DECORATION",
  nameplate: "NAMEPLATE",
  profile_effect: "PROFILE_EFFECT",
  profile_frame: "FRAME",
  bundle: "BUNDLE",
});
const staticAvatars = new Set(
  require("./decor-release.json").flatMap((group) =>
    group.items.filter((x) => x.type === "AVATAR_DECORATION").map((x) => x.sku),
  ),
);
const discord = "https://cdn.discordapp.com/";
const hash = /^(?:assets\/content|media\/v1\/collectibles-shop)\/[0-9a-f]{64}$/;
// Public Discord listing -> collectibles.item.assets.static_image_path.
// The listing SKU need not be the asset ID. Never guess the latter from a name.
const verifiedNameplates = new Map([
  ["1541529803809755246", "1541529803809755246"],
  ["1469126030559023146", "1469125811671142563"],
  ["1471911380490780703", "1471911222382428362"],
]);
function banner(url) {
  return typeof url === "string" &&
    url.startsWith(discord) &&
    hash.test(url.slice(discord.length))
    ? url
    : null;
}
function sourceMedia(row) {
  const sku = row.decorSku ?? row.id;
  const type = row.decorType ?? types[row.type];
  if (
    typeof sku !== "string" ||
    !/^(?:\d{16,20}|custom:[a-f0-9]{16})$/.test(sku) ||
    (row.slug && row.slug !== "decor-" + sku)
  )
    return null;
  const valid = (url) => {
    if (typeof url !== "string" || url.includes("\n") || url.includes("\r"))
      return false;
    if (sku.startsWith("custom:"))
      return (
        type === "BUNDLE" &&
        /^https:\/\/subsavr\.store\/static\/custom_images\/[a-f0-9]+\.png$/.test(
          url,
        )
      );
    if (!url.startsWith(discord))
      return (
        type === "BUNDLE" &&
        url.split("?")[0] ===
          "https://subsavr.store/static/previews/" + sku + ".webp" &&
        /\/\d+\.webp(?:\?v=\d+)?$/.test(url)
      );
    let p = url.slice(discord.length);
    if (/(?:^|\/)\.{1,2}(?:\/|$)/.test(p) || p.includes("//")) return false;
    const prefix = "media/v1/collectibles-shop/";
    switch (type) {
      case "AVATAR_DECORATION":
        if (staticAvatars.has(sku) && p === prefix + sku + "/static")
          return true;
        return /^avatar-decoration-presets\/[a-zA-Z0-9_]+\.png\?size=240$/.test(
          p,
        );
      case "PROFILE_EFFECT":
        return hash.test(p);
      case "BUNDLE":
        return p === prefix + "bundle-fg-static/" + sku;
      case "FRAME":
        return (
          p.startsWith(prefix + sku + "/") &&
          /\/\d{16,20}\/\d{16,20}\/static$/.test(p)
        );
      case "NAMEPLATE": {
        if (staticAvatars.has(sku)) return false;
        const asset = verifiedNameplates.get(sku) ?? sku;
        if (p === prefix + asset + "/static") return true;
        if (
          !/^assets\/collectibles\/nameplates\/(?:[a-zA-Z0-9._/-]|%(?:2C|27|26|21|E2|80|99))+\/static\.png$/.test(
            p,
          )
        )
          return false;
        const id = p.match(/\/(\d{16,20})\//);
        return !id || id[1] === asset;
      }
      default:
        return false;
    }
  };
  const alt =
    type === "NAMEPLATE" && verifiedNameplates.has(sku)
      ? discord +
        "media/v1/collectibles-shop/" +
        verifiedNameplates.get(sku) +
        "/static"
      : null;
  return [row.coverUrl, row.imageUrl, row.image_url, alt].find(valid) || null;
}
// Public additions stay separate from the V2 snapshot. A later Puni listing
// owns its SKU and price, including when its collection membership changes.
function mergeRelease(feed, release = require("./decor-release.json")) {
  const collections = feed.collections.map((c) => ({
    ...c,
    skus: [...c.skus],
  }));
  const extra = [...feed.extra];
  const published = new Map(
    feed.collections.flatMap((c) => c.skus.map((sku) => [sku, c.slug])),
  );
  const incoming = new Set();
  for (const batch of release) {
    let group = collections.find((x) => x.slug === batch.slug);
    if (!group) {
      assert(banner(batch.bannerUrl));
      group = {
        slug: batch.slug,
        name: batch.name,
        bannerUrl: batch.bannerUrl,
        skus: [],
      };
      collections.push(group);
    }
    assert.equal(group.name, batch.name);
    for (const item of batch.items) {
      const { sku, name, type, imageUrl } = item;
      const retail = "retail" in item ? item.retail : undefined;
      const style = "style" in item ? item.style : undefined;
      assert(
        typeof sku === "string" &&
          /^\d{16,20}$/.test(sku) &&
          !incoming.has(sku),
      );
      incoming.add(sku);
      if (published.has(sku)) continue;
      assert(
        typeof name === "string" &&
          name.trim() &&
          name.length <= 120 &&
          !/[\p{C}<>]/u.test(name),
      );
      assert(
        imageUrl.startsWith(discord) &&
          sourceMedia({ decorSku: sku, decorType: type, imageUrl }) ===
            imageUrl,
      );
      if (retail !== undefined)
        assert(
          Number.isSafeInteger(retail?.id) &&
            retail.id > 0 &&
            Number.isSafeInteger(retail.cents) &&
            retail.cents > 0 &&
            retail.cents <= 100000000,
        );
      if (style !== undefined)
        assert(
          typeof style === "string" &&
            style.trim() &&
            name.endsWith(" · " + style),
        );
      group.skus.push(sku);
      extra.push({
        slug: "decor-" + sku,
        name,
        decorType: type,
        imageUrl,
        latest: true,
        ...(style ? { style, series: name.slice(0, -style.length - 3) } : {}),
        upcoming: !retail,
        variants: [
          {
            id: retail?.id ?? null,
            name: "Gift",
            sellPriceUsdCents: retail?.cents ?? null,
            sellable: false,
            stock: null,
            enabled: !!retail,
          },
        ],
      });
    }
  }
  return { collections: collections.filter((x) => x.skus.length), extra };
}
function catalog(base, avatars, withRelease = true) {
  const feed = withRelease ? mergeRelease(base) : base;
  const bySku = new Map(),
    seen = new Set(),
    names = new Set();
  for (const { slug, name, bannerUrl, skus } of feed.collections) {
    assert(
      /^[a-z0-9-]+$/.test(slug) && typeof name === "string" && !names.has(name),
    );
    names.add(name);
    assert(slug === "custom" ? bannerUrl === null : banner(bannerUrl));
    for (const sku of skus) {
      assert(!bySku.has(sku));
      bySku.set(sku, { collectionName: name, collectionSlug: slug });
    }
  }
  const data = [...avatars, ...feed.extra].map((x) => {
    const decorSku = x.slug.slice(6),
      group = bySku.get(decorSku);
    const decorType = x.decorType ?? "AVATAR_DECORATION";
    assert(
      group &&
        !seen.has(decorSku) &&
        (!x.collectionName || x.collectionName === group.collectionName),
      x.slug,
    );
    seen.add(decorSku);
    const item = { ...x, ...group, decorSku, decorType };
    assert(
      sourceMedia(item) && sourceMedia(item) === item.imageUrl,
      "Invalid media: " + x.slug,
    );
    return item;
  });
  assert.equal(seen.size, bySku.size);
  return data;
}
module.exports = { catalog, sourceMedia, banner, types, mergeRelease };
