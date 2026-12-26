const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const { startLab } = require("./lab-server.cjs");
(async () => {
  const lab = await startLab(process.argv[2], {
      admin: true,
      offerFeed: () => [{ sku: "svc-1", price: 60, cost: 20, packages: 1 }],
      inviteFetch: async () => ({
        ok: true,
        json: async () => ({
          code: "puni-test",
          type: 0,
          guild: { id: "120000000000000001", name: "Puni QA" },
          expires_at: null,
        }),
      }),
    }),
    out = path.dirname(process.argv[2]);
  const b = await chromium.launch({ channel: "msedge", timeout: 120000 });
  try {
    const c = await b.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    c.setDefaultTimeout(35000);
    const errors = [];
    c.on("page", (page) =>
      page.on("pageerror", (e) => {
        errors.push(e.message);
        console.log("pageerror", e.message);
      }),
    );
    await c.route("https://open.er-api.com/**", (r) =>
      r.fulfill({
        json: {
          base_code: "USD",
          time_last_update_unix: Math.floor(Date.now() / 1000),
          rates: { VND: 25960, EUR: 0.9, RUB: 85 },
        },
      }),
    );
    const p = await c.newPage();
    const tap = async (s) => {
      await p.locator(s).first().tap();
    };
    const visit = async (url) =>
      p.goto(lab.url + url, { waitUntil: "domcontentloaded", timeout: 90000 });
    const widths = async () => {
      for (const width of [320, 390, 768, 1366]) {
        await p.setViewportSize({ width, height: 844 });
        const tooWide = await p.evaluate(() =>
          document.documentElement.scrollWidth > innerWidth
            ? Array.from(document.querySelectorAll("body *"))
                .filter(
                  (el) =>
                    el.getBoundingClientRect().right > innerWidth + 1 &&
                    el.clientWidth,
                )
                .slice(0, 4)
                .map((e) => e.tagName + "." + e.className)
            : null,
        );
        assert.equal(
          tooWide,
          null,
          "overflow " + width + " " + JSON.stringify(tooWide),
        );
      }
      await p.setViewportSize({ width: 390, height: 844 });
    };
    const photo = async (name, page = p) => {
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(out, "puni-" + name + ".jpg"),
        quality: 94,
        timeout: 30000,
      });
    };
    await visit("/");
    await p.waitForSelector(".storeHero");
    console.log("home");
    await tap(".storeHero .btn");
    await p.waitForSelector(".storeHead");
    await p.fill("#storeSearch", "server boo");
    await p.waitForSelector("[data-suggest]");
    await p.press("#storeSearch", "ArrowDown");
    await p.keyboard.press("Enter");
    assert.equal(await p.inputValue("#storeSearch"), "Server Boost");
    await tap(".storeCard .peek");
    await p.waitForSelector("#quickView[open]");
    await p.keyboard.press("Escape");
    await tap(".storeCard a");
    await p.waitForSelector(".servicePage");
    await tap("#watchSlot button");
    const checkBoost = async () => {
      await p.fill("#boostInvite", "https://discord.gg/puni-test");
      await tap("#putService");
      await p.waitForSelector(".serverProof");
      await tap("#putService");
      await p.waitForSelector(".cartRow");
    };
    await checkBoost();
    await p.waitForSelector(".cartRow");
    await widths();
    console.log("boost");
    await visit("/#discord-nitro?variant=7");
    await tap("#putService");
    await p.waitForSelector(".quoteNote");
    await visit("/#decor-1574564908169830481");
    await tap("#add");
    await p.waitForSelector(".cartRow");
    assert.equal(await p.locator(".cartRow").count(), 3);
    await widths();
    await photo("mixed");
    await tap(".reviewLink");
    await p.waitForSelector("#savePlan");
    assert(await p.isDisabled("#reserveTest"));
    await widths();
    await photo("review");
    await tap("#savePlan");
    await p.waitForSelector(".accountView");
    await p.waitForSelector("[data-repeat]");
    await widths();
    await photo("account");
    await tap("[data-repeat]");
    await p.waitForSelector(".cartRow");
    await tap(".boostTarget");
    await p.waitForSelector("#boostInvite");
    await checkBoost();
    await tap("[data-bag-check='svc-7']");
    await tap("[data-bag-check^='decor-']");
    await tap(".reviewLink");
    await p.waitForSelector("#reserveTest");
    console.log("mixed OK");
    const a = await c.newPage();
    await a.setViewportSize({ width: 1366, height: 960 });
    await a.goto(lab.url + "/admin", {
      waitUntil: "domcontentloaded",
      timeout: 90000,
    });
    const done = async () =>
      a.waitForFunction(() =>
        document
          .getElementById("message")
          .textContent.startsWith("Đã cập nhật"),
      );
    await a.waitForSelector("#products label");
    await a.fill("#query", "svc-1");
    await a.click("#search button");
    await a.waitForSelector('#products input[value="svc-1"]');
    await a.waitForFunction(
      () => document.querySelectorAll("#products label").length === 1,
    );
    assert.equal(await a.locator("#stock,#prices").count(), 0);
    await a.click("#sync");
    await done();
    await a.waitForSelector("#products label:has-text('Sẵn sàng')");
    await a.fill("#code", "LAB10");
    await a.fill("#pct", "10");
    await a.click("#promo button");
    await a.waitForSelector("#log .line:has-text('Giảm giá')");
    await p.fill("#promo", "LAB10");
    await tap("#coupon button");
    await p.waitForSelector(".pricePair:has-text('LAB10')");
    await tap("#reserveTest");
    await p.waitForSelector(".accountView");
    await p.waitForSelector(".progressTrack[data-state=reserved]");
    await a.click("#reload");
    await a.waitForSelector('[data-op="auto"]');
    await a.click('[data-op="auto"]');
    await a.waitForSelector("#orderList :text('Đã giao thử')");
    await tap("#reloadAccount");
    await p.waitForSelector(".progressTrack[data-state=delivered]");
    await photo("history");
    await tap("#linkDemo");
    await p.waitForSelector("#linkDemo:has-text('Xác nhận')");
    await tap("#linkDemo");
    await tap("#botOrders");
    await p.waitForSelector(".botDemo output:has-text('delivered')");
    await tap("#linkDemo");
    await p.waitForSelector("#linkDemo:has-text('Thử liên kết')");
    assert.equal(await p.locator("#botOrders").count(), 0);
    await widths();
    await a.waitForSelector("#stats :text('0.34 USD')");
    await photo("admin", a);
    await a.setViewportSize({ width: 320, height: 844 });
    assert(
      await a.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    console.log("lab OK");
    await tap("#accountTheme");
    await tap("#dock a");
    await p.waitForSelector(".storeHero");
    await photo("night");
    await widths();
    await tap("#dock a[href='#products']");
    await p.waitForSelector(".storeHead");
    await photo("night-products");
    await tap("#burger");
    await tap("#menuTheme");
    await visit("/#decor");
    await tap(".groupCard");
    await p.waitForSelector(".collectionCover");
    await widths();
    await photo("collection");
    assert.deepEqual(errors, []);
    console.log(
      "PASS mixed basket, search and preview, real page flow, provider sync + discount + reservation + delivery, orders, dark theme, collections, mobile and desktop",
    );
  } finally {
    await b.close();
    lab.close();
  }
})().catch((e) => {
  console.error(String(e.stack).slice(0, 950));
  process.exitCode = 1;
});
