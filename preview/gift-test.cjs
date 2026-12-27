const assert = require("node:assert/strict");
const { startLab } = require("./lab-server.cjs");
const { randomUUID } = require("node:crypto");
const { catalog } = require("./media-source.cjs");
const rows = catalog(require("./decor-feed.json"), require("./catalog.json"));
const item = rows.find((x) => x.name === "Frost Bloom"),
  price = item.variants[0].sellPriceUsdCents;
const { discordGiftSender, discordId } = require("./gift-dm.cjs");
const { createLab } = require("./lab-core.cjs");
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
    const [friend] = friends;
    const link = async (user) => {
      assert.equal((await user("mockLink")).status, 200);
      assert.equal((await user("mockConfirm")).status, 200);
      const account = (await user("account")).data;
      assert.equal(account.allowGifts, false);
      return account.discordId;
    };
    const target = await link(friend);
    const order = {
      keys: [item.slug],
      request: randomUUID(),
      total: price,
      gift: { ...gift, discordId: target },
    };
    const rejected = async (req) => assert.equal((await req).status, 409);
    const verify = (client, id = target) =>
      client("checkGiftRecipient", { discordId: id });
    await rejected(buyer("allowGiftDm", { allow: true }));
    await rejected(verify(buyer));
    await rejected(buyer("reserve", order));
    assert.equal((await friend("allowGiftDm", { allow: true })).status, 200);
    await rejected(verify(friend));
    await rejected(friend("reserve", order));
    assert.deepEqual((await verify(buyer)).data, { suffix: target.slice(-4) });
    for (const invalid of [
      { discordId: undefined },
      { discordId: 123 },
      { discordId: "" + Number(target) + "e2" },
      { discordId: "18446744073709551616" },
      { discordId: "012345678901234567" },
      { discordId: "<@" + target + ">" },
      { to: "a".repeat(41) },
      { note: "a".repeat(181) },
      { note: "\u202e" },
      { style: "other" },
      { channel: "fail" },
      { recipient: "fake" },
    ])
      await rejected(
        buyer("reserve", { ...order, gift: { ...order.gift, ...invalid } }),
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
      buyer("reserve", { ...order, gift: { ...order.gift, to: "Other" } }),
    );
    const manage = (act, data) =>
      lab.store.handle({ id: "operator", role: "admin" }, act, data);
    const retry = (actor, id) => actor("retryGiftDm", { id });
    const account = async (user) => (await user("account")).data;
    const inbox = async () => (await account(friend)).gifts;
    const event = lab.store.fixtureEvent(id, price);
    assert.equal(lab.store.accept(event).status, "paid");
    await lab.store.flushGiftDMs();
    assert.equal((await inbox()).length, 0);
    await rejected(retry(buyer, id));
    const staff = lab.store.discord({
      user: "800000000000000111",
      guild: "fixture-guild",
      roles: ["fixture-fulfillment"],
      command: "deliver",
      arg: id,
    });
    assert.equal(staff.content, "delivered");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await inbox()).length, 1);
    manage("deliver", { id });
    assert.equal(lab.store.accept(event, true).status, "delivered");
    await Promise.all(
      Array.from({ length: 8 }, () => lab.store.flushGiftDMs()),
    );
    const received = await account(friend);
    assert.deepEqual(received.gifts, [{ gift, keys: [item.slug] }]);
    assert.equal(received.orders.length, 0);
    assert.equal((await account(other)).gifts.length, 0);
    const mine = await account(buyer);
    assert.equal(mine.orders[0].giftState, "sent");
    assert.equal(mine.orders[0].giftSuffix, target.slice(-4));
    assert.equal(mine.gifts.length, 0);
    const dash = manage("dashboard");
    assert.equal(dash.stats.revenue, price);
    assert.equal(dash.anomalies, 0);
    for (const obj of [mine, dash, draft.data]) {
      assert(!JSON.stringify(obj).includes(target));
      assert(!JSON.stringify(obj).includes("discord.gift/"));
    }
    assert(
      !JSON.stringify(dash).includes(gift.note) &&
        !JSON.stringify(dash).includes(gift.to),
    );
    assert.equal(
      dash.auditLog.filter((x) => x.operation === "gift-sent").length,
      1,
    );
    await rejected(retry(buyer, id));
    const another = async () =>
      (await buyer("reserve", { ...order, request: randomUUID() })).data.id;
    const cancelled = await another();
    await buyer("cancel", { id: cancelled });
    assert.throws(() => manage("deliver", { id: cancelled }));
    await rejected(retry(buyer, cancelled));
    const revoked = await another();
    await friend("allowGiftDm", { allow: false });
    lab.store.accept(lab.store.fixtureEvent(revoked, price), true);
    await lab.store.flushGiftDMs();
    assert.equal((await inbox()).length, 1);
    assert.equal((await account(buyer)).orders[0].giftState, "blocked");
    await rejected(retry(buyer, revoked));
    await friend("allowGiftDm", { allow: true });
    await rejected(retry(other, revoked));
    const attempts = await Promise.all([
      retry(buyer, revoked),
      retry(buyer, revoked),
    ]);
    assert.equal(attempts.filter((r) => r.status === 200).length, 1);
    assert.equal((await inbox()).length, 2);
    const unlinked = await another();
    await friend("unlink");
    lab.store.accept(lab.store.fixtureEvent(unlinked, price), true);
    await lab.store.flushGiftDMs();
    assert.equal((await account(buyer)).orders[0].giftState, "blocked");
    assert.equal((await inbox()).length, 0);
    for (const bad of [
      { origin: "https://invalid.example" },
      { "x-puni-lab": "" },
    ])
      assert.equal(
        (await other("checkGiftRecipient", { discordId: target }, bad)).status,
        403,
      );
    for (const action of ["openGift", "giftCode"])
      assert.equal((await other(action)).status, 403);
    const limited = await client();
    for (let i = 0; i < 8; i++) await rejected(verify(limited));
    assert.equal((await verify(limited)).status, 429);
    await transportTests(target);
    console.log(
      "PASS Discord ID validation, consent, unlink, no premature DM, private inbox, 8 workers, retry, cancellation, replay, CSRF, privacy, throttling and mocked Discord.js",
    );
  } finally {
    lab.close();
  }
}
async function transportTests(discord) {
  assert(discordId(discord));
  const job = {
    discord,
    ref: randomUUID(),
    lines: [item.slug],
    recipient: "@everyone",
    note: "<@123> [link](https://invalid.example)",
    style: "rose",
  };
  const links = [{ sku: item.slug, url: "https://discord.gift/MOCK_ONLY" }];
  let calls = 0,
    mode = "ok",
    payload,
    allowed = true;
  const client = {
    users: {
      fetch: async (id) => ({
        id,
        bot: mode === "bot",
        createDM: async () => {
          if (mode === "revoked") allowed = false;
          return {
            isDMBased: () => mode !== "public",
            recipientId: mode === "wrong" ? "0" : id,
            id: "dm",
            send: async (message) => {
              calls++;
              payload = message;
              if (mode === "timeout") throw Error("connection lost");
              if (mode === "denied") throw { code: 50007 };
              return { id: "mock", channelId: "dm" };
            },
          };
        },
      }),
    },
  };
  const sender = discordGiftSender(client, () => links);
  assert.equal(await sender(job, async () => false), "blocked");
  const permitted = () => allowed;
  for (const invalid of [
    [],
    [{ ...links[0], sku: "other" }],
    [{ sku: item.slug, url: "https://discord.gift.evil.example/a" }],
  ])
    assert.equal(
      await discordGiftSender(client, () => invalid)(job, permitted),
      "review",
    );
  for (mode of ["public", "wrong", "bot", "revoked"])
    assert.equal(await sender(job, permitted), "blocked");
  assert.equal(calls, 0);
  allowed = true;
  mode = "ok";
  assert.equal(await sender(job, permitted), "sent");
  assert.equal(payload.content, links[0].url);
  assert.deepEqual(payload.allowedMentions.parse, []);
  assert(!/https:|@|invalid\.example/.test(JSON.stringify(payload.embeds)));
  assert(payload.enforceNonce && payload.nonce.length <= 25);
  const nonce = payload.nonce;
  mode = "denied";
  assert.equal(await sender(job, permitted), "blocked");
  assert.equal(payload.nonce, nonce);
  mode = "timeout";
  assert.equal(await sender(job, permitted), "unknown");
  const db = createLab(
    Date.now,
    () => [{ sku: item.slug, price, cost: 50, packages: 2 }],
    sender,
  );
  try {
    const user = (id, op, data = {}) =>
      db.handle({ id, role: "customer" }, op, data);
    const { code } = user("friend", "issueLink");
    db.discord({ user: discord, command: "link", arg: code });
    user("friend", "confirmLink", { discord });
    user("friend", "allowGiftDm", { allow: true });
    const { id } = user("buyer", "reserve", {
      request: randomUUID(),
      keys: job.lines,
      gift: { ...gift, discordId: discord },
      total: price,
    });
    const event = db.fixtureEvent(id, price);
    const before = calls;
    db.accept(event, true);
    db.accept(event, true);
    await Promise.all([db.flushGiftDMs(), db.flushGiftDMs()]);
    assert.equal(calls, before + 1);
    assert.equal(user("buyer", "account").orders[0].giftState, "unknown");
    assert.throws(() => user("buyer", "retryGiftDm", { id }));
    assert.equal(user("friend", "account").gifts.length, 0);
  } finally {
    db.close();
  }
}
test();
