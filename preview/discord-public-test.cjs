// Explicit network smoke test. Public reads only. Never load supplier credentials.
const { chromium } = require("playwright");
const { startDiscord, render } = require("./discord-server.cjs");
const { createFeed } = require("./discord-feed.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const file = process.argv[2],
  out = path.dirname(file);
async function run() {
  const feed = createFeed({
    request: (url, options) => {
      assert.equal(options.method, "GET");
      assert(!options.headers?.Authorization);
      assert(
        /^https:\/\/(?:punistore\.com\/product\/[a-z-]+|subsavr\.store\/api\/reseller\/v1\/status|discord\.com\/api\/v10\/invites\/discord-developers\?with_counts=true)$/.test(
          url,
        ),
      );
      return fetch(url, options);
    },
  });
  const state = await feed.snapshot();
  console.log(
    "Public API",
    state.providerOpen,
    "Puni packages",
    Object.keys(state.offers).length,
    "open",
    Object.values(state.offers).filter((v) => v.open).length,
  );
  assert.equal(Object.keys(state.offers).length, 14);
  assert.notEqual(state.providerOpen, null);
  assert.deepEqual(state.stock, {});
  const raw = fs
    .readFileSync(file, "utf8")
    .replace(
      "/*DETAIL_ENTRY*/",
      'if(!location.hash)history.replaceState(null,"","#server-boost?variant=1");',
    );
  fs.writeFileSync(path.join(out, "Puni-API.html"), render(raw, state));
  const server = await startDiscord(file, { feed }),
    browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({ viewport: { width: 1366, height: 910 } });
    p.setDefaultTimeout(10000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 110)));
    await p.route("**/*", (r) => {
      const u = new URL(r.request().url());
      return u.origin === server.url ||
        (u.origin === "https://cdn.discordapp.com" &&
          u.pathname.startsWith("/icons/"))
        ? r.continue()
        : r.abort();
    });
    await p.goto(server.url + "/#server-boost?variant=1", {
      waitUntil: "domcontentloaded",
    });
    await p.waitForSelector("#boostInvite");
    assert(
      !/subsavr|veyra|supplier|providerOpen|nhà cung cấp|nguồn hàng|available_boosts/i.test(
        await p.content(),
      ),
    );
    assert.equal(await p.locator("#quoteOpt").count(), 0);
    await p.fill("#boostQuantity", "14");
    await p.fill("#boostInvite", "https://discord.gg/discord-developers");
    await p.click("#putService");
    await p.waitForSelector(".serverProof");
    assert.match(await p.innerText(".serverProof"), /Discord Developers/);
    const total = await p.innerText(".serverBill b");
    console.log(
      "Confirmed target · 14 Boost",
      total,
      await p.innerText(".servicePriceLine"),
    );
    const photo = async (name) =>
      p.screenshot({
        path: path.join(out, "puni-api-" + name + ".jpg"),
        quality: 94,
      });
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(330);
    await photo("desktop");
    for (let width of [320, 360, 390]) {
      await p.setViewportSize({ width, height: 900 });
      assert(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            Array.from(
              document.querySelectorAll(
                ".servicePriceLine,.boostFields,.serverProof",
              ),
            ).every((n) => n.scrollWidth <= n.clientWidth + 1),
        ),
      );
    }
    await p
      .locator(".servicePriceLine")
      .evaluate((el) => el.scrollIntoView({ block: "start" }));
    await p.waitForTimeout(400);
    await photo("mobile");
    await p.click("#putService");
    await p.waitForSelector(".cartRow");
    assert((await p.innerText(".cartRow")).includes(total));
    assert.equal(await p.locator("#reserveTest").count(), 0);
    await p.goto(server.url + "/#discord-nitro?variant=6");
    await p.waitForSelector(".servicePriceLine");
    assert(
      !/subsavr|veyra|supplier|providerOpen|nhà cung cấp|nguồn hàng|available_boosts/i.test(
        await p.content(),
      ),
    );
    assert(
      !(await p.evaluate(() => JSON.stringify(localStorage))).includes(
        "discord-developers",
      ),
    );
    assert.deepEqual(errors, []);
    console.log("PASS web, Discord, cart, Nitro, mobile");
  } finally {
    await browser.close();
    server.close();
  }
}
run().catch((e) => {
  console.error(e.stack.slice(0, 600));
  process.exitCode = 1;
});
