const http = require("node:http"),
  fs = require("node:fs");
const { createFeed } = require("./discord-feed.cjs");
const { createDecorApi } = require("./decor-api.cjs");
const { createRouter } = require("./decor-routing.cjs");
const { createDecorSource } = require("./decor-source.cjs");
const artwork = require("./store-art.cjs");
const ids = require("./services.json").flatMap((s) =>
  s.variants.map((v) => "svc-" + v.id),
);
// The only catalog projection allowed across the customer boundary, in both HTML and JSON.
function customerView(state) {
  const offers = {};
  for (const id of ids) {
    const row = state.offers?.[id];
    if (!row) continue;
    const price =
      Number.isSafeInteger(row.price) && row.price > 0 ? row.price : null;
    const open =
      row.open === true &&
      price !== null &&
      state.providerOpen === true &&
      (id === "svc-1" || id === "svc-2") &&
      Number.isSafeInteger(state.stock?.[id]) &&
      state.stock[id] >= 2 &&
      Date.now() - state.boostAt < 30000 &&
      Date.now() - state.statusAt < 30000;
    offers[id] = { price, open };
  }
  return {
    offers,
    retailAt: Number.isSafeInteger(state.retailAt) ? state.retailAt : null,
  };
}
function customerReview(row) {
  const { guildId, name, members, icon, until, total, quoted } = row;
  return { guildId, name, members, icon, until, total, quoted };
}
function render(raw, state, server = false) {
  const marker = "/*DISCORD_FEED*/ null";
  if (
    !raw.includes(marker) ||
    !raw.includes("/*LAB_AVAILABLE*/ []") ||
    !raw.includes("/*LAB_OVERRIDES*/ []") ||
    raw.includes("<html data-shop-lab")
  )
    throw Error("Build Puni.html first");
  const data = JSON.stringify({ ...customerView(state), server }).replaceAll(
    "<",
    "\\u003c",
  );
  return raw.replace(marker, () => data);
}
function startDiscord(
  filename,
  { feed = createFeed(), decor = createDecorApi() } = {},
) {
  const raw = artwork.local(fs.readFileSync(filename, "utf8"));
  render(raw, {});
  let host;
  let recent = [],
    active = 0;
  const server = http.createServer(
    { requestTimeout: 12000, headersTimeout: 8000 },
    async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' https://punistore.com https://cdn.discordapp.com https://media.discordapp.net data: blob:; connect-src 'self' https://open.er-api.com; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      );
      function send(status, value = null) {
        res.writeHead(status, {
          "Content-Type": "application/json; charset=utf-8",
        });
        res.end(JSON.stringify(value));
      }
      try {
        if (
          req.headers.host !== host ||
          !["none", "same-origin", undefined].includes(
            req.headers["sec-fetch-site"],
          )
        )
          return send(403);
        if (artwork.serve(req, res)) return;
        if (req.method === "GET" && req.url.startsWith("/api/decor/"))
          return await decor.handle(req.url, send);
        if (req.method === "GET" && req.url === "/") {
          const data = await feed.snapshot();
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          return res.end(render(raw, data, true));
        }
        if (req.method === "GET" && req.url === "/api/discord")
          return send(200, customerView(await feed.snapshot()));
        const picking = req.url === "/api/decor/pick";
        if (
          req.method !== "POST" ||
          (!picking && req.url !== "/api/discord/review")
        )
          return send(404);
        if (
          req.headers.origin !== "http://" + host ||
          req.headers["content-type"] !== "application/json" ||
          req.headers["x-puni-review"] !== "1"
        )
          return send(403);
        recent = recent.filter((ts) => Date.now() - ts < 60000);
        if (recent.length >= 12 || active >= 2) return send(429);
        recent.push(Date.now());
        const limit = picking ? 16384 : 2048;
        if (!(Number(req.headers["content-length"]) <= limit)) return send(413);
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > limit) return send(413);
        }
        const data = JSON.parse(body);
        if (picking) {
          active++;
          try {
            const result = await decor.pick(data);
            return result ? send(200, result) : send(409);
          } finally {
            active--;
          }
        }
        if (
          !data ||
          Object.keys(data).some(
            (k) => !["sku", "quantity", "link", "price", "quote"].includes(k),
          )
        )
          return send(400);
        active++;
        try {
          return send(200, customerReview(await feed.review(data)));
        } finally {
          active--;
        }
      } catch {
        return send(409);
      }
    },
  );
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (
        !address ||
        typeof address === "string" ||
        address.address !== "127.0.0.1"
      ) {
        server.close();
        return reject(new Error("Loopback address required"));
      }
      host = "127.0.0.1:" + address.port;
      resolve({
        url: "http://" + host,
        close() {
          server.close();
          server.closeAllConnections();
        },
      });
    });
  });
}
if (require.main === module) {
  if (process.argv.length > 3 || process.argv[2]?.startsWith("--"))
    throw Error("Use node discord-server.cjs Puni.html");
  const feed = createFeed({ apiKey: process.env.PUNI_SUBSAVR_API_KEY });
  const decor = createDecorApi({
    source: createRouter({
      primary: createDecorSource({ key: process.env.PUNI_CHEAPCORD_API_KEY }),
      secondary: feed,
    }),
  });
  startDiscord(process.argv[2] || "Puni.html", { feed, decor }).then(
    ({ url }) => {
      console.log(
        "Puni Store · chỉ kiểm tra dịch vụ, không đặt hàng\n" +
          url +
          "/#server-boost?variant=1\nDecor · " +
          url +
          "/#catalog\nRandom · " +
          url +
          "/#random",
      );
      decor
        .sync()
        .then((summary) =>
          console.log(
            "Decor · số mẫu đối chiếu được",
            summary?.matched ?? "Chưa xác minh",
          ),
        )
        .catch(() => console.log("Decor · Chưa cập nhật"));
      feed
        .snapshot()
        .then((s) =>
          console.log(
            "Gói Puni",
            Object.keys(s.offers).length,
            "/ 14 | Trạng thái API",
            s.providerOpen === null ? "?" : s.providerOpen ? "OK" : "Tạm dừng",
            "| Kho Boost",
            s.boostAt ? "OK" : "Chưa xác minh",
            "| Kho Decor",
            s.decorAt ? "OK" : "Chưa xác minh",
          ),
        );
    },
  );
}
module.exports = { startDiscord, render };
