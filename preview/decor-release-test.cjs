const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const release = require("./decor-release.json").flatMap((x) => x.items);
const [bundle, , avatar] = release,
  ilu = release.find((x) => x.name.endsWith("· Ilu"));
const output = path.dirname(process.argv[2]);
const url = pathToFileURL(process.argv[2]).href;
const sku = (id) => 'a[href="#decor-' + id + '"]';
async function run() {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
      viewport: { width: 390, height: 844 },
    });
    p.setDefaultTimeout(12000);
    const issues = [];
    p.on("pageerror", (e) => issues.push(e.message));
    await p.route("**/*", (r) => {
      const req = r.request(),
        u = new URL(req.url());
      if (req.method() !== "GET") issues.push(req.method());
      if (u.origin === "https://open.er-api.com")
        return r.fulfill({
          json: {
            base_code: "USD",
            time_last_update_unix: Math.floor(Date.now() / 1000),
            rates: { VND: 26000, EUR: 0.9, RUB: 80 },
          },
        });
      if (
        u.protocol === "file:" ||
        (req.resourceType() === "image" &&
          ["https://cdn.discordapp.com", "https://punistore.com"].includes(
            u.origin,
          ))
      )
        return r.continue();
      issues.push("Unexpected host");
      return r.abort();
    });
    const shot = async (tag) => {
      await p.screenshot({
        path: path.join(output, "Puni-Release-" + tag + ".jpg"),
        quality: 92,
      });
    };
    await p.goto(url, { waitUntil: "domcontentloaded" });
    await p.click('main a[href="#new-decor"]');
    await p.waitForSelector(".latestPage");
    assert.equal(await p.innerText("#count"), "18");
    assert.equal(await p.locator("#col option").count(), 5);
    assert.equal(await p.locator("#budget option").count(), 2);
    assert.equal(await p.locator(".grid .buyFrame:visible").count(), 2);
    assert.equal(await p.locator(".kindTabs button").count(), 5);
    const imgs = await p.evaluate(async () => {
      const pics = [
        ...document.querySelectorAll(
          ".grid article img.frameImg,.grid article img.sourceArt",
        ),
      ];
      await Promise.all(
        pics.map(async (img) => {
          img.loading = "eager";
          await img.decode();
        }),
      );
      return pics.map((i) => i.getAttribute("src"));
    });
    assert.deepEqual(imgs.sort(), release.map((x) => x.imageUrl).sort());
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    const pref = async (key, n) => {
      await p.click("summary");
      await p.selectOption("#" + key, String(n));
    };
    await pref("cur", 3);
    for (const locale of [2, 1, 0]) {
      await pref("lang", locale);
      for (const width of [320, 360, 390, 430, 640, 690, 820, 1024, 1366]) {
        await p.setViewportSize({ width, height: 850 });
        const fail = await p.evaluate(() => {
          const result = [];
          if (document.documentElement.scrollWidth > innerWidth + 1)
            result.push("page");
          for (const node of document.querySelectorAll(
            ".grid article,.grid .info,.grid .info b,.grid .info strong,.kindTabs button,.viewActions,.browseHeading,.tools,.compactKind,.viewActions>a",
          )) {
            if (node.clientWidth && node.scrollWidth > node.clientWidth + 2)
              result.push(node.className || node.tagName);
          }
          return result;
        });
        assert.deepEqual(
          fail,
          [],
          locale + " @ " + width + " " + fail.join(" "),
        );
        if (width === 390 && !locale) await shot("390");
      }
    }
    await p.selectOption("#sort", "1");
    assert.equal(
      await p.locator(".grid a").first().getAttribute("href"),
      "#decor-" + release.at(-2).sku,
    );
    await p.selectOption("#budget", "1");
    assert.equal(await p.innerText("#count"), "2");
    assert.match(
      await p.locator(".info b").first().innerText(),
      /137\.020\s*VND/,
    );
    await p.selectOption("#budget", "0");
    await p.selectOption("#sort", "0");
    await p.selectOption("#col", { label: "Avatar" });
    assert.equal(await p.innerText("#count"), "14");
    await p.locator(".collectionCover img").evaluate((img) => img.decode());
    assert.equal(
      await p.getAttribute(".collectionCover img", "src"),
      require("./decor-release.json")[0].bannerUrl,
    );
    await p.evaluate(() => scrollTo(0, 0));
    await shot("Avatar-1366");
    await p.setViewportSize({ width: 390, height: 844 });
    await shot("Avatar-390");
    await p.click('[data-kind="NAMEPLATE"]');
    assert.equal(await p.innerText("#count"), "3");
    await p.fill(".tools input", "pandoran");
    assert.equal(await p.innerText("#count"), "2");
    await p
      .locator(".grid article")
      .filter({ hasText: "Ilu" })
      .locator(".peek")
      .click();
    assert.equal(await p.locator("#quickAdd").count(), 0);
    await p.click("#quickView a");
    await p.waitForSelector(".studio");
    assert.equal(await p.innerText(".studio h1"), "Pandoran Seas");
    assert.equal(await p.innerText(".stylePicker [aria-current]"), "Ilu");
    await p.click(".stylePicker a:not([aria-current])");
    assert.equal(await p.innerText(".stylePicker [aria-current]"), "Squid");
    assert(
      p
        .url()
        .endsWith("#decor-" + release.find((x) => x.style === "Squid").sku),
    );
    await p.click(".stylePicker a:not([aria-current])");
    assert.equal(await p.innerText(".stylePicker [aria-current]"), "Ilu");
    assert(p.url().endsWith("#decor-" + ilu.sku));
    assert.equal(
      await p.locator("#add,#checkDecor,.shopLink,#stickBuy").count(),
      0,
    );
    await p.click(".watchProduct");
    assert.equal(await p.getAttribute(".watchProduct", "aria-pressed"), "true");
    await p.click("#love");
    await p.click(".trail a");
    await p.waitForSelector(".latestPage");
    assert.equal(await p.innerText("#count"), "2");
    assert.equal(await p.inputValue(".tools input"), "pandoran");
    await p.click(".newToggle");
    await p.waitForSelector(".catalogPage:not(.latestPage)");
    assert.equal(await p.innerText("#count"), "1747");
    await p.fill(".tools input", avatar.sku);
    await p.click(".grid " + sku(avatar.sku));
    await p.click("#match");
    await p.waitForSelector(".choice");
    assert.equal(await p.locator("#addSelection").count(), 0);
    await p.evaluate((key) => {
      localStorage.setItem("puni-preview-v1", JSON.stringify({ cart: [key] }));
    }, "decor-" + bundle.sku);
    await p.goto(pathToFileURL(path.join(output, "Puni-Decor-Moi.html")).href, {
      waitUntil: "domcontentloaded",
    });
    await p.waitForSelector(".latestPage");
    assert.equal(await p.innerText(".cartCount"), "0");
    await p.click(".grid " + sku(release.at(-2).sku));
    await p.click("#add");
    await p.waitForSelector(".cartRow");
    assert.match(await p.innerText(".cartRow"), /Mando Bundle/);
    assert(await p.isDisabled("#checkout"));
    assert.deepEqual(issues, []);
    console.log(
      "PASS 18 Discord assets, 4 collections, 27 layouts, variants, price filtering and conversion, wishlist, back navigation, quick preview, compare, restored basket and checkout protection",
    );
  } finally {
    await b.close();
  }
}
run().catch((e) => {
  console.error(e.stack.slice(0, 680));
  process.exitCode = 1;
});
