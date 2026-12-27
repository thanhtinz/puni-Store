const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const { startLab } = require("./lab-server.cjs");
const rows = require("./media-source.cjs").catalog(
  require("./decor-feed.json"),
  require("./catalog.json"),
);
const products = rows.filter(
  (x) =>
    x.collectionSlug === "the-mandalorian-and-grogu" &&
    x.decorType === "BUNDLE",
);
const file = process.argv[2],
  dir = path.dirname(file);
(async () => {
  const lab = await startLab(file, {
    offerFeed: () =>
      products.flatMap((x) =>
        [100, 410].map((cost, i) => ({
          sku: x.slug,
          channel: "route" + i,
          price: 527,
          cost,
          packages: 1,
        })),
      ),
  });
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const errors = [];
    for (const test of ["standalone", "lab"]) {
      const p = await b.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(6500);
      p.on("pageerror", (e) => {
        errors.push(e.message);
        console.error(e.message);
      });
      await p.route("https://**/*", (r) => r.abort());
      await p.addInitScript(
        () =>
          localStorage.getItem("puni-preview-v1") ||
          localStorage.setItem(
            "puni-preview-v1",
            JSON.stringify({
              lang: 0,
              cur: "USD",
              fx: {
                base_code: "USD",
                rates: { VND: 26000, RUB: 90, EUR: 0.8 },
                time_last_update_unix: Math.floor(Date.now() / 1000),
              },
            }),
          ),
      );
      await p.goto(test === "lab" ? lab.url : pathToFileURL(file).href, {
        waitUntil: "domcontentloaded",
      });
      const shot = async (name) =>
        p.screenshot({
          path: path.join(dir, "Puni-Random-" + name + ".jpg"),
          quality: 91,
        });
      if (test === "standalone") {
        await p.click("#burger");
        assert(!/Giỏ hàng/i.test(await p.innerText("#drawer")));
        await p.click("[data-nav='6']");
      } else await p.click(".surpriseLink");
      await p.waitForSelector("#pickForm");
      const choose = (name, value) =>
        p
          .locator('input[name="' + name + '"][value="' + value + '"] + span')
          .click();
      const press = () => p.click("#pickForm .pickSubmit");
      if (test === "standalone") {
        await shot(390);
        for (const [lang, cur] of [
          ["1", "1"],
          ["2", "2"],
          ["0", "3"],
          ["0", "0"],
        ]) {
          await p.click("header summary");
          await p.selectOption("#lang", lang);
          await p.click("header summary");
          await p.selectOption("#cur", cur);
          await p.keyboard.press("Escape");
          await p.waitForSelector(".pickBands label");
          for (const width of [320, 360, 390, 640, 768, 1024, 1366]) {
            await p.setViewportSize({ width, height: 920 });
            assert(
              await p.evaluate(
                () =>
                  document.documentElement.scrollWidth <= innerWidth &&
                  [
                    ...document.querySelectorAll(
                      "#pickForm label span,#pickForm button:not([hidden]),.pickHero h1",
                    ),
                  ].every((el) => el.scrollWidth <= el.clientWidth + 1),
              ),
            );
          }
        }
        await shot(1366);
        await p.setViewportSize({ width: 390, height: 844 });
        await choose("bands", 1);
        assert.equal(await p.locator("input[name=bands]:checked").count(), 2);
        await choose("kinds", "NAMEPLATE");
        await choose("kinds", "FRAME");
        assert.equal(await p.locator("input[name=kinds]:checked").count(), 2);
        await choose("kinds", "");
        await choose("bands", "all");
        await choose("quantity", 10);
        await press();
        await p.waitForSelector("#pickAccept");
        await choose("quantity", 1);
        assert(!(await p.isVisible("#pickAccept")));
        await choose("bands", "all");
        assert(await p.isDisabled("#pickForm .pickSubmit"));
      } else await choose("bands", 0);
      await choose("bands", 3);
      await choose("kinds", "BUNDLE");
      await choose("quantity", 2);
      await p.click("#pickCollections summary");
      await p.fill("#findGroup", "not a collection");
      assert.equal(await p.locator("#pickGroup label:visible").count(), 0);
      await p.fill("#findGroup", "grogu");
      await choose("groups", "the-mandalorian-and-grogu");
      await choose("quantity", 3);
      assert(await p.isDisabled("#pickForm .pickSubmit"));
      await choose("quantity", 2);
      await press();
      await p.waitForSelector("#pickAccept");
      assert.match(await p.innerText(".pickTotal"), /10[,.]54/);
      if (test === "standalone") await shot("total");
      await p.click("#pickAccept");
      await p.waitForSelector(".cartRow");
      const hidden = async () => {
        for (const x of products)
          assert(!(await p.innerText("main")).includes(x.name));
      };
      await hidden();
      assert.equal(await p.locator(".cartRow .wrappedGift").count(), 2);
      assert.equal(await p.innerText(".cartCount"), "2");
      if (test === "standalone") {
        await shot("cart");
        await p.locator("[data-remove]").first().click();
        await hidden();
        await p.click("#undoCart");
        await hidden();
        await p.click("#burger");
        await p.click("[data-nav='6']");
        assert(await p.isDisabled("#pickForm .pickSubmit"));
        await p.click(".headerCart");
        await p.waitForSelector(".cartRow");
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.waitForSelector(".cartRow .wrappedGift");
        await hidden();
      }
      await p.click(".reviewLink");
      await p.waitForSelector("#savePlan");
      await hidden();
      assert.equal(await p.locator(".orderLine .wrappedGift").count(), 2);
      assert(await p.isDisabled("#checkout"));
      if (test === "lab") {
        await p.click("#reserveTest");
        await p.waitForSelector(".record");
        await hidden();
        const manage = () =>
          lab.store.handle({ role: "admin", id: "qa" }, "dashboard");
        const [order] = manage().orders;
        assert.equal(order.total, 1054);
        assert.equal(order.surprises.length, 2);
        lab.store.accept(lab.store.fixtureEvent(order.id, 1054), true);
        assert.equal(manage().stats.profit, 854);
        await p.click("#reloadAccount");
        await p.waitForSelector(".record .orderLine");
        for (const x of products)
          assert((await p.innerText(".record")).includes(x.name));
      } else {
        await p.click("#savePlan");
        await p.waitForSelector(".record");
        await hidden();
        await p.click("[data-repeat]");
        await p.waitForSelector(".cartRow .wrappedGift");
        await hidden();
      }
      await p.close();
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS mobile menu and home, multi-select, limits, groups, 3 languages/4 currencies, 7 widths, hidden gifts, undo, draft, checkout and simulated reveal",
    );
  } finally {
    await b.close();
    lab.close();
  }
})();
