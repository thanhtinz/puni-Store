const { startLab } = require("./lab-server.cjs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
async function run() {
  const lab = await startLab(process.argv[2], {
    offerFeed: () => [{ sku: "svc-6", packages: 1, price: 60, cost: 10 }],
  });
  try {
    const client = async () => {
      const r = await fetch(lab.url),
        cookie = r.headers.get("set-cookie").split(";")[0],
        token = (await r.text()).match(/data-shop-lab="([^"]+)"/)[1];
      return (action, data = {}, headers = {}, url = "/lab") =>
        fetch(lab.url + url, {
          method: "POST",
          headers: {
            cookie,
            origin: lab.url,
            "X-Puni-Lab": token,
            "content-type": "application/json",
            ...headers,
          },
          body: JSON.stringify({ action, ...data }),
        });
    };
    const clients = await Promise.all(Array.from({ length: 8 }, client));
    const post = clients[0];
    assert.equal((await fetch(lab.url + "/admin")).status, 403);
    assert.equal((await post("dashboard", {}, {}, "/manage")).status, 403);
    assert.equal((await post("import")).status, 403);
    assert.equal(
      (await post("account", {}, { origin: "https://example.invalid" })).status,
      403,
    );
    assert.equal((await post("account", {}, { "X-Puni-Lab": "" })).status, 403);
    const admin = { role: "admin", id: "operator" },
      sku = "svc-6";
    const act = (k, data) => lab.store.handle(admin, k, data);
    const requests = clients.map(() => ({
      request: randomUUID(),
      keys: [sku],
      total: 60,
    }));
    const hits = await Promise.all(
      clients.map((send, i) => send("reserve", requests[i])),
    );
    const winner = hits.findIndex((x) => x.ok);
    assert.equal(hits.filter((x) => x.ok).length, 1);
    const order = await hits[winner].json();
    const replay = await Promise.all(
      Array.from({ length: 8 }, () =>
        clients[winner]("reserve", requests[winner]).then((r) => r.json()),
      ),
    );
    assert(replay.every((x) => x.id === order.id));
    const loser = clients[(winner + 1) % 8];
    assert.equal(
      (await loser("account").then((r) => r.json())).orders.length,
      0,
    );
    assert.equal((await loser("cancel", { id: order.id })).status, 409);
    lab.store.accept(lab.store.fixtureEvent(order.id, order.total), true);
    assert.equal(act("dashboard").available, 0);
    assert.equal(act("dashboard").stats.revenue, 60);
    assert.equal(act("dashboard").anomalies, 0);
    console.log(
      "PASS loopback API, cross-origin and missing nonce denied, admin route disabled, 8 shoppers / 1 stock, 8 identical retries, owner isolation, one delivery",
    );
  } finally {
    lab.close();
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 160));
  process.exitCode = 1;
});
