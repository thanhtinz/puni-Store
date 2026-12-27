const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  { chromium } = require("playwright");
const html = fs.readFileSync(process.argv[2], "utf8");
const base = "https://punistore.com/",
  first =
    "https://cdn.discordapp.com/avatars/123456789012345678/" +
    "a".repeat(32) +
    ".png?size=256",
  second = "https://cdn.discordapp.com/embed/avatars/3.png";
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(4200);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    let customer = null,
      ssr = "",
      calls = 0,
      block = false;
    const image =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#c0edaf"/><circle cx="100" cy="84" r="42" fill="#074f4f"/><circle cx="100" cy="206" r="71" fill="#074f4f"/></svg>';
    await p.route("**/*", async (route) => {
      const req = route.request(),
        url = req.url();
      if (req.method() !== "GET") errors.push("unexpected request");
      if (req.resourceType() === "document")
        return route.fulfill({
          contentType: "text/html",
          body: ssr
            ? html.replace(
                '<html lang="vi">',
                '<html lang="vi" data-viewer-avatar-url="' + ssr + '">',
              )
            : html,
        });
      if (url === base + "api/auth/me") {
        calls++;
        return route.fulfill({ json: { customer } });
      }
      if ([first, second, second.replace("3.png", "4.png")].includes(url)) {
        if (req.headers().referer) errors.push("referrer");
        if (block) return route.abort();
        return route.fulfill({ contentType: "image/svg+xml", body: image });
      }
      if (url.includes("invalid.example")) errors.push("bad source");
      return route.abort();
    });
    const check = async (src) => {
      await p.waitForFunction((u) => {
        const images = Array.from(
          document.querySelectorAll("img[data-discord-avatar]"),
        );
        return (
          images.length &&
          images.every((img) => img.src === u && img.naturalWidth > 0)
        );
      }, src);
      assert.equal(await p.locator("#pick, #photo").count(), 0);
      assert.equal(await p.getAttribute("#headerAccount img", "src"), src);
      assert(
        !(await p.evaluate(() =>
          JSON.stringify([localStorage, sessionStorage]).includes(
            "discordapp.com/avatars/",
          ),
        )),
      );
    };
    const focus = () =>
      p.evaluate(() => window.dispatchEvent(new Event("focus")));
    await p.goto(base + "preview");
    await p.waitForSelector("#pick");
    assert.equal(calls, 1);
    customer = { id: 1, avatarUrl: first };
    await focus();
    await check(first);
    assert(await p.isVisible(".related .thumb"));
    await p.click("#love");
    await p.click("#add");
    await p.waitForSelector(".cartRow");
    await check(first);
    await p.click(".cartRow .thumbLink");
    await p.waitForSelector("#zoom");
    assert.equal(
      await p.getAttribute("header .headerCart", "aria-label"),
      "Giỏ hàng (1)",
    );
    assert.deepEqual(
      await p.evaluate(() => {
        const data = JSON.parse(localStorage.getItem("puni-preview-v1"));
        return [data.cart, data.saved, data.recent];
      }),
      [[], [], []],
    );
    await p.click("#zoom");
    await p.waitForSelector("#zoomView[open] .portrait");
    customer = { id: 2, avatarUrl: second };
    await focus();
    await check(second);
    assert(!(await p.isVisible("#zoomView")));
    assert.equal(
      await p.getAttribute("header .headerCart", "aria-label"),
      "Giỏ hàng (0)",
    );
    assert.equal(await p.getAttribute("#love", "aria-pressed"), "false");
    assert(!(await p.locator('img[src*="/avatars/123"]').count()));
    await p.click("#match");
    await p.waitForSelector(".matchGrid");
    await check(second);
    assert.equal(await p.locator(".choice .portrait").count(), 2);
    await p.click('main a[href="#catalog"]');
    await p.waitForSelector(".grid");
    await check(second);
    await p.click("article a");
    await p.waitForSelector(".studio");
    await p.click("#add");
    await p.waitForSelector(".cartRow");
    customer = { id: 3, avatarUrl: second };
    await focus();
    await p.waitForSelector(".emptyBag");
    await p.click(".emptyBag a");
    await p.click('main a[data-section="decor"]');
    await p.click("article a");
    await p.waitForSelector(".studio");
    customer = null;
    await focus();
    await p.waitForSelector("#pick");
    assert.equal(await p.locator("[data-discord-avatar]").count(), 0);
    ssr = first;
    calls = 0;
    await p.goto(base + "host");
    await check(first);
    assert.equal(calls, 0);
    await p.evaluate(
      (url) => window.PuniDecor.setViewer({ viewerAvatarUrl: url }),
      second,
    );
    await check(second);
    for (const width of [320, 390, 820, 1366]) {
      await p.setViewportSize({ width, height: 844 });
      assert(
        await p.evaluate(
          () => innerWidth >= document.documentElement.scrollWidth,
        ),
      );
    }
    await p.evaluate(() => window.PuniDecor.setViewer(null));
    await p.waitForSelector("#pick");
    await p.evaluate(() =>
      window.PuniDecor.setViewer({
        viewerAvatarUrl: "https://invalid.example/avatar",
      }),
    );
    assert(await p.isVisible("#pick"));
    block = true;
    await p.evaluate(
      (url) => window.PuniDecor.setViewer({ viewerAvatarUrl: url }),
      second.replace("3.png", "4.png"),
    );
    await p.waitForSelector(".portrait.mascot");
    assert.equal(await p.locator("[data-discord-avatar]").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS Discord session simulation: server prop, login, switch, logout, zoom, compare, catalog, local-only storage, invalid URL, failed image",
    );
  } finally {
    await b.close();
  }
})();
