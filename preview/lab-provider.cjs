// Transactional test double for the supplier. No credentials, gateway or outbound requests.
// Quantities here count provider packages, not individual boosts.
function createProvider(db, offerFeed) {
  db.exec(`CREATE TABLE offers(sku TEXT PRIMARY KEY REFERENCES products, capacity INTEGER NOT NULL CHECK(capacity>=0));
 CREATE TABLE jobs(ref TEXT NOT NULL REFERENCES orders,sku TEXT NOT NULL REFERENCES products,units INTEGER NOT NULL CHECK(units>0),guild TEXT,phase TEXT NOT NULL CHECK(phase IN ('held','completed')),PRIMARY KEY(ref,sku));
 CREATE INDEX bySku ON jobs(sku);`);
  const run = (sql, ...args) => db.prepare(sql).run(...args),
    read = (sql, ...args) => db.prepare(sql).all(...args);
  const check = (condition) => {
    if (!condition) throw Error("Provider unavailable");
  };
  const availability = (sku) =>
    read(
      "SELECT max(0,capacity-coalesce((SELECT sum(units) FROM jobs WHERE sku=?),0)) n FROM offers JOIN products USING(sku) WHERE active=1 AND sku=?",
      sku,
      sku,
    )[0]?.n ?? 0;
  function sync() {
    const data = offerFeed(),
      found = new Set(),
      restocked = [];
    check(Array.isArray(data));
    for (const row of data) {
      check(
        !found.has(row.sku) &&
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
      found.add(row.sku);
      const before = availability(row.sku);
      check(
        run(
          "UPDATE products SET price=?,cost=? WHERE sku=?",
          row.price,
          row.cost ?? null,
          row.sku,
        ).changes === 1,
      );
      run("INSERT OR REPLACE INTO offers VALUES(?,?)", row.sku, row.packages);
      if (!before && availability(row.sku) > 0) restocked.push(row.sku);
    }
    for (const p of read("SELECT sku FROM offers"))
      if (!found.has(p.sku)) run("DELETE FROM offers WHERE sku=?", p.sku);
    return restocked;
  }
  function counts(lines) {
    const units = new Map();
    for (const key of lines) units.set(key, 1 + (units.get(key) || 0));
    return units;
  }
  function hold(ref, lines, targets) {
    for (const [sku, n] of counts(lines)) {
      check(availability(sku) >= n);
      const target = targets.find((r) => r.sku === sku);
      if (target) check(target.qty === n * 2);
      run(
        "INSERT INTO jobs VALUES(?,?,?,?,'held')",
        ref,
        sku,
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
    return read("SELECT sku FROM offers")
      .map((x) => x.sku)
      .filter((sku) => availability(sku) > 0);
  }
  return {
    sync,
    availability,
    hold,
    release,
    fulfill,
    discrepancies,
    openOffers,
  };
}
module.exports = { createProvider };
