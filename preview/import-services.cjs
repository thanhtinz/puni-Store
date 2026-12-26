// Extract only public display fields. Stock and checkout require V2.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const sections = ["boost", "nitro", "members", "engagement"];
function validateServices(rows) {
  const slugs = new Set(),
    ids = new Set();
  for (const row of rows) {
    assert(/^[a-z]+(-[a-z]+)*$/.test(row.slug) && !slugs.has(row.slug));
    slugs.add(row.slug);
    assert(
      sections.includes(row.section) &&
        typeof row.name === "string" &&
        row.name.length > 0,
    );
    assert(
      row.from === null || (Number.isSafeInteger(row.from) && row.from > 0),
    );
    assert(["automatic", "assisted"].includes(row.delivery));
    assert(Array.isArray(row.variants) && row.variants.length);
    for (const v of row.variants) {
      assert(
        Number.isSafeInteger(v.id) &&
          v.id > 0 &&
          !ids.has(v.id) &&
          v.sellable === false &&
          (row.from === null
            ? v.minTotalCents === null
            : Number.isSafeInteger(v.minTotalCents) &&
              v.minTotalCents >= row.from) &&
          typeof v.name === "string",
      );
      ids.add(v.id);
    }
    if (row.from !== null)
      assert.equal(
        Math.min(...row.variants.map((v) => v.minTotalCents)),
        row.from,
      );
    if (row.quantity) {
      const { min, max, step } = row.quantity;
      assert(
        [min, max, step].every((n) => Number.isSafeInteger(n) && n > 0) &&
          max >= min &&
          (max - min) % step === 0,
      );
    }
  }
  return rows;
}
module.exports = { validateServices };
if (require.main === module) {
  const read = (key) =>
    fs
      .readFileSync(path.join(process.argv[2], key + ".html"), "utf8")
      .split("<main")[1]
      .split("</main>")[0];
  const cards = (key) =>
    read(key)
      .split('class="card product-card')
      .slice(1)
      .map((x) => x.split("</article>")[0]);
  const index = cards("products");
  const rows = [];
  for (const section of sections) {
    for (const card of cards(section)) {
      const [, slug, variant] = card.match(
        /href="\/product\/([a-z-]+)\?variant=(\d+)"/,
      );
      assert(
        index.some((item) =>
          item.includes('href="/product/' + slug + "?variant=" + variant + '"'),
        ),
      );
      const name = card.match(/<h3>([^<]+)<\/h3>/)[1];
      const detail = read(slug);
      const price = card
        .match(/class="price">(.*?)<\/div>/)[1]
        .replace(/<[^>]+>/g, "")
        .trim();
      assert(
        card.includes("is-oos") &&
          detail.includes("Out of stock") &&
          detail.includes(">" + name + "<"),
      );
      assert(price === "Contact us" || /^From \$\d+\.\d{2}$/.test(price));
      const from =
        price === "Contact us" ? null : Number(price.slice(6).replace(".", ""));
      const variants = [
        ...detail.matchAll(
          /<button id="variant-(\d+)"([^>]+)><span class="variant-name">([^<]+)<\/span><span class="variant-price">([^<]+)<\/span>/g,
        ),
      ].map(([, id, props, label, status]) => {
        assert(
          props.includes("disabled=") && status === "Out of stock",
          "Check stock and ordering in V2 before updating",
        );
        return { id: +id, name: label, sellable: false };
      });
      assert.equal(variants[0].id, +variant);
      const qty = detail.match(
        /<input id="quantity"[^>]*?min="(\d+)" max="(\d+)" step="(\d+)"/,
      );
      const quantity = qty
        ? { min: +qty[1], max: +qty[2], step: +qty[3] }
        : null;
      assert(quantity || section === "nitro");
      // Contact-only services can have a $0.00 placeholder in the order form.
      // Only use a total when the listing actually has a price and the
      // selected package and default quantity match the public detail page.
      for (const v of variants) {
        const page = variants.length === 1 ? detail : read("variant-" + v.id);
        assert(page.includes(">" + name + "<"), slug);
        const selected = page.match(
          /<button id="variant-(\d+)"([^>]+)aria-checked="true"([^>]*)><span class="variant-name">([^<]+)<\/span><span class="variant-price">([^<]+)<\/span>/,
        );
        assert(
          selected &&
            +selected[1] === v.id &&
            selected[4] === v.name &&
            selected[5] === "Out of stock" &&
            (selected[2] + selected[3]).includes("disabled="),
          slug + " variant " + v.id,
        );
        v.minTotalCents = null;
        if (from === null) continue;
        const input = page.match(
          /<input id="quantity"[^>]*value="(\d+)"[^>]*>/,
        );
        if (quantity) assert.equal(Number(input?.[1]), quantity.min);
        const amount = page.match(
          /class="buy-total"><span>Total<\/span><strong>\$(\d+)\.(\d{2})<\/strong>/,
        );
        assert(amount, "Check minimum price for " + slug);
        v.minTotalCents = Number(amount[1] + amount[2]);
      }
      const automatic = detail.includes(
        "Delivery starts automatically as soon as your payment is confirmed.",
      );
      const assisted = detail.includes("Delivered by our team after payment");
      assert(automatic !== assisted, "Check delivery information for " + slug);
      const delivery = automatic ? "automatic" : "assisted";
      rows.push({ slug, section, name, from, quantity, variants, delivery });
    }
  }
  validateServices(rows);
  assert.equal(index.length, rows.length);
  const dest = path.join(__dirname, "services.json");
  if (process.argv[3] === "--write")
    fs.writeFileSync(dest, JSON.stringify(rows, null, 2) + "\n");
  else assert.deepEqual(require(dest), rows);
  console.log(
    "Verified",
    rows.length,
    "products,",
    rows.flatMap((r) => r.variants).length,
    "variants, delivery information checked.",
  );
}
