const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const data = require("./media-source.cjs").catalog(
  require("./decor-feed.json"),
  require("./catalog.json"),
);
const dir = path.dirname(process.argv[2]),
  url = pathToFileURL(process.argv[2]).href;
const price = (x) => x.variants[0].sellPriceUsdCents;
const targets = [320, 360, 390, 480, 640, 768, 801, 952, 1100, 1366];
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({
      viewport: { width: 1366, height: 900 },
      hasTouch: true,
      reducedMotion: "reduce",
    });
    const errors = [];
    p.setDefaultTimeout(8700);
    p.on("pageerror", (e) => errors.push(e.message));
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
      await p.setViewportSize({ width, height: width < 801 ? 844 : 900 });
      const issue = await p.evaluate(() => {
        const line = document.querySelector("header");
        if (document.documentElement.scrollWidth > innerWidth) return "page";
        if (line.offsetHeight > 102) return "wrapped header";
        for (const el of document.querySelectorAll(
          ".browseHeading,.heroWords,.tools,article,.filters,.groupCard,.pager,.groupTop,.viewActions,.kindTabs,.kindTabs button,.groupStrip,.groupResults,.groupName,.groupName b,.viewActions>*,#filterSheet,.sheetFields,.sheetActions",
        )) {
          if (el.scrollWidth > el.clientWidth + 1)
            return (
              el.className +
              " / " +
              el.tagName +
              " " +
              el.textContent.slice(0, 55)
            );
        }
        for (const tabs of document.querySelectorAll(
          ".kindTabs,.viewActions,.groupStrip,.groupResults",
        )) {
          const bounds = tabs.getBoundingClientRect();
          const rects = [...tabs.children]
            .filter((e) => e.offsetWidth)
            .map((e) => e.getBoundingClientRect());
          for (let i = 0; i < rects.length; i++) {
            const a = rects[i];
            if (a.left < bounds.left - 1 || a.right > bounds.right + 1)
              return tabs.className + " outside box";
            if (
              rects
                .slice(i + 1)
                .some(
                  (b) =>
                    a.left < b.right - 1 &&
                    a.right > b.left + 1 &&
                    a.top < b.bottom - 1 &&
                    a.bottom > b.top + 1,
                )
            )
              return tabs.className + " overlap";
          }
        }
        for (const img of document.querySelectorAll(".collectionArt img")) {
          if (getComputedStyle(img).objectFit !== "contain")
            return "cropped banner";
        }
        for (const el of document.querySelectorAll(".grid article")) {
          const a = el.querySelector(".buyFrame").getBoundingClientRect(),
            b = el.querySelector(".info b").getBoundingClientRect();
          if (b.right > a.left && b.bottom > a.top)
            return "price overlaps button";
        }
        return "";
      });
      assert(!issue, width + " " + issue);
    };
    const photo = async (key, width) => {
      await view(width);
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForFunction(() =>
        [
          ...document.querySelectorAll(
            ".serviceBrand,.heroFrame,.groupStrip img,.frameImg,.sourceArt,.groupResults img",
          ),
        ]
          .filter((i) => {
            const b = i.getBoundingClientRect();
            return b.top < innerHeight && b.left < innerWidth && b.bottom > 0;
          })
          .every((i) => i.naturalWidth > 0),
      );
      await p.waitForTimeout(130);
      await p.screenshot({
        path: path.join(dir, "after" + width + key + ".jpg"),
        quality: 93,
      });
    };
    const count = async (n) =>
      assert.equal(await p.innerText("#count"), String(n));
    const select = async (id, value) => {
      await p.click("summary");
      await p.selectOption(id, String(value));
    };
    const lang = async (i) => select("#lang", i);
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    assert.equal(
      await p.innerText(".groupShelf h2 span"),
      String(new Set(data.map((x) => x.collectionName)).size),
    );
    for (const w of [1366, 390]) await photo("home", w);
    await p.click("summary");
    for (const w of [1366, 390]) {
      await photo("market", w);
      const bounds = await p.locator("header .panel").boundingBox();
      assert(bounds.x >= 0 && bounds.x + bounds.width <= w);
    }
    await p.click("summary");
    await p.click('main a[data-section="decor"]');
    await p.waitForSelector(".kindTabs");
    await count(data.length);
    await photo("decor", 390);
    const strip = p.locator(".groupStrip .groupCard:visible");
    assert.equal(await strip.count(), 1);
    const firstCover = await strip.getAttribute("data-collection");
    const box = await strip.boundingBox();
    const dev = await p.context().newCDPSession(p);
    for (const [type, offset] of [
      ["touchStart", 260],
      ["touchMove", 155],
      ["touchMove", 70],
      ["touchEnd", 0],
    ]) {
      if (type !== "touchStart")
        await p.waitForTimeout(type === "touchEnd" ? 140 : 55);
      await dev.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: offset ? [{ x: box.x + offset, y: box.y + 25 }] : [],
      });
    }
    await dev.detach();
    await p.waitForFunction(
      (first) =>
        document
          .querySelector(".groupStrip .groupCard")
          ?.getAttribute("data-collection") !== first,
      firstCover,
    );
    await p.click('[data-step="-1"]');
    assert.equal(await strip.getAttribute("data-collection"), firstCover);
    await p.click('[data-step="1"]');
    assert.notEqual(await strip.getAttribute("data-collection"), firstCover);
    await p.click('[data-step="-1"]');
    for (const n of [1, 2, 0]) {
      await p.click('[data-hero="' + n + '"]');
      const product = await p.getAttribute(".heroProduct a", "href");
      assert.equal(await p.getAttribute(".tryHero", "href"), product);
      assert.equal(
        await p.getAttribute(".heroFrame", "src"),
        data.find((x) => x.slug === product.slice(1)).imageUrl,
      );
    }
    for (const i of [1, 2, 0]) {
      await lang(i);
      for (const w of targets) await view(w);
      await p.click(".seeGroups");
      for (const w of [320, 390, 640, 768, 1366]) await view(w);
      await p.click(".closeGroups");
    }
    await p.click(".seeGroups");
    await p.waitForSelector("#groupPicker[open]");
    assert.equal(
      await p.locator(".groupResults .groupCard").count(),
      new Set(data.map((x) => x.collectionName)).size,
    );
    for (const w of [1366, 390]) await photo("groups", w);
    await p.fill("#groupPicker input", "<invalid>");
    assert.equal(await p.locator(".groupResults button").count(), 0);
    await p.keyboard.press("Escape");
    if (await p.isVisible("#groupPicker")) await p.keyboard.press("Escape");
    assert(await p.isVisible(".seeGroups:focus"));
    await p.click(".seeGroups");
    await p.fill("#groupPicker input", "kAwaii");
    await p.click(".groupResults .groupCard");
    await p.waitForSelector(".catalogPage");
    await count(data.filter((x) => x.collectionName === "Kawaii Mode").length);
    assert.equal(await p.innerText("#col option:checked"), "Kawaii Mode");
    await p.click('[data-clear="col"]');
    await count(data.length);
    await p
      .locator(".browseHeading")
      .first()
      .click({ position: { x: 2, y: 2 } });
    for (const w of [1366, 390]) await photo("catalog", w);
    await p.click("#faces");
    const avatarCount = await p
      .locator('article[data-product-kind="AVATAR_DECORATION"]')
      .count();
    assert(avatarCount > 0 && avatarCount < 24);
    assert.equal(
      await p.locator("article .catalogPortrait").count(),
      avatarCount,
    );
    await photo("avatar", 390);
    await p.click("#faces");
    assert.equal(await p.locator("article .catalogPortrait").count(), 0);
    await p.click("#openFilters");
    await p.selectOption("#mobileBudget", "1");
    await p.keyboard.press("Escape");
    await count(data.length);
    await p.click("#openFilters");
    assert.equal(await p.inputValue("#mobileBudget"), "0");
    await p.selectOption("#mobileSort", "2");
    await p.click("#resetFilters");
    assert.equal(await p.inputValue("#mobileSort"), "0");
    await p.selectOption("#mobileBudget", "1");
    await photo("filters", 390);
    await p.click("#applyFilters");
    assert.equal(await p.innerText("#openFilters span"), "1");
    const expected = data.filter(
      (x) => price(x) !== null && price(x) <= 128,
    ).length;
    await count(expected);
    await select("#cur", 3);
    await count(expected);
    assert((await p.innerText("#budget option:checked")).includes("VND"));
    await photo("filtered", 320);
    assert(
      await p
        .locator(".info b")
        .first()
        .evaluate(
          (el) =>
            el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1,
        ),
    );
    assert.equal(
      (await p.innerText('[data-clear="max"]')).replace(/\s+/g, " "),
      "≤ 33.280 VND",
    );
    await photo("filtered", 390);
    await p.fill(".searchBox input", "12 days bloom");
    await count(1);
    await p.click("article .saveFrame");
    await p.click("#fav");
    await count(1);
    await p.click("article .buyFrame");
    assert.equal(await p.innerText(".cartCount"), "1");
    assert.equal(await p.locator(".buyFrame.inBag").count(), 1);
    await p.click(".buyFrame.inBag");
    await p.waitForSelector(".cartRow");
    assert.equal(
      (await p.innerText(".rowCost strong")).replace(/\D/g, ""),
      "33280",
    );
    await p.click("main a[href='#catalog']");
    await p.waitForSelector("#fav");
    await count(1);
    await p.fill(".searchBox input", "<img src=ignored onerror=alert(1)>");
    await count(0);
    await p.click("#reset");
    await count(data.length);
    await p.click("#openFilters");
    await p.selectOption("#mobileSort", "2");
    await p.click("#applyFilters");
    const listed = await p
      .locator(".grid article a")
      .evaluateAll((links) => links.map((a) => a.hash.slice(1)));
    assert.deepEqual(
      listed.map((slug) => price(data.find((x) => x.slug === slug))),
      data
        .map(price)
        .sort((a, b) => b - a)
        .slice(0, 24),
    );
    await p.click("#openFilters");
    await p.selectOption("#mobileSort", "3");
    await p.click("#applyFilters");
    await p.click('[data-page="3"]');
    assert.equal(await p.innerText(".pager [aria-current]"), "3");
    await p.click("#prev");
    assert.equal(await p.innerText(".pager [aria-current]"), "2");
    await p.fill(".searchBox input", "Lights, Camera");
    for (const i of [1, 2, 0]) {
      await lang(i);
      for (const w of targets) await view(w);
    }
    await p.click("#clearSearch");
    await count(data.length);
    await p.goto(pathToFileURL(path.join(dir, "Puni-catalog.html")).href, {
      waitUntil: "domcontentloaded",
    });
    await p.waitForSelector(".catalogPage");
    assert.equal(await p.locator(".hero").count(), 0);
    await p.route(
      "https://cdn.discordapp.com/avatar-decoration-presets/**",
      (route) => route.abort(),
    );
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector(".grid .missingFrame");
    assert(await p.isVisible("article .info strong"));
    assert(await p.isVisible("article .info b"));
    // Edge may keep selections across local files. Choose an unsaved item
    // that wasn't added in the navigation test.
    const fresh = p
      .locator(
        'article:has(.saveFrame[aria-pressed="false"]):has(.buyFrame:not(.inBag)) .saveFrame',
      )
      .first();
    const slug = await fresh.getAttribute("data-save");
    const before = Number(await p.innerText(".cartCount"));
    await fresh.click();
    assert.equal(
      await p.getAttribute('[data-save="' + slug + '"]', "aria-pressed"),
      "true",
    );
    await p.click('[data-quick="' + slug + '"]');
    assert.equal(await p.innerText(".cartCount"), String(before + 1));
    assert.deepEqual(errors, []);
    console.log(
      "PASS real cover images, collection finder, filtered prices, sort, avatar preview, pagination, cart, empty state, 3 languages and 10 widths",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
