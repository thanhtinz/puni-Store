// Exercise the storefront from the catalog, including the mobile cart counter.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const products = require("./catalog.json");
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    p.setDefaultTimeout(6500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (r.method() !== "GET") errors.push(r.method());
    });
    await p.route("https://open.er-api.com/**", (r) =>
      r.fulfill({
        json: {
          base_code: "USD",
          time_last_update_unix: Math.floor(Date.now() / 1000),
          rates: { EUR: 0.91, RUB: 82, VND: 26125 },
        },
      }),
    );
    const url = pathToFileURL(process.argv[2]).href;
    await p.goto(url, { waitUntil: "domcontentloaded" });
    const counter = async (n, label = "Giỏ hàng") => {
      // A touch event may finish before the browser dispatches its click.
      // Observe the visible counter without retrying the shopping action.
      await p.waitForFunction(
        (expected) =>
          document.querySelector("header .cartCount")?.textContent === expected,
        String(n),
      );
      const button = p.locator("header .headerCart");
      assert.equal(
        await button.getAttribute("aria-label"),
        label + " (" + n + ")",
      );
      assert.equal(await button.innerText(), String(n));
      const icon = await button.locator("svg").boundingBox();
      const badge = await button.locator(".cartCount").boundingBox();
      assert(
        badge.y >= 0 &&
          badge.y < icon.y &&
          badge.x + badge.width <= p.viewportSize().width,
      );
      assert(badge.x + badge.width / 2 > icon.x + icon.width / 2);
      assert(badge.y + badge.height < icon.y + icon.height / 2);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    };
    await p.waitForSelector("#cur option:nth-child(4)", { state: "attached" });
    await counter(0);
    await p.click(".hero a.btn");
    await p.waitForSelector(".storeHead");
    await p.fill("input[type=search]", "Frost Bloom");
    await p.click("article a");
    await p.waitForSelector(".studio");
    const sample = products.find((x) => x.name === "Frost Bloom");
    const group = products.filter(
      (x) => x.collectionName === sample.collectionName,
    );
    const next = group[(group.indexOf(sample) + 1) % group.length];
    await p.tap('[data-only-mode="true"]');
    assert(!(await p.isVisible(".frameStage .portrait")));
    await p.click("#zoom");
    assert(await p.isVisible("#zoomView .overlay"));
    assert(!(await p.isVisible("#zoomView .portrait")));
    await p.keyboard.press("ArrowRight");
    assert.equal(await p.innerText("h1"), sample.name);
    await p.keyboard.press("Escape");
    await p.click('[data-step="1"]');
    await p.waitForSelector('a[href="#' + sample.slug + '"][data-step="-1"]');
    assert.equal(await p.innerText("h1"), next.name);
    assert(!(await p.isVisible(".frameStage .portrait")));
    await p.keyboard.press("ArrowLeft");
    await p.waitForFunction(
      (name) => document.querySelector("h1")?.textContent === name,
      sample.name,
    );
    await p.tap('[data-only-mode="false"]');
    // Edge touch events can return before the synthetic click. Observe both the state and the result.
    await p.waitForSelector('[data-only-mode="false"][aria-pressed="true"]');
    assert(await p.isVisible(".frameStage .portrait"));
    const touch = await p.context().newCDPSession(p);
    const { x, y, width, height } = await p
      .locator(".frameStage")
      .boundingBox();
    for (const [type, fraction] of [
      ["touchStart", 0.7],
      ["touchMove", 0.48],
      ["touchMove", 0.28],
      ["touchEnd", 0],
    ]) {
      // Release after the drag has stopped. A zero-duration scripted flick
      // can cause Edge to suppress the next independent tap as a fling stop.
      if (type !== "touchStart")
        await p.waitForTimeout(type === "touchEnd" ? 140 : 55);
      await touch.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: fraction
          ? [{ x: x + fraction * width, y: y + height / 2 }]
          : [],
      });
    }
    await p.waitForFunction(
      (name) => document.querySelector("h1")?.textContent === name,
      next.name,
    );
    await counter(0);
    // The first quick-add button starts below the phone viewport. Scroll
    // through the shelf like a shopper before sending the next gesture.
    await p.locator(".shelf").evaluate(
      (el) =>
        new Promise((resolve) => {
          if (el.getBoundingClientRect().bottom <= innerHeight)
            return resolve();
          document.addEventListener("scrollend", () => resolve(), {
            once: true,
          });
          el.scrollIntoView({ block: "center", behavior: "smooth" });
        }),
    );
    await p.waitForFunction(() => {
      const r = document.querySelector(".quickCart").getBoundingClientRect();
      return (
        r.top >
          document.querySelector("header").getBoundingClientRect().bottom &&
        r.bottom < innerHeight
      );
    });
    // Allow the compositor to settle after the smooth scroll.
    await p.waitForTimeout(150);
    await p.tap(".quickCart");
    await counter(1);
    assert.equal(await p.innerText("h1"), next.name);
    await p.tap(".quickCart:not(.inBag)");
    await counter(2);
    await p.tap("header .headerCart");
    await p.waitForSelector(".receipt");
    await counter(2);
    assert.equal(await p.locator(".cartRow").count(), 2);
    await p.tap(".quickCart");
    await counter(3);
    assert.equal(await p.locator(".cartRow").count(), 3);
    await p.tap("#jumpTotal");
    assert(await p.isVisible(".receipt:focus"));
    assert(await p.isDisabled("#checkout"));
    await p.tap("[data-remove]");
    await counter(2);
    await p.tap("#undoCart");
    await counter(3);
    await p.tap("[data-later]");
    await counter(2);
    await p.tap("[data-to-cart]");
    await counter(3);
    await p.tap("summary");
    await p.selectOption("#lang", "2");
    await counter(3, "Корзина");
    await p.goto(url + "#catalog", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".tools");
    await p.evaluate(
      (ids) => {
        const key = "puni-preview-v1",
          state = JSON.parse(localStorage.getItem(key));
        state.cart = ids;
        localStorage.setItem(key, JSON.stringify(state));
      },
      products.slice(0, 103).map((x) => x.slug),
    );
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector(".tools");
    for (const width of [320, 390, 768, 1366]) {
      await p.setViewportSize({ width, height: 844 });
      await counter(103, "Корзина");
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS header, badge 0–103, frame modes, keyboard, swipe, quick add, jump, undo and restore",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
