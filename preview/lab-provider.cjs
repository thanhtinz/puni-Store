// Transactional test double for the supplier. No credentials, gateway or outbound requests.
// Quantities here count provider packages, not individual boosts.
function createProvider(db, offerFeed) {
  db.exec(`CREATE TABLE offers(sku TEXT REFERENCES products,channel TEXT NOT NULL,cost INTEGER,capacity INTEGER NOT NULL CHECK(capacity>=0),PRIMARY KEY(sku,channel));
 CREATE TABLE jobs(ref TEXT NOT NULL REFERENCES orders,sku TEXT NOT NULL REFERENCES products,channel TEXT NOT NULL,units INTEGER NOT NULL CHECK(units>0),guild TEXT,phase TEXT NOT NULL CHECK(phase IN ('held','completed')),PRIMARY KEY(ref,sku));
 CREATE INDEX bySku ON jobs(sku);`);
  const run = (sql, ...args) => db.prepare(sql).run(...args),
    read = (sql, ...args) => db.prepare(sql).all(...args);
  const check = (condition) => {
    if (!condition) throw Error("Provider unavailable");
  };
  // Orders pin a route when reserved. Repricing or refreshing stock cannot
  // move an existing job. Never pool partial quantities across routes.
  function best(sku, units = 1) {
    return read(
      `SELECT channel,o.cost,capacity-coalesce((SELECT sum(j.units) FROM jobs j WHERE j.sku=o.sku AND j.channel=o.channel),0) AS remaining
      FROM offers o JOIN products p USING(sku) WHERE o.sku=? AND p.active=1 AND remaining>=?
      ORDER BY o.cost IS NULL,o.cost ASC,channel ASC`,
      sku,
      units,
    )[0];
  }
  const availability = (sku) => best(sku)?.remaining ?? 0;
  function sync() {
    const data = offerFeed(),
      prices = new Map(),
      before = new Map();
    check(Array.isArray(data));
    for (const row of data) {
      check(
        typeof row.sku === "string" &&
          Number.isSafeInteger(row.packages) &&
          row.packages >= 0 &&
          row.packages <= 10000000 &&
          Number.isSafeInteger(row.price) &&
          row.price > 0 &&
          row.price <= 100000000 &&
          (row.cost == null ||
            (Number.isSafeInteger(row.cost) &&
              row.cost >= 0 &&
              row.cost <= 100000000)),
      );
      check(!prices.has(row.sku) || prices.get(row.sku) === row.price);
      prices.set(row.sku, row.price);
      before.set(row.sku, availability(row.sku));
    }
    run("DELETE FROM offers");
    for (const row of data) {
      const channel = row.channel ?? "default";
      check(
        typeof channel === "string" && /^[a-zA-Z0-9_-]{1,32}$/.test(channel),
      );
      run(
        "INSERT INTO offers VALUES(?,?,?,?)",
        row.sku,
        channel,
        row.cost ?? null,
        channel !== "default" && !(row.cost > 0 && row.cost <= row.price)
          ? 0
          : row.packages,
      );
    }
    const restocked = [];
    for (const [sku, price] of prices) {
      const route = best(sku);
      check(
        run(
          "UPDATE products SET price=?,cost=? WHERE sku=?",
          price,
          route?.cost ?? null,
          sku,
        ).changes === 1,
      );
      if (!before.get(sku) && route) restocked.push(sku);
    }
    return restocked;
  }
  function counts(lines) {
    const units = new Map();
    for (const key of lines) units.set(key, 1 + (units.get(key) || 0));
    return units;
  }
  function hold(ref, lines, targets) {
    for (const [sku, n] of counts(lines)) {
      const route = best(sku, n);
      check(route);
      const target = targets.find((r) => r.sku === sku);
      if (target) check(target.qty === n * 2);
      run(
        "INSERT INTO jobs VALUES(?,?,?,?,?,'held')",
        ref,
        sku,
        route.channel,
        n,
        target?.guild || null,
      );
    }
  }
  function release(ref) {
    run("DELETE FROM jobs WHERE phase='held' AND ref=?", ref);
  }
  function fulfill(ref, lines, targets) {
    // Do not report delivery without a matching paid order and a provider result for every line.
    check(
      read("SELECT 1 FROM orders WHERE id=? AND status='paid'", ref).length ===
        1,
    );
    const rows = read("SELECT * FROM jobs WHERE ref=?", ref),
      wanted = counts(lines);
    check(rows.length === wanted.size);
    for (const row of rows) {
      const target = targets.find((t) => t.sku === row.sku);
      check(
        wanted.get(row.sku) === row.units &&
          row.guild === (target?.guild || null) &&
          (!target || target.qty === row.units * 2),
      );
      if (row.phase === "completed") continue;
      check(
        run(
          "UPDATE jobs SET phase='completed' WHERE ref=? AND sku=? AND phase='held'",
          ref,
          row.sku,
        ).changes === 1,
      );
    }
    return (
      read("SELECT * FROM jobs WHERE ref=? AND phase='completed'", ref)
        .length === wanted.size
    );
  }
  function discrepancies() {
    return read(
      `SELECT o.id FROM orders o WHERE coalesce((SELECT sum(units) FROM jobs WHERE ref=o.id),0)<>CASE WHEN o.status='cancelled' THEN 0 ELSE json_array_length(o.lines) END OR EXISTS(SELECT 1 FROM jobs j WHERE j.ref=o.id AND ((o.status='delivered')<>(j.phase='completed') OR (SELECT count(*) FROM json_each(o.lines) WHERE value=j.sku)<>j.units))`,
    ).length;
  }
  function openOffers() {
    return read("SELECT DISTINCT sku FROM offers")
      .map((x) => x.sku)
      .filter((sku) => availability(sku) > 0);
  }
  return {
    sync,
    availability,
    best,
    hold,
    release,
    fulfill,
    discrepancies,
    openOffers,
  };
}
module.exports = { createProvider };
