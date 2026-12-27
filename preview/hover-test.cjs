// Exercise the real pointer states on the generated Random entry page.
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const assert = require("node:assert/strict");
const file = process.argv[2] || "Puni-Random.html";
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const errors = [];
    for (const dark of [false, true]) {
      const p = await browser.newPage({
        viewport: { width: 1366, height: 950 },
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(5500);
      await p.route("https://**/*", (route) => route.abort());
      await p.addInitScript(
        (dark) =>
          localStorage.setItem(
            "puni-preview-v1",
            JSON.stringify({ lang: 0, cur: "USD", dark }),
          ),
        dark,
      );
      await p.goto(pathToFileURL(file).href, { waitUntil: "domcontentloaded" });
      const draw = p.locator("#pickForm .pickSubmit"),
        add = p.locator("#pickAccept");
      await draw.waitFor();
      assert.equal(
        (await p.locator("html").getAttribute("data-theme")) === "dark",
        dark,
      );
      const verify = async (button, step) => {
        await p.mouse.move(1, 1);
        const expected = await button.innerText();
        assert(expected.trim());
        const check = async (state) => {
          const actual = await button.evaluate((el) => [
            getComputedStyle(el).color,
            el.innerText,
            el.matches(":hover"),
            el.matches(":active"),
          ]);
          if (
            actual[0] !== "rgb(255, 255, 255)" ||
            actual[1] !== expected ||
            actual[2] !== (state !== "idle") ||
            actual[3] !== (state === "active")
          )
            errors.push({ dark, step, state, actual });
        };
        await check("idle");
        await button.hover();
        await check("hover");
        if (process.argv.includes("--shots"))
          await button.screenshot({
            path: path.join(
              path.dirname(file),
              "hover-" + (dark ? "dark" : "light") + "-" + step + ".png",
            ),
          });
        await p.mouse.down();
        await check("active");
        await p.mouse.move(1, 1);
        await p.mouse.up();
      };
      await verify(draw, "pick");
      await draw.click();
      await add.waitFor();
      await verify(draw, "retry");
      await verify(add, "add");
      await add.click();
      await p.waitForSelector(".cartRow .wrappedGift");
      assert.equal(await p.innerText(".cartCount"), "1");
      await p.close();
    }
    if (errors.length) console.error(errors.slice(0, 3));
    assert.equal(errors.length, 0);
    console.log(
      "PASS Random entry, light/dark, pick/retry/add, idle/hover/pressed and cart",
    );
  } finally {
    await browser.close();
  }
})();
