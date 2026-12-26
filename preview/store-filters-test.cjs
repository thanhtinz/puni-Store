const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const file = process.argv[2],
  out = path.dirname(file),
  entry = pathToFileURL(file).href;
const decor = require("./media-source.cjs").catalog(
  require("./decor-feed.json"),
  require("./catalog.json"),
);
const filtered = decor.filter(
  (x) =>
    !x.upcoming &&
    x.decorType === "AVATAR_DECORATION" &&
    x.variants[0].sellPriceUsdCents <= 128,
);
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
      viewport: { width: 390, height: 844 },
    });
    p.setDefaultTimeout(9200);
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
          rates: { VND: 26000, RUB: 80, EUR: 0.9 },
        },
      }),
    );
    const tap = (sel) => p.tap(sel);
    const pref = async (key, n) => {
      await tap("summary");
      await p.selectOption("#" + key, String(n));
    };
    const count = async (n, selector = ".storeBar h2") =>
      assert.equal(
        Number((await p.innerText(selector)).replace(/\D/g, "")),
        n,
        selector,
      );
    const filter = async () => {
      await tap("#shopFilter");
      await p.waitForSelector("#filterSheet[open]");
    };
    const choose = async (key) =>
      tap(`.shopChoices input[value="${key}"]+span`);
    const close = async (button) => {
      await tap(button);
      await p.waitForSelector("#filterSheet", { state: "hidden" });
    };
    const photo = async (label) => {
      await p.waitForFunction(() =>
        [...document.querySelectorAll("main img")]
          .filter(
            (el) =>
              el.getBoundingClientRect().top < innerHeight &&
              (el.offsetWidth > 0 || el.classList.contains("serviceBrand")),
          )
          .every((el) => el.naturalWidth > 0),
      );
      await p.waitForTimeout(210); // Let the browser's touch highlight fade.
      await p.screenshot({
        path: path.join(
          out,
          "find-" + label + "-" + p.viewportSize().width + ".jpg",
        ),
        quality: 95,
      });
    };
    const fit = async (width) => {
      await p.setViewportSize({ width, height: width < 768 ? 844 : 940 });
      const issues = await p.evaluate(() => {
        const bad = [];
        if (document.documentElement.scrollWidth > innerWidth) bad.push("page");
        for (const el of document.querySelectorAll(
          "header, .shopSheet[open],.sheetFields,.shopChoices span,.sheetActions button,.storeBar,.storeModes,.storeTags,.asList article,.storeCopy,.serviceBody,.packageLinks a,.singleService",
        )) {
          if (el.clientWidth && el.scrollWidth > el.clientWidth + 1)
            bad.push(
              el.className +
                " " +
                el.textContent.slice(0, 30) +
                " " +
                el.scrollWidth +
                "/" +
                el.clientWidth,
            );
        }
        return bad;
      });
      assert.deepEqual(issues, [], String(width));
    };
    const drawer = async (i) => {
      await tap("#burger");
      await tap(`[data-nav="${i}"]`);
      await p.waitForSelector(".storeRows");
    };
    await p.goto(entry, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    await tap(".storeHero .btn");
    await count(1759);
    await p.waitForSelector(".serviceArt .serviceBrand.loaded");
    await tap("#switchStoreView");
    await p.waitForSelector(".asList");
    await photo("list");
    await filter();
    await choose("service");
    await count(12, "#applyFilters span");
    await choose("contact");
    await count(11, "#applyFilters span");
    await close("#applyFilters");
    await count(11);
    assert(
      (await p.locator(".storeMeta b").allInnerTexts()).every(
        (text) => text === "Liên hệ",
      ),
    );
    await filter();
    await tap("#resetFilters");
    await p.keyboard.press("Escape");
    await count(11);
    await filter();
    await tap("#resetFilters");
    await choose("decor");
    await count(1747, "#applyFilters span");
    await p.selectOption("#shopKind", "1");
    await count(700, "#applyFilters span");
    await choose("priced");
    await p.selectOption("#shopCap", "2");
    await count(filtered.length, "#applyFilters span");
    await photo("filters");
    await close("#applyFilters");
    await count(filtered.length);
    const first = await p.getAttribute(".asList article a", "href");
    assert(filtered.some((x) => first === "#" + x.slug));
    await p.selectOption("#storeOrder", "3");
    await pref("cur", 3);
    await count(filtered.length);
    assert.match(await p.innerText("[data-drop-filter=price]"), /33.280\s*VND/);
    await photo("result");
    await tap(".asList article a");
    await p.waitForSelector(".studio");
    await tap(".trail a");
    await p.waitForSelector(".asList");
    await count(filtered.length);
    assert.equal(await p.inputValue("#storeOrder"), "3");
    for (const l of [1, 2, 0]) {
      await pref("lang", l);
      for (const width of [320, 360, 390, 430, 640, 768, 1024, 1366])
        await fit(width);
      if (!l) await photo("result");
      await filter();
      for (const width of [1366, 768, 640, 390, 320]) await fit(width);
      await close(".closeFilters");
    }
    await fit(390);
    await tap('[data-drop-filter="scope"]');
    await count(
      decor.filter((x) => !x.upcoming && x.variants[0].sellPriceUsdCents <= 128)
        .length + 1,
    );
    await p.fill("#storeSearch", "boost 3 thang");
    await count(0);
    await tap(".resetStoreFilter");
    await count(1);
    assert.equal(await p.inputValue("#storeSearch"), "boost 3 thang");
    assert.equal(
      await p.getAttribute(".storeCard a", "href"),
      "#server-boost?variant=2",
    );
    await tap(".storeDiscovery .clearStore");
    await tap('main [data-section="boost"]');
    await p.waitForSelector(".packageLinks");
    await fit(320);
    await fit(390);
    await tap(".packageLinks a:last-child");
    await p.waitForSelector(".servicePage");
    assert.equal(await p.inputValue(".packageChoices input:checked"), "2");
    assert.match(await p.innerText(".usdValue"), /1,40\s*USD/);
    await tap(".serviceBody .storeSave");
    await tap(".packageChoices li:first-child label");
    assert.equal(
      await p.getAttribute(".serviceBody .storeSave", "aria-pressed"),
      "false",
    );
    await tap(".trail a:first-child");
    await p.waitForSelector(".packageLinks");
    assert.equal(
      await p.getAttribute(".packageLinks a:focus", "href"),
      "#server-boost?variant=2",
    );
    await drawer(4);
    assert.equal(
      await p.getAttribute(".storeCard a", "href"),
      "#server-boost?variant=1",
    );
    await drawer(3);
    assert.equal(
      await p.getAttribute(".storeCard a", "href"),
      "#server-boost?variant=2",
    );
    await p.reload({ waitUntil: "domcontentloaded" });
    assert.equal(
      await p.getAttribute(".storeCard a", "href"),
      "#server-boost?variant=2",
    );
    await tap(".storeCard a");
    await p.waitForSelector(".servicePage");
    assert.equal(await p.inputValue(".packageChoices input:checked"), "2");
    assert.equal(
      await p.getAttribute(".serviceBody .storeSave", "aria-pressed"),
      "true",
    );
    await tap(".packageChoices li:first-child label");
    await tap(".serviceBody .storeSave");
    await drawer(3);
    assert.equal(await p.locator(".storeCard").count(), 1);
    assert.equal(
      await p.getAttribute(".storeCard a", "href"),
      "#server-boost?variant=1",
    );
    await tap(".storeSave");
    await p.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("puni-preview-v1"));
      s.saved = ["server-boost"];
      s.savedTerms = { "server-boost": 7 };
      localStorage.setItem("puni-preview-v1", JSON.stringify(s));
    });
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector(".storeCard");
    assert.equal(await p.getAttribute(".storeCard a", "href"), "#server-boost");
    assert.deepEqual(errors, []);
    console.log(
      "PASS store-wide type and price filters, contact pricing, reset and Escape, return state, compact list, saved vs recent duration and invalid term",
    );
    await checkHosted(b, out);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

