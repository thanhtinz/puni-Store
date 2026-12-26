const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const url = pathToFileURL(process.argv[2]).href;
const out = path.dirname(process.argv[2]);
const widths = [320, 360, 375, 390, 412, 430, 640];
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(10000);
    await p.route("https://open.er-api.com/**", (r) =>
      r.fulfill({
        json: {
          base_code: "USD",
          time_last_update_unix: Math.floor(Date.now() / 1000),
          rates: { VND: 26000, EUR: 0.9, RUB: 80 },
        },
      }),
    );
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    const resize = async (width) =>
      p.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const shoot = async (name) => {
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForFunction(() =>
        [...document.images]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width && r.height && r.top < innerHeight && r.bottom > 0;
          })
          .every((el) => el.naturalWidth),
      );
      await p.screenshot({
        path: path.join(out, "Puni-mobile-" + name + ".jpg"),
        quality: 94,
      });
    };
    await shoot("home");
    await p.tap('main a[data-section="decor"]');
    await p.waitForSelector(".kindTabs");
    await p.tap('[data-kind="NAMEPLATE"]');
    assert(
      await p.evaluate(
        () =>
          document.querySelector(".grid").getBoundingClientRect().top <
          innerHeight / 2,
      ),
    );
    await p.evaluate(() => scrollTo(0, 0));
    await p.tap(".heroActions a");
    await p.waitForSelector(".catalogPage");
    await shoot("catalog");
    const check = async (width) => {
      await resize(width);
      const issue = await p.evaluate(() => {
        const all = (s) => [...document.querySelectorAll(s)];
        if (document.documentElement.scrollWidth > innerWidth)
          return "horizontal overflow";
        const buttons = all(".kindTabs button");
        const hit = (el) => el.getBoundingClientRect();
        if (
          buttons.length !== 6 ||
          buttons.some(
            (el) =>
              hit(el).width < 44 ||
              hit(el).height < 44 ||
              hit(el).top !== hit(buttons[0]).top,
          )
        )
          return "tabs";
        for (const el of all(
          ".kindTabs button,.compactKind,.filters button,.grid article,.grid .info,.grid .info b,.sheetFields,.sheetActions,.groupTop,#filterSheet",
        )) {
          if (el.scrollWidth > el.clientWidth + 1)
            return "overflow " + el.className + " " + el.tagName;
        }
        for (const el of all(".grid article")) {
          const cart = hit(el.querySelector(".buyFrame")),
            label = hit(el.querySelector(".info b")),
            status = hit(el.querySelector(".unavailable"));
          if (
            [label, status].some(
              (box) => box.right > cart.left && box.bottom > cart.top,
            )
          )
            return "cart overlap";
          const plate = el.querySelector(".nameplateArt"),
            heart = hit(el.querySelector(".saveFrame"));
          if (
            plate &&
            hit(plate).right > heart.left &&
            hit(plate).top < heart.bottom
          )
            return "art overlap";
        }
        return "";
      });
      assert(!issue, width + " " + issue);
    };
    const pref = async (id, n) => {
      await p.tap("summary");
      await p.selectOption(id, String(n));
    };
    await p.tap("#openFilters");
    const grip = await p.locator(".sheetGrip").boundingBox();
    const cdp = await p.context().newCDPSession(p);
    for (const [type, offset] of [
      ["touchStart", 10],
      ["touchMove", 55],
      ["touchMove", 99],
      ["touchEnd", 0],
    ]) {
      // Model a drag followed by release, not an instantaneous fling.
      if (type !== "touchStart")
        await p.waitForTimeout(type === "touchEnd" ? 140 : 55);
      await cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: offset ? [{ x: 190, y: grip.y + offset }] : [],
      });
    }
    await cdp.detach();
    await p.waitForSelector("#filterSheet", { state: "hidden" });
    await p.waitForTimeout(150);
    await pref("#cur", 3);
    await p.tap("#openFilters");
    await p.selectOption("#mobileSort", "2");
    await p.tap("#applyFilters");
    for (const language of [0, 1, 2]) {
      if (language) await pref("#lang", language);
      await p.tap("#openFilters");
      await p.selectOption("#mobileCol", {
        label: "The Nightmare Before Christmas",
      });
      await p.selectOption("#mobileBudget", "1");
      for (const w of [320, 390, 430]) await check(w);
      await p.tap(".closeFilters");
      assert.equal(await p.inputValue("#col"), "0");
      assert.equal(await p.inputValue("#budget"), "0");
      assert.equal(await p.inputValue("#sort"), "2");
      const tabs = p.locator(".kindTabs button");
      for (let i = 0; i < 6; i++) {
        await tabs.nth(i).tap();
        assert.equal(await tabs.nth(i).getAttribute("aria-pressed"), "true");
        for (const w of widths) await check(w);
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS touch, mobile viewport, 6 tabs, 7 widths, 3 languages, VND, filter cancellation and cart bounds",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
