const { chromium } = require("playwright");
const { startDiscord } = require("./discord-server.cjs");
const { createDecorApi } = require("./decor-api.cjs");
const assert = require("node:assert/strict"),
  path = require("node:path");
const file = process.argv[2],
  publicRun = process.argv.includes("--public");
const products = require("./catalog.json")
  .filter((x) => x.collectionName === "Dead by Daylight")
  .slice(0, 3);
const [one, two, three] = products.map((x) => x.slug);
const checked = [];
const source = {
  verify: async (x) => {
    assert(!publicRun);
    return { sku: x.decorSku, type: x.decorType, cents: 113 };
  },
};
const decor = createDecorApi({
  source: publicRun ? undefined : source,
  request: async (url, opts) => {
    const x = products.find(
      (y) => url === "https://punistore.com/product/" + y.slug,
    );
    assert(x && opts.method === "GET" && !opts.headers?.Authorization);
    checked.push(x.slug);
    if (publicRun) return fetch(url, opts);
    if (x.slug === three) return new Response("private-value", { status: 503 });
    const product = {
      slug: x.slug,
      family: "DECOR",
      decorSku: x.slug.slice(6),
      decorType: "AVATAR_DECORATION",
      decorAvailable: true,
      variants: [
        {
          ...x.variants[0],
          quantityUnit: 1,
          minQuantity: 1,
          manual: false,
          sellable: x.slug === one,
          sellPriceUsdCents: x.slug === one ? 220 : 185,
        },
      ],
    };
    return new Response(
      "<script>self.__next_f.push(" +
        JSON.stringify([1, JSON.stringify({ product })]) +
        ")</script>",
    );
  },
});
async function run() {
  const server = await startDiscord(file, {
    decor,
    feed: { snapshot: async () => ({ offers: {} }) },
  });
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({ viewport: { width: 1366, height: 920 } }),
      errors = [];
    p.setDefaultTimeout(14000);
    const leak =
      /cheapcord|subsavr|veyraboosts|supplier|private-value|price_usd|cc_live_|cc_test_|nguồn hàng|nhà cung cấp/i;
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 110)));
    await p.route("**/*", (r) => {
      const u = new URL(r.request().url());
      if (leak.test(u.href) || r.request().method() !== "GET")
        errors.push("unexpected request");
      if (!publicRun && u.origin === "https://open.er-api.com")
        return r.fulfill({
          json: {
            base_code: "USD",
            time_last_update_unix: Math.floor(Date.now() / 1000),
            rates: { VND: 26000, EUR: 0.9, RUB: 87 },
          },
        });
      return u.origin === server.url ||
        (publicRun &&
          u.origin === "https://cdn.discordapp.com" &&
          r.request().resourceType() === "image")
        ? r.continue()
        : r.abort();
    });
    const tag = (id) => '[data-check-id="' + id + '"]';
    const pick = (id) => '[data-bag-check="' + id + '"]';
    const ready = (id, state) =>
      p.waitForSelector(tag(id) + '[data-state="' + state + '"]');
    const fit = async (width) => {
      await p.setViewportSize({ width, height: 920 });
      assert(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            Array.from(
              document.querySelectorAll(
                ".rowCost,.cartRow,.decorBatch,.reviewDecor,.finalBill,.receipt",
              ),
            ).every(
              (x) => !x.offsetWidth || x.scrollWidth <= x.clientWidth + 2,
            ),
        ),
        "fit " + width,
      );
    };
    const photo = async (name) => {
      if (!publicRun) return;
      await p.waitForTimeout(500);
      await p.screenshot({
        path: path.join(path.dirname(file), "decor-cart-" + name + ".jpg"),
        quality: 93,
      });
    };
    for (const id of publicRun ? [one, two] : [one, two, three]) {
      await p.goto(server.url + "/#" + id, { waitUntil: "domcontentloaded" });
      await p.click("#add");
      await p.waitForSelector(pick(id));
    }
    assert.equal(checked.length, 0);
    if (!publicRun) await p.uncheck(pick(three));
    await p.click(".checkBasket");
    await ready(two, "paused");
    await ready(one, publicRun ? "paused" : "changed");
    assert.deepEqual(checked.slice().sort(), [one, two].sort());
    assert.match(await p.innerText(".receipt h2"), /3,70/);
    assert(!leak.test(await p.content()));
    await p.evaluate(() => scrollTo(0, 0));
    await photo("desktop");
    for (const width of [320, 360, 390]) await fit(width);
    await p.evaluate(() => scrollTo(0, 0));
    await photo("mobile");
    if (!publicRun) {
      assert.match(await p.innerText(".acceptRetail:visible"), /2,20/);
      for (const lang of [2, 1, 0]) {
        await p.click("summary");
        await p.selectOption("#lang", String(lang));
        await fit(320);
      }
      const currency = async (n) => {
        await p.click("summary");
        await p.selectOption("#cur", String(n));
      };
      await currency(3);
      assert.match(await p.innerText(".acceptRetail:visible"), /57\.200/);
      assert.match(await p.innerText(".receipt h2"), /96\.200/);
      await fit(320);
      await p.click(".acceptRetail:visible");
      await ready(one, "available");
      assert.match(await p.innerText(".receipt h2"), /105\.300/);
      await currency(0);
      assert.match(await p.innerText(".receipt h2"), /4,05/);
      assert.equal(checked.length, 2);
      await p.click(`.cartRow a[href="#${one}"]`);
      await p.waitForSelector("#checkDecor");
      assert.match(await p.innerText(".priceLine h2"), /2,20/);
      await p.click(".headerCart");
      await p.waitForSelector(pick(one));
    }
    await p.click(".omitDecor");
    assert.equal(await p.isChecked(pick(two)), false);
    assert.equal(await p.locator(".cartRow").count(), publicRun ? 2 : 3);
    if (publicRun) {
      assert(!(await p.locator(".reviewLink").count()));
      await p.check(pick(one));
    } else {
      assert.match(await p.innerText(".receipt h2"), /2,20/);
      await p.check(pick(three));
    }
    await p.click(".reviewLink");
    await p.waitForSelector(".reviewDecor");
    if (!publicRun) {
      await ready(three, "failed");
      assert.match(await p.innerText(".billHero"), /4,05/);
      assert.equal(checked.filter((x) => x === three).length, 1);
    }
    assert.equal(await p.locator(tag(two)).count(), 0);
    assert(await p.isDisabled("#checkout"));
    for (const lang of [2, 1, 0]) {
      await p.click("summary");
      await p.selectOption("#lang", String(lang));
      await fit(320);
      await fit(390);
    }
    assert(!leak.test(await p.content()));
    assert.deepEqual(errors, []);
    console.log(
      "PASS selected products, totals, price confirmation, unavailable items retained, private review, three languages",
      publicRun ? "public Puni" : "mock",
    );
  } finally {
    await b.close();
    server.close();
  }
}
run().catch((e) => {
  console.error(e.stack.slice(0, 600));
  process.exitCode = 1;
});
