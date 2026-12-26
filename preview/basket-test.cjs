const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const src = process.argv[2],
  entry = require("node:url").pathToFileURL(src).href,
  out = path.dirname(src);
const rows = require("./media-source.cjs").catalog(
  require("./decor-feed.json"),
  require("./catalog.json"),
);
const cents = (slug) =>
  rows.find((x) => x.slug === slug).variants[0].sellPriceUsdCents;
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
      viewport: { width: 390, height: 844 },
    });
    p.setDefaultTimeout(8800);
    const errors = [];
    p.on("request", (r) => {
      if (r.method() !== "GET") errors.push(r.method());
    });
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("https://open.er-api.com/**", (r) =>
      r.fulfill({
        json: {
          base_code: "USD",
          time_last_update_unix: Math.floor(Date.now() / 1000),
          rates: { VND: 25963.438202, EUR: 0.901, RUB: 80 },
        },
      }),
    );
    const tap = (sel) => p.tap(sel);
    const pref = async (key, n) => {
      await tap("summary");
      await p.selectOption("#" + key, String(n));
    };
    const checked = () =>
      p
        .locator("[data-bag-check]:checked")
        .evaluateAll((els) => els.map((el) => el.dataset.bagCheck));
    const all = () =>
      p
        .locator("[data-bag-check]")
        .evaluateAll((els) => els.map((el) => el.dataset.bagCheck));
    const total = async (amount) => {
      const raw = await p.innerText(".receipt h2");
      assert.equal(+raw.replace(/\D/g, ""), amount, raw);
      assert(await p.isDisabled("#checkout"));
    };
    const screen = async (width) => {
      await p.setViewportSize({ width, height: width < 800 ? 844 : 900 });
      const issues = await p.evaluate(() => {
        const list = [];
        if (document.documentElement.scrollWidth > innerWidth)
          list.push("page");
        for (const el of document.querySelectorAll(
          ".cartRow,.cartBoard,.bagTools,.bagAll,.cartActions,.bagBatch,.receipt,.notice,.pricePair,.rowCost,.cartHead,.trail,.bagCompare",
        )) {
          if (el.clientWidth && el.scrollWidth > el.clientWidth + 1)
            list.push(
              el.className + " " + el.scrollWidth + "/" + el.clientWidth,
            );
        }
        return list;
      });
      assert.deepEqual(issues, [], String(width));
    };
    const photo = async (name, width = 390) => {
      await screen(width);
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForFunction(() =>
        [
          ...document.querySelectorAll(
            ".cartRow img, .frameStage img, .savedRow img",
          ),
        ].every((el) => el.naturalWidth > 0),
      );
      await p.waitForTimeout(200);
      await p.screenshot({
        path: path.join(out, `bag-${name}-${width}.jpg`),
        quality: 95,
      });
    };
    await p.goto(entry, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    await tap(".storeHero .btn");
    await p.waitForSelector(".storeHead");
    await p.fill("#storeSearch", "frost bloom");
    await tap("#switchStoreView");
    await tap(".asList .storeCard a[href^='#decor-']");
    await p.waitForSelector(".studio");
    const first = await p.innerText(".detailIndex");
    await tap(".stepFrame[data-step='1']");
    assert.notEqual(await p.innerText(".detailIndex"), first);
    await photo("detail");
    await tap("#add");
    await p.waitForSelector(".cartRow");
    await tap(".bagTrail a");
    await p.waitForSelector(".asList");
    assert.equal(await p.inputValue("#storeSearch"), "frost bloom");
    assert(await p.isVisible(".asList article a:focus"));
    await tap("main [data-section='decor']");
    await tap("[data-kind='AVATAR_DECORATION']");
    await tap("#next");
    await p.waitForSelector('.pager [aria-current="page"][data-page="2"]');
    const anchor = p.locator(".grid article>a").nth(14);
    await anchor.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const y = (await anchor.boundingBox()).y,
      href = await anchor.getAttribute("href");
    await anchor.tap();
    await p.waitForSelector(".studio");
    await tap("#love");
    await tap("#add");
    await p.waitForSelector(".cartRow");
    await tap(".bagTrail a");
    await p.waitForSelector(".grid");
    assert.equal(await p.getAttribute(".grid article>a:focus", "href"), href);
    assert(Math.abs((await anchor.boundingBox()).y - y) < 8, "return offset");
    assert.equal(await p.innerText(".pager [aria-current]"), "2");
    assert.equal(
      await p.getAttribute(".kindTabs [aria-pressed=true]", "data-kind"),
      "AVATAR_DECORATION",
    );
    await tap("[data-kind='NAMEPLATE']");
    await tap(".grid .buyFrame");
    await tap(".grid .buyFrame.inBag");
    await p.waitForSelector(".cartRow");
    const ordered = await all();
    assert.equal(ordered.length, 3);
    assert.equal(await p.locator("#compareCart").count(), 0);
    assert.deepEqual(await checked(), ordered);
    await total(ordered.reduce((sum, k) => sum + cents(k), 0));
    await p.locator("[data-bag-check]").last().uncheck();
    assert(await p.isVisible("#compareCart"));
    const pair = ordered.slice(0, 2),
      amount = pair.reduce((sum, k) => sum + cents(k), 0);
    await total(amount);
    assert.equal(await p.innerText(".cartCount"), "3");
    assert.equal(await p.innerText("#bagPicked"), "2/3");
    assert(
      await p.evaluate(() => document.querySelector("#bagAll").indeterminate),
    );
    await photo("select");
    await photo("select", 1366);
    await screen(390);
    await tap("#compareCart");
    await p.waitForSelector(".choice");
    assert.deepEqual(
      await p.locator(".choice h3").allInnerTexts(),
      pair.map((slug) => rows.find((x) => x.slug === slug).name),
    );
    await tap("#addSelection");
    await p.waitForSelector(".receipt");
    assert.deepEqual(await checked(), pair);
    await total(amount);
    await tap(".bagTrail a");
    await p.waitForSelector(".grid");
    assert.equal(
      await p.getAttribute(".kindTabs [aria-pressed=true]", "data-kind"),
      "NAMEPLATE",
    );
    assert.equal(
      await p.getAttribute(".grid article>a:focus", "href"),
      "#" + ordered[2],
    );
    await tap(".headerCart");
    await p.waitForSelector(".receipt");
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector(".receipt");
    assert.deepEqual(await checked(), pair);
    await pref("cur", 3);
    await total(Math.round((amount * 25963.438202) / 100));
    assert.equal(
      (await p.innerText("#jumpTotal")).replace(/\D/g, ""),
      String(Math.round((amount * 25963.438202) / 100)),
    );
    for (const lang of [1, 2, 0]) {
      await pref("lang", lang);
      for (const w of [320, 360, 390, 430, 640, 768, 820, 1024, 1366])
        await screen(w);
    }
    await screen(390);
    await photo("vnd");
    await pref("cur", 1);
    await total(Math.round(amount * 0.901));
    await tap("[data-batch=later]");
    assert.deepEqual(await all(), [ordered[2]]);
    assert.equal(await p.locator(".savedRow").count(), 2);
    await total(0);
    await tap("#undoCart");
    assert.deepEqual(await all(), ordered);
    assert.deepEqual(await checked(), pair);
    const saved = await p.evaluate(
      () => JSON.parse(localStorage.getItem("puni-preview-v1")).saved,
    );
    assert.deepEqual(saved, [href.slice(1)]);
    await tap("[data-batch=remove]");
    assert.deepEqual(await all(), [ordered[2]]);
    await tap("#undoCart");
    assert.deepEqual(await checked(), pair);
    await p.locator("[data-remove]").last().tap();
    await tap("#undoCart");
    assert.deepEqual(await checked(), pair);
    await p.locator("#bagAll").focus();
    await p.keyboard.press("Space");
    assert.deepEqual(await checked(), ordered);
    await p.keyboard.press("Space");
    assert.deepEqual(await checked(), []);
    assert(await p.isDisabled("[data-batch=remove]"));
    await total(0);
    await tap(".bagAll");
    await tap("[data-batch=remove]");
    await p.waitForSelector(".emptyBag");
    assert.equal(await p.innerText(".cartCount"), "0");
    await tap("#undoCart");
    assert.deepEqual(await checked(), ordered);
    await tap(".bagTrail a");
    await tap("[data-kind='PROFILE_EFFECT']");
    await tap(".grid .buyFrame");
    await p.locator(".grid .buyFrame").nth(1).tap();
    await tap(".grid .buyFrame.inBag");
    await p.waitForSelector(".receipt");
    assert.equal((await checked()).length, 5);
    assert.equal(await p.locator("#compareCart").count(), 0);
    for (const index of [2, 3, 4])
      await p.locator("[data-bag-check]").nth(index).uncheck();
    assert.deepEqual(await checked(), pair);
    assert(await p.isVisible("#compareCart"));
    await total(Math.round(amount * 0.901));
    await tap(".bagAll");
    await tap("[data-batch=later]");
    await p.waitForSelector(".emptyBag");
    assert.equal(await p.locator(".savedRow").count(), 4);
    await tap(".savedHeading a");
    await p.waitForSelector(".storeCard");
    assert.equal(await p.locator(".storeCard").count(), 5);
    assert.deepEqual(errors, []);
    console.log(
      "PASS filtered results + Decor page return, mixed bag with 2 frames, a nameplate and 2 effects, selected-only totals/compare, batch undo, original order and existing favorites, 3 languages and 9 widths",
    );
  } finally {
    await b.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
