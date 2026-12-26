const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path"),
  { pathToFileURL } = require("node:url");
const { validateServices } = require("./import-services.cjs");
const services = require("./services.json");
const boost = services.find((x) => x.slug === "server-boost");
const nitro = services.find((x) => x.slug === "discord-nitro");
assert.deepEqual(
  boost.variants.map((v) => v.minTotalCents),
  [60, 140],
);
assert.deepEqual(
  nitro.variants.map((v) => v.minTotalCents),
  [null, null],
);
for (const service of [boost, nitro]) {
  const copy = structuredClone(service);
  copy.variants[0].minTotalCents = 0;
  assert.throws(() => validateServices([copy]));
}
const catalog = require("./media-source.cjs").catalog(
  require("./decor-feed.json"),
  require("./catalog.json"),
);
const amounts = new Map([
  ...catalog.map((x) => [x.slug, x.variants[0].sellPriceUsdCents]),
  ...services.map((x) => [x.slug, x.from]),
]);
const root = path.dirname(process.argv[2]),
  url = pathToFileURL(process.argv[2]).href;
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(8500);
    const errors = [];
    p.on("pageerror", (err) => errors.push(err.message));
    p.on("request", (r) => {
      if (r.method() !== "GET") errors.push(r.method());
    });
    await p.route("https://open.er-api.com/**", (r) =>
      r.fulfill({
        json: {
          base_code: "USD",
          time_last_update_unix: Math.floor(Date.now() / 1000),
          rates: { VND: 26000, EUR: 0.9, RUB: 80 },
        },
      }),
    );
    const view = async (width) => {
      await p.setViewportSize({ width, height: width < 800 ? 844 : 900 });
      const issue = await p.evaluate(() => {
        if (document.documentElement.scrollWidth > innerWidth) return "page";
        for (const el of document.querySelectorAll(
          ".packageChoices label, .servicePriceLine,.serviceRange,.serviceBody, .storeOrder,.storeBar, .storeRows,.storeCard,.storeCopy",
        )) {
          if (el.scrollWidth > el.clientWidth + 1)
            return el.className + " " + el.textContent.slice(0, 30);
          if (
            el.matches(".packageChoices label") &&
            el.getBoundingClientRect().height < 44
          )
            return "touch";
        }
        return "";
      });
      assert(!issue, width + " " + issue);
    };
    const photo = async (label, width = 390) => {
      await view(width);
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForFunction(() =>
        [...document.querySelectorAll(".servicePage img,.storeRows img")]
          .filter((el) => el.getBoundingClientRect().top < innerHeight)
          .every((el) => el.naturalWidth > 0),
      );
      assert(
        await p
          .locator(".servicePage .serviceBrand")
          .evaluateAll(
            (els) =>
              els.length > 0 &&
              els.every(
                (el) =>
                  el.width <= el.naturalWidth && el.height <= el.naturalHeight,
              ),
          ),
        "brand image enlarged",
      );
      await p.screenshot({
        path: path.join(root, `package-${label}-${width}.jpg`),
        quality: 94,
      });
    };
    const checked = async (slug, id, price) => {
      await p.waitForSelector(".servicePage");
      assert.equal(
        await p.inputValue(".packageChoices input:checked"),
        String(id),
      );
      assert.equal(
        await p.getAttribute(".serviceLink", "href"),
        `https://punistore.com/product/${slug}?variant=${id}`,
      );
      assert.equal(
        (await p.innerText(".servicePriceLine h2"))
          .replace(/\s+/g, " ")
          .split(" cho ")[0],
        price,
      );
      const selectedAmount = p.locator(
        ".packageChoices input:checked + span small",
      );
      if (price === "Liên hệ") assert.equal(await selectedAmount.count(), 0);
      else
        assert.equal(
          (await selectedAmount.innerText()).replace(/\s+/g, " "),
          price,
        );
      assert.equal(await p.innerText(".servicePriceLine .supply"), "Hết hàng");
      assert.equal(await p.locator(".servicePage #add, #checkout").count(), 0);
    };
    const search = async (term) => {
      await p.fill("#storeSearch", term);
      await p.tap(".storeCard>a");
      await p.waitForSelector(".servicePage");
    };
    const pref = async (k, n) => {
      await p.tap("summary");
      await p.selectOption(k, String(n));
    };
    const back = async () => {
      await p.goBack();
      await p.waitForSelector("#storeSearch");
    };
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    await p.tap(".storeHero .btn");
    await p.waitForSelector(".storeBar");
    for (const dir of [1, 2]) {
      await p.selectOption("#storeOrder", String(dir));
      assert.deepEqual(
        await p.evaluate(() =>
          sortedItems(
            [
              serviceBySlug.get("discord-nitro"),
              serviceBySlug.get("server-boost"),
            ],
            [],
          ).map((x) => x.slug),
        ),
        ["server-boost", "discord-nitro"],
      );
      const links = await p
        .locator(".storeRows .storeCard>a")
        .evaluateAll((els) => els.map((el) => el.hash.slice(1)));
      assert.deepEqual(
        links.map((k) => amounts.get(k)),
        [...amounts.values()]
          .filter((n) => n !== null)
          .sort((a, b) => (dir === 1 ? a - b : b - a))
          .slice(0, 24),
      );
    }
    await p.selectOption("#storeOrder", "0");
    await search("nitro 12 thang");
    await checked("discord-nitro", 7, "Liên hệ");
    await photo("nitro");
    await p.tap(".packageChoices li:first-child label");
    await checked("discord-nitro", 6, "Liên hệ");
    await p.keyboard.press("ArrowRight");
    await checked("discord-nitro", 7, "Liên hệ");
    await back();
    assert.equal(await p.inputValue("#storeSearch"), "nitro 12 thang");
    await search("boost 3 thang");
    await checked("server-boost", 2, "1,40 USD");
    await photo("boost", 1366);
    await photo("boost");
    await p.tap(".packageChoices li:first-child label");
    await checked("server-boost", 1, "0,60 USD");
    await p.tap(".packageChoices li:last-child label");
    for (const [index, amount] of [
      [1, "≈ 1,26 EUR"],
      [2, "≈ 112,00 RUB"],
      [3, "≈ 36.400 VND"],
    ]) {
      await pref("#cur", index);
      await checked("server-boost", 2, amount);
    }
    await photo("boost-vnd");
    for (const lang of [1, 2, 0]) {
      await pref("#lang", lang);
      assert.equal(await p.inputValue(".packageChoices input:checked"), "2");
      for (const w of [320, 360, 390, 430, 768, 980, 1366]) await view(w);
    }
    await view(390);
    assert.equal(await p.innerText(".trail a:first-child"), "Quay lại");
    await p.tap(".trail a:first-child");
    await p.waitForSelector("#storeSearch");
    assert.equal(await p.inputValue("#storeSearch"), "boost 3 thang");
    assert.equal(
      await p.innerText(".storeCard .storeCopy small"),
      "2 Boost · 3 tháng",
    );
    await p.fill("#storeSearch", "decor");
    await p.selectOption("#storeOrder", "3");
    await p.tap(".loadStore");
    const chosen = p.locator(".storeRows article>a").nth(35);
    await chosen.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const pos = await chosen.boundingBox(),
      slug = await chosen.getAttribute("href");
    await chosen.tap();
    await p.waitForSelector(".studio");
    await p.tap(".trail a");
    await p.waitForSelector("#storeSearch");
    assert.equal(await p.inputValue("#storeSearch"), "decor");
    assert.equal(await p.inputValue("#storeOrder"), "3");
    assert.equal(await p.locator(".storeCard").count(), 48);
    assert.equal(await p.getAttribute(".storeCard>a:focus", "href"), slug);
    assert(
      Math.abs((await chosen.boundingBox()).y - pos.y) < 8,
      "scroll offset",
    );
    assert(!p.url().includes("decor"));
    assert(
      !JSON.stringify(await p.evaluate(() => history.state)).includes("decor"),
    );
    await p.goto(url + "#server-boost?variant=7", {
      waitUntil: "domcontentloaded",
    });
    await checked("server-boost", 1, "≈ 15.600 VND");
    assert.equal(
      await p.getAttribute(".trail a:first-child", "href"),
      "#products",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS variant-specific links, price and stock, keyboard, 4 currencies, 3 languages, contact pricing, sort, return position and invalid selection",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
