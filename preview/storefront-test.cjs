const { chromium } = require("playwright");
const assert = require("node:assert/strict"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const data = require("./services.json"),
  { validateServices } = require("./import-services.cjs");
const entry = pathToFileURL(process.argv[2]).href,
  out = path.dirname(process.argv[2]);
validateServices(data);
assert.equal(data.length, 12);
assert.equal(data.flatMap((x) => x.variants).length, 14);
assert.equal(data.filter((x) => x.from === null).length, 11);
assert.equal(data.find((x) => x.slug === "server-boost").from, 60);
for (const patch of [
  { slug: "../invalid" },
  { from: -1 },
  { section: "manual-delivery" },
  { delivery: "unknown" },
  { variants: [{ id: 6, name: "test", sellable: true }] },
]) {
  assert.throws(() => validateServices([{ ...data[0], ...patch }]));
}
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
      hasTouch: true,
      isMobile: true,
    });
    const errors = [];
    p.setDefaultTimeout(9000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (r.method() !== "GET") errors.push(r.method());
    });
    await p.route("https://open.er-api.com/**", (r) =>
      r.fulfill({
        json: {
          base_code: "USD",
          time_last_update_unix: Math.floor(Date.now() / 1000),
          rates: { VND: 26000, EUR: 0.9, RUB: 80 },
        },
      }),
    );
    await p.goto(entry, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    const view = async (width) => {
      await p.setViewportSize({ width, height: width < 800 ? 844 : 900 });
      const issue = await p.evaluate(() => {
        if (document.querySelector("header").offsetHeight > 102)
          return "wrapped header";
        if (document.documentElement.scrollWidth > innerWidth)
          return "viewport";
        for (const node of document.querySelectorAll(
          "header,.shopLinks,.shopLinks a,.shopLinks a>span:last-child,.storeDiscovery,.storeCopy,.storeCard,.serviceBody,.servicePage li,.storeHead,#drawer,.menuShop,.storeHero .heroWords,.wideNav,.storeRows,.storeFront .browseHeading",
        )) {
          if (node.offsetWidth && node.scrollWidth > node.clientWidth + 1)
            return (
              node.tagName +
              " " +
              node.className +
              " " +
              node.textContent.slice(0, 42)
            );
        }
        const links = [...document.querySelectorAll("main .shopLinks a")];
        if (
          document.querySelector(
            'a[href*="manual-delivery"],[data-section="manual-delivery"]',
          )
        )
          return "delivery in navigation";
        if (
          links.length &&
          (links.length !== 5 ||
            new Set(links.map((a) => a.getBoundingClientRect().top)).size !== 1)
        )
          return "category row";
        for (const a of links) {
          const label = a.lastElementChild;
          if (
            label.getBoundingClientRect().height >
            parseFloat(getComputedStyle(label).lineHeight) + 1
          )
            return "wrapped " + label.innerText;
          const r = a.getBoundingClientRect();
          if (r.width < 44 || r.height < 44) return "small touch target";
          if (r.left < 0 || r.right > innerWidth + 1) return "clipped category";
        }
        return "";
      });
      assert(!issue, width + " " + issue);
    };
    const photo = async (name, width = 390) => {
      await view(width);
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForFunction(() =>
        [...document.images]
          .filter(
            (i) =>
              i.classList.contains("serviceBrand") ||
              (i.width && i.getBoundingClientRect().top < innerHeight),
          )
          .every((i) => i.naturalWidth > 0),
      );
      await p.screenshot({
        path: path.join(out, "store-" + name + "-" + width + ".jpg"),
        quality: 94,
      });
    };
    const pref = async (key, n) => {
      await p.tap("summary");
      await p.selectOption(key, String(n));
    };
    const open = async (id) => {
      await p.tap('main a[data-section="' + id + '"]');
      await p.waitForURL((u) => u.hash === "#" + id);
      await p.waitForSelector(
        "main [aria-current=page][data-section='" + id + "']",
      );
    };
    const tiles = await p
      .locator("main .shopLinks a")
      .evaluateAll((links) => links.map((a) => a.dataset.section));
    assert.deepEqual(tiles, [
      "boost",
      "nitro",
      "decor",
      "members",
      "engagement",
    ]);
    for (const lang of [1, 2, 0]) {
      await pref("#lang", lang);
      for (const w of [
        320, 360, 390, 430, 640, 768, 820, 952, 1024, 1102, 1366,
      ])
        await view(w);
      await p.tap("#burger");
      assert.deepEqual(
        await p
          .locator("#drawer .shopLinks a")
          .evaluateAll((links) => links.map((a) => a.dataset.section)),
        tiles,
      );
      for (const w of [320, 390, 1366]) await view(w);
      if (lang !== 2)
        assert.equal(
          (await p.innerText('#drawer [data-section="boost"]')).trim(),
          "Server Boost",
        );
      await p.tap("#closeNav");
    }
    await photo("home", 1366);
    await photo("home", 320);
    await photo("home");
    assert.equal(
      await p.locator("main .shopLinks .serviceBrand.loaded").count(),
      2,
    );
    const skySize = await p.evaluate(async () => {
      const img = new Image();
      img.src = getComputedStyle(
        document.querySelector(".storeHero"),
      ).backgroundImage.match(/url\("([^"]+)"\)/)[1];
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    });
    assert.deepEqual(skySize, [2062, 763]);
    await p.fill("#storeSearch", "nitro");
    assert.equal(await p.isVisible(".storeHero"), false);
    await p.tap(".storeDiscovery .clearStore");
    assert(await p.isVisible(".storeHero"));
    assert.equal(
      await p.locator("main .dealLinks a").first().getAttribute("href"),
      "https://punistore.com/flash-sale",
    );
    await p.tap(".storeHero .btn");
    await p.waitForSelector(".storeHead");
    assert.equal(await p.locator(".serviceArt").count(), 12);
    assert.equal(await p.locator(".storeCard").count(), 24);
    assert.equal(
      (await p.innerText(".storeBar h2")).replace(/\D/g, ""),
      "1741",
    );
    await photo("products", 1366);
    await photo("products");
    const search = async (term, expected) => {
      await p.fill("#storeSearch", term);
      assert.equal(await p.locator(".storeCard").count(), expected, term);
    };
    const marks = await p
      .locator(".serviceArt .serviceBrand")
      .evaluateAll((els) => els.map((el) => el.src).sort());
    assert.deepEqual(marks, [
      "https://punistore.com/brand/discord-boost-gem.png",
      "https://punistore.com/brand/discord-nitro-badge.png",
    ]);
    await search("nitro 12 thang", 1);
    await search("nitro", 1);
    await p.tap(".storeSave");
    await p.tap(".storeCard a");
    await p.waitForSelector(".servicePage");
    assert.equal(await p.locator(".servicePage li").count(), 2);
    await photo("nitro");
    await p.goBack();
    await p.waitForSelector("#storeSearch");
    assert.equal(await p.inputValue("#storeSearch"), "nitro");
    await search("thanh vien", 4);
    await search("голосовых", 1);
    await search("12 days bloom", 1);
    await p.tap(".storeCard .storeSave");
    await search("decor", 24);
    await p.click(".loadStore");
    assert.equal(await p.locator(".storeCard").count(), 48);
    await search("<svg/onload=alert(1)>", 0);
    await p.tap(".storeEmpty .clearStore");
    assert.equal(await p.locator(".serviceArt").count(), 12);
    await p.tap("#burger");
    await p.tap('[data-nav="3"]');
    await p.waitForSelector("main .storeCard .frameImg");
    assert.equal(await p.locator(".storeCard").count(), 2);
    assert.equal(await p.locator(".storeCard .serviceArt").count(), 1);
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector(".storeRows");
    assert.equal(await p.locator(".storeCard").count(), 2);
    await p.tap(".storeCard .storeSave");
    assert.equal(await p.locator(".storeCard").count(), 1);
    await p.tap("#burger");
    await p.tap('#drawer [data-section="boost"]');
    await p.waitForSelector(".singleService");
    await photo("boost");
    for (const [currency, code, amount] of [
      [3, "VND", 15600],
      [2, "RUB", 4800],
      [1, "EUR", 54],
      [0, "USD", 60],
    ]) {
      await pref("#cur", currency);
      const price = await p.innerText(".storeCopy b");
      assert(price.includes(code));
      assert.equal(+price.replace(/\D/g, ""), amount);
    }
    for (const section of ["nitro", "members", "engagement", "boost"]) {
      await open(section);
      const rows = data.filter((x) => x.section === section);
      assert.equal(await p.locator(".storeCard").count(), rows.length);
      assert(rows.length > 0);
      for (const w of [320, 390, 768, 1366]) await view(w);
      if (["members", "engagement"].includes(section)) await photo(section);
      for (const row of rows) {
        await p.click('main a[href="#' + row.slug + '"]');
        await p.waitForSelector(".servicePage");
        assert.equal(await p.innerText(".serviceBody h1"), row.name);
        assert.match(
          await p.innerText(".deliveryNote"),
          row.delivery === "automatic" ? /tự động/ : /theo dõi/,
        );
        assert.equal(
          await p.locator(".servicePage li").count(),
          row.variants.length > 1 ? row.variants.length : 0,
        );
        if (row.quantity) {
          const bounds = await p.innerText(".serviceRange strong");
          assert.equal(
            bounds.replace(/\D/g, ""),
            String(row.quantity.min) + row.quantity.max,
          );
        }
        assert.equal(
          await p.getAttribute(".serviceLink", "href"),
          "https://punistore.com/product/" +
            row.slug +
            "?variant=" +
            row.variants[0].id,
        );
        assert.equal(await p.locator("#add,#checkout,[data-quick]").count(), 0);
        assert.equal(await p.innerText(".cartCount"), "0");
        if (row.from === null)
          assert.equal(await p.innerText(".serviceBody h2"), "Liên hệ");
        await view(320);
        await view(390);
        if (row.slug === "server-boost") await photo("detail");
        await p.goBack();
        await p.waitForSelector("main .shopLinks");
      }
    }
    await p.tap("#burger");
    await p.tap('[data-nav="4"]');
    await p.waitForSelector(".storeRows");
    assert.equal(await p.locator(".storeCard").count(), 6);
    await p.route("https://punistore.com/brand/**", (r) => r.abort());
    await p.goto(pathToFileURL(path.join(out, "Puni-products.html")).href, {
      waitUntil: "domcontentloaded",
    });
    await p.waitForSelector(".serviceArt");
    await p.waitForFunction(
      () => !document.querySelector("main .serviceBrand"),
    );
    assert(await p.isVisible("main [data-section=boost] svg"));
    assert.deepEqual(errors, []);
    console.log(
      "PASS 5 sections, 12 services, 14 packages, product links, currencies, languages, search, shared favorites, recent, fallback art",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
