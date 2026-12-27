// Never trust the client's price, destination or provider mapping. No order API.
const {
  readInvite,
  parseInvite,
  validBoostQuantity,
} = require("./boost-invite.cjs");
const services = require("./services.json");
const decor = new Set(
  require("./media-source.cjs")
    .catalog(require("./decor-feed.json"), require("./catalog.json"))
    .map((x) => x.decorSku),
);
const base = "https://subsavr.store/api/reseller/v1";
const terms = new Map([
  ["svc-1", "1m"],
  ["svc-2", "3m"],
]);
const money = (n) => Number.isSafeInteger(n) && n > 0 && n <= 100000000;
const count = (n) => Number.isSafeInteger(n) && n >= 0;

function check(ok) {
  if (!ok) throw Error("unverified");
}
async function read(response, max) {
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > max
  ) {
    await response.body?.cancel();
    throw Error("unavailable");
  }
  const buffers = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    check(size <= max);
    buffers.push(part);
  }
  return Buffer.concat(buffers).toString("utf8");
}

// Puni V2 exposes its public product as Next.js data. Parse JSON only and discard the rest.
function publicProduct(html) {
  const text = Array.from(
    html.matchAll(/self\.__next_f\.push\((\[1,.*?\])\)<\/script>/gs),
    (m) => JSON.parse(m[1])[1],
  ).join("");
  const marker = '"product":';
  const start = text.indexOf(marker) + marker.length;
  check(
    start >= marker.length &&
      text[start] === "{" &&
      text.indexOf(marker, start) === -1,
  );
  let quoted = false,
    level = 0,
    end = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === "\\") {
      i++;
      continue;
    }
    if (c === '"') quoted = !quoted;
    if (!quoted && c === "{") level++;
    if (!quoted && c === "}" && --level === 0) {
      end = i + 1;
      break;
    }
  }
  check(end > start);
  return JSON.parse(text.slice(start, end));
}
function publicVariants(html, s) {
  const row = publicProduct(html);
  const families = {
    boost: "BOOST",
    nitro: "NITRO",
    members: "MEMBER",
    engagement: "ENGAGEMENT",
  };
  check(
    row.slug === s.slug &&
      row.family === families[s.section] &&
      Array.isArray(row.variants) &&
      row.variants.length === s.variants.length,
  );
  return s.variants.map((v) => {
    const raw = row.variants.find((t) => t.id === v.id);
    const q = s.quantity || { min: 1, max: 1, step: 1 };
    const key = "svc-" + v.id,
      unit = s.section === "boost" ? 2 : 1;
    const months = Number(/(\d+) months?/.exec(v.name)?.[1]) || null;
    check(
      raw &&
        raw.name === v.name &&
        raw.durationMonths === months &&
        raw.quantityUnit === unit &&
        raw.minQuantity === q.min &&
        raw.maxQuantity === q.max &&
        raw.quantityStep === q.step,
    );
    check(
      typeof raw.enabled === "boolean" &&
        typeof raw.sellable === "boolean" &&
        typeof raw.manual === "boolean" &&
        (raw.stock === null || count(raw.stock)),
    );
    const cents = raw.sellPriceUsdCents;
    check(cents === 0 || money(cents));
    const price = cents === 0 ? null : (cents * q.min) / unit;
    check(price === null || money(price));
    return [
      key,
      {
        price,
        limit: raw.stock,
        open:
          raw.enabled &&
          raw.sellable &&
          !raw.manual &&
          price !== null &&
          (raw.stock === null || raw.stock >= q.min),
      },
    ];
  });
}

function cache(load, ttl, now) {
  let pending,
    value,
    until = 0;
  return async () => {
    if (now() < until) return value;
    if (!pending)
      pending = Promise.resolve()
        .then(load)
        .catch(() => null)
        .then((data) => {
          value = data;
          until = now() + (data === null ? 15000 : ttl);
          return data;
        })
        .finally(() => {
          pending = null;
        });
    return pending;
  };
}

