const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const items = require("./catalog.json");
const input = process.argv[2],
  dir = path.dirname(input);
const url = require("node:url").pathToFileURL(input).href;
const start = items.find((x) => x.name === "Frost Bloom"),
  other = items.find((x) => x.name === "Aurora Fox Noir"),
  long = items.find((x) => x.slug === "decor-1420225379246805012");
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({
      viewport: { width: 1366, height: 900 },
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(6500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (r.method() !== "GET") errors.push("unexpected request");
    });
    const add = async (item) => {
      await p.goto(url + "#" + item.slug, { waitUntil: "domcontentloaded" });
      await p.waitForFunction(
        (name) => document.querySelector(".studio h1")?.textContent === name,
        item.name,
      );
      await p.click("#add");
      await p.waitForSelector(".cartRow");
    };
    const noOverflow = async () =>
      assert(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [
              ...document.querySelectorAll(
                ".cartRow,.receipt,.savedRow,.notice",
              ),
            ].every((e) => e.scrollWidth <= e.clientWidth + 1),
        ),
        JSON.stringify(p.viewportSize()),
      );
    const screenshot = async (label, width) => {
      await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(180);
      await noOverflow();
      await p.screenshot({
        path: path.join(dir, "after" + width + label + ".jpg"),
        quality: 92,
        fullPage: width === 390,
      });
    };
    await p.goto(url + "#cart", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".emptyBag");
    await add(start);
    await add(other);
    await add(other);
    assert.equal(await p.locator(".cartRow").count(), 2);
    assert.equal((await p.innerText(".receipt h2")).replace(/\D/g, ""), "256");
    await p.waitForFunction(() =>
      [...document.querySelectorAll(".cartRow img.overlay")].every(
        (el) => el.naturalWidth > 0,
      ),
    );
    for (const w of [1366, 390]) await screenshot("cart", w);
    await p.click("#compareCart");
    await p.waitForSelector(".matchGrid");
    assert.deepEqual(await p.locator(".choice h3").allTextContents(), [
      start.name,
      other.name,
    ]);
    await p.click("#addSelection");
    await p.waitForSelector(".cartRow");
    await p.click("[data-later]");
    assert.equal(await p.locator(".savedRow").count(), 1);
    await p.click("#undoCart");
    assert.equal(await p.locator(".savedRow").count(), 0);
    await p.click("[data-later]");
    await p.click("[data-to-cart]");
    assert.equal(await p.locator(".cartRow").count(), 2);
    await p.click("[data-remove]");
    await p.click("#undoCart");
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector(".cartRow");
    assert.deepEqual(await p.locator(".itemText a").allTextContents(), [
      other.name,
      start.name,
    ]);
    await p.click('a[href="#review"]');
    await p.waitForSelector("#printCart");
    assert.equal(await p.locator("[data-remove]").count(), 0);
    for (const w of [1366, 390]) await screenshot("review", w);
    await p.emulateMedia({ media: "print" });
    assert(!(await p.isVisible("header")));
    assert(!(await p.isVisible("#printCart")));
    const pdf = await p.pdf({ format: "A4" });
    assert(pdf.length > 2500);
    await p.emulateMedia({ media: "screen" });
    await p.evaluate(() => {
      window.print = () => {
        document.body.dataset.print = "yes";
      };
    });
    await p.click("#printCart");
    assert.equal(await p.getAttribute("body", "data-print"), "yes");
    await p.click('main a[href="#cart"]');
    await p.waitForSelector(".cartRow");
    await p.route("https://open.er-api.com/**", (r) =>
      r.fulfill({
        json: {
          base_code: "USD",
          time_last_update_unix: Math.floor(Date.now() / 1000),
          rates: { VND: 25963.438202, EUR: 0.9, RUB: 80 },
        },
      }),
    );
    await p.evaluate(() => {
      const k = "puni-preview-v1",
        s = JSON.parse(localStorage.getItem(k));
      s.fx = null;
      localStorage.setItem(k, JSON.stringify(s));
    });
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    await p.click("#currencyShortcut");
    assert(await p.isVisible("details[open]"));
    await p.selectOption("#cur", "3");
    assert.equal(
      (await p.innerText(".receipt h2")).replace(/\D/g, ""),
      String(Math.round(25963.438202 * 2.56)),
    );
    assert.equal(await p.evaluate(() => minor(100, "EUR")), 90);
    await p.click("#currencyShortcut");
    await p.selectOption("#cur", "1");
    assert.equal((await p.innerText(".receipt h2")).replace(/\D/g, ""), "230");
    await p.evaluate(() => {
      fx.rates.EUR = 0.901;
      render();
    });
    assert.equal(await p.evaluate(() => minor(128, "EUR")), 115);
    assert.equal(
      (await p.innerText("#adjustment b")).replace(/[^0-9+]/g, ""),
      "+001",
    );
    assert.equal(
      (await p.innerText(".receipt h2")).replace(/[^0-9]/g, ""),
      "231",
    );
    await add(long);
    for (const lang of ["1", "2", "0"]) {
      await p.click("summary");
      await p.selectOption("#lang", lang);
      for (const width of [320, 360, 390, 768, 820, 1024, 1366]) {
        await p.setViewportSize({ width, height: 844 });
        await noOverflow();
      }
    }
    await p.goto(url + "#cart", { waitUntil: "domcontentloaded" });
    await p.click("[data-remove]");
    await p.click("[data-remove]");
    await p.click("[data-remove]");
    await p.waitForSelector(".emptyBag");
    await p.click("#undoCart");
    assert.equal(await p.locator(".cartRow").count(), 1);
    const compareUrl = require("node:url").pathToFileURL(
      path.join(dir, "Puni-compare.html"),
    ).href;
    await p.goto(compareUrl, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("#addSelection");
    await p.click("#addSelection");
    await p.waitForSelector(".cartRow");
    assert.equal(await p.locator(".cartRow").count(), 2);
    assert.deepEqual(errors, []);
    console.log(
      "PASS cart: add, unique, remove, save, undo, restore, compare, print, currency switch, empty, i18n, responsive",
    );
  } finally {
    await browser.close();
  }
})();
