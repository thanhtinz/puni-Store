const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    let p = await b.newPage({ viewport: { width: 360, height: 800 } }),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("https://**/*", (r) =>
      r.request().url().includes("open.er-api.com/")
        ? r.fulfill({
            json: {
              base_code: "USD",
              time_last_update_unix: Math.floor(Date.now() / 1000),
              rates: { EUR: 0.9, RUB: 80, VND: 26000 },
            },
          })
        : r.abort(),
    );
    await p.goto(require("url").pathToFileURL(process.argv[2]).href);
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    await p.click('main a[data-section="decor"]');
    await p.waitForSelector(".kindTabs");
    const check = async () =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    assert.equal(await p.locator("article").count(), 24);
    const first = await p.locator("article a").first().getAttribute("href");
    await p.click("#next");
    assert.notEqual(
      await p.locator("article a").first().getAttribute("href"),
      first,
    );
    await p.click("#openFilters");
    await p.selectOption("#mobileCol", "1");
    await p.click("#applyFilters");
    assert.equal(await p.locator("#prev:enabled").count(), 0);
    await p.fill("input", "unknown-123456");
    await p.click("#reset");
    assert.equal(await p.locator("article").count(), 24);
    await p.click("#openFilters");
    await p.selectOption("#mobileSort", "2");
    await p.click("#applyFilters");
    await p.click("article a");
    await p.waitForSelector("#add");
    await p.click("main a");
    await p.waitForSelector(".recent a");
    await p.reload();
    await p.waitForSelector(".recent a");
    for (let i = 0; i < 3; i++) {
      await p.click("summary");
      await p.selectOption("#lang", String(i));
      await check();
    }
    await p.fill("input", "<img onerror=alert(1)>");
    assert.equal(await p.locator("article").count(), 0);
    await p.fill("input", "Frost Bloom");
    await p.click("article button");
    await p.click("#fav");
    assert.equal(await p.locator("article").count(), 1);
    for (let [i, code] of ["USD", "EUR", "RUB", "VND"].entries()) {
      await p.click("summary");
      await p.selectOption("#cur", String(i));
      let amount = await p.innerText(".info b");
      assert(amount.includes(code));
      assert.equal(
        amount.replace(/\D/g, ""),
        ["128", "115", "10240", "33280"][i],
      );
      await p.click("article a");
      await p.waitForSelector("#add");
      assert.equal(await p.innerText("h2"), amount);
      await p.click("#add");
      await p.waitForSelector(".line");
      assert.equal(await p.innerText(".line strong"), amount);
      assert((await p.innerText(".receipt h2")).includes(amount));
      assert((await p.innerText(".receipt")).includes("USD"));
      assert(await p.isDisabled("#checkout"));
      await check();
      await p.click('main a[href="#catalog"]');
      await p.waitForSelector("article");
    }
    assert(
      await p.evaluate(
        () =>
          !valid({ ...fx, time_last_update_unix: 1 }) &&
          !valid({ ...fx, rates: { ...fx.rates, RUB: -1 } }),
      ),
    );
    await p.click("header .dark");
    await p.click("[data-remove]");
    assert.equal(await p.locator(".line").count(), 0);
    assert.deepEqual(errors, []);
    console.log("PASS");
  } finally {
    await b.close();
  }
})();
