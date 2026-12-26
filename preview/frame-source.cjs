// Optional build-time refresh of public Discord metadata, never a customer request.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
function frameSpec(sku, expected) {
  const c = sku?.tenant_metadata?.collectibles,
    item = c?.item;
  assert(
    typeof expected === "string" &&
      /^\d{16,20}$/.test(expected) &&
      sku?.id === expected,
  );
  assert(
    c?.type === 3 &&
      item?.type === 3 &&
      Array.isArray(item.layers) &&
      item.layers.length &&
      item.layers.length <= 18,
  );
  return validateFrame(item);
}
function validateFrame(item) {
  assert(
    Array.isArray(item?.layers) &&
      item.layers.length > 0 &&
      item.layers.length <= 18,
  );
  const { inner_width, overflow_horizontal, overflow_top, overflow_bottom } =
    item;
  assert(
    [inner_width, overflow_horizontal, overflow_top, overflow_bottom].every(
      (n) => Number.isInteger(n) && n >= 0 && n <= 10000,
    ) && inner_width > 0,
  );
  const layers = item.layers.map(({ id, type, order, anchor }) => {
    assert(typeof id === "string" && /^\d{16,20}$/.test(id));
    assert(
      ["staple", "rail", "border"].includes(type) &&
        ["front", "back"].includes(order) &&
        ["top", "center", "bottom"].includes(anchor),
    );
    return { id, type, order, anchor };
  });
  assert(new Set(layers.map((x) => x.id)).size === layers.length);
  return {
    inner_width,
    overflow_horizontal,
    overflow_top,
    overflow_bottom,
    layers,
  };
}
module.exports = { frameSpec, validateFrame };
if (require.main === module) {
  const out = process.argv[2];
  assert(out && out.endsWith(".json"));
  const saved = fs.existsSync(out)
    ? JSON.parse(fs.readFileSync(out, "utf8"))
    : {};
  (async () => {
    const rows = require("./decor-feed.json").extra.filter(
      (x) => x.decorType === "FRAME",
    );
    for (const { slug } of rows) {
      const id = slug.slice(6);
      if (saved[id]) continue;
      try {
        const r = await fetch(
          "https://discord.com/api/v9/store/published-listings/skus/" + id,
          {
            redirect: "error",
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(14000),
          },
        );
        if (r.status === 429) {
          const pause = Number(r.headers.get("retry-after"));
          console.log("rate limit", pause);
          break;
        }
        if (!r.ok) {
          console.log(id, r.status);
          if ([401, 403].includes(r.status)) break;
          continue;
        }
        const sku = (await r.json()).sku;
        saved[id] = frameSpec(sku, id);
        fs.writeFileSync(out, JSON.stringify(saved, null, 1) + "\n");
        if (Object.keys(saved).length % 20 === 0)
          console.log(Object.keys(saved).length);
      } catch (e) {
        console.log(id, e.message.slice(0, 90));
      }
      await new Promise((resolve) => setTimeout(resolve, 850));
    }
    console.log(Object.keys(saved).length, "of", rows.length);
  })().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
