// Private reseller client. Only a Puni SKU may be used to look up one item.
const { read, cache } = require("./discord-feed.cjs");
const { types } = require("./media-source.cjs");
const origin = "https://api.cheapcord.com/v1";
const numeric = /^\d{16,20}$/;
function requireValid(value) {
  if (!value) throw Error("Unverified item");
}
function usd(value) {
  requireValid(
    typeof value === "string" && /^(0|[1-9]\d{0,5})\.\d{2}$/.test(value),
  );
  const n = Number(value.replace(".", ""));
  requireValid(n > 0);
  return n;
}
function parseItem(x) {
  requireValid(
    x &&
      typeof x.sku_id === "string" &&
      numeric.test(x.sku_id) &&
      typeof x.slug === "string" &&
      /^[a-z0-9][a-z0-9_-]{0,199}$/.test(x.slug) &&
      Object.hasOwn(types, x.type),
  );
  return {
    sku: x.sku_id,
    slug: x.slug,
    type: types[x.type],
    cents: usd(x.price_usd),
    ...((x.available != null && x.available !== true) ||
    (x.stock != null && (!Number.isSafeInteger(x.stock) || x.stock < 1))
      ? { unavailable: true }
      : {}),
  };
}

function createDecorSource({
  key = "",
  request = fetch,
  now = Date.now,
  reviewDetails = null,
} = {}) {
  const enabled =
    typeof key === "string" && /^cc_(?:live|test)_[A-Za-z0-9_-]+$/.test(key);
  let failure = enabled ? "pending" : "format";
  let blockedUntil = 0,
    reads = [];
  async function call(path, body) {
    requireValid(enabled && now() >= blockedUntil);
    reads = reads.filter((t) => now() - t < 60000);
    requireValid(reads.length < 90);
    reads.push(now());
    try {
      failure = "network";
      const r = await request(origin + path, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + key,
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      failure = r.ok
        ? "schema"
        : { 401: "unauthorized", 403: "denied", 429: "limited" }[r.status] ||
          "http";
      if ([401, 403, 429].includes(r.status)) {
        const delay = Number(r.headers.get("retry-after"));
        blockedUntil =
          now() +
          1000 *
            Math.max(60, Number.isFinite(delay) ? Math.min(delay, 3600) : 60);
      }
      const json = JSON.parse(await read(r, 2097152));
      requireValid(json && !json.error);
      return json;
    } catch {
      throw Error("Service unavailable");
    }
  }
  const catalog = cache(
    async () => {
      const rows = new Map(),
        slugs = new Set(),
        limit = 500,
        started = now();
      let total;
      do {
        requireValid(now() - started < 45000);
        const page = await call(`/products?limit=${limit}&offset=${rows.size}`);
        if (total === undefined) total = page.total;
        requireValid(
          Number.isSafeInteger(total) &&
            total >= 0 &&
            total <= 25000 &&
            page.total === total &&
            page.limit === limit &&
            page.offset === rows.size &&
            Array.isArray(page.products) &&
            page.products.length === Math.min(limit, total - rows.size),
        );
        for (const raw of page.products) {
          const p = parseItem(raw);
          requireValid(!rows.has(p.sku) && !slugs.has(p.slug));
          rows.set(
            p.sku,
            reviewDetails ? { ...p, detail: reviewDetails(raw) } : p,
          );
          slugs.add(p.slug);
        }
      } while (rows.size < total);
      return rows;
    },
    300000,
    now,
  );
  async function sync(items) {
    if (!enabled) return null;
    const rows = await catalog();
    if (!rows) return null;
    const matched = items.filter(
      (x) => rows.get(x.decorSku)?.type === x.decorType,
    ).length;
    return { matched, total: rows.size };
  }
  async function verify(item) {
    if (!enabled || !numeric.test(item.decorSku)) return null;
    const p = (await catalog())?.get(item.decorSku);
    if (!p || p.unavailable || p.type !== item.decorType) return null;
    const one = parseItem(await call("/products/" + item.decorSku));
    if (one.unavailable) return null;
    requireValid(
      one.sku === item.decorSku &&
        one.type === item.decorType &&
        one.slug === p.slug &&
        one.cents === p.cents,
    );
    return one;
  }
  // Return counts only. The optional operator callback runs after all sample checks pass.
  async function inspect(items, onReady) {
    const summary = await sync(items);
    if (!summary) return { status: failure };
    const entries = await catalog();
    if (!entries) return { status: failure };
    const matched = items.filter(
      (x) => entries.get(x.decorSku)?.type === x.decorType,
    );
    if (!matched.length) return { status: "unmatched", ...summary };
    const samples = new Map();
    for (const item of matched)
      if (!samples.has(item.decorType)) samples.set(item.decorType, item);
    let verified = 0;
    for (const sample of samples.values()) {
      try {
        if (await verify(sample)) verified++;
      } catch {
        if (blockedUntil > now()) break;
      }
    }
    if (verified === samples.size && onReady) onReady(entries.values());
    return {
      status:
        verified === samples.size ? "ready" : verified ? "partial" : failure,
      ...summary,
      verified,
      groups: samples.size,
    };
  }
  // Server-only integration test. It cannot run with live access and is never exposed to HTTP.
  async function testOrder(item, clientRef) {
    requireValid(
      enabled &&
        key.startsWith("cc_test_") &&
        typeof clientRef === "string" &&
        /^[a-zA-Z0-9_.:-]{1,64}$/.test(clientRef),
    );
    const product = await verify(item);
    requireValid(product);
    const cents = product.cents;
    const r = await call("/orders", {
      items: [{ slug: product.slug, quantity: 1 }],
      client_ref: clientRef,
      max_total_usd:
        Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0"),
    });
    requireValid(
      r.test === true &&
        typeof r.ref === "string" &&
        r.ref.startsWith("TEST-") &&
        r.client_ref === clientRef &&
        r.status === "delivered" &&
        r.items?.length === 1 &&
        r.items[0].quantity === 1 &&
        r.items[0].slug === product.slug &&
        usd(r.total_usd) === cents &&
        usd(r.items[0].unit_price_usd) === cents,
    );
    return { confirmed: true, duplicate: r.duplicate === true };
  }
  return { sync, verify, testOrder, inspect };
}
module.exports = { createDecorSource, usd };
