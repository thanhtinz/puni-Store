const assert = require("node:assert/strict"),
  { createLab } = require("./lab-core.cjs");
let t = Date.now();
let offers = [];
const lab = createLab(
  () => t,
  () => offers,
);
const admin = { id: "a", role: "admin" },
  staff = { id: "s", role: "staff" },
  user = { id: "buyer", role: "customer" },
  other = { id: "different", role: "customer" };
const act = (a, k, data) => lab.handle(a, k, data);
const manage = (k, data) => act(admin, k, data),
  keys = ["svc-6"],
  reserve = { keys, request: "order-repeat-01", total: 54, code: "SAVE10" };
const sku = keys[0],
  stock = () =>
    manage("catalog", { query: sku }).find((x) => x.sku === sku).stock;
const ev = {
  user: "123456789012345678",
  guild: "fixture-guild",
  roles: ["fixture-fulfillment"],
};
function chat(command, arg = "", override = {}) {
  const reply = lab.discord({ ...ev, command, arg, ...override });
  assert.equal(reply.flags, 64);
  assert.deepEqual(reply.allowedMentions.parse, []);
  assert(!reply.content.includes("TEST-"));
  return reply.content;
}
try {
  for (const k of [
    "dashboard",
    "price",
    "import",
    "discount",
    "deliver",
    "catalog",
  ])
    assert.throws(() => act(user, k, {}));
  assert.throws(() =>
    act(staff, "price", { keys, price: 90, cost: 10, active: true }),
  );
  assert.equal(act(staff, "dashboard").stats, null);
  assert.throws(() => act(user, "quote", { keys: ["svc-6"] }));
  assert.throws(() => act(user, "quote", { keys: [sku, sku] }));
  assert.throws(() =>
    manage("price", { keys, price: 60, cost: 20, active: true }),
  );
  manage("discount", { code: "SAVE10", pct: 10, expires: t + 600000 });
  act(user, "watch", { key: sku, enabled: true });
  assert.throws(() =>
    manage("import", { rows: [{ sku, unit: "TEST-invalid" }] }),
  );
  const offer = { sku, packages: 1, price: 60, cost: 20 };
  offers = [offer, offer];
  assert.throws(() => manage("syncProvider"));
  assert.equal(stock(), 0);
  offers = [offer];
  manage("syncProvider");
  assert.equal(stock(), 1);
  offers = [
    { ...offer, packages: 4 },
    { ...offer, packages: -1 },
  ];
  assert.throws(() => manage("syncProvider"));
  assert.equal(stock(), 1);
  offers = [offer];
  manage("syncProvider");
  assert.deepEqual(act(user, "account").alerts, keys);
  assert.deepEqual(act(other, "account").alerts, []);
  assert.throws(() => act(user, "reserve", { ...reserve, total: 1 }));
  assert.throws(() =>
    act(user, "reserve", {
      ...reserve,
      keys: [sku, "decor-1574564908169830481"],
      total: 169,
    }),
  );
  assert.equal(stock(), 1);
  const order = act(user, "reserve", reserve);
  assert.equal(stock(), 0);
  assert.deepEqual(act(user, "reserve", reserve), order);
  assert.throws(() => act(user, "reserve", { ...reserve, total: 2 }));
  assert.throws(() => act(other, "reserve", reserve));
  assert.throws(() => act(other, "cancel", { id: order.id }));
  assert.throws(() => act(staff, "deliver", { id: order.id }));
  const event = lab.fixtureEvent(order.id, 54);
  assert.throws(() => lab.accept({ ...event, signature: "0".repeat(64) }));
  assert.throws(() => lab.accept(lab.fixtureEvent(order.id, 53)));
  assert.throws(() =>
    lab.accept(lab.fixtureEvent(order.id, 54, "early", t - 400000)),
  );
  assert.equal(lab.accept(event).status, "paid");
  assert.equal(lab.accept(event).status, "paid");
  const link = act(user, "issueLink");
  assert.match(chat("link", link.code), /xác nhận/);
  assert.match(chat("link", link.code), /Không/);
  assert.throws(() => act(other, "confirmLink", { discord: ev.user }));
  assert.throws(() => act(user, "confirmLink", { discord: "0" }));
  act(user, "confirmLink", { discord: ev.user });
  assert.match(chat("orders"), /paid/);
  assert.match(
    chat("order", order.id, { user: "223456789012345678" }),
    /Không/,
  );
  assert.match(chat("deliver", order.id, { guild: "wrong" }), /Không/);
  assert.match(chat("deliver", order.id, { roles: [] }), /Không/);
  assert.equal(chat("deliver", order.id), "delivered");
  assert.equal(chat("deliver", order.id), "delivered");
  assert.match(chat("stock", sku), /Hết/);
  assert.match(chat("stock", sku), /Không/);
  t += 31000;
  assert.match(chat("order", order.id), /delivered/);
  act(user, "unlink");
  assert.match(chat("orders"), /Không/);
  const dash = manage("dashboard");
  assert.equal(dash.anomalies, 0);
  assert.equal(dash.stats.profit, 34);
  assert.equal(dash.stats.revenue, 54);
  assert.equal(
    dash.auditLog.filter((e) => e.operation === "deliver").length,
    1,
  );
  assert(!JSON.stringify(dash).includes("TEST-"));
  assert(!JSON.stringify(dash).includes("buyer"));
  offers = [{ ...offer, packages: 2 }];
  manage("syncProvider");
  const next = act(other, "reserve", reserve);
  t += 901000;
  assert.equal(act(other, "account").orders[0].status, "cancelled");
  assert.equal(stock(), 1);
  assert.throws(() => lab.accept(lab.fixtureEvent(next.id, 54)));
  assert.throws(() => act(user, "quote", reserve));
  const last = act(user, "reserve", {
    keys,
    request: "test-last-0001",
    total: 60,
  });
  const payment = lab.fixtureEvent(last.id, 60);
  assert.equal(lab.accept(payment, true).status, "delivered");
  assert.equal(lab.accept(payment, true).status, "delivered");
  assert.equal(manage("dashboard").anomalies, 0);
  assert.equal(stock(), 0);
  console.log(
    "PASS provider sync rollback, discounts, role separation, ownership, signed fixture events, expiry, automatic delivery, duplicates, audit, margin, private Discord linking + unlink + rate limit",
  );
} finally {
  lab.close();
}
