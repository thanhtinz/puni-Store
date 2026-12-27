const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path");
const { randomBytes } = require("node:crypto");
const artwork = require("./store-art.cjs");
const { createLab } = require("./lab-core.cjs");
const { readInvite, validBoostQuantity } = require("./boost-invite.cjs");
const shopper = new Set([
  "pickDecor",
  "checkGiftRecipient",
  "allowGiftDm",
  "retryGiftDm",
  "reviewBoost",
  "account",
  "watch",
  "quote",
  "reserve",
  "cancel",
  "mockLink",
  "mockConfirm",
  "mockOrders",
  "unlink",
]);
const management = new Set([
  "catalog",
  "dashboard",
  "syncProvider",
  "visibility",
  "discount",
  "deliver",
  "cancel",
  "simulate",
]);
function startLab(
  filename,
  { admin = false, inviteFetch = fetch, offerFeed = () => [] } = {},
) {
  const html = artwork.local(fs.readFileSync(filename, "utf8")),
    store = createLab(Date.now, offerFeed);
  const adminHtml = fs.readFileSync(
    path.join(__dirname, "lab-admin.html"),
    "utf8",
  );
  const sessions = new Map(),
    secret = () => randomBytes(24).toString("hex");
  const cookie = "puniLab" + secret().slice(0, 8);
  function originHost() {
    const address = server.address();
    if (
      !address ||
      typeof address === "string" ||
      address.address !== "127.0.0.1"
    )
      throw Error("Loopback required");
    return "127.0.0.1:" + address.port;
  }
  const server = http.createServer(async (req, res) => {
    const host = originHost();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' https://punistore.com https://cdn.discordapp.com https://media.discordapp.net data: blob:; connect-src 'self' https://open.er-api.com; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    const fail = (code = 400) => {
      res.writeHead(code);
      res.end("Unavailable");
    };
    try {
      if (
        req.headers.host !== host ||
        !["same-origin", "none", undefined].includes(
          req.headers["sec-fetch-site"],
        )
      )
        return fail(403);
      if (artwork.serve(req, res)) return;
      const sid = (req.headers.cookie || "")
        .split("; ")
        .find((s) => s.startsWith(cookie + "="))
        ?.slice(cookie.length + 1);
      let session = sessions.get(sid);
      if (
        req.method === "GET" &&
        (req.url === "/" || (admin && req.url === "/admin"))
      ) {
        if (!session) {
          if (sessions.size >= 80) return fail(429);
          const id = secret();
          // Synthetic identity is generated here. A client cannot supply an account or a role.
          const mockUser =
            "8" +
            BigInt("0x" + randomBytes(7).toString("hex"))
              .toString()
              .padStart(17, "0");
          session = { id, token: secret(), hits: [], mockUser };
          sessions.set(id, session);
          res.setHeader(
            "Set-Cookie",
            cookie + "=" + id + "; HttpOnly; SameSite=Strict; Path=/",
          );
        }
        res.setHeader("Content-Type", "text/html;charset=utf-8");
        const manage = req.url === "/admin";
        if (manage) session.adminToken = secret();
        const prices = manage
          ? []
          : store.handle({ id: session.id, role: "customer" }, "prices");
        const page = manage
          ? adminHtml
          : html
              .replace(/\/\*LAB_AVAILABLE\*\/\s*\[\]/, () =>
                JSON.stringify(
                  store.handle(
                    { id: session.id, role: "customer" },
                    "openOffers",
                  ),
                ).replaceAll("<", "\\u003c"),
              )
              .replace(/\/\*LAB_OVERRIDES\*\/\s*\[\]/, () =>
                JSON.stringify(prices).replaceAll("<", "\\u003c"),
              );
        return res.end(
          page.replace(
            '<html lang="vi">',
            '<html lang="vi" data-shop-lab="' +
              (manage ? session.adminToken : session.token) +
              '">',
          ),
        );
      }
      if (
        req.method !== "POST" ||
        !["/lab", "/manage"].includes(req.url) ||
        !session ||
        req.headers.origin !== "http://" + host ||
        req.headers["content-type"] !== "application/json"
      )
        return fail(403);
      const manage = req.url === "/manage",
        token = manage ? session.adminToken : session.token;
      if (!token || token !== req.headers["x-puni-lab"] || (manage && !admin))
        return fail(403);
      session.hits = session.hits.filter((t) => Date.now() - t < 60000);
      if (session.hits.length >= 90) return fail(429);
      session.hits.push(Date.now());
      const chunks = [];
      let len = 0;
      for await (const chunk of req) {
        len += chunk.length;
        if (len > 65536) return fail(413);
        chunks.push(chunk);
      }
      const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!(manage ? management : shopper).has(data.action)) return fail(403);
      if (
        !manage &&
        ["checkGiftRecipient", "retryGiftDm"].includes(data.action)
      ) {
        const now = Date.now();
        session.giftHits = (session.giftHits || []).filter(
          (ts) => now - ts < 60000,
        );
        if (session.giftHits.length >= 8) return fail(429);
        session.giftHits.push(now);
      }
      const actor = { id: session.id, role: manage ? "admin" : "customer" };
      let result;
      if (!manage && data.action === "reviewBoost") {
        if (
          !validBoostQuantity(data.quantity) ||
          !["svc-1", "svc-2"].includes(data.sku)
        )
          return fail(400);
        const now = Date.now();
        session.checks = (session.checks || []).filter((t) => now - t < 60000);
        if (session.checks.length >= 10) return fail(429);
        session.checks.push(now);
        const seq = (session.seq || 0) + 1;
        session.seq = seq;
        const target = await readInvite(data.link, inviteFetch);
        if (seq !== session.seq) return fail(409);
        result = {
          ...target,
          ...store.issueBoost(session.id, data.sku, data.quantity, target),
        };
      } else if (!manage && data.action === "mockLink") {
        const { code } = store.handle(actor, "issueLink");
        store.discord({ user: session.mockUser, command: "link", arg: code });
        if (!store.handle(actor, "account").linkRequested) return fail(409);
        result = { confirm: true };
      } else if (!manage && data.action === "mockConfirm") {
        result = store.handle(actor, "confirmLink", {
          discord: session.mockUser,
        });
      } else if (!manage && data.action === "mockOrders") {
        result = store.discord({ user: session.mockUser, command: "orders" });
      } else if (manage && data.action === "simulate") {
        const order = store
          .handle(actor, "dashboard")
          .orders.find((o) => o.id === data.id && o.status === "reserved");
        if (!order) return fail(409);
        result = store.accept(
          store.fixtureEvent(order.id, order.total),
          data.auto === true,
        );
      } else result = store.handle(actor, data.action, data);
      if (["simulate", "deliver", "retryGiftDm"].includes(data.action))
        await store.flushGiftDMs();
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result));
    } catch {
      fail(409);
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () =>
      resolve({
        url: "http://" + originHost(),
        store,
        close: () => {
          server.close();
          server.closeAllConnections();
          store.close();
        },
      }),
    );
  });
}
if (require.main === module) {
  const admin = process.argv.includes("--admin");
  const boost = process.argv.includes("--simulate-boost")
    ? require("./services.json")
        .find((s) => s.section === "boost")
        .variants.map((v) => ({
          sku: "svc-" + v.id,
          packages: 100,
          price: v.minTotalCents,
        }))
    : [];
  // Only the explicitly selected local fixture uses simulated Decor stock.
  const decor = [];
  if (process.argv.includes("--simulate-decor")) {
    const groups = new Map();
    for (const row of require("./media-source.cjs").catalog(
      require("./decor-feed.json"),
      require("./catalog.json"),
    )) {
      const price = row.variants[0].sellPriceUsdCents;
      if (row.upcoming || !price || !/^\d{16,20}$/.test(row.decorSku)) continue;
      const bucket =
        row.decorType +
        "-" +
        [200, 300, 400, 600].filter((min) => price >= min).length;
      const size = groups.get(bucket) || 0;
      if (size >= 10) continue;
      groups.set(bucket, size + 1);
      decor.push(
        {
          sku: row.slug,
          price,
          channel: "one",
          cost: Math.ceil(price * 0.8),
          packages: 2,
        },
        {
          sku: row.slug,
          price,
          channel: "two",
          cost: Math.ceil(price * 0.7),
          packages: 1,
        },
      );
    }
  }
  const offerFeed = () => [...boost, ...decor];
  startLab(process.argv[2] || "Puni.html", { admin, offerFeed }).then(
    ({ url }) =>
      console.log(
        "Puni local · dữ liệu thử, mất khi tắt\n" +
          url +
          (admin
            ? "\n" +
              url +
              "/admin · mọi người dùng trên máy này có thể quản trị dữ liệu thử"
            : ""),
      ),
  );
}
module.exports = { startLab };
