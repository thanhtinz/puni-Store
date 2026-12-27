// Storefront prices, labels and artwork always come from Puni's curated catalog.
const { pickPool, draw } = require("./decor-pick.cjs");
const { types, catalog } = require("./media-source.cjs");
const { createDecorSource } = require("./decor-source.cjs");
const { publicProduct, read, cache } = require("./discord-feed.cjs");
const { decorWords, matchesDecor } = require("./decor-query.js");
const artwork = require("./store-art.cjs");
const rows = catalog(require("./decor-feed.json"), require("./catalog.json"));
const bySku = new Map(rows.map((x) => [x.decorSku, x]));
const typeName = new Map(
  Object.entries(types).map(([name, value]) => [value, name]),
);
const labels = new Map(
  rows.map((x) => [
    x.decorSku,
    decorWords(x.name + " " + x.collectionName).join(" "),
  ]),
);
const cents = (x) => x.variants[0].sellPriceUsdCents;
function display(x) {
  const image =
    x.decorSku === "custom:774cda96ef61ca8e" ? artwork.url : x.imageUrl;
  if (image !== artwork.url && !image.startsWith("https://cdn.discordapp.com/"))
    throw Error("Unsupported artwork");
  return {
    sku: x.decorSku,
    name: x.name,
    type: typeName.get(x.decorType),
    collection: { slug: x.collectionSlug, name: x.collectionName },
    image,
    priceUsdCents: cents(x),
    ...(x.upcoming ? { upcoming: true } : {}),
  };
}
function list(params) {
  const allowed = ["limit", "offset", "type", "q", "collection"];
  for (const key of params.keys())
    if (!allowed.includes(key) || params.getAll(key).length !== 1) return null;
  function number(key, otherwise) {
    const s = params.get(key);
    return s === null
      ? otherwise
      : /^(0|[1-9]\d{0,5})$/.test(s)
        ? Number(s)
        : -1;
  }
  const limit = number("limit", 24),
    offset = number("offset", 0),
    type = params.get("type"),
    collection = params.get("collection"),
    query = params.get("q") || "";
  if (
    limit < 1 ||
    limit > 100 ||
    offset < 0 ||
    query.length > 512 ||
    (type !== null && !Object.hasOwn(types, type)) ||
    (collection !== null && !/^[a-z0-9-]{1,120}$/.test(collection))
  )
    return null;
  const words = decorWords(query);
  const filtered = rows.filter(
    (x) =>
      (!type || types[type] === x.decorType) &&
      (!collection || x.collectionSlug === collection) &&
      matchesDecor(words, x, labels.get(x.decorSku)),
  );
  return {
    total: filtered.length,
    offset,
    limit,
    products: filtered.slice(offset, offset + limit).map(display),
  };
}
async function readRetail(item, request) {
  const res = await request("https://punistore.com/product/" + item.slug, {
    method: "GET",
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.timeout(8500),
  });
  const p = publicProduct(await read(res, 524288));
  const v = p.variants?.[0];
  if (
    p.family !== "DECOR" ||
    p.slug !== item.slug ||
    p.decorSku !== item.decorSku ||
    p.decorType !== item.decorType ||
    p.variants?.length !== 1 ||
    v?.id !== item.variants[0].id ||
    v.quantityUnit !== 1 ||
    v.minQuantity !== 1 ||
    !Number.isSafeInteger(v.sellPriceUsdCents) ||
    v.sellPriceUsdCents <= 0 ||
    v.sellPriceUsdCents > 100000000
  )
    throw Error("Unverified product");
  return {
    priceUsdCents: v.sellPriceUsdCents,
    open:
      p.decorAvailable === true &&
      v.enabled === true &&
      v.sellable === true &&
      v.manual === false &&
      (v.stock === null || (Number.isSafeInteger(v.stock) && v.stock > 0)),
  };
}
async function verifyOffer(item, source, retail) {
  if (!retail.open) return "paused";
  const offer = await source.verify(item);
  if (
    !offer ||
    offer.sku !== item.decorSku ||
    offer.type !== item.decorType ||
    !Number.isSafeInteger(offer.cents) ||
    offer.cents < 1
  )
    return null;
  return offer.cents <= retail.priceUsdCents ? "available" : "paused";
}
/** @param {{source?: {verify: (row: any)=>Promise<{sku:string,type:string,cents:number}|null>,sync:(rows:any[])=>Promise<{matched:number,total:number}|null>},request?:typeof fetch, now?:()=>number}} [options] */
function createDecorApi({
  source = createDecorSource(),
  request = fetch,
  now = Date.now,
} = {}) {
  const checks = new Map();
  let recent = [],
    active = 0;
  async function handle(raw, send) {
    if (raw.length > 2048 || raw.includes("#") || raw.includes("\\"))
      return send(400);
    const [pathname] = raw.split("?");
    if (pathname === "/api/decor/products") {
      const result = list(new URLSearchParams(raw.slice(pathname.length + 1)));
      return result ? send(200, result) : send(400);
    }
    const route =
      /^\/api\/decor\/products\/(\d{16,20}|custom:[a-f0-9]{16})(\/availability)?$/.exec(
        pathname,
      );
    const item = route && bySku.get(route[1]);
    if (!item) return send(404);
    if (!route[2])
      return raw === pathname ? send(200, display(item)) : send(400);
    if (item.upcoming) return send(409);
    // This is the price the customer saw. Never use it to authorize an offer.
    const query = raw.slice(pathname.length);
    if (query && !/^\?priceUsdCents=[1-9]\d{0,8}$/.test(query))
      return send(400);
    const displayed = query ? Number(query.split("=")[1]) : cents(item);
    if (displayed > 100000000) return send(400);
    if (!checks.has(item.decorSku)) {
      const load = cache(
        async () => {
          recent = recent.filter((ts) => now() - ts < 60000);
          if (active >= 3 || recent.length >= 24) return null;
          recent.push(now());
          active++;
          try {
            const retail = await readRetail(item, request);
            return {
              priceUsdCents: retail.priceUsdCents,
              until: now() + 30000,
              verify: cache(
                () => verifyOffer(item, source, retail),
                30000,
                now,
              ),
            };
          } finally {
            active--;
          }
        },
        30000,
        now,
      );
      checks.set(item.decorSku, load);
    }
    const result = await checks.get(item.decorSku)();
    if (!result || result.until <= now()) return send(503);
    const { until, priceUsdCents } = result,
      sku = item.decorSku;
    if (displayed !== priceUsdCents)
      return send(200, { sku, state: "changed", priceUsdCents, until });
    const state = await result.verify();
    return state && until > now()
      ? send(200, { sku, state, until })
      : send(503);
  }
  async function pick(data) {
    const pool = pickPool(rows, data, cents);
    if (pool.length < data.quantity) return null;
    // Bounded reads. Never use a stale listing, over-budget replacement or partial basket.
    const samples = draw(pool, Math.min(12, data.quantity + 2));
    const accepted = [];
    const deadline = now() + 22000;
    for (
      let i = 0;
      i < samples.length && accepted.length < data.quantity && now() < deadline;
      i += 3
    ) {
      const page = await Promise.all(
        samples.slice(i, i + 3).map(async (item) => {
          const url =
            "/api/decor/products/" +
            item.decorSku +
            "/availability?priceUsdCents=" +
            cents(item);
          return handle(url, (code, r) =>
            code === 200 && r?.state === "available" && r.sku === item.decorSku
              ? { sku: item.decorSku, cents: cents(item), until: r.until }
              : null,
          );
        }),
      );
      accepted.push(...page.filter(Boolean));
    }
    const items = accepted.slice(0, data.quantity);
    if (
      items.length !== data.quantity ||
      now() > deadline ||
      items.some((x) => x.until <= now())
    )
      return null;
    return {
      items: items.map(({ sku, cents }) => ({ sku, cents })),
      until: Math.min(...items.map((x) => x.until)),
    };
  }
  return { handle, pick, sync: () => source.sync(rows) };
}
module.exports = { createDecorApi };
