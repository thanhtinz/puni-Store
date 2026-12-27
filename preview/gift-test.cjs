const assert = require("node:assert/strict");
const { startLab } = require("./lab-server.cjs");
const { randomUUID } = require("node:crypto");
const { catalog } = require("./media-source.cjs");
const rows = catalog(require("./decor-feed.json"), require("./catalog.json"));
const item = rows.find((x) => x.name === "Frost Bloom"),
  price = item.variants[0].sellPriceUsdCents;
const gift = { to: "Puni QA", note: "test private note", style: "rose" };
async function test() {
  const lab = await startLab(process.argv[2], {
    offerFeed: () => [
      { sku: item.slug, price, cost: 50, packages: 4 },
      { sku: "svc-6", price: 60, cost: 20, packages: 3 },
    ],
  });
  try {
    const client = async () => {
      const page = await fetch(lab.url),
        cookie = page.headers.get("set-cookie").split(";")[0],
        token = (await page.text()).match(/data-shop-lab="([^"]+)"/)[1];
      return async (action, data = {}, headers = {}) => {
        const res = await fetch(lab.url + "/lab", {
          method: "POST",
          headers: {
            cookie,
            origin: lab.url,
            "content-type": "application/json",
            "x-puni-lab": token,
            ...headers,
          },
          body: JSON.stringify({ action, ...data }),
        });
        return { status: res.status, data: res.ok ? await res.json() : null };
      };
    };
    const [buyer, other, ...friends] = await Promise.all(
      Array.from({ length: 10 }, client),
    );
    const order = {
      keys: [item.slug],
      request: randomUUID(),
      total: price,
      gift,
    };
    const rejected = async (req) => assert.equal((await req).status, 409);
    for (const invalid of [
      { to: "" },
      { to: " ".repeat(3) },
      { to: "a".repeat(41) },
      { note: "a".repeat(181) },
      { note: "\u202e" },
      { style: "other" },
      { channel: "fail" },
      { recipient: "fake" },
    ])
      await rejected(
        buyer("reserve", { ...order, gift: { ...gift, ...invalid } }),
      );
    await rejected(buyer("reserve", { ...order, keys: ["svc-6"], total: 60 }));
    await rejected(
      buyer("reserve", {
        ...order,
        keys: [item.slug, "svc-6"],
        total: price + 60,
      }),
    );
    await rejected(buyer("reserve", { ...order, total: 1 }));
    const draft = await buyer("reserve", order);
    assert.equal(draft.status, 200);
    const { id } = draft.data;
    assert.equal((await buyer("reserve", order)).data.id, id);
    await rejected(
      buyer("reserve", { ...order, gift: { ...gift, to: "Other" } }),
    );
    const issue = (send, replace = false) => send("giftCode", { id, replace });
    await rejected(issue(buyer));
    await rejected(issue(other));
    const event = lab.store.fixtureEvent(id, price);
    assert.equal(lab.store.accept(event).status, "paid");
    await rejected(issue(buyer));
    const manage = (act, data) =>
      lab.store.handle({ id: "operator", role: "admin" }, act, data);
    manage("deliver", { id });
    manage("deliver", { id });
    assert.throws(() => manage("giftCode", { id, replace: false }));
    await rejected(issue(other));
    const first = (await issue(buyer)).data;
    await rejected(issue(buyer));
    const second = (await issue(buyer, true)).data;
    assert(first.code !== second.code);
    await rejected(other("openGift", first));
    await rejected(buyer("openGift", second));
    assert.equal(
      (await other("openGift", second, { origin: "https://invalid.example" }))
        .status,
      403,
    );
    assert.equal(
      (await other("openGift", second, { "x-puni-lab": "" })).status,
      403,
    );
    const responses = await Promise.all(
      friends.map((send) => send("openGift", second)),
    );
    assert.equal(responses.filter((r) => r.status === 200).length, 1);
    const winner = friends[responses.findIndex((r) => r.status === 200)];
    await rejected(winner("openGift", second));
    await rejected(issue(buyer, true));
    const received = (await winner("account")).data;
    assert.deepEqual(received.gifts, [{ gift, keys: [item.slug] }]);
    assert.equal(received.orders.length, 0);
    assert.equal((await other("account")).data.gifts.length, 0);
    const account = (await buyer("account")).data;
    assert.equal(account.orders[0].giftState, "opened");
    assert.equal(account.gifts.length, 0);
    const dash = manage("dashboard");
    assert.equal(dash.stats.revenue, price);
    assert.equal(dash.anomalies, 0);
    for (const obj of [received, account, dash])
      assert(!JSON.stringify(obj).includes(second.code));
    assert(
      !JSON.stringify(dash).includes(gift.note) &&
        !JSON.stringify(dash).includes(gift.to),
    );
    assert.equal(
      dash.auditLog.filter((x) => x.operation === "gift-opened").length,
      1,
    );
    const cancel = await other("reserve", { ...order, request: randomUUID() });
    await other("cancel", { id: cancel.data.id });
    await rejected(other("giftCode", { id: cancel.data.id, replace: false }));
    const limited = await client();
    for (let i = 0; i < 8; i++)
      await rejected(limited("openGift", { code: "bad" }));
    assert.equal((await limited("openGift", { code: "bad" })).status, 429);
    console.log(
      "PASS gift validation, ownership, no pre-delivery claims, replay, rotation, cancellation, 8 simultaneous claims, CSRF, rate limit and privacy",
    );
  } finally {
    lab.close();
  }
}
test();
