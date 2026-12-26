const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("node:path");
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
    p.setDefaultTimeout(8500);
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    const url = require("url").pathToFileURL(process.argv[2]).href;
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".studio");
    await p.waitForFunction(
      () => document.querySelector(".fit img.overlay").naturalWidth > 0,
    );
    await p.waitForTimeout(950);
    for (const width of [1366, 390, 320, 820]) {
      await p.setViewportSize({ width, height: width === 1366 ? 900 : 844 });
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(220);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await p.screenshot({
        path: path.join(
          path.dirname(process.argv[2]),
          "after" + width + "detail.jpg",
        ),
        quality: 92,
      });
    }
    await p.click('[data-tone-id="1"]');
    await p.click("#zoom");
    await p.waitForSelector("#zoomView[open]");
    assert.equal(await p.getAttribute("#zoomView .showcase", "data-tone"), "1");
    await p.keyboard.press("Escape");
    await p.waitForSelector("#zoomView", { state: "hidden" });
    await p.click("#love");
    assert.equal(await p.getAttribute("#love", "aria-pressed"), "true");
    assert.equal(await p.getAttribute(".showcase", "data-tone"), "1");
    await p.click("#match");
    await p.waitForSelector(".matchGrid");
    await p.click(".choice a");
    await p.waitForSelector("#allFrames");
    await p.click("#allFrames");
    await p.waitForSelector("article");
    assert.equal(
      await p.innerText("#col option:checked"),
      "12 Days of Discord",
    );

    const long = require("./catalog.json")
      .slice()
      .sort((a, b) => b.name.length - a.name.length)[0];
    await p.route("https://open.er-api.com/**", (r) =>
      r.fulfill({
        json: {
          base_code: "USD",
          time_last_update_unix: Math.floor(Date.now() / 1000),
          rates: { VND: 26000, EUR: 0.9, RUB: 80 },
        },
      }),
    );
    await p.goto(url + "#" + long.slug, { waitUntil: "domcontentloaded" });
    await p.evaluate(() => localStorage.removeItem("puni-preview-v1"));
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    await p.click("summary");
    await p.selectOption("#cur", "3");
    assert((await p.innerText(".priceLine h2")).includes("VND"));
    const sample = await p.locator(".fit").screenshot();
    await p.setInputFiles("#photo", {
      name: "fixture.png",
      mimeType: "image/png",
      buffer: sample,
    });
    await p.waitForSelector("#clear");
    for (const lang of ["1", "2", "0"]) {
      await p.click("summary");
      await p.selectOption("#lang", lang);
      for (const width of [320, 360, 390, 768, 820, 1024, 1366]) {
        await p.setViewportSize({ width, height: 844 });
        assert(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              [
                ...document.querySelectorAll(
                  ".studio button,.frameBar,.detailActions,.trail,.relHead",
                ),
              ].every((el) => el.scrollWidth <= el.clientWidth + 1),
          ),
          lang + " / " + width,
        );
      }
    }
    await p.click("#clear");
    await p.click("#add");
    await p.waitForSelector(".line");
    assert((await p.innerText(".line strong")).includes("VND"));
    assert.deepEqual(errors, []);
    console.log("PASS product detail");
  } finally {
    await b.close();
  }
})();
