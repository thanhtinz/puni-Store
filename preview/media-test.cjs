const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const { catalog, sourceMedia, banner, types } = require("./media-source.cjs");
const feed = require("./media-source.cjs").mergeRelease(
  require("./decor-feed.json"),
);
const rows = catalog(feed, require("./catalog.json"), false);
const sku = (s) => rows.find((x) => x.decorSku === s);
const bySlug = new Map(rows.map((x) => [x.slug, x]));
const frameSpecs = require("./frame-spec.json");
const assets = (x) =>
  x.decorType === "FRAME"
    ? frameSpecs[x.decorSku].layers.map(
        (l) =>
          "https://cdn.discordapp.com/media/v1/collectibles-shop/" +
          x.decorSku +
          "/" +
          l.id +
          "/static",
      )
    : [x.imageUrl];
const root = path.dirname(process.argv[2]);
const nameplate = sku("1541529803809755246");
assert.equal(nameplate.decorType, "NAMEPLATE");
assert.notEqual(sku("1352407446391492660").imageUrl, nameplate.imageUrl);
assert.equal(
  sourceMedia({ id: nameplate.decorSku, type: "nameplate", image_url: null }),
  nameplate.imageUrl,
);
assert.equal(
  sourceMedia({
    id: "1234567812345678",
    type: "nameplate",
    image_url: nameplate.imageUrl,
  }),
  null,
);
assert.equal(
  sourceMedia({ ...nameplate, slug: "decor-1234567812345678" }),
  null,
);
assert.equal(
  sourceMedia({ ...nameplate, decorType: "AVATAR_DECORATION" }),
  null,
);
assert.equal(
  banner("https://cdn.discordapp.com.fake/assets/content/" + "f".repeat(64)),
  null,
);
assert.equal(banner(nameplate.imageUrl), null);
for (const x of rows) assert.equal(sourceMedia(x), x.imageUrl);
assert.equal(rows.length, 1747);
const release = require("./decor-release.json"),
  { mergeRelease } = require("./media-source.cjs");