function createFeed({ request = fetch, now = Date.now, apiKey = "" } = {}) {
  const authenticated =
    typeof apiKey === "string" && /^[!-~]{1,512}$/.test(apiKey);
  async function supplier(path, body) {
    const headers = { Accept: "application/json" };
    if (path !== "/status") {
      check(authenticated);
      headers.Authorization = "Bearer " + apiKey;
    }
    if (body) headers["Content-Type"] = "application/json";
    const res = await request(base + path, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: AbortSignal.timeout(8500),
    });
    const json = JSON.parse(await read(res, 524288));
    check(
      json &&
        typeof json === "object" &&
        !json.error &&
        !json.test_mode &&
        json.mode !== "sandbox",
    );
    return json;
  }
  const status = cache(
    async () => {
      const x = await supplier("/status");
      check(x.api === "up" && typeof x.status === "string");
      return { open: x.status === "open", at: now() };
    },
    30000,
    now,
  );
  const boost = cache(
    async () => {
      const x = await supplier("/boosts/catalogue");
      check(x.currency === "EUR" && Array.isArray(x.products));
      const entries = {};
      for (const [key, term] of terms) {
        const matches = x.products.filter((p) => p.duration === term);
        check(matches.length <= 1);
        const p = matches[0];
        if (!p) continue;
        check(
          p.unit_boosts === 2 &&
            typeof p.available === "boolean" &&
            (count(p.available_boosts) || p.available_boosts === null),
        );
        const active =
          p.status === "active" && p.available && money(p.unit_price_eur_cents);
        entries[key] = {
          stock: !active ? 0 : p.available_boosts,
          cost: p.unit_price_eur_cents,
        };
      }
      return { entries, at: now() };
    },
    30000,
    now,
  );
  const catalog = cache(
    async () => {
      const items = {},
        seen = new Set();
      let cursor = null;
      const deadline = now() + 30000;
      for (let i = 0; i < 60; i++) {
        check(now() < deadline);
        const j = await supplier(
          "/catalog?limit=100" +
            (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
        );
        check(Array.isArray(j.items) && j.items.length <= 100);
        for (const item of j.items) {
          if (!decor.has(item?.id)) continue;
          const id = "decor-" + item.id;
          check(
            !(id in items) &&
              typeof item.available === "boolean" &&
              (item.stock === null || count(item.stock)),
          );
          items[id] = !item.available
            ? false
            : !money(item.unit_eur_cents) || item.stock === null
              ? null
              : item.stock > 0;
        }
        if (j.next_cursor === null) return { items, at: now() };
        cursor = j.next_cursor;
        check(
          typeof cursor === "string" &&
            cursor.length > 0 &&
            cursor.length <= 512 &&
            !seen.has(cursor),
        );
        seen.add(cursor);
      }
      throw Error("incomplete");
    },
    300000,
    now,
  );
  const retail = cache(
    async () => {
      const entries = {};
      let i = 0;
      async function worker() {
        while (i < services.length) {
          const s = services[i++];
          try {
            const r = await request("https://punistore.com/product/" + s.slug, {
              method: "GET",
              redirect: "error",
              credentials: "omit",
              cache: "no-store",
              signal: AbortSignal.timeout(8000),
            });
            const variants = publicVariants(await read(r, 524288), s);
            Object.assign(entries, Object.fromEntries(variants));
          } catch {
            /* Missing rows stay unknown, never copied from saved prices. */
          }
        }
      }
      await Promise.all([worker(), worker(), worker()]);
      check(Object.keys(entries).length);
      return { entries, at: now() };
    },
    120000,
    now,
  );

  async function snapshot() {
    const [store, health, b, d] = await Promise.all([
      retail(),
      status(),
      authenticated ? boost() : null,
      authenticated ? catalog() : null,
    ]);
    const offers = Object.fromEntries(
      Object.entries(store?.entries || {}).map(([id, { price, open }]) => [
        id,
        { price, open },
      ]),
    );
    const stock = {};
    if (health?.open) {
      for (const [id, p] of Object.entries(b?.entries || {}))
        stock[id] =
          p.stock === null
            ? null
            : Math.min(p.stock, store?.entries[id]?.limit ?? 200, 200);
      Object.assign(stock, d?.items);
    }
    return {
      offers,
      stock,
      retailAt: store?.at ?? null,
      statusAt: health?.at ?? null,
      providerOpen: health?.open ?? null,
      boostAt: b?.at ?? null,
      decorAt: d?.at ?? null,
    };
  }

  async function review({ sku, quantity, link, price, quote = false }) {
    const duration = terms.get(sku),
      code = parseInvite(link);
    check(
      duration &&
        validBoostQuantity(quantity) &&
        code &&
        money(price) &&
        typeof quote === "boolean",
    );
    const [store, health, b] = await Promise.all([
      retail(),
      quote ? status() : null,
      quote ? boost() : null,
    ]);
    const item = store?.entries[sku];
    check(item && item.price === price);
    const entry = b?.entries[sku];
    if (quote)
      check(
        item.open &&
          (item.limit === null || item.limit >= quantity) &&
          health?.open &&
          count(entry?.stock) &&
          entry.stock >= quantity,
      );
    const invite = await readInvite(link, request);
    if (quote) {
      check(
        now() - health.at < 30000 &&
          now() - b.at < 30000 &&
          now() - store.at < 120000,
      );
      const q = await supplier("/boosts/quote", {
        amount: quantity,
        duration,
        invite: "https://discord.gg/" + code,
      });
      check(
        q.server_preview?.guild?.id === invite.guildId &&
          money(q.total_eur_cents) &&
          q.total_eur_cents === (entry.cost * quantity) / 2,
      );
    }
    check(invite.until > now() && now() - store.at < 120000);
    if (quote) check(now() - health.at < 30000 && now() - b.at < 30000);
    return {
      ...invite,
      total: (price * quantity) / 2,
      quoted: quote,
      until: Math.min(
        invite.until,
        store.at + 120000,
        quote ? Math.min(health.at, b.at) + 30000 : now() + 300000,
      ),
    };
  }
  // Only supported Discord items are interchangeable. A custom product
  // with a similar title is never a replacement for a Discord SKU.
  async function quoteDecor(item) {
    const sku = item.decorSku;
    if (!authenticated || !decor.has(sku) || !/^\d{16,20}$/.test(sku))
      return null;
    const health = await status();
    if (!health?.open) return null;
    const data = await supplier("/catalog/" + sku);
    const row = data.item;
    const expected = {
      AVATAR_DECORATION: "Avatar Decoration",
      PROFILE_EFFECT: "Profile Effect",
      FRAME: "Frame",
      NAMEPLATE: "Nameplate",
      BUNDLE: "Bundle",
    };
    check(
      data.currency === "EUR" &&
        row?.id === sku &&
        row.type === expected[item.decorType] &&
        money(row.unit_eur_cents),
    );
    if (
      row.available !== true ||
      !(row.stock === null || (count(row.stock) && row.stock > 0))
    )
      return null;
    const quote = await supplier("/quote", { cart: [{ id: sku, qty: 1 }] });
    const one = quote.items?.[0];
    check(
      quote.currency === "EUR" &&
        Array.isArray(quote.items) &&
        quote.items.length === 1 &&
        one?.id === sku &&
        one.qty === 1 &&
        one.unit_eur_cents === row.unit_eur_cents &&
        quote.subtotal_eur_cents === row.unit_eur_cents &&
        count(quote.fee_eur_cents) &&
        money(quote.total_eur_cents) &&
        quote.total_eur_cents === row.unit_eur_cents + quote.fee_eur_cents &&
        now() - health.at < 30000,
    );
    return { sku, type: item.decorType, eurCents: quote.total_eur_cents };
  }
  return { snapshot, review, quoteDecor };
}
module.exports = { createFeed, publicVariants, publicProduct, read, cache };
