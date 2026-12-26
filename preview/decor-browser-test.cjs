const { chromium } = require("playwright");
const path = require("node:path"),
  assert = require("node:assert/strict");
const { startDiscord } = require("./discord-server.cjs");
const { createDecorApi } = require("./decor-api.cjs");
const { setup, sku, link } = require("./decor-api-test.cjs");
const file = process.argv[2],
  publicRun = process.argv.includes("--public");
async function run() {
  const mock = setup();
  const decor = publicRun
    ? createDecorApi({
        request: (url, o) => {
          assert.equal(url, "https://punistore.com/product/decor-" + sku);
          assert.equal(o.method, "GET");
          assert(!o.headers?.Authorization);
          return fetch(url, o);
        },
      })
    : mock.api;
  const server = await startDiscord(file, {
    feed: { snapshot: async () => ({ offers: {} }) },
    decor,
  });
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({ viewport: { width: 1366, height: 910 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    const names =
      /cheapcord|subsavr|veyraboosts|supplier|api\.cheapcord|price_usd|private-value|nguồn hàng|nhà cung cấp|cc_live_|cc_test_/i;
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 100)));
    await p.route("**/*", (r) => {
      const req = r.request(),
        url = new URL(req.url());
      if (
        req.method() !== "GET" ||
        names.test(url.href) ||
        url.hostname === "discord.com"
      )
        errors.push("unexpected network target");
      if (
        url.origin === server.url ||
        (publicRun &&
          url.origin === "https://cdn.discordapp.com" &&
          req.resourceType() === "image")
      )
        return r.continue();
      return r.abort();
    });
    await p.goto(server.url + "/", { waitUntil: "domcontentloaded" });
    assert(!names.test(await p.content()));
    await p.fill("#storeSearch", link);
    await p.waitForSelector('.storeCard a[href="#decor-' + sku + '"]');
    assert.equal(await p.locator("#storeResults .storeCard").count(), 1);
    await p.goto(server.url + "/#catalog");
    await p.fill(".tools input", sku);
    assert.equal(await p.innerText("#count"), "1");
    await p.fill(".tools input", link);
    await p.waitForSelector('.grid a[href="#decor-' + sku + '"]');
    assert.equal(await p.locator(".grid article").count(), 1);
    await p.click('.grid a[href="#decor-' + sku + '"]');
    const check = async () => {
      await p.click("#checkDecor");
      await p.waitForFunction(
        () =>
          document.querySelector(".priceLine .availability")?.dataset.state !==
            "unknown" &&
          document.querySelector("#checkDecor")?.disabled === false,
      );
      const state = await p.getAttribute(
        ".priceLine .availability",
        "data-state",
      );
      if (publicRun) assert(["paused", "changed"].includes(state));
      else assert.equal(state, "available");
      return state;
    };
    const state = await check();
    assert.match(await p.innerText(".studio h1"), /Bloodweb/);
    assert.match(await p.innerText(".priceLine h2"), /1,85/);
    const shot = async (name) => {
      if (!publicRun) return;
      await p.waitForTimeout(450);
      await p.screenshot({
        path: path.join(path.dirname(file), "decor-api-" + name + ".jpg"),
        quality: 94,
      });
    };
    if (publicRun)
      await p.waitForFunction(() =>
        Array.from(document.images).some(
          (x) =>
            x.src.includes("avatar-decoration-presets/a_bb1e17") &&
            x.naturalWidth > 0,
        ),
      );
    await p.evaluate(() => scrollTo(0, 0));
    await shot("desktop");
    for (const width of [320, 360, 390]) {
      await p.setViewportSize({ width, height: 900 });
      assert(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [
              ...document.querySelectorAll(
                ".priceLine,.detailActions,#checkDecor",
              ),
            ].every((x) => x.scrollWidth <= x.clientWidth + 1),
        ),
      );
    }
    await p.evaluate(() => scrollTo(0, 0));
    await shot("mobile");
    for (const lang of [1, 2, 0]) {
      await p.click("summary");
      await p.selectOption("#lang", String(lang));
      assert(!names.test(await p.content()));
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await p.click("#add");
    await p.waitForSelector(".cartRow");
    assert.match(await p.innerText(".cartRow"), /Bloodweb/);
    assert.match(await p.innerText(".cartRow"), /1,85/);
    assert(
      !(await p.evaluate(() => JSON.stringify(localStorage))).includes(
        "itemSkuId",
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS homepage → Discord Shop link → Decor → detail → check → cart",
      state,
      publicRun ? "public Puni" : "mock",
    );
  } finally {
    await browser.close();
    server.close();
  }
}
run().catch((e) => {
  console.error(e.stack.slice(0, 540));
  process.exitCode = 1;
});
