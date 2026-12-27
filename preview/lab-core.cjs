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
const { pickPool, draw } = require("./decor-pick.cjs");
const labItems = catalog(
  require("./decor-feed.json"),
  require("./catalog.json"),
);
const giftSkus = new Set(
  labItems
    .filter(
      (x) =>
        !x.upcoming &&
        /^\d{16,20}$/.test(x.decorSku) &&
        x.variants[0].name === "Gift" &&
        x.variants[0].sellPriceUsdCents > 0,
    )
    .map((x) => x.slug),
);
function normalizeGift(card, keys) {
  if (card === undefined || card === null) return null;
  ensure(
    typeof card === "object" &&
      !Array.isArray(card) &&
      Object.keys(card).every((k) => ["to", "note", "style"].includes(k)) &&
      typeof card.to === "string" &&
      typeof card.note === "string" &&
      ["iris", "rose", "ocean"].includes(card.style),
  );
  const to = card.to.trim(),
    note = card.note.trim();
  ensure(
    to.length > 0 &&
      to.length <= 40 &&
      note.length <= 180 &&
      !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(to + note.replace(/\n/g, "")),
  );
  ensure(
    Array.isArray(keys) &&
      keys.length > 0 &&
      keys.length <= 100 &&
      keys.every((k) => giftSkus.has(k)),
  );
  return { to, note, style: card.style };
}
const hash = (value) => createHash("sha256").update(value).digest("hex");
const { validBoostQuantity } = require("./boost-invite.cjs");
const boostKeys = new Set(
  require("./services.json")
    .filter((x) => x.section === "boost")
    .flatMap((x) => x.variants.map((v) => "svc-" + v.id)),
);
const coupon = /^[A-Z0-9_-]{3,20}$/;
function ensure(ok) {
  if (!ok) throw Error("Rejected");
}
function fixtures() {
  const lines = labItems.map((x) => [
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
function createLab(clock = Date.now, offerFeed = () => []) {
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
 CREATE TABLE orders(id TEXT PRIMARY KEY,owner TEXT,request TEXT,payload TEXT,lines TEXT,surprises TEXT NOT NULL,subtotal INTEGER,total INTEGER,cost INTEGER,status TEXT,created INTEGER, UNIQUE(owner,request));
 CREATE TABLE giftCards(ref TEXT PRIMARY KEY REFERENCES orders,recipient TEXT NOT NULL,note TEXT NOT NULL,style TEXT NOT NULL,digest TEXT UNIQUE,claimedBy TEXT,claimedAt INTEGER);
 CREATE INDEX giftInbox ON giftCards(claimedBy,claimedAt);
 CREATE TABLE reviews(id TEXT PRIMARY KEY,owner TEXT NOT NULL,sku TEXT NOT NULL REFERENCES products,qty INTEGER NOT NULL CHECK(qty BETWEEN 2 AND 200 AND qty%2=0),guild TEXT NOT NULL,label TEXT NOT NULL,price INTEGER NOT NULL,until INTEGER NOT NULL,ref TEXT REFERENCES orders,UNIQUE(ref,sku));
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
  const provider = require("./lab-provider.cjs").createProvider(db, offerFeed);
  const stock = provider.availability;
  function syncProvider() {
    const restocked = provider.sync();
    for (const sku of restocked)
      for (const s of all("SELECT owner FROM subscriptions WHERE sku=?", sku))
        notify("stock", sku, s.owner);
    return restocked.length;
  }
  tx(syncProvider);
  const order = (id) => one("SELECT * FROM orders WHERE id=?", id);
  const wrap = (o) => ({
    id: o.id,
    status: o.status,
    total: o.total,
    keys: [...new Set(JSON.parse(o.lines))],
    ...(o.surprises !== "[]" ? { surprises: JSON.parse(o.surprises) } : {}),
    boosts: all(
      "SELECT sku,qty,guild,label FROM reviews WHERE ref=?",
      o.id,
    ).map((r) => ({ ...r })),
  });
  function expire() {
    for (const o of all(
      "SELECT id FROM orders WHERE status='reserved' AND created<=?",
      clock() - 900000,
    )) {
      provider.release(o.id);
      run("UPDATE orders SET status='cancelled' WHERE id=?", o.id);
      audit({ id: "timer", role: "system" }, "expired");
    }
  }
  // Called only by the invite resolver, never by the public action dispatcher.
  function issueBoost(owner, sku, qty, target) {
    ensure(
      boostKeys.has(sku) &&
        validBoostQuantity(qty) &&
        target.until > clock() &&
        typeof target.guildId === "string" &&
        /^\d{15,20}$/.test(target.guildId),
    );
    return tx(() => {
      syncProvider();
      const item = one(
        "SELECT price FROM products WHERE active=1 AND sku=?",
        sku,
      );
      ensure(Number.isSafeInteger(item?.price) && Number(item.price) > 0);
      run(
        "DELETE FROM reviews WHERE ref IS NULL AND (until<=? OR (owner=? AND sku=?))",
        clock(),
        owner,
        sku,
      );
      const review = randomUUID(),
        until = Math.min(clock() + 300000, target.until);
      run(
        "INSERT INTO reviews VALUES(?,?,?,?,?,?,?,?,NULL)",
        review,
        owner,
        sku,
        qty,
        target.guildId,
        target.name,
        item.price,
        until,
      );
      return { review, until, total: Number(item.price) * (qty / 2) };
    });
  }
  function quote({ keys = [], code = "", boosts = {} }, owner) {
    ensure(
      Array.isArray(keys) &&
        keys.length &&
        keys.length <= 100 &&
        new Set(keys).size === keys.length,
    );
    const lines = [],
      verified = [];
    let available = true;
    ensure(
      boosts &&
        typeof boosts === "object" &&
        !Array.isArray(boosts) &&
        Object.keys(boosts).every((k) => keys.includes(k) && boostKeys.has(k)),
    );
    let subtotal = 0,
      cost = 0;
    for (const key of keys) {
      const product = one(
        "SELECT price,cost FROM products WHERE sku=? AND active=1",
        key,
      );
      ensure(Number.isSafeInteger(product?.price) && Number(product.price) > 0);
      let units = 1;
      if (boostKeys.has(key)) {
        const input = boosts[key];
        ensure(
          validBoostQuantity(input?.quantity) &&
            typeof input.review === "string",
        );
        const accepted = one(
          "SELECT id FROM reviews WHERE id=? AND owner=? AND sku=? AND qty=? AND price=? AND until>? AND ref IS NULL",
          input.review,
          owner,
          key,
          input.quantity,
          product.price,
          clock(),
        );
        ensure(accepted);
        verified.push(accepted.id);
        units = input.quantity / 2;
      }
      for (let i = 0; i < units; i++) lines.push(key);
      const route = provider.best(key, units);
      available = available && !!route;
      subtotal += Number(product.price) * units;
      cost =
        cost === null || route?.cost == null ? null : cost + route.cost * units;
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
      discount = Math.round((subtotal * Number(row.pct)) / 100);
    }
    return {
      subtotal,
      discount,
      total: subtotal - discount,
      cost,
      available,
      lines,
      verified,
    };
  }
  function deliver(id, actor) {
    const o = order(id);
    ensure(o && (o.status === "paid" || o.status === "delivered"));
    if (o.status === "delivered") return wrap(o);
    const units = JSON.parse(String(o.lines));
    ensure(provider.fulfill(id, units, wrap(o).boosts));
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
  // The buyer and the recipient get separate views. Never put a card, code
  // or recipient in wrap(), which is also used by admin and staff.
  const cardView = (card) => ({
    to: card.recipient,
    note: card.note,
    style: card.style,
  });
  function buyerOrder(o) {
    const card = one(
      "SELECT recipient,note,style,claimedAt,digest IS NOT NULL AS issued FROM giftCards WHERE ref=?",
      o.id,
    );
    return {
      ...wrap(o),
      ...(card
        ? {
            gift: cardView(card),
            giftState:
              card.claimedAt != null
                ? "opened"
                : card.issued
                  ? "issued"
                  : "new",
          }
        : {}),
    };
  }
  function inbox(owner) {
    return all(
      "SELECT g.recipient,g.note,g.style,o.lines FROM giftCards g JOIN orders o ON o.id=g.ref WHERE g.claimedBy=? AND o.status='delivered' ORDER BY g.claimedAt DESC LIMIT 50",
      owner,
    ).map((row) => ({
      gift: cardView(row),
      keys: JSON.parse(String(row.lines)),
    }));
  }
  function inOrders(owner) {
    return new Set(
      all(
        "SELECT lines FROM orders WHERE owner=? AND status<>'cancelled' UNION ALL SELECT o.lines FROM orders o JOIN giftCards g ON o.id=g.ref WHERE g.claimedBy=? AND o.status='delivered'",
        owner,
        owner,
      ).flatMap((x) => JSON.parse(String(x.lines))),
    );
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
      if (action === "openOffers") return provider.openOffers();
      if (action === "prices")
        return all(
          "SELECT DISTINCT sku,price FROM products JOIN offers USING(sku) WHERE price IS NOT NULL",
        ).map((r) => [r.sku, r.price]);
      if (action === "pickDecor") {
        syncProvider();
        const { action: unused, ...selection } = data;
        const open = new Set(provider.openOffers()),
          prior = inOrders(owner);
        const prices = new Map(
          all("SELECT sku,price FROM products WHERE active=1").map((x) => [
            x.sku,
            x.price,
          ]),
        );
        const pool = pickPool(
          labItems.filter((x) => open.has(x.slug) && !prior.has(x.slug)),
          selection,
          (x) => prices.get(x.slug),
        );
        ensure(pool.length >= data.quantity);
        return {
          items: draw(pool, data.quantity).map((x) => ({
            sku: x.decorSku,
            cents: prices.get(x.slug),
          })),
          until: clock() + 30000,
        };
      }
      if (action === "quote") {
        normalizeGift(data.gift, data.keys);
        syncProvider();
        const { subtotal, discount, total, available } = quote(data, owner);
        return { subtotal, discount, total, available };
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
        const { keys, request, total, surprises = [] } = data;
        const gift = normalizeGift(data.gift, keys);
        ensure(
          Array.isArray(surprises) &&
            surprises.length <= 100 &&
            new Set(surprises).size === surprises.length &&
            surprises.every(
              (k) =>
                typeof k === "string" &&
                /^decor-\d{16,20}$/.test(k) &&
                Array.isArray(keys) &&
                keys.includes(k),
            ),
        );
        ensure(
          typeof request === "string" && /^[a-z0-9-]{12,70}$/i.test(request),
        );
        const payload = hash(
          JSON.stringify([
            keys,
            data.code || "",
            total,
            data.boosts || {},
            surprises,
            gift,
          ]),
        );
        const existing = one(
          "SELECT * FROM orders WHERE owner=? AND request=?",
          owner,
          request,
        );
        if (existing) {
          ensure(payload === existing.payload);
          return wrap(existing);
        }
        syncProvider();
        if (surprises.length) {
          const prior = inOrders(owner);
          ensure(!surprises.some((k) => prior.has(k)));
        }
        const q = quote(data, owner);
        ensure(q.total === total && total > 0 && q.available);
        const id = randomUUID();
        run(
          "INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?,?)",
          id,
          owner,
          request,
          payload,
          JSON.stringify(q.lines),
          JSON.stringify(surprises),
          q.subtotal,
          total,
          q.cost,
          "reserved",
          clock(),
        );
        if (gift)
          run(
            "INSERT INTO giftCards(ref,recipient,note,style) VALUES(?,?,?,?)",
            id,
            gift.to,
            gift.note,
            gift.style,
          );
        for (const ref of q.verified)
          ensure(
            run("UPDATE reviews SET ref=? WHERE id=? AND ref IS NULL", id, ref)
              .changes === 1,
          );
        provider.hold(id, q.lines, wrap(order(id)).boosts);
        notify("reserved", id, "staff");
        audit(actor, "reserve", keys.length);
        return wrap(order(id));
      }
      if (action === "giftCode") {
        ensure(
          role === "customer" &&
            typeof data.id === "string" &&
            typeof data.replace === "boolean",
        );
        const o = order(data.id);
        ensure(o?.owner === owner && o.status === "delivered");
        const code = randomBytes(16).toString("hex").toUpperCase();
        ensure(
          run(
            "UPDATE giftCards SET digest=? WHERE ref=? AND claimedBy IS NULL AND (digest IS NOT NULL)=?",
            hash(code),
            data.id,
            Number(data.replace),
          ).changes === 1,
        );
        audit(actor, "gift-issued");
        return { code: "PUNI-" + code.match(/.{8}/g).join("-") };
      }
      if (action === "openGift") {
        ensure(
          role === "customer" &&
            typeof data.code === "string" &&
            /^PUNI-(?:[A-F0-9]{8}-){3}[A-F0-9]{8}$/i.test(data.code) &&
            data.code.length === 40,
        );
        const digest = hash(
          data.code.slice(5).replaceAll("-", "").toUpperCase(),
        );
        const found = one(
          "SELECT g.ref FROM giftCards g JOIN orders o ON o.id=g.ref WHERE g.digest=? AND g.claimedBy IS NULL AND o.status='delivered' AND o.owner<>?",
          digest,
          owner,
        );
        ensure(
          found &&
            run(
              "UPDATE giftCards SET claimedBy=?,claimedAt=?,digest=NULL WHERE ref=? AND digest=? AND claimedBy IS NULL",
              owner,
              clock(),
              found.ref,
              digest,
            ).changes === 1,
        );
        audit(actor, "gift-opened");
        return { ok: true };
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
          ).map(buyerOrder),
          gifts: inbox(owner),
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
        provider.release(o.id);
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
        const anomalies = provider.discrepancies();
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
          available: provider.openOffers().length,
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
      if (action === "syncProvider") {
        const count = syncProvider();
        audit(actor, "syncProvider", count);
        return { restocked: count };
      }
      if (action === "visibility") {
        ensure(
          Array.isArray(data.keys) &&
            data.keys.length &&
            data.keys.length <= 100 &&
            new Set(data.keys).size === data.keys.length &&
            typeof data.active === "boolean",
        );
        for (const key of data.keys)
          ensure(
            run(
              "UPDATE products SET active=? WHERE sku=?",
              Number(data.active),
              key,
            ).changes === 1,
          );
        audit(actor, "visibility", data.keys.length);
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
      ensure(o.status === "reserved" && Number(o.created) > clock() - 900000);
      run("INSERT INTO events VALUES(?,?)", e.event, e.id);
      run("UPDATE orders SET status='paid' WHERE id=?", e.id);
      audit(actor, "paid");
      notify("paid", e.id, "staff");
      return auto ? deliver(e.id, actor) : wrap(order(e.id));
    });
  }
  const limits = new Map();
  function discord({ user, guild = "", roles = [], command, arg = "" }) {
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
              : (Number(p.price) / 100).toFixed(2) + " USD"),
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
  return {
    handle,
    issueBoost,
    accept,
    fixtureEvent,
    discord,
    close: () => db.close(),
  };
}
module.exports = { createLab };
