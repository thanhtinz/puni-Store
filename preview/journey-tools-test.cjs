// Run with a built Puni.html path. Every account, invite, clipboard and quote is local.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { startLab } = require("./lab-server.cjs");
const item = require("./catalog.json").find((x) => x.name === "Frost Bloom");

async function run(file) {
  const lab = await startLab(file, {
    offerFeed: () => [
      { sku: item.slug, price: item.variants[0].sellPriceUsdCents, cost: 30, packages: 3 },
      { sku: "svc-1", price: 60, cost: 20, packages: 10 },
    ],
    inviteFetch: async () => ({
      ok: true,
      json: async () => ({
        type: 0,
        code: "test-link",
        guild: { id: "100000000000000000", name: "Puni QA" },
        expires_at: null,
      }),
    }),
  });
  const errors = [];
  let browser;
  async function open(mobile, path = "") {
    const page = await browser.newPage({
      viewport: { width: mobile ? 390 : 1440, height: mobile ? 844 : 900 },
      hasTouch: mobile,
      isMobile: mobile,
      reducedMotion: mobile ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(7000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("https://**/*", (r) =>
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
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          async writeText(text) {
            if (window.denyCopy) throw Error("denied");
            window.copiedValue = text;
          },
        },
      });
    });
    await page.goto(lab.url + "/" + path, { waitUntil: "domcontentloaded" });
    return page;
  }
  async function drawer(page, mode = "keys") {
    if (mode === "keys") await page.press(".headerCart", "ArrowDown");
    if (mode === "hover") {
      await page.hover(".headerCart");
      await page.click("#showBagPeek");
    }
    if (mode === "hold") {
      const pointer = { pointerType: "touch", isPrimary: true, pointerId: 2 };
      await page.dispatchEvent(".headerCart", "pointerdown", pointer);
      await page.waitForSelector("#bagPeek[open]");
      await page.dispatchEvent(".headerCart", "pointerup", pointer);
    }
    const modal = page.locator("#bagPeek[open]");
    await modal.waitFor();
    assert(await modal.evaluate((el) => el.contains(document.activeElement)));
    assert(await modal.evaluate((el) =>
      [el, ...el.querySelectorAll(".peekBagBase,.peekBagMeter,.peekBagList,li")]
        .every((node) => node.scrollWidth <= node.clientWidth + 1)));
    return modal;
  }
  async function dismiss(page) {
    await page.keyboard.press("Escape");
    await page.waitForSelector("#bagPeek", { state: "detached" });
    assert(await page.isVisible(".headerCart:focus"));
  }
  try {
    browser = await chromium.launch({ channel: "msedge" });
    const p = await open(true, "#" + item.slug);
    await drawer(p);
    assert(await p.isVisible(".peekBagEmpty"));
    await dismiss(p);
    await p.tap("#add");
    await p.waitForSelector(".receipt h2");
    await p.tap("#currencyShortcut");
    await p.selectOption("#cur", "3");
    await p.tap("#themeBtn");
    for (const [lang, width] of [["1", 390], ["2", 320], ["0", 390]]) {
      await p.setViewportSize({ width, height: 740 });
      await p.tap("header summary");
      await p.selectOption("#lang", lang);
      const panel = await drawer(p, lang === "1" ? "hold" : "keys");
      assert.equal(await panel.evaluate((el) => getComputedStyle(el).animationName), "none");
      assert.equal(await panel.locator(".peekBagBase strong").innerText(), (await p.innerText(".receipt h2")).split("\n").at(-1));
      assert.match(await panel.locator(".peekBagBase small").innerText(), /USD/);
      assert.equal(await panel.locator("li strong").innerText(), item.name);
      await dismiss(p);
    }
    await p.tap("[data-bag-check]");
    await drawer(p);
    assert(await p.isVisible(".peekBagEmpty"));
    assert.equal(await p.innerText(".peekBagMeter b"), "0/1");
    await dismiss(p);
    await p.tap("[data-bag-check]");
    await p.tap("[data-remove]");
    await p.waitForSelector("#undoCart .undoRing");
    await p.tap("#undoCart");
    await p.waitForSelector(".backInBag");
    await p.tap(".reviewLink");
    await p.tap("#forFriend");
    for (const [size, state] of [[160, "near"], [180, "end"], [3, "normal"]]) {
      await p.fill("#giftNote", "é".repeat(size));
      await p.waitForSelector(`#noteSize[data-limit=${state}]`);
      assert.equal(await p.innerText("#noteSize span"), size + "/180");
    }
    await p.tap("#forMyself");
    await p.tap("#reserveTest:enabled");
    await p.tap(".orderId summary");
    async function copy(scope) {
      const value = await p.textContent(scope + " code");
      await p.tap(scope + " .copyId");
      await p.waitForSelector(scope + " .idTools[data-copied]");
      assert.equal(await p.evaluate(() => window.copiedValue), value);
    }
    await copy(".orderId");
    await p.evaluate(() => { window.denyCopy = true; });
    await p.tap(".orderId .copyId");
    assert.match(await p.innerText(".orderId .copyStatus"), /thủ công/);
    assert.equal(await p.evaluate(() => getSelection().toString()), await p.textContent(".orderId code"));
    await p.evaluate(() => { window.denyCopy = false; });
    await p.tap("#linkDemo");
    await p.tap("#linkDemo:has-text('Xác nhận')");
    await p.waitForSelector("#myDiscordId");
    await copy(".dmSetting:has(#myDiscordId)");
    await p.goto(lab.url + "/#server-boost?variant=1");
    await p.fill("#boostInvite", "https://bad.invalid");
    await p.tap("#putService");
    await p.waitForSelector(".inviteBox[data-state=error]");
    const invite = "https://discord.gg/test-link";
    let resume;
    const gate = new Promise((done) => { resume = done; });
    await p.route("**/lab", async (route) => {
      await gate;
      await route.continue();
    }, { times: 1 });
    const settled = p.waitForResponse("**/lab");
    try {
      await p.fill("#boostInvite", invite);
      await p.tap("#putService");
      await p.waitForSelector(".inviteBox[data-state=checking]");
      await p.tap(".clearInvite");
    } finally {
      resume();
    }
    await settled;
    await p.waitForSelector(".inviteBox[data-state=idle]");
    assert.equal(await p.locator(".serverProof").count(), 0);
    await p.fill("#boostInvite", invite);
    await p.tap("#putService");
    await p.waitForSelector(".inviteBox[data-state=verified]");
    await p.tap(".clearInvite");
    await p.waitForSelector(".inviteBox[data-state=idle]");
    assert.equal(await p.locator(".serverProof").count(), 0);
    assert.equal(await p.inputValue("#boostInvite"), "");
    assert(await p.isVisible("#boostInvite:focus"));
    await p.fill("#boostInvite", invite);
    await p.tap("#putService");
    await p.waitForSelector(".inviteBox[data-state=verified]");
    await p.tap("#putService");
    await p.waitForSelector(".receipt h2");
    const service = await drawer(p);
    assert.match(await service.innerText(), /2 Boost/);
    assert(!(await service.innerHTML()).includes("test-link"));
    assert(!(await service.innerHTML()).includes("100000000000000000"));
    await dismiss(p);
    await p.close();

    const d = await open(false);
    const empty = await drawer(d, "hover");
    assert.equal(await empty.evaluate((el) => getComputedStyle(el).animationName), "bagSlideIn");
    await empty.locator('a[href="#cart"]').click();
    await d.waitForURL("**/#cart");
    await d.goto(lab.url + "/#");
    await d.click(".surpriseLink");
    await d.click("#pickForm .pickSubmit");
    await d.click("#pickAccept");
    await d.waitForSelector(".cartRow .wrappedGift");
    const surprise = await drawer(d);
    assert(await surprise.locator(".wrappedGift").count());
    assert(!(await surprise.innerHTML()).includes(item.slug));
    assert(!(await surprise.innerHTML()).includes(item.name));
    await dismiss(d);
    await d.click("[data-remove]");
    assert.equal(
      await d.locator("#undoCart circle").first().evaluate((el) => getComputedStyle(el).animationName),
      "undoRun",
    );
    await d.click("#undoCart");
    await d.waitForSelector(".backInBag [data-bag-check]:focus");
    assert.deepEqual(errors, []);
    console.log("PASS preview drawer (keyboard, hover, hold, totals, VI/EN/RU), undo, mystery privacy, gift counter, copy/fallback, Boost verification reset");
  } finally {
    if (browser) await browser.close();
    lab.close();
  }
}
run(process.argv[2] || "Puni.html");
