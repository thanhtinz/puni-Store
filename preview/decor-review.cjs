// Operator file only. The customer server has no route for reports or selections.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { types, sourceMedia } = require("./media-source.cjs");
const numeric = /^\d{16,20}$/;
const validTypes = new Set(Object.values(types));
function text(value) {
  if (
    typeof value !== "string" ||
    value.length > 120 ||
    /[\p{C}<>]|https?:|www\.|cc_(?:test|live)_|cheapcord|subsavr|authorization|bearer\s/iu.test(
      value,
    )
  )
    return "";
  return value.trim();
}
function media(sku, type, url) {
  if (
    typeof url !== "string" ||
    url.length > 360 ||
    !url.startsWith("https://cdn.discordapp.com/") ||
    /cc_(?:live|test)_/i.test(url)
  )
    return null;
  if (type === "AVATAR_DECORATION") {
    if (
      url ===
      `https://cdn.discordapp.com/media/v1/collectibles-shop/${sku}/static`
    )
      return url;
    url = url.replace(
      /^(https:\/\/cdn\.discordapp\.com\/avatar-decoration-presets\/\w+\.png)(?:\?size=\d+)?$/,
      "$1?size=240",
    );
  }
  return sourceMedia({ decorSku: sku, decorType: type, imageUrl: url });
}
// Project just the display fields. Exclude provider URLs, slugs and monetary values.
function details(x) {
  return {
    name: text(x.name),
    variant: text(x.variant),
    group: text(x.collection?.name),
    image: media(x.sku_id, types[x.type], x.image),
  };
}
function compare(local, entries) {
  const rows = [],
    byId = new Map(),
    seen = new Set();
  let matched = 0;
  for (const item of local) {
    if (byId.has(item.decorSku)) throw Error("Duplicate local item");
    byId.set(item.decorSku, item);
  }
  for (const { sku, type, detail } of entries) {
    if (
      typeof sku !== "string" ||
      !numeric.test(sku) ||
      !validTypes.has(type) ||
      seen.has(sku)
    )
      throw Error("Invalid catalog item");
    seen.add(sku);
    const here = byId.get(sku);
    if (here?.decorType === type) {
      matched++;
      continue;
    }
    rows.push({
      sku,
      type,
      name: detail.name,
      variant: detail.variant,
      group: detail.group,
      image: detail.image,
      state: here ? "conflict" : "new",
      localType: here?.decorType,
    });
  }
  for (const [sku, x] of byId) {
    if (seen.has(sku)) continue;
    const custom = /^custom:[a-f0-9]{16}$/.test(sku);
    if (!custom && !numeric.test(sku)) throw Error("Invalid local item");
    rows.push({
      sku,
      type: x.decorType,
      name: text(x.name),
      variant: "",
      group: custom ? "Puni Store" : text(x.collectionName),
      image:
        sku === "custom:774cda96ef61ca8e"
          ? require("./store-art.cjs").inline
          : custom
            ? null
            : media(sku, x.decorType, x.imageUrl),
      state: custom ? "custom" : "missing",
    });
  }
  return { matched, total: seen.size, rows };
}
function renderReview({ matched, total, rows }, basis = "api") {
  const data = JSON.stringify({
    matched,
    total,
    rows,
    publicList: basis === "public",
    created: new Date().toISOString(),
  }).replaceAll("<", "\\u003c");
  const template = fs
    .readFileSync(path.join(__dirname, "decor-review.html"), "utf8")
    .replaceAll("\r\n", "\n");
  const code = template.match(/<script>([\s\S]*?)<\/script>/)[1];
  const digest = createHash("sha256").update(code).digest("base64");
  const logo = fs.readFileSync(path.join(__dirname, "puni-cat.svg"), "base64");
  return template
    .replace("__CAT__", logo)
    .replace("__HASH__", digest)
    .replace("__REPORT__", () => data);
}
function writeReview(file, review) {
  const name = "Puni-Decor-Review-" + randomUUID().slice(0, 8) + ".html";
  fs.writeFileSync(path.join(path.dirname(file), name), renderReview(review), {
    flag: "wx",
    mode: 0o600,
  });
  return name;
}
module.exports = { details, compare, renderReview, writeReview };