async function checkHosted(browser, root) {
  const fs = require("node:fs");
  const p = await browser.newPage({
    viewport: { width: 1366, height: 900 },
    reducedMotion: "reduce",
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(9000);
  await p.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.hostname === "preview.puni.test" && url.pathname === "/products")
      return r.fulfill({
        contentType: "text/html",
        body: fs.readFileSync(path.join(root, "Puni-products.html")),
      });
    if (
      url.hostname === "punistore.com" &&
      url.pathname.startsWith("/brand/") &&
      r.request().method() === "GET"
    )
      return r.continue();
    return r.abort();
  });
  await p.goto("https://preview.puni.test/products", {
    waitUntil: "domcontentloaded",
  });
  await p.waitForSelector(".storeCard");
  await p.waitForSelector(".serviceArt .serviceBrand.loaded");
  await p.locator("#shopFilter").focus();
  await p.keyboard.press("Enter");
  await p.waitForSelector(".shopSheet[open]");
  await p.keyboard.press("Tab");
  assert.equal(
    await p.evaluate(() => document.activeElement.name),
    "pickScope",
  );
  await p.keyboard.press("ArrowRight");
  assert.equal(await p.innerText("#applyFilters span"), "12");
  await p.click("#applyFilters");
  await p.click("#switchStoreView");
  await p.waitForSelector(".asList");
  assert.equal(await p.locator(".storeCard").count(), 12);
  await p.click("main [data-section='nitro']");
  await p.click(".packageLinks a:last-child");
  await p.waitForSelector(".servicePage");
  await p.click(".serviceBody .storeSave");
  await p.click('header a[href="#products"]');
  await p.waitForSelector("#shopFilter");
  await p.fill("#storeSearch", "nitro");
  await p.click("#shopFilter");
  const stored = await p.evaluate(() =>
    JSON.parse(localStorage.getItem("puni-preview-v1")),
  );
  assert.deepEqual(
    [stored.saved, stored.recent, stored.savedTerms, stored.recentTerms],
    [[], [], {}, {}],
  );
  await p.evaluate(() => window.PuniDecor.setViewer(null));
  await p.waitForSelector("#filterSheet", { state: "hidden" });
  assert.equal(await p.inputValue("#storeSearch"), "");
  await p.click('header a[href="#saved"]');
  await p.waitForSelector(".storeEmpty");
  assert.equal(await p.locator(".storeCard").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS desktop products entry, keyboard filter count, direct Nitro link, no stored selections on host, close dialog and clear search and favorites on account change",
  );
}
