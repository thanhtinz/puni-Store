// Fake upstreams only, including the opt-in supplier quote.
const { chromium } = require("playwright");
const { mock, command } = require("./discord-test.cjs");
const { startDiscord } = require("./discord-server.cjs");
const assert = require("node:assert/strict");
async function run() {
  const m = mock(),
    s = await startDiscord(process.argv[2], { feed: m.feed }),
    b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({ viewport: { width: 320, height: 820 } });
    p.setDefaultTimeout(9000);
    const errors = [];
    const privateInfo =
      /subsavr|veyraboosts|providerOpen|available_boosts|supplier|nhà cung cấp|nguồn hàng|kho có hàng|fake-private|unit_eur_cents|поставщик/i;
    p.on("request", (r) => {
      if (privateInfo.test(r.url())) errors.push("unapproved origin");
    });
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 90)));
    await p.route("**/*", (r) =>
      r
        .request()
        .url()
        .startsWith(s.url + "/")
        ? r.continue()
        : r.abort(),
    );
    await p.goto(s.url + "/#server-boost?variant=1", {
      waitUntil: "domcontentloaded",
    });
    await p.fill("#boostQuantity", "6");
    await p.fill("#boostInvite", command.link);
    await p.click("[data-sync-feed]");
    await p.waitForFunction(
      () => document.querySelector("[data-sync-feed]")?.disabled === false,
    );
    assert(!privateInfo.test(await p.content()));
    assert.equal(await p.inputValue("#boostQuantity"), "6");
    assert.equal(await p.inputValue("#boostInvite"), command.link);
    await p.click("#putService");
    await p.waitForSelector(".serverProof");
    assert.equal(m.stats().posts, 0);
    await p.check("#quoteOpt");
    assert.equal(await p.locator(".serverProof").count(), 0);
    await p.click("#putService");
    await p.waitForSelector(".serverProof");
    assert.match(await p.innerText(".serverProof"), /Đã kiểm tra báo giá/);
    assert.match(await p.innerText(".serverBill b"), /1,95/);
    assert.equal(m.stats().posts, 1);
    assert.equal(await p.locator(".serverProof script").count(), 0);
    await p.fill("#boostQuantity", "10");
    await p.click("#putService");
    await p.waitForSelector("#boostResult.issue");
    assert.equal(m.stats().posts, 1);
    await p.fill("#boostQuantity", "6");
    await p.click("#putService");
    await p.waitForSelector(".serverProof");
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.click("#putService");
    await p.waitForSelector(".cartRow");
    assert.match(await p.innerText(".cartRow"), /1,95/);
    assert(
      !JSON.stringify(await p.evaluate(() => ({ ...localStorage }))).includes(
        "check-qa",
      ),
    );
    await p.goto(s.url + "/#discord-nitro?variant=6");
    await p.waitForSelector(".servicePriceLine");
    assert.match(await p.innerText(".servicePriceLine"), /Cần cập nhật/);
    await p.goto(
      s.url + "/#decor-" + require("./catalog.json")[0].slug.slice(6),
    );
    await p.waitForSelector(".priceLine");
    assert(!privateInfo.test(await p.content()));
    await p.goto(s.url + "/#decor-custom:774cda96ef61ca8e");
    await p.waitForFunction(() =>
      Array.from(document.images).some(
        (img) =>
          img.src.includes("/art/random-decor-") && img.naturalWidth === 1280,
      ),
    );
    for (const lang of [2, 1, 0]) {
      await p.goto(s.url + "/#server-boost?variant=1");
      if (!(await p.locator("details[open]").count())) await p.click("summary");
      await p.selectOption("#lang", String(lang));
      assert(!privateInfo.test(await p.content()));
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }

    assert.deepEqual(errors, []);
    console.log(
      "PASS opt-in quote UI, preserved inputs, rejection, escaped name, retail price, customer privacy across locales and local artwork",
    );
  } finally {
    await b.close();
    s.close();
  }
}
run().catch((e) => {
  console.error(e.stack.slice(0, 540));
  process.exitCode = 1;
});