assert.deepEqual(mergeRelease(feed), feed);
assert.equal(
  new Set(rows.filter((x) => x.latest).map((x) => x.imageUrl)).size,
  18,
);
assert.equal(feed.collections.length, 100);
assert.equal(
  rows.filter(
    (x) =>
      x.upcoming &&
      x.variants[0].sellPriceUsdCents === null &&
      x.variants[0].id === null,
  ).length,
  16,
);
assert.throws(() =>
  mergeRelease(require("./decor-feed.json"), [release[0], release[0]]),
);
const wrong = structuredClone(release);
wrong[0].items[2].imageUrl = wrong[0].items[3].imageUrl;
assert.throws(() => mergeRelease(require("./decor-feed.json"), wrong));
const priced = rows.filter((x) => !x.upcoming);
assert.equal(priced.length, 1731);
assert.equal(new Set(priced.map((x) => x.variants[0].id)).size, priced.length);
assert.equal(feed.collections.filter((x) => x.bannerUrl).length, 99);
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    const errors = [];
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (r.method() !== "GET") errors.push(r.method());
    });
    await p.route("https://open.er-api.com/**", (r) => r.abort());
    const view = async (width) => {
      await p.setViewportSize({ width, height: width < 800 ? 844 : 900 });
      assert(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [
              ...document.querySelectorAll(
                ".kindTabs button,.cartRow,.frameBar,.studio,.grid article",
              ),
            ].every((x) => x.clientWidth >= x.scrollWidth - 1),
        ),
        "layout " + width,
      );
    };
    const shot = async (name, width) => {
      await view(width);
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(160);
      await p.screenshot({
        path: path.join(root, "decor-" + name + "-" + width + ".jpg"),
        quality: 93,
      });
    };
    await p.goto(pathToFileURL(process.argv[2]).href, {
      waitUntil: "domcontentloaded",
    });
    await p.click(".seeGroups");
    const covers = await p
      .locator(".groupResults .groupCard")
      .evaluateAll((cards) =>
        cards.map((c) => [
          c.dataset.collection,
          c.querySelector("img")?.getAttribute("src") ?? null,
        ]),
      );
    assert.deepEqual(
      Object.fromEntries(covers),
      Object.fromEntries(feed.collections.map((c) => [c.slug, c.bannerUrl])),
    );
    for (let w of [320, 390, 820, 1366]) {
      await view(w);
      assert(
        await p.evaluate(() => {
          const cards = [
            ...document.querySelectorAll(".groupResults .groupCard"),
          ].map((c) => c.getBoundingClientRect());
          return cards.every(
            (c, i) =>
              !i ||
              c.top === cards[i - 1].top ||
              c.top >= cards[i - 1].bottom - 1,
          );
        }),
        "cover clipping " + w,
      );
    }
    await p.click(".closeGroups");
    await p.click('[data-collection="12-days-of-discord"]');
    await p.waitForSelector(".catalogPage");
    assert.equal(await p.innerText("#count"), "20");
    await p.waitForFunction(() =>
      [...document.querySelectorAll(".grid article")]
        .slice(0, 8)
        .every(
          (a) => a.querySelector(".frameImg,.sourceArt")?.naturalWidth > 0,
        ),
    );
    await shot("mix", 1366);
    const selected = [];
    for (const [n, t] of Object.values(types).entries()) {
      await p.click('[data-kind="' + t + '"]');
      const matches = rows.filter(
        (x) => x.collectionSlug === "12-days-of-discord" && x.decorType === t,
      );
      assert.equal(await p.innerText("#count"), String(matches.length));
      await p.waitForFunction(() =>
        [...document.querySelectorAll(".grid article")].every(
          (a) =>
            a.querySelector(".frameImg,.sourceArt") &&
            [...a.querySelectorAll("img")].every((i) => i.naturalWidth > 0),
        ),
      );
      const urls = await p
        .locator(".grid article")
        .evaluateAll((cards) =>
          cards.map((a) => [
            a.querySelector("a").hash.slice(1),
            Array.from(
              a.querySelectorAll(".frameImg,.sourceArt"),
              (i) => i.src,
            ),
          ]),
        );
      for (const [slug, url] of urls) {
        assert.equal(bySlug.get(slug).decorType, t);
        assert.deepEqual(assets(bySlug.get(slug)), url);
      }
      for (const w of [320, 390, 1366]) await view(w);
      await shot(t, 390);
      await p.click("article a");
      await p.waitForSelector(".studio");
      const item = bySlug.get(urls[0][0]);
      selected.push(item);
      assert.deepEqual(
        await p
          .locator(".frameStage img.overlay,.frameStage img.sourceArt")
          .evaluateAll((els) => els.map((x) => x.src)),
        assets(item),
      );
      if (n)
        assert.equal(
          await p
            .locator(
              ".studio .portrait,.studio #photo,.studio #match,.studio .viewModes",
            )
            .count(),
          0,
        );
      await p.click("#zoom");
      assert.deepEqual(
        await p
          .locator("#zoomView .overlay,#zoomView .sourceArt")
          .evaluateAll((els) => els.map((x) => x.src)),
        assets(item),
      );
      await p.keyboard.press("Escape");
      await shot("detail-" + t, 390);
      await p.click("#add");
      await p.waitForSelector(".cartRow");
      assert.equal(await p.locator(".cartRow").count(), selected.length);
      assert.equal(await p.locator("#compareCart").count(), 0);
      assert(await p.isDisabled("#checkout"));
      for (const w of [320, 390, 1366]) await view(w);
      if (n < 4) {
        await p.click('main a[href="#catalog"]');
        await p.waitForSelector(".catalogPage");
      }
    }
    assert.deepEqual(
      await p
        .locator(".cartRow .overlay,.cartRow .sourceArt")
        .evaluateAll((els) => els.map((i) => i.src)),
      selected.flatMap(assets),
    );
    await shot("cart", 1366);
    await p.click('.wideNav [data-browse="catalog"]');
    await p.fill(".tools input", "Buffering...");
    await p.waitForFunction(() =>
      [...document.querySelectorAll(".grid article")].every(
        (a) => a.querySelector(".frameImg,.sourceArt")?.naturalWidth > 0,
      ),
    );
    await countKinds();
    async function countKinds() {
      const kinds = await p
        .locator(".grid article")
        .evaluateAll((els) => els.map((el) => el.dataset.productKind));
      assert.deepEqual(kinds.sort(), [
        "AVATAR_DECORATION",
        "BUNDLE",
        "NAMEPLATE",
      ]);
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS 1747 SKUs, 99 banners + custom, 5 types: catalog, detail, zoom, cart; duplicate names and cross-type rejection",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
