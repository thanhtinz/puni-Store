const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(require("node:url").pathToFileURL(process.argv[2]).href, {
      waitUntil: "domcontentloaded",
    });
    await p.click('main a[data-section="decor"]');
    await p.click(".goCompare");
    await p.waitForSelector(".choice");
    assert.equal(await p.locator(".choice").count(), 2);
    await p.waitForFunction(() =>
      [...document.querySelectorAll(".choice img.overlay")].every(
        (img) => img.naturalWidth > 0,
      ),
    );
    await p.waitForTimeout(800);
    for (const width of [390, 1366]) {
      await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await p.screenshot({
        path: "../../../outputs/frames" + width + ".jpg",
        quality: 90,
      });
    }
    const sample = await p.locator(".choice .fit").first().screenshot();
    await p.setInputFiles("#photo", {
      name: "local.png",
      mimeType: "image/png",
      buffer: sample,
    });
    await p.waitForSelector("#clear");
    for (let term of ["fairy wings", "guardian wings"]) {
      await p.fill("#filterMatch", term);
      await p.locator("button[data-pick]").first().click();
    }
    assert.equal(await p.locator(".choice").count(), 4);
    assert.equal(await p.locator("img.portrait").count(), 4);
    assert.equal(await p.locator("#filterMatch").count(), 0);
    for (const lang of ["2", "1", "0"]) {
      await p.click("summary");
      await p.selectOption("#lang", lang);
      for (const width of [320, 390, 760, 1366]) {
        await p.setViewportSize({ width, height: 844 });
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
    }
    await p.click("#clear");
    assert(!(await p.isVisible("img.portrait")));
    await p.click(".drop");
    assert.equal(await p.locator(".choice").count(), 3);
    await p.click(".choice a");
    await p.waitForSelector("#match");
    await p.click("#match");
    await p.waitForSelector(".matchGrid");
    assert.equal(await p.locator(".choice").count(), 3);
    assert.deepEqual(errors, []);
    console.log(
      "PASS 2 to 4 frames, photo, languages, viewports, remove and return",
    );
  } finally {
    await browser.close();
  }
})();
