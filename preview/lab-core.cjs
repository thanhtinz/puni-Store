// Disposable, isolated exercise of the store contracts. No production DB, Discord or payment client.
const { DatabaseSync } = require("node:sqlite");
const {
  randomBytes,
  createHash,
  createHmac,
  timingSafeEqual,
  randomUUID,
} = require("node:crypto");
const { catalog } = require("./media-source.cjs");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const coupon = /^[A-Z0-9_-]{3,20}$/;
function ensure(ok) {
  if (!ok) throw Error("Rejected");
}
function fixtures() {
  const lines = catalog(
    require("./decor-feed.json"),
    require("./catalog.json"),
  ).map((x) => [
    x.slug,
    x.name + " · " + x.collectionName,
    x.variants[0].sellPriceUsdCents,
  ]);
  for (const item of require("./services.json"))
    for (const v of item.variants)
      lines.push([
        "svc-" + v.id,
        item.name +
          " · " +
          v.name +
          (item.section === "boost"
            ? " · " + item.quantity.min + " Boost"
            : ""),
        v.minTotalCents,
      ]);
  return lines;
}
function createLab(clock = Date.now) {
  const db = new DatabaseSync(":memory:");
  const run = (q, ...args) => db.prepare(q).run(...args),
    one = (q, ...args) => db.prepare(q).get(...args),
    all = (q, ...args) => db.prepare(q).all(...args);
  const tx = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE products(sku TEXT PRIMARY KEY,name TEXT,price INTEGER,cost INTEGER,active INTEGER DEFAULT 1);
 CREATE TABLE stock(unit TEXT PRIMARY KEY,sku TEXT NOT NULL REFERENCES products,ref TEXT REFERENCES orders,used INTEGER DEFAULT 0);
 CREATE INDEX inventory ON stock(sku,ref,used);
 CREATE TABLE orders(id TEXT PRIMARY KEY,owner TEXT,request TEXT,payload TEXT,lines TEXT,subtotal INTEGER,total INTEGER,cost INTEGER,status TEXT,created INTEGER, UNIQUE(owner,request));
 CREATE TABLE delivered(unit TEXT PRIMARY KEY REFERENCES stock,ref TEXT REFERENCES orders);
 CREATE TABLE codes(code TEXT PRIMARY KEY,pct INTEGER,expires INTEGER);
 CREATE TABLE events(id TEXT PRIMARY KEY,ref TEXT REFERENCES orders);
 CREATE TABLE audit(seq INTEGER PRIMARY KEY,role TEXT,actor TEXT,operation TEXT,n INTEGER,at INTEGER);
 CREATE TABLE subscriptions(owner TEXT,sku TEXT REFERENCES products,PRIMARY KEY(owner,sku));
 CREATE TABLE outbox(kind TEXT,ref TEXT,audience TEXT,PRIMARY KEY(kind,ref,audience));
 CREATE TABLE links(owner TEXT PRIMARY KEY,discord TEXT UNIQUE);
 CREATE TABLE pending(digest TEXT PRIMARY KEY,owner TEXT UNIQUE,expires INTEGER,claim TEXT UNIQUE);
 `);
  const insert = db.prepare(
    "INSERT INTO products(sku,name,price) VALUES (?,?,?)",
  );
  tx(() => {
    for (const row of fixtures()) insert.run(...row);
  });
  const staff = (role) => ensure(role === "admin" || role === "staff");
  const admin = (role) => ensure(role === "admin");
  const audit = (actor, operation, n = 1) =>
    run(
      "INSERT INTO audit(role,actor,operation,n,at) VALUES(?,?,?,?,?)",
      actor.role,
      hash(actor.id).slice(0, 10),
      operation,
      n,
      clock(),
    );
  const notify = (kind, ref, who) =>
    run("INSERT OR IGNORE INTO outbox VALUES(?,?,?)", kind, ref, who);
  const stock = (key) =>
    one(
      "SELECT count(*) n FROM stock JOIN products USING(sku) WHERE sku=? AND active=1 AND ref IS NULL AND used=0",
      key,
    ).n;
  const order = (id) => one("SELECT * FROM orders WHERE id=?", id);
  const wrap = (o) => ({
    id: o.id,
    status: o.status,
    total: o.total,
    keys: JSON.parse(o.lines),
  });
  function expire() {
    for (const o of all(
      "SELECT id FROM orders WHERE status='reserved' AND created<=?",
      clock() - 900000,
    )) {
      run("UPDATE stock SET ref=NULL WHERE ref=? AND used=0", o.id);
      run("UPDATE orders SET status='cancelled' WHERE id=?", o.id);
      audit({ id: "timer", role: "system" }, "expired");
    }
  }
  function quote({ keys, code = "" }) {
    ensure(
      Array.isArray(keys) &&
        keys.length &&
        keys.length <= 100 &&
        new Set(keys).size === keys.length,
    );
    let subtotal = 0,
      cost = 0;
    for (const key of keys) {
      const product = one(
        "SELECT price,cost FROM products WHERE sku=? AND active=1",
        key,
      );
      ensure(product?.price > 0);
      subtotal += product.price;
      cost =
        cost === null || product.cost === null ? null : cost + product.cost;
    }
    let discount = 0;
    if (code !== "") {
      ensure(typeof code === "string" && coupon.test(code));
      const row = one(
        "SELECT * FROM codes WHERE code=? AND expires>?",
        code,
        clock(),
      );
      ensure(row);
      discount = Math.round((subtotal * row.pct) / 100);
    }
    return { subtotal, discount, total: subtotal - discount, cost };
  }
  function deliver(id, actor) {
    const o = order(id);
    ensure(o && ["paid", "delivered"].includes(o.status));
    if (o.status === "delivered") return wrap(o);
    const units = all("SELECT unit,sku,used FROM stock WHERE ref=?", id),
      keys = JSON.parse(o.lines);
    ensure(
      units.length === keys.length &&
        keys.every((k) => units.some((u) => u.sku === k && !u.used)),
    );
    for (const u of units) {
      run("INSERT INTO delivered VALUES(?,?)", u.unit, id);
      ensure(
        run(
          "UPDATE stock SET used=1 WHERE unit=? AND ref=? AND used=0",
          u.unit,
          id,
        ).changes === 1,
      );
    }
    ensure(
      run(
        "UPDATE orders SET status='delivered' WHERE id=? AND status='paid'",
        id,
      ).changes === 1,
    );
    notify("delivered", id, "staff");
    audit(actor, "deliver", units.length);
    return wrap(order(id));
  }
  function handle(actor, action, data = {}) {
    ensure(actor?.id && ["customer", "admin", "staff"].includes(actor.role));
    const { id: owner, role } = actor;
    return tx(() => {
      expire();
      if (action === "find") {
        const query = String(data.query || "")
          .trim()
          .toLowerCase()
          .slice(0, 80);
        return all(
          "SELECT sku,name,price FROM products WHERE active=1 AND (instr(lower(name),?) OR sku=?) ORDER BY sku LIMIT 12",
          query,
          query,
        ).map((p) => ({ ...p, available: stock(p.sku) > 0 }));
      }
      if (action === "prices")
        return all(
          "SELECT sku,price FROM products WHERE cost IS NOT NULL AND price IS NOT NULL",
        ).map((r) => [r.sku, r.price]);
      if (action === "quote") {
        const { subtotal, discount, total } = quote(data);
        return {
          subtotal,
          discount,
          total,
          available: data.keys.every((k) => stock(k) > 0),
        };
      }
      if (action === "watch") {
        ensure(typeof data.enabled === "boolean");
        run(
          data.enabled
            ? "INSERT OR IGNORE INTO subscriptions VALUES(?,?)"
            : "DELETE FROM subscriptions WHERE owner=? AND sku=?",
          owner,
          data.key,
        );
        if (!data.enabled)
          run(
            "DELETE FROM outbox WHERE audience=? AND kind='stock' AND ref=?",
            owner,
            data.key,
          );
        return { ok: true };
      }
      if (action === "reserve") {
        const { keys, request, total } = data;
        ensure(
          typeof request === "string" && /^[a-z0-9-]{12,70}$/i.test(request),
        );
        const payload = hash(JSON.stringify([keys, data.code || "", total]));
        const existing = one(
          "SELECT * FROM orders WHERE owner=? AND request=?",
          owner,
          request,
        );
        if (existing) {
          ensure(payload === existing.payload);
          return wrap(existing);
        }
        const q = quote(data);
        ensure(q.total === total && total > 0);
        const id = randomUUID();
        run(
          "INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?)",
          id,
          owner,
          request,
          payload,
          JSON.stringify(keys),
          q.subtotal,
          total,
          q.cost,
          "reserved",
          clock(),
        );
        for (const key of keys)
          ensure(
            run(
              "UPDATE stock SET ref=? WHERE unit=(SELECT unit FROM stock WHERE sku=? AND ref IS NULL AND used=0 LIMIT 1) AND ref IS NULL AND used=0",
              id,
              key,
            ).changes === 1,
          );
        notify("reserved", id, "staff");
        audit(actor, "reserve", keys.length);
        return wrap(order(id));
      }
      if (action === "account")
        return {
          linked: !!one("SELECT 1 FROM links WHERE owner=?", owner),
          linkRequested: !!one(
            "SELECT 1 FROM pending WHERE owner=? AND expires>? AND claim IS NOT NULL",
            owner,
            clock(),
          ),
          orders: all(
            "SELECT * FROM orders WHERE owner=? ORDER BY rowid DESC LIMIT 50",
            owner,
          ).map(wrap),
          alerts: all(
            "SELECT ref FROM outbox WHERE audience=? AND kind='stock'",
            owner,
          )
            .map((x) => x.ref)
            .filter((k) => stock(k)),
          watches: all(
            "SELECT sku FROM subscriptions WHERE owner=?",
            owner,
          ).map((x) => x.sku),
        };
      if (action === "cancel") {
        const o = order(data.id);
        ensure(
          o?.status === "reserved" && (o.owner === owner || role === "admin"),
        );
        run("UPDATE stock SET ref=NULL WHERE ref=? AND used=0", o.id);
        run("UPDATE orders SET status='cancelled' WHERE id=?", o.id);
        audit(actor, "cancel");
        return wrap(order(o.id));
      }
      if (action === "issueLink") {
        ensure(!one("SELECT 1 FROM links WHERE owner=?", owner));
        const code = randomBytes(16).toString("hex");
        run("DELETE FROM pending WHERE owner=? OR expires<=?", owner, clock());
        run(
          "INSERT INTO pending VALUES(?,?,?,NULL)",
          hash(code),
          owner,
          clock() + 300000,
        );
        return { code };
      }
      if (action === "confirmLink") {
        const row = one(
          "SELECT * FROM pending WHERE owner=? AND expires>?",
          owner,
          clock(),
        );
        ensure(row?.claim && row.claim === data.discord);
        run("INSERT INTO links VALUES(?,?)", owner, row.claim);
        run("DELETE FROM pending WHERE owner=?", owner);
        audit(actor, "link");
        return { ok: true };
      }
      if (action === "unlink") {
        run("DELETE FROM links WHERE owner=?", owner);
        run("DELETE FROM pending WHERE owner=?", owner);
        audit(actor, "unlink");
        return { ok: true };
      }
      staff(role);
      if (action === "deliver") return deliver(data.id, actor);
      if (action === "dashboard") {
        const orders = all(
          "SELECT * FROM orders ORDER BY rowid DESC LIMIT 100",
        ).map(wrap);
        const auditLog = all("SELECT * FROM audit ORDER BY seq DESC LIMIT 20");
        const anomalies = one(
          "SELECT count(*) n FROM orders o WHERE (SELECT count(*) FROM stock WHERE ref=o.id)<>(CASE WHEN o.status='cancelled' THEN 0 ELSE json_array_length(o.lines) END) OR (SELECT count(*) FROM delivered WHERE ref=o.id)<>(CASE WHEN o.status='delivered' THEN json_array_length(o.lines) ELSE 0 END)",
        ).n;
        const stats =
          role === "admin"
            ? one(
                "SELECT coalesce(sum(total),0) revenue,CASE WHEN count(cost)=count(*) THEN coalesce(sum(total-cost),0) END profit FROM orders WHERE status IN ('paid','delivered')",
              )
            : null;
        const customers =
          role === "admin"
            ? all(
                "SELECT owner,count(*) orders,sum(CASE WHEN status IN ('paid','delivered') THEN total ELSE 0 END) spent FROM orders GROUP BY owner",
              ).map((o) => ({ ...o, owner: hash(o.owner).slice(0, 10) }))
            : [];
        return {
          orders,
          auditLog,
          anomalies,
          stats,
          customers,
          notices: one("SELECT count(*) n FROM outbox WHERE audience='staff'")
            .n,
          available: one(
            "SELECT count(*) n FROM stock WHERE ref IS NULL AND used=0",
          ).n,
        };
      }
      admin(role);
      if (action === "catalog") {
        const query = String(data.query || "")
          .toLowerCase()
          .trim()
          .slice(0, 80);
        return all(
          "SELECT * FROM products WHERE instr(lower(name),?) OR sku=? ORDER BY sku LIMIT 100",
          query,
          query,
        ).map((p) => ({ ...p, stock: stock(p.sku) }));
      }
      if (action === "import") {
        ensure(
          Array.isArray(data.rows) &&
            data.rows.length &&
            data.rows.length <= 500,
        );
        const changed = new Set();
        for (const { sku, unit } of data.rows) {
          ensure(
            typeof unit === "string" && /^TEST-[0-9A-Za-z-]{1,64}$/.test(unit),
          );
          if (!stock(sku)) changed.add(sku);
          run("INSERT INTO stock(unit,sku) VALUES(?,?)", hash(unit), sku);
        }
        for (const sku of changed)
          for (const s of all(
            "SELECT owner FROM subscriptions WHERE sku=?",
            sku,
          ))
            notify("stock", sku, s.owner);
        audit(actor, "import", data.rows.length);
        return { added: data.rows.length };
      }
      if (action === "price") {
        ensure(
          Array.isArray(data.keys) &&
            data.keys.length &&
            data.keys.length <= 100 &&
            new Set(data.keys).size === data.keys.length,
        );
        ensure(
          Number.isSafeInteger(data.cost) &&
            data.cost >= 0 &&
            data.cost <= 100000000 &&
            Number.isSafeInteger(data.price) &&
            data.price > 0 &&
            data.price <= 100000000 &&
            typeof data.active === "boolean",
        );
        for (const key of data.keys)
          ensure(
            run(
              "UPDATE products SET price=?,cost=?,active=? WHERE sku=?",
              data.price,
              data.cost,
              Number(data.active),
              key,
            ).changes === 1,
          );
        audit(actor, "price", data.keys.length);
        return { ok: true };
      }
      if (action === "discount") {
        ensure(
          typeof data.code === "string" &&
            coupon.test(data.code) &&
            Number.isInteger(data.pct) &&
            data.pct > 0 &&
            data.pct <= 90 &&
            Number.isSafeInteger(data.expires) &&
            data.expires > clock(),
        );
        run(
          "INSERT OR REPLACE INTO codes VALUES(?,?,?)",
          data.code,
          data.pct,
          data.expires,
        );
        audit(actor, "discount");
        return { ok: true };
      }
      throw Error("Rejected");
    });
  }

  // This signature format belongs only to the fixture. No payment endpoint is exposed.
  const key = randomBytes(32);
  const sign = (body) => createHmac("sha256", key).update(body).digest("hex");
  const fixtureEvent = (id, amount, event = randomUUID(), stamp = clock()) => {
    const body = JSON.stringify({ id, amount, event, stamp, currency: "USD" });
    return { body, signature: sign(body) };
  };
  function accept({ body, signature }, auto = false) {
    ensure(
      typeof body === "string" &&
        body.length <= 1024 &&
        typeof signature === "string" &&
        /^[0-9a-f]{64}$/.test(signature) &&
        timingSafeEqual(
          Buffer.from(signature, "hex"),
          Buffer.from(sign(body), "hex"),
        ),
    );
    const e = JSON.parse(body);
    ensure(
      e.currency === "USD" &&
        Number.isSafeInteger(e.stamp) &&
        Math.abs(clock() - e.stamp) <= 300000 &&
        typeof e.event === "string" &&
        e.event.length > 0,
    );
    const actor = { role: "system", id: "mock" };
    return tx(() => {
      const o = order(e.id);
      ensure(o && o.total === e.amount);
      const seen = one("SELECT ref FROM events WHERE id=?", e.event);
      if (seen) {
        ensure(seen.ref === o.id);
        return wrap(o);
      }
      ensure(o.status === "reserved" && o.created > clock() - 900000);
      run("INSERT INTO events VALUES(?,?)", e.event, e.id);
      run("UPDATE orders SET status='paid' WHERE id=?", e.id);
      audit(actor, "paid");
      notify("paid", e.id, "staff");
      return auto ? deliver(e.id, actor) : wrap(order(e.id));
    });
  }
  const limits = new Map();
  function discord({ user, guild, roles = [], command, arg = "" }) {
    const reply = (content) => ({
      content,
      flags: 64,
      allowedMentions: { parse: [] },
    });
    try {
      ensure(
        typeof user === "string" &&
          /^[0-9]{15,20}$/.test(user) &&
          typeof arg === "string" &&
          arg.length < 100,
      );
      const times = (limits.get(user) || []).filter((t) => clock() - t < 30000);
      ensure(times.length < 8);
      times.push(clock());
      limits.set(user, times);
      if (command === "link") {
        ensure(
          /^[0-9a-f]{32}$/.test(arg) &&
            !one("SELECT 1 FROM links WHERE discord=?", user),
        );
        ensure(
          run(
            "UPDATE pending SET claim=? WHERE digest=? AND expires>? AND claim IS NULL",
            user,
            hash(arg),
            clock(),
          ).changes === 1,
        );
        return reply("Hãy xác nhận liên kết trên web.");
      }
      if (command === "product" || command === "stock") {
        const p = one(
          "SELECT name,price FROM products WHERE sku=? AND active=1",
          arg,
        );
        ensure(p);
        return reply(
          p.name +
            " · " +
            (stock(arg) ? "Có hàng" : "Hết hàng") +
            " · " +
            (p.price === null
              ? "Liên hệ"
              : (p.price / 100).toFixed(2) + " USD"),
        );
      }
      if (command === "deliver" || command === "staff") {
        ensure(
          guild === "fixture-guild" &&
            Array.isArray(roles) &&
            roles.includes("fixture-fulfillment"),
        );
        if (command === "staff")
          return reply(
            "Chờ giao: " +
              one("SELECT count(*) n FROM orders WHERE status='paid'").n,
          );
        return reply(
          handle({ id: user, role: "staff" }, "deliver", { id: arg }).status,
        );
      }
      ensure(command === "orders" || command === "order");
      const link = one("SELECT owner FROM links WHERE discord=?", user);
      ensure(link);
      const rows =
        command === "orders"
          ? all(
              "SELECT id,status FROM orders WHERE owner=? ORDER BY rowid DESC LIMIT 5",
              link.owner,
            )
          : all(
              "SELECT id,status FROM orders WHERE id=? AND owner=?",
              arg,
              link.owner,
            );
      ensure(rows.length);
      return reply(rows.map((o) => "#" + o.id + " · " + o.status).join("\n"));
    } catch {
      return reply("Không thể xử lý yêu cầu.");
    }
  }
  return { handle, accept, fixtureEvent, discord, close: () => db.close() };
}
module.exports = { createLab };
