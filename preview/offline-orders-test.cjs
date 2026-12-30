// node preview/offline-orders-test.cjs [outputs/release/Puni.html]
// Both browser identities, the bot and the USD payment events are synthetic.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { startLab } = require("./lab-server.cjs");
const product = require("./catalog.json").find((item) => item.name === "Frost Bloom");
const cents = product.variants[0].sellPriceUsdCents;
const admin = { role: "admin", id: "offline-orders-fixture" };
const fx = {
  base_code: "USD",
  time_last_update_unix: Math.floor(Date.now() / 1000),
  rates: { EUR: 0.901, RUB: 80, VND: 25963.438202 },
};

async function run(file) {
  const server = await startLab(file, {
    offerFeed: () => [{ sku: product.slug, price: cents, cost: 30, packages: 3 }],
    inviteFetch: async () => { throw Error("Offline fixture: no Discord request"); },
  });
  const { store, url } = server;
  const errors = [];
  let browser;
  async function shopper(hash, width) {
    const context = await browser.newContext({
      viewport: { width, height: 850 },
      hasTouch: width < 500,
      isMobile: width < 500,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    // All non-loopback HTTP is aborted, including images, CDN and Discord.
    await context.route("**/*", (route) => {
      const target = route.request().url();
      if (new URL(target).origin === url) return route.continue();
      if (target === "https://open.er-api.com/v6/latest/USD")
        return route.fulfill({ json: fx });
      return route.abort();
    });
    await context.routeWebSocket("**/*", (socket) => socket.close());
    const page = await context.newPage();
    page.setDefaultTimeout(6500);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "/#" + hash, { waitUntil: "domcontentloaded" });
    return page;
  }
  async function linkLocalBot(page) {
    await page.click("#linkDemo");
    await page.click("#linkDemo:has-text('Xác nhận')");
    await page.waitForSelector("#botOrders");
    return page.innerText("#myDiscordId");
  }
  async function state(page, order, phase) {
    await page.waitForSelector(`.progressTrack[data-state="${phase}"]`);
    assert.equal(await page.locator(".orderHistory .record").count(), 1);
    assert.equal(await page.textContent(".orderId code"), order.id);
    assert((await page.innerText(".recordLines")).includes(product.name));
    assert.equal(await page.locator(".statusLabels [aria-current=step]").count(), 1);
  }
  try {
    browser = await chromium.launch({ channel: "msedge" });
    const buyer = await shopper(product.slug, 390);
    await buyer.click("#add");
    await buyer.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    const usd = /1,28\s*USD/;
    const vnd = /≈\s*33\.233\s*VND/;
    assert.equal(cents, 128);
    for (const [currency, expected] of [["0", usd], ["1", /≈\s*1,15\s*EUR/],
      ["2", /≈\s*102,40\s*RUB/], ["3", vnd]]) {
      await buyer.click("#currencyShortcut");
      await buyer.selectOption("#cur", currency);
      assert.match(await buyer.innerText(".receipt h2"), expected);
    }
    await buyer.click(".reviewLink");
    await buyer.waitForSelector("#reserveTest:enabled");
    assert.match(await buyer.innerText(".billHero strong"), vnd);
    assert.match(await buyer.innerText(".finalBill"), usd);
    assert(await buyer.isDisabled("#checkout"));
    const request = buyer.waitForRequest((r) =>
      r.url() === url + "/lab" && r.postDataJSON().action === "reserve");
    await buyer.click("#reserveTest");
    assert.equal((await request).postDataJSON().total, cents);
    await buyer.waitForSelector(".progressTrack[data-state=reserved]");
    const history = () => store.handle(admin, "dashboard").orders;
    assert.equal(history().length, 1);
    const [order] = history();
    assert.equal(order.total, cents);
    await state(buyer, order, "reserved");
    assert.match(await buyer.innerText(".orderAmount b"), vnd);
    assert.match(await buyer.innerText(".orderAmount small"), usd);

    // Reload from the server, retain history on a failed refresh, then recover.
    await buyer.reload({ waitUntil: "domcontentloaded" });
    await state(buyer, order, "reserved");
    await buyer.route("**/lab", (r) => r.abort(), { times: 1 });
    await buyer.click("#reloadAccount");
    await buyer.waitForSelector("#accountStatus:has-text('Chưa tải được')");
    await state(buyer, order, "reserved");
    await buyer.click("#reloadAccount");
    await buyer.waitForSelector("#accountStatus:empty", { state: "attached" });
    await state(buyer, order, "reserved");

    const other = await shopper("account", 1440);
    await other.waitForSelector("#linkDemo");
    assert.equal(await other.locator(".orderHistory .record").count(), 0);
    const refused = await other.evaluate(async (id) => {
      try { await lab("cancel", { id }); return false; }
      catch (error) { return error.message === "rejected"; }
    }, order.id);
    assert(refused);
    assert.equal(history()[0].status, "reserved");
    const stranger = await linkLocalBot(other);
    await other.click("#botOrders");
    await other.waitForSelector(".botDemo output:has-text('Không thể xử lý')");
    assert(!(await other.innerText("main")).includes(order.id));
    const owner = await linkLocalBot(buyer);
    assert.notEqual(owner, stranger);
    const lookup = (user) => store.discord({ user, command: "order", arg: order.id });
    assert.equal(lookup(stranger).content, "Không thể xử lý yêu cầu.");
    const privateReply = lookup(owner);
    assert.equal(privateReply.flags, 64);
    assert.deepEqual(privateReply.allowedMentions.parse, []);
    assert.equal(privateReply.content, "#" + order.id + " · reserved");

    // Only the in-memory fixture accepts these events. Display units cannot be charged.
    assert.throws(() => store.accept(store.fixtureEvent(order.id, 33233)));
    const paid = store.fixtureEvent(order.id, cents);
    assert.equal(JSON.parse(paid.body).currency, "USD");
    assert.equal(store.accept(paid).status, "paid");
    assert.equal(store.accept(paid).status, "paid");
    await buyer.click("#reloadAccount");
    await state(buyer, order, "paid");
    store.handle(admin, "deliver", { id: order.id });
    await buyer.click("#reloadAccount");
    await state(buyer, order, "delivered");
    await buyer.click("#botOrders");
    await buyer.waitForSelector(".botDemo output:has-text('delivered')");
    for (const page of [buyer,other]) {
      for (const link of [".orderHelp a","footer .publicHelp a"]) {
        assert(await page.isVisible(link));
        assert.equal(await page.getAttribute(link,"href"),"mailto:support@punistore.com");
      }
    }
    assert.equal(await buyer.innerText(".botDemo output"), "#" + order.id + " · delivered");
    await buyer.reload({ waitUntil: "domcontentloaded" });
    await state(buyer, order, "delivered");
    await other.reload({ waitUntil: "domcontentloaded" });
    await other.waitForSelector("#botOrders");
    assert.equal(await other.locator(".orderHistory .record").count(), 0);
    assert.equal(history().length, 1);
    assert.deepEqual(errors, []);
    console.log("PASS offline Lab orders: 4 display currencies, USD cents only, refresh recovery, owner isolation, private bot history, reserved > paid > delivered, replay");
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}
run(process.argv[2] || path.resolve(__dirname, "../outputs/release/Puni.html"));
