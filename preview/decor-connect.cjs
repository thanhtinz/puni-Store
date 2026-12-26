// Operator-only local launcher. It receives one credential via an anonymous pipe.
const { createDecorSource } = require("./decor-source.cjs");
const { createDecorApi } = require("./decor-api.cjs");
const { startDiscord } = require("./discord-server.cjs");
const { catalog } = require("./media-source.cjs");
const path = require("node:path");
const products = catalog(
  require("./decor-feed.json"),
  require("./catalog.json"),
);
function readOnlyRequest(url, options) {
  if (
    options.method !== "GET" ||
    options.redirect !== "error" ||
    options.body !== undefined ||
    !/^https:\/\/api\.cheapcord\.com\/v1\/products(?:\?limit=500&offset=\d+|\/\d{16,20})$/.test(
      url,
    )
  )
    throw Error("Rejected operation");
  return fetch(url, options);
}
async function connect(
  key,
  file,
  request = readOnlyRequest,
  createReview = false,
) {
  const review = createReview ? require("./decor-review.cjs") : null;
  const source = createDecorSource({
    key,
    request,
    reviewDetails: review?.details,
  });
  let changes;
  const result = await source.inspect(
    products,
    review
      ? (entries) => {
          changes = review.compare(products, entries);
        }
      : undefined,
  );
  if (!["ready", "partial"].includes(result.status)) return { result };
  const decor = createDecorApi({ source });
  const server = await startDiscord(file, { decor });
  let report;
  if (changes) {
    try {
      report = review.writeReview(file, changes);
    } catch {
      report = null;
    }
  }
  return {
    result: {
      ...result,
      ...(changes ? { report } : {}),
      port: Number(new URL(server.url).port),
    },
    server,
  };
}
async function main() {
  const createReview = process.argv[3] === "--review";
  if (process.stdin.isTTY || process.argv.length > (createReview ? 4 : 3))
    throw Error("Private input required");
  const bytes = Buffer.alloc(512);
  let size = 0;
  try {
    for await (const part of process.stdin) {
      if (size + part.length > bytes.length) throw Error("Input too long");
      part.copy(bytes, size);
      size += part.length;
      part.fill(0);
    }
    const key = bytes.toString("utf8", 0, size).trim();
    bytes.fill(0);
    const file = process.argv[2] || path.join(__dirname, "Puni.html");
    const { result, server } = await connect(
      key,
      file,
      readOnlyRequest,
      createReview,
    );
    process.stdout.write(JSON.stringify(result) + "\n");
    if (!server) process.exitCode = 1;
  } finally {
    bytes.fill(0);
  }
}
if (require.main === module)
  main().catch(() => {
    process.stdout.write('{"status":"error"}\n');
    process.exitCode = 1;
  });
module.exports = { connect, readOnlyRequest };
