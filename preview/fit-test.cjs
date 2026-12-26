const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({ viewport: { width: 360, height: 800 } });
    p.setDefaultTimeout(4500);
    let bad = [];
    p.on("pageerror", (e) => bad.push(e.message));
    p.on("request", (r) => {
      if (r.method() !== "GET") bad.push(r.method());
    });
    await p.route("https://**/*", (r) => r.abort());
    await p.goto(require("url").pathToFileURL(process.argv[2]).href);
    await p.keyboard.press("/");
    assert(await p.isVisible("input:focus"));
    await p.fill("input", "days bloom 12");
    await p.click("article a");
    await p.waitForSelector("#photo", { state: "attached" });
    await p.setInputFiles("#photo", {
      name: "invalid.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("bad"),
    });
    await p.waitForFunction(() =>
      document.querySelector("#msg").textContent.includes("Không"),
    );
    const sample = await p.locator(".fit").screenshot();
    await p.setInputFiles("#photo", {
      name: "test.png",
      mimeType: "image/png",
      buffer: sample,
    });
    await p.waitForSelector("#clear");
    assert(
      await p.evaluate(
        () => !JSON.stringify(localStorage).includes("data:image"),
      ),
    );
    await p.click("#love");
    assert.equal(await p.getAttribute("#love", "aria-pressed"), "true");
    await p.click(".related a");
    await p.waitForFunction(
      () => document.querySelector("h1").innerText !== "Frost Bloom",
    );
    assert(await p.isVisible("img.portrait"));
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.click("#clear");
    assert(!(await p.isVisible("img.portrait")));
    await p.click("#same");
    await p.waitForSelector("article");
    assert.equal(
      await p.locator("#col option:checked").innerText(),
      "12 Days of Discord",
    );
    assert.deepEqual(bad, []);
    console.log("PASS try-on");
  } finally {
    await b.close();
  }
})();
