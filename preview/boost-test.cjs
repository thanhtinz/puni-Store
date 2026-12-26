const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const {
  parseInvite,
  readInvite,
  validBoostQuantity,
} = require("./boost-invite.cjs");
const { createLab } = require("./lab-core.cjs");
const { startLab } = require("./lab-server.cjs");
const { chromium } = require("playwright"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const file = process.argv[2];
const dto = {
  type: 0,
  code: "test-link",
  guild: { id: "100000000000000000", name: "Puni QA <b>test</b>" },
  expires_at: null,
  approximate_member_count: 2498,
};
const mockFetch = async (url, opts) => {
  assert.equal(
    url,
    "https://discord.com/api/v10/invites/test-link?with_counts=true",
  );
  assert.equal(opts.redirect, "error");
  assert.equal(opts.credentials, "omit");
  return { ok: true, json: async () => dto };
};
const link = "https://discord.gg/test-link";
const feed = () => [
  { sku: "svc-1", price: 60, cost: 20, packages: 3 },
  { sku: "svc-2", price: 140, cost: 80, packages: 100 },
];
async function checks() {
  for (const bad of [
    "",
    "http://discord.gg/fake",
    "https://discord.gg.bad/xx",
    "https://example.com/invite/foo",
    "https://discord.gg@evil.invalid/code",
    "https://discord.com/api/v10/users",
    "https://discord.gg/%2e%2e",
    "https://discord.gg/../login",
    "discord.gg/",
    "https://discord.com/channels/100/200",
    "discord.gg/one/two",
  ])
    assert.equal(parseInvite(bad), null);
  assert.equal(
    parseInvite(" discord.com/invite/test-link?event=1 "),
    "test-link",
  );
  for (const n of [-1, 0, 1, 3, 2.5, 202, 1e9, "4", null])
    assert(!validBoostQuantity(n));
  for (const n of [2, 6, 200]) assert(validBoostQuantity(n));
  const target = await readInvite(link, mockFetch);
  for (const patch of [
    { type: 1 },
    { guild: null },
    { expires_at: "2001-01-01T00:00:00.000Z" },
    { expires_at: "bad" },
    { code: "other" },
  ])
    await assert.rejects(
      readInvite(link, async () => ({
        ok: true,
        json: async () => ({ ...dto, ...patch }),
      })),
    );
  let time = Date.now();
  let prices = feed();
  const store = createLab(
    () => time,
    () => prices,
  );
  const customer = { role: "customer", id: "buyer" },
    other = { role: "customer", id: "buyer2" };
  const user = (action, data) => store.handle(customer, action, data);
  const key = "svc-1";
  const review = () => store.issueBoost(customer.id, key, 6, target);
  try {
    const body = { keys: [key], request: randomUUID(), total: 180 };
    assert.throws(() => user("reserve", body));
    const token = review();
    body.boosts = { [key]: { quantity: 6, review: token.review } };
    assert.equal(user("quote", body).total, 180);
    assert.throws(() => store.handle(other, "reserve", body));
    assert.throws(() => user("reserve", { ...body, total: 60 }));
    assert.throws(() =>
      user("reserve", {
        ...body,
        boosts: { [key]: { quantity: 2, review: token.review } },
        total: 60,
      }),
    );
    assert.throws(() =>
      user("reserve", {
        ...body,
        keys: ["svc-2"],
        boosts: { "svc-2": body.boosts[key] },
        total: 420,
      }),
    );
    prices[0].price = 70;
    assert.throws(() => user("reserve", body));
    prices[0].price = 60;
    const next = review();
    assert.throws(() => user("reserve", body));
    body.boosts[key].review = next.review;
    const o = user("reserve", body);
    assert.equal(o.boosts[0].qty, 6);
    assert.equal(o.boosts[0].guild, target.guildId);
    assert(!JSON.stringify(o).includes("test-link"));
    assert.deepEqual(user("reserve", body), o);
    assert.throws(() => user("reserve", { ...body, request: randomUUID() }));
    const event = store.fixtureEvent(o.id, 180);
    assert.equal(store.accept(event, true).status, "delivered");
    assert.equal(store.accept(event, true).status, "delivered");
    const second = store.issueBoost(customer.id, "svc-2", 200, target);
    const order2 = {
      keys: ["svc-2"],
      boosts: { "svc-2": { quantity: 200, review: second.review } },
      request: randomUUID(),
      total: 14000,
    };
    assert.equal(user("quote", order2).total, 14000);
    time += 301000;
    assert.throws(() => user("reserve", order2));
    const dash = store.handle({ role: "admin", id: "operator" }, "dashboard");
    assert.equal(dash.anomalies, 0);
    assert.equal(dash.stats.profit, 120);
    assert.equal(dash.orders.length, 1);
  } finally {
    store.close();
  }
  console.log(
    "PASS invite grammar, non-guild and expired invites, 2–200, review required, owner + term + price + quantity binding, superseded/expired approvals, receipt replay",
  );
}
async function browserTest() {
  const server = await startLab(file, {
    offerFeed: feed,
    inviteFetch: mockFetch,
  });
  const b = await chromium.launch({ channel: "msedge" });
  try {
    const p = await b.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const errs = [];
    p.on("pageerror", (err) => errs.push(err.message));
    p.setDefaultTimeout(15000);
    await p.route("https://open.er-api.com/**", (route) =>
      route.fulfill({
        json: {
          base_code: "USD",
          time_last_update_unix: Math.floor(Date.now() / 1000),
          rates: { VND: 26000, EUR: 0.9, RUB: 87 },
        },
      }),
    );
    const tap = (selector) => p.locator(selector).first().tap();
    const open = async (url) => {
      await p.goto(url, { waitUntil: "domcontentloaded" });
      await p.waitForSelector("#cur option:nth-child(4)", {
        state: "attached",
      });
      await p.waitForSelector("#boostQuantity");
    };
    const confirm = async () => {
      await tap("#putService");
      await p.waitForSelector(".serverProof");
    };
    const photo = async (name) => {
      await p.waitForTimeout(250);
      await p.screenshot({
        path: path.join(path.dirname(file), "boost-" + name + ".jpg"),
        quality: 94,
      });
    };
    await open(server.url + "/#server-boost?variant=1");
    await p.fill("#boostQuantity", "3");
    await tap("#putService");
    assert(await p.isVisible("#boostResult.issue"));
    assert.equal(await p.innerText(".cartCount"), "0");
    await p.fill("#boostQuantity", "2");
    await tap("#boostPlus");
    await tap("#boostPlus");
    assert.equal(await p.inputValue("#boostQuantity"), "6");
    await p.fill("#boostInvite", "https://discord.gg.evil.invalid/xyz");
    await tap("#putService");
    assert.equal(await p.getAttribute("#boostInvite", "aria-invalid"), "true");
    await p.fill("#boostInvite", link);
    await confirm();
    assert.equal(await p.locator(".serverProof b").count(), 0);
    assert.equal(await p.innerText(".serverProof strong"), dto.guild.name);
    assert.match(await p.innerText(".serverBill b"), /1,80/);
    await tap(".packageChoices li:last-child label");
    assert.equal(await p.locator(".serverProof").count(), 0);
    await confirm();
    assert.match(await p.innerText(".serverBill b"), /4,20/);
    await p.fill("#boostInvite", "discord.gg/test-link?event=9");
    assert.equal(await p.locator(".serverProof").count(), 0);
    await confirm();
    await tap("#boostMinus");
    assert.equal(await p.locator(".serverProof").count(), 0);
    await tap("#boostPlus");
    await confirm();
    await tap("#putService");
    await p.waitForSelector(".cartRow");
    assert.match(await p.innerText(".cartRow"), /6 Boost/);
    assert.match(await p.innerText(".receipt h2"), /4,20/);
    await tap(".reviewLink");
    await p.waitForSelector("#reserveTest:enabled");
    await tap("#reserveTest");
    await p.waitForSelector(".progressTrack[data-state=reserved]");
    assert.match(await p.innerText(".record"), /6 Boost/);
    await tap("[data-repeat]");
    await tap(".reviewLink");
    await p.waitForSelector("#reserveTest:disabled");
    assert.equal(await p.locator(".boostTarget").count(), 1);
    assert(
      !(await p.evaluate(
        () =>
          JSON.stringify(localStorage).includes("test-link") ||
          location.href.includes("test-link"),
      )),
    );
    await p.route("https://discord.com/api/v10/invites/**", (r) =>
      r.fulfill({
        headers: { "Access-Control-Allow-Origin": "*" },
        json: { ...dto, guild: { ...dto.guild, name: "Puni QA" } },
      }),
    );
    await open(pathToFileURL(file).href + "#server-boost?variant=2");
    await p.fill("#boostQuantity", "14");
    await p.fill("#boostInvite", link);
    await confirm();
    await tap("summary");
    await p.selectOption("#cur", "3");
    assert.equal(await p.inputValue("#boostQuantity"), "14");
    assert.equal(await p.inputValue("#boostInvite"), link);
    await confirm();
    assert.match(await p.innerText(".serverBill b"), /254.800/);
    await tap("#putService");
    await p.waitForSelector(".cartRow");
    assert.match(await p.innerText(".receipt h2"), /254.800/);
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector(".cartRow");
    assert.match(await p.innerText(".cartRow"), /14 Boost/);
    assert.match(await p.innerText(".boostTarget"), /Kiểm tra/);
    assert(
      !(await p.evaluate(() =>
        /test-link|Puni QA|100000000000000000/.test(
          JSON.stringify(localStorage),
        ),
      )),
    );
    await tap(".boostTarget");
    for (const lang of [2, 1, 0]) {
      await tap("summary");
      await p.selectOption("#lang", String(lang));
      await p.fill("#boostInvite", link);
      await confirm();
      for (const width of [320, 360, 390, 768, 1024, 1366]) {
        await p.setViewportSize({ width, height: 900 });
        assert(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              [
                ...document.querySelectorAll(
                  ".boostFields,.serverProof,.serviceButtons,.qtyStepper,.inviteBox,#stickBuy",
                ),
              ].every(
                (n) => !n.clientWidth || n.scrollWidth <= n.clientWidth + 1,
              ),
          ),
          lang + " " + width,
        );
      }
    }
    await p.hover("#putService");
    assert.equal(
      await p
        .locator("#putService")
        .evaluate((el) => getComputedStyle(el).color),
      "rgb(255, 255, 255)",
    );
    await p.evaluate(() => scrollTo(0, 0));
    await photo("desktop");
    await p.setViewportSize({ width: 390, height: 844 });
    await p
      .locator(".boostFields")
      .evaluate((el) =>
        window.scrollBy(0, el.getBoundingClientRect().top - 290),
      );
    await photo("mobile");
    assert.deepEqual(errs, []);
    console.log(
      "PASS browser gate, changed invite/term/quantity, safe text, 6 Boost x 3 months, retest on reorder, VND, storage, 3 languages, 6 widths",
    );
  } finally {
    await b.close();
    server.close();
  }
}
checks()
  .then(browserTest)
  .catch((e) => {
    console.error(String(e.stack).slice(0, 900));
    process.exitCode = 1;
  });
