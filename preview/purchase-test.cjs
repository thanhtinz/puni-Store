// Run from preview with an isolated in-memory lab. No live payments or DM.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { startLab } = require("./lab-server.cjs");
const item = require("./catalog.json").find((x) => x.name === "Frost Bloom");

async function run(file) {
  const lab = await startLab(file, {
    offerFeed: () => [
      {
        sku: item.slug,
        price: item.variants[0].sellPriceUsdCents,
        cost: 30,
        packages: 3,
      },
    ],
  });
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge" });
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(8500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("https://**/*", (r) =>
      r.request().url().startsWith("https://open.er-api.com/")
        ? r.fulfill({
            json: {
              base_code: "USD",
              time_last_update_unix: Math.floor(Date.now() / 1000),
              rates: { VND: 25963.438202, EUR: 0.901, RUB: 80 },
            },
          })
        : r.abort(),
    );
    const server = { role: "admin", id: "localqa" };
    lab.store.handle(server, "discount", {
      code: "LAB10",
      pct: 10,
      expires: Date.now() + 1200000,
    });

    const detail = lab.url + "/#" + item.slug;
    await p.goto(detail, { waitUntil: "domcontentloaded" });
    await p.tap("#add");
    await p.waitForSelector(".receipt h2");
    await p.tap("#themeBtn");
    await p.waitForSelector("html[data-theme=dark]");
    const motion = (selector, pseudo = null) =>
      p.locator(selector).evaluate(
        (node, part) => getComputedStyle(node, part).animationName, pseudo,
      );
    assert.equal(await motion(".buySteps [aria-current] span", "::after"), "none");
    await p.tap("#currencyShortcut");
    await p.selectOption("#cur", "3");
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await p.evaluate(() => {
      const names = new Set();
      document.addEventListener("animationstart", (event) => names.add(event.animationName));
      window.seenPurchaseMotion = names;
    });
    const played = (name) =>
      p.waitForFunction((eventName) => window.seenPurchaseMotion.has(eventName), name);
    await p.tap("[data-bag-check]");
    await played("purchaseRoll");
    await p.tap("[data-bag-check]");
    await p.tap(".reviewLink");
    await played("purchaseRail");
    await p.focus("#forMyself");
    await p.keyboard.press("ArrowRight");
    await played("giftRight");
    await p.tap('.giftFields span[data-artwork="rose"]');
    await played("giftInk");
    await played("giftBow");
    await p.waitForSelector("#cardPreview:not([data-fill])");
    await p.fill("#giftNote", "Hello!");
    assert.equal(await p.locator("#cardPreview").getAttribute("data-fill"), null);
    await p.focus("#forFriend");
    await p.keyboard.press("ArrowLeft");
    await played("giftLeft");
    await p.waitForSelector("#reserveTest:enabled");
    await p.fill("#promo", "badcode");
    assert(await p.isDisabled("#reserveTest"));
    // Hold one quote at the loopback boundary to inspect the in-flight state.
    let resume;
    const pending = new Promise((resolve) => { resume = resolve; });
    await p.route("**/lab", async (route) => {
      await pending;
      await route.continue();
    }, { times: 1 });
    try {
      await p.tap("#coupon button");
      await p.waitForSelector("#coupon[aria-busy=true]");
      assert.equal(
        await motion("#coupon button", "::after"),
        "purchaseSpinner",
      );
      assert(await p.isDisabled("#coupon button"));
    } finally {
      resume();
    }
    await p.waitForSelector("#promo[aria-invalid=true]");
    await played("purchaseError");
    assert(await p.isDisabled("#reserveTest"));

    const applyCoupon = async () => {
      await p.fill("#promo", "LAB10");
      await p.tap("#coupon button");
      await p.waitForSelector(".couponSavings");
      await p.waitForSelector("#reserveTest:enabled");
    };
    await applyCoupon();
    await played("couponStamp");
    await p.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await motion(".couponSeal"), "none");
    assert.equal(await motion(".buySteps [aria-current] span", "::after"), "none");
    assert.match(await p.innerText(".finalBill"), /1,15\s*USD/);
    assert.match(await p.innerText(".billHero strong"), /29\.858\s*VND/);
    await p.tap("#clearPromo");
    await p.waitForSelector("#reserveTest:enabled");
    assert.equal(await p.locator(".couponSavings").count(), 0);
    assert.match(await p.innerText(".billHero strong"), /33\.233\s*VND/);
    await applyCoupon();
    await p.tap("#reserveTest");
    await p.waitForSelector(".progressTrack[data-state=reserved]");
    const order = lab.store.handle(server, "dashboard").orders[0];
    assert.equal(order.total, 115);

    await p.goto(detail);
    await p.tap("#add");
    await p.tap(".reviewLink");
    await p.tap("#savePlan");
    const filter = async (stage) => {
      await p.tap(`[data-order-stage="${stage}"]`);
      assert.equal(await p.locator(".record:visible").count(), 1);
      assert(await p.isVisible(`.record[data-stage="${stage}"]`));
    };
    await filter("draft");
    await filter("active");
    lab.store.accept(lab.store.fixtureEvent(order.id, 115), true);
    await p.tap("#reloadAccount");
    await p.waitForSelector(".progressTrack[data-state=delivered]");
    await filter("delivered");
    assert.match(await p.innerText(".record:visible .orderAmount"), /1,15\s*USD/);
    await p.tap("#linkDemo");
    await p.tap("#linkDemo:has-text('Xác nhận')");
    await p.waitForSelector("#allowGiftDm");
    await p.goto(lab.url + "/#server-boost?variant=1");
    await p.waitForSelector("#boostPlus:enabled");
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await p.evaluate(() => window.seenPurchaseMotion.clear());
    await p.tap("#boostPlus");
    await played("purchaseRoll");
    assert.equal(await p.inputValue("#boostQuantity"), "4");
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.tap("#boostMinus");
    assert.equal(await p.inputValue("#boostQuantity"), "2");
    assert.equal(await motion("#boostQuantity"), "none");
    assert.deepEqual(errors, []);
    console.log(
      "PASS Lucian motion, reduced motion, mobile dark coupon rejection, removal, re-apply, VND rounding, USD order, delivery, filters and test linking",
    );
  } finally {
    if (browser) await browser.close();
    lab.close();
  }
}
run(process.argv[2] || "Puni.html");
