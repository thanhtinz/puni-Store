const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const assert = require("node:assert/strict");
const { startLab } = require("./lab-server.cjs");
const { catalog } = require("./media-source.cjs");
const file = process.argv[2],
  out = path.dirname(file);
const products = catalog(
  require("./decor-feed.json"),
  require("./catalog.json"),
);
const item = products.find((x) => x.name === "Frost Bloom");
const pick = products
  .filter(
    (x) =>
      x.variants[0].sellPriceUsdCents > 0 &&
      x.variants[0].sellPriceUsdCents < 200,
  )
  .slice(0, 10);
async function run() {
  const lab = await startLab(file, {
    admin: true,
    offerFeed: () =>
      [item, ...pick].map((x) => ({
        sku: x.slug,
        price: x.variants[0].sellPriceUsdCents,
        cost: 50,
        packages: 4,
      })),
  });
  const browser = await chromium.launch({ channel: "msedge" });
  const errors = [];
  try {
    const page = async (width = 390) => {
      const p = await browser.newPage({
        viewport: { width, height: 844 },
        reducedMotion: "reduce",
        hasTouch: true,
        isMobile: true,
      });
      p.setDefaultTimeout(8500);
      await p.route("https://**/*", (r) =>
        process.argv.includes("--images") &&
        r.request().resourceType() === "image" &&
        new URL(r.request().url()).hostname === "cdn.discordapp.com"
          ? r.continue()
          : r.abort(),
      );
      p.on("pageerror", (e) => errors.push(e.message.slice(0, 80)));
      return p;
    };
    const shot = async (p, n) =>
      p.screenshot({
        path: path.join(out, "Puni-Gift-" + n + ".jpg"),
        quality: 94,
      });
    const check = async (p) => {
      for (const w of [320, 360, 390, 768, 1024, 1366]) {
        await p.setViewportSize({ width: w, height: 844 });
        assert(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              [
                ...document.querySelectorAll(
                  "header,.giftEditor,.giftPaper,.giftModes button,.giftAddress,.giftInbox,.giftAction",
                ),
              ].every((x) => x.scrollWidth <= x.clientWidth + 1),
          ),
          "Layout " + w,
        );
        const layout = await p.evaluate(() => {
          const controls = [
            "#burger",
            ".logo",
            "#themeBtn",
            "header summary",
            ".headerCart",
            "#headerAccount",
          ].map((s) => document.querySelector(s).getBoundingClientRect());
          return controls.every(
            (b, i) =>
              b.width >= 30 &&
              b.height >= 32 &&
              b.left >= 0 &&
              b.right <= innerWidth &&
              (!i || b.left >= controls[i - 1].right - 1),
          );
        });
        assert(layout, "Header " + w);
      }
      await p.setViewportSize({ width: 390, height: 844 });
    };
    const view = await page();
    await view.goto(pathToFileURL(path.join(out, "Puni-detail.html")).href, {
      waitUntil: "domcontentloaded",
    });
    await view.waitForSelector("#giveProduct");
    await check(view);
    await view.click("#themeBtn");
    await view.waitForSelector("html[data-theme=dark]");
    assert.equal(
      await view.getAttribute("#themeBtn", "title"),
      "Chế độ sáng",
    );
    assert.equal(await view.getAttribute("#themeBtn","aria-checked"),"true");
    await view.reload({ waitUntil: "domcontentloaded" });
    await view.waitForSelector("html[data-theme=dark] #themeBtn");
    await shot(view, "header-dark");
    await view.click("#themeBtn");
    await view.waitForSelector("html[data-theme=light]");
    await shot(view, "header-light");
    await view.locator("#giveProduct").scrollIntoViewIfNeeded();
    await shot(view, "detail");
    await view.click("#giveProduct");
    await view.waitForSelector("#giftTo");
    assert(await view.isDisabled("#savePlan"));
    await view.fill("#giftDiscordId", "123");
    assert(await view.isDisabled("#savePlan"));
    await view.fill("#giftDiscordId", "800000000000000001");
    await view.fill("#giftTo", "Mây");
    await view.fill("#giftNote", "Chúc cậu sinh nhật vui vẻ! 💜");
    await view.click('[data-artwork="rose"]:is(span)');
    await view.evaluate(() => {
      document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    await shot(view, "390");
    assert((await view.locator(".giftPaper svg").boundingBox()).width > 55);
    await view.setViewportSize({ width: 1366, height: 940 });
    await shot(view, "1366");
    assert.equal(await view.getAttribute(".giftPaper", "data-artwork"), "rose");
    for (const lang of ["1", "2", "0"]) {
      await view.click("header summary");
      await view.selectOption("#lang", lang);
      assert.equal(await view.inputValue("#giftTo"), "Mây");
      await check(view);
    }
    const unsafe = "<img src=x onerror=alert(1)> & <a>name</a>";
    await view.fill("#giftNote", unsafe);
    assert.equal(await view.innerText("#cardPreview p"), unsafe);
    assert.equal(
      await view.locator("#cardPreview img,#cardPreview a").count(),
      0,
    );
    await view.click("#savePlan");
    await view.waitForSelector(".record .giftPaper");
    assert(
      !(
        await view.evaluate(() => localStorage.getItem("puni-preview-v1"))
      ).includes("Mây"),
    );
    assert.equal(await view.locator("[data-issue-gift]").count(), 0);
    await view.click("[data-repeat]");
    assert.equal(await view.inputValue("#giftNote"), unsafe);
    await view.click("#forMyself");
    assert.equal(await view.locator("#giftTo").count(), 0);
    await view.click(".headerCart");
    await view.locator("#giveBasket").scrollIntoViewIfNeeded();
    await shot(view, "basket");
    await view.click("#giveBasket");
    assert.equal(await view.inputValue("#giftTo"), "");
    await view.close();
    const buyer = await page(),
      friend = await page(),
      admin = await page(1280);
    await friend.goto(lab.url, { waitUntil: "domcontentloaded" });
    await friend.click("#headerAccount");
    await friend.click("#linkDemo");
    await friend.click("#linkDemo:has-text('Xác nhận')");
    const id = await friend.innerText("#myDiscordId");
    assert.equal(await friend.isChecked("#allowGiftDm"), false);
    await buyer.goto(lab.url, { waitUntil: "domcontentloaded" });
    await buyer.click(".surpriseLink");
    await buyer.click("#pickUnits label:nth-child(2) span");
    await buyer.click("#pickForm .pickSubmit");
    await buyer.click("#giveRandom");
    await buyer.waitForSelector("#giftTo");
    assert.equal(await buyer.locator(".orderLine .wrappedGift").count(), 2);
    assert(await buyer.isDisabled("#reserveTest"));
    await buyer.fill("#giftTo", "An");
    await buyer.fill("#giftNote", "Tặng bạn một chút niềm vui ✨");
    await buyer.fill("#giftDiscordId", id);
    await buyer.click("#checkRecipient");
    await buyer.waitForSelector("#recipientResult:has-text('Chưa thể gửi')");
    assert(await buyer.isDisabled("#reserveTest"));
    await friend.check("#allowGiftDm");
    await friend.waitForSelector("#dmFeedback:has-text('Đã bật')");
    await buyer.click("#checkRecipient");
    await buyer.waitForSelector("#recipientResult[data-ready=true]");
    await buyer.fill("#giftDiscordId", id.slice(0, -1));
    assert(await buyer.isDisabled("#reserveTest"));
    await buyer.fill("#giftDiscordId", id);
    await buyer.click("#checkRecipient");
    await buyer.waitForSelector("#recipientResult[data-ready=true]");
    await check(buyer);
    await buyer.click("#reserveTest");
    await buyer.waitForSelector(".progressTrack[data-state=reserved]");
    assert.equal(await buyer.locator("[data-issue-gift]").count(), 0);
    assert.equal(await buyer.locator(".record .orderLine").count(), 0);
    await friend.uncheck("#allowGiftDm");
    await friend.waitForSelector("#dmFeedback:has-text('Đã tắt')");
    await admin.goto(lab.url + "/admin", { waitUntil: "domcontentloaded" });
    await admin.click('[data-op="auto"]');
    await admin.waitForSelector("#orderList :text('Đã giao thử')");
    assert(!(await admin.innerText("body")).includes("một chút niềm vui"));
    await buyer.click("#reloadAccount");
    await buyer.waitForSelector(".giftRecord[data-dm=blocked]");
    assert.equal(
      await buyer.locator(".progressTrack[data-state=delivered]").count(),
      0,
    );
    await friend.check("#allowGiftDm");
    await friend.waitForSelector("#dmFeedback:has-text('Đã bật')");
    await buyer.click("[data-retry-dm]");
    await buyer.waitForSelector(".giftRecord[data-dm=sent]");
    assert.equal(await buyer.locator("[data-retry-dm]").count(), 0);
    assert(!(await buyer.innerText(".record")).includes(id));
    assert(
      !(await buyer.evaluate(() => JSON.stringify(localStorage))).includes(id),
    );
    assert.equal(
      await buyer.locator("[data-issue-gift],#giftCode,#openGift").count(),
      0,
    );
    await check(buyer);
    await friend.click("#reloadAccount");
    await friend.waitForSelector(".receivedGift");
    assert.equal(await friend.locator(".receivedGift a").count(), 2);
    assert.equal(
      await friend.innerText(".receivedGift .giftPaper p"),
      "Tặng bạn một chút niềm vui ✨",
    );
    assert.equal(await friend.locator(".record").count(), 0);
    await friend.click("#themeBtn");
    await check(friend);
    await friend
      .locator(".giftInbox")
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
    if (process.argv.includes("--images"))
      await friend.waitForFunction(() =>
        [...document.querySelectorAll(".receivedGift img.overlay")].every(
          (el) => el.complete,
        ),
      );
    assert.equal(
      await friend.evaluate(
        () =>
          getComputedStyle(document.querySelector("header")).backgroundColor ===
          getComputedStyle(document.body).backgroundColor,
      ),
      true,
    );
    await shot(friend, "inbox");
    await friend.reload({ waitUntil: "domcontentloaded" });
    await friend.waitForSelector(".receivedGift");
    assert.equal(await friend.locator(".receivedGift").count(), 1);
    assert.equal(await friend.locator("#openGift,#giftCode").count(), 0);
    await friend.uncheck("#allowGiftDm");
    await friend.waitForSelector("#dmFeedback:has-text('Đã tắt')");
    assert.deepEqual(errors, []);
    console.log(
      "PASS detail, basket & random gifting, escaping, drafts, buyer/admin/recipient, DM consent & delivery, header theme persistence, 3 locales and 6 widths",
    );
  } finally {
    await browser.close();
    lab.close();
  }
}
run();
