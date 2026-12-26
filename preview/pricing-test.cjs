const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
    p.setDefaultTimeout(7000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (r.method() !== "GET") errors.push(r.method());
    });
    await p.goto(require("node:url").pathToFileURL(process.argv[2]).href, {
      waitUntil: "domcontentloaded",
    });
    assert.equal(await p.innerText("#count"), "694 / 694");
    assert.equal(await p.innerText("#groups"), "93");
    await p.click("#next");
    await p.click("#prev");
    await p.selectOption("#price", "128");
    await p.click("#apply");
    assert.equal(await p.innerText("#changed"), "541");
    assert.equal(await p.locator("[data-id]").first().inputValue(), "1.15");
    await p.click("#apply");
    await p.click("#undo");
    assert.equal(await p.innerText("#changed"), "0");
    await p.click("#reset");
    await p.fill("#search", "frost bloom");
    await p.locator("[data-id]").fill("1,42");
    await p.keyboard.press("Enter");
    assert.equal(await p.innerText("#changed"), "1");
    await p.locator("[data-id]").fill("-5");
    await p.keyboard.press("Enter");
    assert.equal(await p.locator("[data-id]").inputValue(), "1.42");
    await p.fill("#search", "unknown-111");
    assert(await p.isDisabled("#apply"));
    const event = p.waitForEvent("download");
    await p.click("#export");
    const dl = await event;
    const csv = require("fs").readFileSync(await dl.path(), "utf8");
    assert.equal(csv.split("\r\n").length, 2);
    assert(csv.includes('"128","142"'));
    await p.click("#reset");
    await p.check("#only");
    assert.equal(await p.innerText("#count"), "1 / 694");
    await p.click("[data-reset]");
    assert.equal(await p.innerText("#changed"), "0");
    assert(await p.isDisabled("#export"));
    await p.click("#reset");
    await p.selectOption("#collection", "12 Days of Discord");
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(1200);
    for (const width of [1366, 390, 320]) {
      await p.setViewportSize({ width, height: width === 1366 ? 900 : 844 });
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (width !== 320)
        await p.screenshot({
          path: "../../../outputs/pricing" + width + ".jpg",
          quality: 90,
        });
    }
    assert.deepEqual(errors, []);
    console.log("PASS draft USD prices, bulk, undo, export, mobile");
  } finally {
    await b.close();
  }
})();
