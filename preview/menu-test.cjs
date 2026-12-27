const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(3500);
    await p.goto(require("node:url").pathToFileURL(process.argv[2]).href, {
      waitUntil: "domcontentloaded",
    });
    await p.waitForSelector("#burger");
    await p.waitForTimeout(1700);
    for (let width of [320, 390, 1366]) {
      await p.setViewportSize({ width, height: 844 });
      if (width !== 320)
        await p.screenshot({
          path: "../../../outputs/after" + width + "home.jpg",
        });
      await p.click("#burger");
      await p.waitForTimeout(260);
      assert(await p.waitForSelector("#drawer"));
      assert.equal(
        await p
          .locator(
            '#drawer [href="#cart"],#drawer .headerCart,#dock [href="#cart"]',
          )
          .count(),
        0,
      );
      assert(!/giỏ hàng/i.test(await p.innerText("#drawer")));
      assert.equal(await p.locator("header .headerCart .cartCount").count(), 1);
      if (width !== 320)
        await p.screenshot({ path: "../../../outputs/menu" + width + ".jpg" });
      await p.keyboard.press("Escape");
      await p.waitForSelector("#drawer", { state: "hidden" });
      for (let i of [1, 2, 3, 4, 5, 6, 7, 0]) {
        await p.click("#burger");
        await p.click('[data-nav="' + i + '"]');
        assert(
          await p.waitForSelector(
            [
              ".hero",
              ".storeRows",
              "input:focus",
              ".storeHead h1",
              "main h1",
              "details[open]",
              ".surprisePage h1",
              ".matchGrid",
            ][i],
          ),
        );
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
      assert.equal(await p.evaluate(() => scrollY), 0);
      console.log("PASS", width);
    }
  } finally {
    await b.close();
  }
})();
