// Retail bands in USD cents are shared by the browser and both servers.
const pickBands = [
  [1, 199],
  [200, 299],
  [300, 399],
  [400, 599],
  [600, 100000000],
];
function pickPool(rows, choice, retail) {
  if (
    !choice ||
    typeof choice !== "object" ||
    Array.isArray(choice) ||
    Object.keys(choice).some(
      (k) => !["bands", "quantity", "kinds", "groups", "skip"].includes(k),
    )
  )
    throw Error("Invalid selection");
  const { bands, quantity, kinds, groups, skip } = choice;
  const list = (v, n, f) =>
    Array.isArray(v) &&
    v.length <= n &&
    v.every(f) &&
    new Set(v).size === v.length;
  if (
    !list(
      bands,
      5,
      (n) => Number.isInteger(n) && n >= 0 && n < pickBands.length,
    ) ||
    !bands.length ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 10 ||
    !list(kinds, 5, (k) => typeof k === "string" && /^[A-Z_]{1,40}$/.test(k)) ||
    !list(
      groups,
      100,
      (k) => typeof k === "string" && /^[a-z0-9-]{1,120}$/.test(k),
    ) ||
    !list(skip, 100, (k) => typeof k === "string" && /^\d{16,20}$/.test(k))
  )
    throw Error("Invalid options");
  const omitted = new Set(skip);
  return rows.filter((x) => {
    if (
      x.upcoming ||
      !/^\d{16,20}$/.test(x.decorSku) ||
      omitted.has(x.decorSku) ||
      (groups.length && !groups.includes(x.collectionSlug)) ||
      (kinds.length && !kinds.includes(x.decorType))
    )
      return false;
    const value = retail(x);
    return (
      Number.isSafeInteger(value) &&
      bands.some((i) => value >= pickBands[i][0] && value <= pickBands[i][1])
    );
  });
}
function pickSome(pool, n, index) {
  const picked = [];
  while (pool.length && picked.length < n) {
    const i = index(pool.length);
    picked.push(pool[i]);
    pool[i] = pool.at(-1);
    pool.pop();
  }
  return picked;
}
/*NODE_ONLY*/
const { randomInt } = require("node:crypto");
function draw(pool, n) {
  return pickSome(pool, n, randomInt);
}
module.exports = { pickPool, draw };
