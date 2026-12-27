// Server only. An offer is for one Discord gift, with fees included.
// The comparison never places an order or retries a purchase on a new route.
const { read, cache } = require("./discord-feed.cjs");
const money = (n) => Number.isSafeInteger(n) && n > 0 && n <= 100000000;
const fresh = (time, now) =>
  Number.isSafeInteger(time) && time <= now && now - time < 86400000;
function createRouter({ primary, secondary, request = fetch, now = Date.now }) {
  const exchange = cache(
    async () => {
      const r = await request("https://open.er-api.com/v6/latest/USD", {
        method: "GET",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(5000),
      });
      const data = JSON.parse(await read(r, 32768)),
        rate = data.rates?.EUR;
      const time = data.time_last_update_unix * 1000;
      if (
        data.result !== "success" ||
        data.base_code !== "USD" ||
        !fresh(time, now()) ||
        typeof rate !== "number" ||
        !Number.isFinite(rate) ||
        rate <= 0 ||
        rate >= 10
      )
        return null;
      // Fixed point in millionths of EUR per USD. Discard excess precision conservatively.
      const micros = Math.floor(rate * 1000000);
      return micros > 0 ? { micros, time } : null;
    },
    3600000,
    now,
  );
  async function verify(item) {
    if (item.upcoming || !/^\d{16,20}$/.test(item.decorSku)) return null;
    const matches = (x) =>
      x?.sku === item.decorSku && x?.type === item.decorType;
    const quotes = await Promise.allSettled([
      Promise.resolve().then(() => primary.verify(item)),
      Promise.resolve().then(() => secondary.quoteDecor(item)),
    ]);
    const [a, b] = quotes.map((res) =>
      res.status === "fulfilled" ? res.value : null,
    );
    const usd = matches(a) && money(a.cents) ? a.cents : null;
    const fx = matches(b) && money(b.eurCents) ? await exchange() : null;
    const useEuro =
      fx &&
      fresh(fx.time, now()) &&
      (!usd || b.eurCents * 1000000 < usd * fx.micros);
    if (!useEuro && !usd) return null;
    const cents = useEuro ? Math.ceil((b.eurCents * 1000000) / fx.micros) : usd;
    if (!money(cents)) return null;
    return {
      sku: item.decorSku,
      type: item.decorType,
      cents,
      channel: useEuro ? "secondary" : "primary",
    };
  }
  return { verify, sync: (items) => primary.sync(items) };
}
module.exports = { createRouter };
