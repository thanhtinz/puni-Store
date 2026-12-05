import "./test-bootstrap";
/**
 * Kiểm chứng TOOL BOOST bản gọn qua API Veyra (lib veyra-boost):
 * chạy với MOCK server tại chỗ — KHÔNG gọi Veyra thật, KHÔNG tạo
 * boost thật (tốn tiền). Fixture GET /boosts/{id} dùng ĐÚNG JSON mẫu
 * trong tài liệu chính thức Tín gửi 2026-11-30 (boost completed
 * 14/14, 2 accounts humanized/joined + already_in).
 * Ca kiểm: parse balance; MUA TOKEN — POST /orders gửi đúng body +
 * parse fixture đơn (order {number:48012, unit_price, total} +
 * tokens[] + số dư mới), validate quantity 1–1000, ước tính mua;
 * tạo boost gửi đúng body (invite/boosts/product/watermark) +
 * parse response 201 (status boosting + số dư mới); parse fixture
 * completed (boosts_applied, accounts masked); list boosts; map
 * lỗi theo bảng code (watermark_missing phải trỏ về portal mục
 * Watermarks, insufficient_balance, unauthorized, out_of_stock,
 * boost_unavailable); chặn validate phía mình KHÔNG gọi server
 * (số lẻ, <2, >200, cả product+order, thiếu cả hai); ước tính chi
 * phí boost theo giá tài liệu (1month €0,32/token, 3month
 * €0,82/token, phí €0,02/boost; nguồn order chỉ phí); API key
 * không rò vào message lỗi; token lưu MÃ HOÁ (secret-box roundtrip
 * khi có APP_ENC_KEY); XEM TRƯỚC SERVER theo invite (lib
 * discord-invite): trích code từ mọi dạng link, parse fixture
 * Discord API thật (guild/icon/member counts/expires_at), 404 →
 * not_found, hết hạn → expired, lỗi mạng không ném; nguồn file:
 * cấu trúc 2 tab + menu dash + actions có đủ chốt
 * (requireDashSession, chống trùng, lưu token mã hoá, không log
 * token) + form có xem trước invite và ô số boost nhập tự do.
 * Chạy: npx tsx scripts/test-veyra-boost.ts
 */
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import {
  getVeyraBalance, createVeyraBoost, getVeyraBoost, listVeyraBoosts,
  createVeyraOrder, validateCreateOrderInput, estimateOrderCostEur,
  validateCreateBoostInput, estimateBoostCostEur, VeyraBoostError,
} from "../src/lib/veyra-boost";
import { encryptSecret, decryptSecret } from "../src/lib/secret-box";
import {
  hashToken, maskToken, parseUploadText, planVaultInsert, vaultTokensUsedForBoost,
} from "../src/lib/veyra-vault";
import {
  extractInviteCode, parseDiscordInvitePreview, fetchDiscordInvitePreview,
  fetchDiscordInvitePreviewCached, boostLevelFromCount,
  guildIconUrl, guildInitials, inviteExpired,
} from "../src/lib/discord-invite";

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); } else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); } };

const API_KEY = "vb_live_TESTKEY_should_never_leak";

/** Fixture NGUYÊN VĂN từ tài liệu Tín gửi (response GET /boosts/{id}). */
const FIXTURE_BOOST = {
  id: "0b6f0a52-0f5e-4d1c-9a8e-3c1d2b4e5f60",
  status: "completed",
  invite: "discord.gg/yourserver",
  boosts_requested: 14,
  boosts_applied: 14,
  tokens: 7,
  watermark: true,
  source: "stock",
  order_id: "7f3902c5-76bd-4cb1-80e0-2716459a001f",
  fee: 0.28,
  currency: "EUR",
  provider_status: "done",
  error: null,
  accounts: [
    { token: "MTk4Mz••••x9Qa", watermark: "humanized", boost: "joined", boosts: 2, note: null },
    { token: "MTk5MD••••Pz3k", watermark: "humanized", boost: "already_in", boosts: 2, note: null },
  ],
  created_at: "2026-11-28T14:02:11.000Z",
  finished_at: "2026-11-28T14:04:37.000Z",
};

/** Fixture POST /orders theo đúng response mẫu tài liệu Tín gửi. */
const FIXTURE_ORDER = { id: "9c8b7a65-1111-4222-8333-444455556666", number: 48012, product: "1month", quantity: 10, unit_price: 0.32, total: 3.2 };
const FIXTURE_TOKENS = Array.from({ length: 10 }, (_, i) => `MTk5MDAwMDAwMDAwMDAwMDA${i}.fake.token-${i}`);

let lastPostBody: Record<string, unknown> | null = null;
let lastOrderBody: Record<string, unknown> | null = null;
let requestCount = 0;

function mockServer(): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    requestCount++;
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const send = (status: number, obj: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    if (req.headers.authorization !== `Bearer ${API_KEY}`) {
      return send(401, { error: { code: "unauthorized", message: "Missing or invalid API key." } });
    }
    if (url.pathname.endsWith("/balance")) {
      return send(200, { balance: 42.5, currency: "EUR" });
    }
    if (req.method === "POST" && url.pathname.endsWith("/orders")) {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}") as Record<string, unknown>;
        lastOrderBody = body;
        if (body.product === "3month" && body.quantity === 999) return send(402, { error: { code: "insufficient_balance", message: "Not enough balance. Charge your balance first." } });
        if (body.quantity === 998) return send(409, { error: { code: "out_of_stock", message: "Not enough tokens in stock." } });
        return send(201, { order: FIXTURE_ORDER, tokens: FIXTURE_TOKENS, balance: 39.3 });
      });
      return;
    }
    if (req.method === "POST" && url.pathname.endsWith("/boosts")) {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}") as Record<string, unknown>;
        lastPostBody = body;
        const invite = String(body.invite || "");
        if (invite.includes("lowbalance")) return send(402, { error: { code: "insufficient_balance", message: "Not enough balance. Charge your balance first." } });
        if (invite.includes("nowatermark")) return send(400, { error: { code: "watermark_missing", message: "No watermark set up." } });
        if (invite.includes("nostock")) return send(409, { error: { code: "out_of_stock", message: "Not enough tokens in stock." } });
        if (invite.includes("boostoff")) return send(503, { error: { code: "boost_unavailable", message: "Boosting is switched off." } });
        return send(201, {
          boost: { ...FIXTURE_BOOST, id: "11111111-2222-3333-4444-555555555555", status: "boosting", boosts_applied: 0, finished_at: null },
          balance: 39.98,
        });
      });
      return;
    }
    if (req.method === "GET" && /\/boosts\/[^/]+$/.test(url.pathname)) {
      return send(200, { boost: FIXTURE_BOOST });
    }
    if (req.method === "GET" && url.pathname.endsWith("/boosts")) {
      return send(200, { boosts: [FIXTURE_BOOST] });
    }
    return send(404, { error: { code: "not_found", message: "Not found." } });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({ server, base: `http://127.0.0.1:${addr.port}/api/v1` });
    });
  });
}

async function expectVeyraError(n: string, fn: () => Promise<unknown>, code: string, msgPart: string) {
  try {
    await fn();
    check(n, false, "không ném lỗi");
  } catch (e) {
    const ve = e as VeyraBoostError;
    check(n, ve instanceof VeyraBoostError && ve.code === code && ve.message.includes(msgPart) && !ve.message.includes(API_KEY), `code=${ve.code} msg=${ve.message}`);
  }
}

/** Fixture invite Discord API theo FORMAT THẬT (GET /invites/{code}
 *  ?with_counts=true&with_expiration=true). */
const FIXTURE_INVITE = {
  type: 0,
  code: "punistore",
  max_age: 0,
  max_uses: 0,
  temporary: false,
  created_at: "2026-11-01T00:00:00.000Z",
  expires_at: null as string | null,
  guild: {
    id: "1505404647924564091",
    name: "Puni Store",
    splash: null,
    banner: null,
    description: null,
    icon: "1a2b3c4d5e6f708192a3b4c5d6e7f809" as string | null,
    features: ["COMMUNITY"],
    verification_level: 2,
    vanity_url_code: "punistore",
    premium_subscription_count: 18,
    premium_tier: 3,
  },
  channel: { id: "1505410533938172054", name: "ticket", type: 0 },
  approximate_member_count: 1234,
  approximate_presence_count: 234,
};

async function main() {
  const { server, base } = await mockServer();
  const cfg = { apiKey: API_KEY, baseUrl: base };
  try {
    /* ── Balance ── */
    const bal = await getVeyraBalance(cfg);
    check("balance parse", bal.balance === 42.5 && bal.currency === "EUR", JSON.stringify(bal));

    /* ── Mua token: POST /orders ── */
    const bought = await createVeyraOrder({ product: "1month", quantity: 10 }, cfg);
    check("orders: body đúng hợp đồng", lastOrderBody?.product === "1month" && lastOrderBody?.quantity === 10, JSON.stringify(lastOrderBody));
    check("orders: parse order fixture", bought.order.number === 48012 && bought.order.product === "1month" && bought.order.quantity === 10 && bought.order.unitPriceEur === 0.32 && bought.order.totalEur === 3.2, JSON.stringify(bought.order));
    check("orders: tokens + số dư mới", bought.tokens.length === 10 && bought.tokens[0] === FIXTURE_TOKENS[0] && bought.balanceAfter === 39.3);
    await expectVeyraError("orders: 402 insufficient_balance", () => createVeyraOrder({ product: "3month", quantity: 999 }, cfg), "insufficient_balance", "Charge");
    await expectVeyraError("orders: 409 out_of_stock", () => createVeyraOrder({ product: "1month", quantity: 998 }, cfg), "out_of_stock", "Kho token");
    check("orders: validate quantity 0/1001/gói sai", validateCreateOrderInput({ product: "1month", quantity: 0 }) !== null && validateCreateOrderInput({ product: "1month", quantity: 1001 }) !== null && validateCreateOrderInput({ product: "6month" as never, quantity: 1 }) !== null && validateCreateOrderInput({ product: "3month", quantity: 1000 }) === null);
    check("orders: ước tính 10 × 0,32 = 3,20", estimateOrderCostEur("1month", 10) === 3.2 && estimateOrderCostEur("3month", 10) === 8.2);

    /* ── Token lưu mã hoá (secret-box của repo) ── */
    const enc = encryptSecret(JSON.stringify(FIXTURE_TOKENS));
    if (process.env.APP_ENC_KEY) {
      check("token mã hoá: tiền tố enc: + không chứa token thô + giải mã khớp", enc.startsWith("enc:") && !enc.includes(FIXTURE_TOKENS[0]) && JSON.parse(decryptSecret(enc))[3] === FIXTURE_TOKENS[3]);
    } else {
      check("token mã hoá: roundtrip (dev không APP_ENC_KEY — dạng rõ cho phép ở dev)", JSON.parse(decryptSecret(enc))[0] === FIXTURE_TOKENS[0]);
    }

    /* ── Tạo boost: body + parse 201 ── */
    const created = await createVeyraBoost({ invite: "discord.gg/yourserver", boosts: 14, product: "1month", watermark: true }, cfg);
    check("POST body đúng hợp đồng", lastPostBody?.invite === "discord.gg/yourserver" && lastPostBody?.boosts === 14 && lastPostBody?.product === "1month" && lastPostBody?.watermark === true && !("order" in (lastPostBody ?? {})), JSON.stringify(lastPostBody));
    check("parse 201: status boosting + số dư mới", created.boost.status === "boosting" && created.boost.id.startsWith("1111") && created.balanceAfter === 39.98);
    const createdOrder = await createVeyraBoost({ invite: "discord.gg/yourserver", boosts: 4, order: "48012" }, cfg);
    check("nguồn order: body có order, không product, watermark mặc định false", lastPostBody?.order === "48012" && !("product" in (lastPostBody ?? {})) && lastPostBody?.watermark === false && createdOrder.boost.id.startsWith("1111"));

    /* ── Parse fixture completed nguyên văn ── */
    const got = await getVeyraBoost(FIXTURE_BOOST.id, cfg);
    check("fixture: status/boosts/tokens/fee", got.status === "completed" && got.boostsRequested === 14 && got.boostsApplied === 14 && got.tokens === 7 && got.feeEur === 0.28 && got.watermark === true);
    check("fixture: accounts masked nguyên trạng", got.accounts.length === 2 && got.accounts[0].token === "MTk4Mz••••x9Qa" && got.accounts[0].watermark === "humanized" && got.accounts[0].boost === "joined" && got.accounts[1].boost === "already_in" && got.accounts[1].boosts === 2);
    check("fixture: order_id/provider_status/thời gian", got.orderId === FIXTURE_BOOST.order_id && got.providerStatus === "done" && got.finishedAt === FIXTURE_BOOST.finished_at && got.error === null);

    /* ── List ── */
    const list = await listVeyraBoosts(20, cfg);
    check("list boosts parse", list.length === 1 && list[0].id === FIXTURE_BOOST.id);

    /* ── Map lỗi theo bảng code ── */
    await expectVeyraError("lỗi 402 insufficient_balance → tiếng Việt + nạp ở portal", () => createVeyraBoost({ invite: "discord.gg/lowbalance", boosts: 2, product: "1month" }, cfg), "insufficient_balance", "Charge");
    await expectVeyraError("lỗi 400 watermark_missing → trỏ portal mục Watermarks", () => createVeyraBoost({ invite: "discord.gg/nowatermark", boosts: 2, product: "1month", watermark: true }, cfg), "watermark_missing", "Watermarks");
    await expectVeyraError("lỗi 409 out_of_stock", () => createVeyraBoost({ invite: "discord.gg/nostock", boosts: 2, product: "3month" }, cfg), "out_of_stock", "Kho token");
    await expectVeyraError("lỗi 503 boost_unavailable", () => createVeyraBoost({ invite: "discord.gg/boostoff", boosts: 2, product: "1month" }, cfg), "boost_unavailable", "tạm tắt");
    await expectVeyraError("lỗi 401 unauthorized với key sai", () => getVeyraBalance({ apiKey: "vb_live_WRONG", baseUrl: base }), "unauthorized", "API key");

    /* ── Validate phía mình: không gọi server ── */
    const before = requestCount;
    check("validate: số lẻ bị chặn", validateCreateBoostInput({ invite: "discord.gg/x", boosts: 3, product: "1month" }) !== null);
    check("validate: <2 bị chặn", validateCreateBoostInput({ invite: "discord.gg/x", boosts: 0, product: "1month" }) !== null);
    check("validate: >200 bị chặn", validateCreateBoostInput({ invite: "discord.gg/x", boosts: 202, product: "1month" }) !== null);
    check("validate: cả product+order bị chặn", validateCreateBoostInput({ invite: "discord.gg/x", boosts: 2, product: "1month", order: "1" }) !== null);
    check("validate: thiếu cả hai nguồn bị chặn", validateCreateBoostInput({ invite: "discord.gg/x", boosts: 2 }) !== null);
    check("validate: thiếu invite bị chặn", validateCreateBoostInput({ invite: "  ", boosts: 2, product: "1month" }) !== null);
    check("validate: hợp lệ qua", validateCreateBoostInput({ invite: "discord.gg/x", boosts: 200, order: "48012", watermark: true }) === null);
    await expectVeyraError("createVeyraBoost chặn validate trước khi gọi API", () => createVeyraBoost({ invite: "discord.gg/x", boosts: 7, product: "1month" }, cfg), "invalid_input", "số chẵn");
    check("validate không tốn request nào lên server", requestCount === before, `requests=${requestCount - before}`);

    /* ── Ước tính theo giá tài liệu ── */
    const est1 = estimateBoostCostEur(14, { product: "1month" });
    check("ước tính stock 1month: 7 token × 0,32 + 14 × 0,02 = 2,52", est1.tokens === 7 && est1.tokenCostEur === 2.24 && est1.feeEur === 0.28 && est1.totalEur === 2.52, JSON.stringify(est1));
    const est2 = estimateBoostCostEur(14, { product: "3month" });
    check("ước tính stock 3month: 7 × 0,82 + 0,28 = 6,02", est2.tokenCostEur === 5.74 && est2.totalEur === 6.02, JSON.stringify(est2));
    const est3 = estimateBoostCostEur(14, { order: "48012" });
    check("ước tính nguồn order: chỉ phí 0,28", est3.tokenCostEur === 0 && est3.totalEur === 0.28, JSON.stringify(est3));

    /* ── Chưa có key: lỗi missing_key rõ ràng ── */
    await expectVeyraError("chưa nhập key → missing_key (không gọi server)", () => getVeyraBalance({ apiKey: "", baseUrl: base }), "missing_key", "Chưa nhập API key");

    /* ── Xem trước server theo invite (Discord API) ── */
    check("invite: trích code từ discord.gg/", extractInviteCode("discord.gg/punistore") === "punistore");
    check("invite: trích code từ https://discord.gg/ + / cuối", extractInviteCode("https://discord.gg/punistore/") === "punistore");
    check("invite: trích code từ discord.com/invite/ + query", extractInviteCode("https://discord.com/invite/punistore?event=123") === "punistore");
    check("invite: trích code trần + khoảng trắng", extractInviteCode("  punistore  ") === "punistore");
    check("invite: trích code từ canary.discord.com/invite/", extractInviteCode("https://canary.discord.com/invite/punistore") === "punistore");
    check("invite: rác → null", extractInviteCode("") === null && extractInviteCode("discord.gg/") === null && extractInviteCode("a") === null && extractInviteCode("https://discord.com/channels/123/456") === null && extractInviteCode("hai chữ") === null);

    const pv = parseDiscordInvitePreview(FIXTURE_INVITE);
    check("invite: parse fixture — guild/tên/icon", pv !== null && pv.guildId === "1505404647924564091" && pv.guildName === "Puni Store" && pv.iconUrl === "https://cdn.discordapp.com/icons/1505404647924564091/1a2b3c4d5e6f708192a3b4c5d6e7f809.png?size=64", JSON.stringify(pv));
    check("invite: parse fixture — member/presence/expires", pv !== null && pv.memberCount === 1234 && pv.presenceCount === 234 && pv.expiresAt === null);
    const pvNoIcon = parseDiscordInvitePreview({ ...FIXTURE_INVITE, guild: { ...FIXTURE_INVITE.guild, icon: null } });
    check("invite: guild không icon → iconUrl null", pvNoIcon !== null && pvNoIcon.iconUrl === null);
    check("invite: parse thiếu guild → null", parseDiscordInvitePreview({ code: "x" }) === null && parseDiscordInvitePreview(null) === null);
    check("invite: icon động a_ → .gif", guildIconUrl("42", "a_abcd") === "https://cdn.discordapp.com/icons/42/a_abcd.gif?size=64");
    check("invite: chữ viết tắt fallback", guildInitials("Puni Store") === "PS" && guildInitials("Sunny Town Shop") === "STS" && guildInitials("") === "?");
    check("invite: hết hạn theo expires_at", pv !== null && !inviteExpired(pv) && inviteExpired({ ...pv, expiresAt: "2026-11-30T00:00:00.000Z" }, Date.parse("2026-12-01T00:00:00.000Z")) && !inviteExpired({ ...pv, expiresAt: "2026-11-30T00:00:00.000Z" }, Date.parse("2026-11-29T00:00:00.000Z")));

    let lastInviteUrl = "";
    let inviteFetchCalls = 0;
    const mkFetch = (status: number, body: unknown) =>
      (async (url: unknown) => {
        inviteFetchCalls++;
        lastInviteUrl = String(url);
        return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
      }) as typeof fetch;
    const okRes = await fetchDiscordInvitePreview("https://discord.gg/punistore", { fetchImpl: mkFetch(200, FIXTURE_INVITE) });
    check("invite: fetch OK + URL đúng hợp đồng Discord", okRes.ok && okRes.preview.guildName === "Puni Store" && lastInviteUrl === "https://discord.com/api/v10/invites/punistore?with_counts=true&with_expiration=true", lastInviteUrl);
    const nfRes = await fetchDiscordInvitePreview("discord.gg/khongtontai", { fetchImpl: mkFetch(404, { code: 10006, message: "Unknown Invite" }) });
    check("invite: 404 Unknown Invite → not_found", !nfRes.ok && nfRes.error === "not_found" && nfRes.message.includes("không tồn tại"));
    const expRes = await fetchDiscordInvitePreview("punistore", { fetchImpl: mkFetch(200, { ...FIXTURE_INVITE, expires_at: "2026-11-30T00:00:00.000Z" }), now: Date.parse("2026-12-01T00:00:00.000Z") });
    check("invite: expires_at quá khứ → expired", !expRes.ok && expRes.error === "expired");
    const netRes = await fetchDiscordInvitePreview("punistore", { fetchImpl: (async () => { throw new Error("boom"); }) as typeof fetch });
    check("invite: lỗi mạng → network (không ném)", !netRes.ok && netRes.error === "network");
    const callsBefore = inviteFetchCalls;
    const fmtRes = await fetchDiscordInvitePreview("!!!", { fetchImpl: mkFetch(200, FIXTURE_INVITE) });
    check("invite: sai định dạng → invalid_format, không gọi Discord", !fmtRes.ok && fmtRes.error === "invalid_format" && inviteFetchCalls === callsBefore);

    /* Review server cho form mua Boost (2026-12-02): số boost +
     * Level suy ra + bản CÓ CACHE dùng ở route preview/boost-buy. */
    check("invite: parse số boost từ guild.premium_subscription_count", pv !== null && pv.boostCount === 18, `boostCount=${pv?.boostCount}`);
    check("invite: Level từ số boost — mốc 2/7/14", boostLevelFromCount(0) === 0 && boostLevelFromCount(1) === 0 && boostLevelFromCount(2) === 1 && boostLevelFromCount(6) === 1 && boostLevelFromCount(7) === 2 && boostLevelFromCount(13) === 2 && boostLevelFromCount(14) === 3 && boostLevelFromCount(18) === 3 && boostLevelFromCount(null) === 0);
    const pvNoBoost = parseDiscordInvitePreview({ ...FIXTURE_INVITE, guild: { ...FIXTURE_INVITE.guild, premium_subscription_count: undefined } });
    check("invite: guild thiếu premium_subscription_count → boostCount null", pvNoBoost !== null && pvNoBoost.boostCount === null);
    let cachedCalls = 0;
    const cachedFetch = (async () => { cachedCalls++; return { ok: true, status: 200, json: async () => FIXTURE_INVITE } as unknown as Response; }) as typeof fetch;
    const c1 = await fetchDiscordInvitePreviewCached("discord.gg/cachetest1", { fetchImpl: cachedFetch });
    const c2 = await fetchDiscordInvitePreviewCached("https://discord.gg/cachetest1", { fetchImpl: cachedFetch });
    check("invite: bản cached — 2 lần tra cùng code chỉ gọi Discord 1 lần", c1.ok && c2.ok && cachedCalls === 1, `calls=${cachedCalls}`);
    const c3 = await fetchDiscordInvitePreviewCached("discord.gg/cachetest2", { fetchImpl: cachedFetch });
    check("invite: bản cached — code khác tra riêng", c3.ok && cachedCalls === 2, `calls=${cachedCalls}`);

    /* ── KHO TOKEN: hash/mask/parse/kế hoạch thêm/chốt sổ ── */
    const h1 = hashToken("  token-abc  ");
    check("kho: hashToken ổn định + 64 hex + trim", h1 === hashToken("token-abc") && /^[0-9a-f]{64}$/.test(h1) && h1 !== hashToken("token-khac"), h1.slice(0, 12));
    check("kho: maskToken giữ đầu/cuối kiểu Veyra", maskToken("MTk5MDAwMDAwMDAwMDAwMDA0.fake.token-4") === "MTk5MD••••en-4" && !maskToken("MTk5MDAwMDAwMDAwMDAwMDA0.fake.token-4").includes("MDAwMDAw"));
    check("kho: maskToken token ngắn che an toàn", maskToken("abc") === "••••" && maskToken("abcdefgh").length <= 10);
    const parsed = parseUploadText("tok-a\n\n  tok-b  \r\n\ntok-c\n");
    check("kho: parseUploadText bỏ dòng rỗng + trim", parsed.tokens.join(",") === "tok-a,tok-b,tok-c" && parsed.emptyLines >= 2, JSON.stringify(parsed));
    const existingSet = new Set([hashToken("tok-da-co")]);
    const plan = planVaultInsert(["tok-moi-1", "tok-moi-1", "tok-da-co", " tok-moi-2 ", "tok-da-co"], existingSet);
    check("kho: planVaultInsert — thêm 2, trùng lô 1, trùng kho 2", plan.insert.length === 2 && plan.insert[0].token === "tok-moi-1" && plan.insert[1].token === "tok-moi-2" && plan.dupInBatch === 1 && plan.dupExisting === 2, JSON.stringify({ i: plan.insert.length, b: plan.dupInBatch, e: plan.dupExisting }));
    check("kho: planVaultInsert lô rỗng", planVaultInsert([], existingSet).insert.length === 0 && planVaultInsert(["", "  "], existingSet).insert.length === 0);
    check("kho: số token đã dùng — ưu tiên field tokens của Veyra", vaultTokensUsedForBoost({ tokens: 7, boostsApplied: 14 }) === 7 && vaultTokensUsedForBoost({ tokens: 3, boostsApplied: 2 }) === 3);
    check("kho: số token đã dùng — thiếu field tokens thì boosts_applied/2 làm tròn lên", vaultTokensUsedForBoost({ tokens: 0, boostsApplied: 13 }) === 7 && vaultTokensUsedForBoost({ tokens: 0, boostsApplied: 14 }) === 7 && vaultTokensUsedForBoost({ tokens: 0, boostsApplied: 0 }) === 0);

    /* ── Nguồn file: cấu trúc SAU TÁI CẤU TRÚC 2026-12-01 20:10 ──
     * Tool Boost riêng (/boost) đã GỠ hẳn theo lệnh Tín: lõi
     * fulfil (veyra-boost/puni-boost) giữ nguyên, cấu hình nguồn
     * Veyra (API key + số dư) và gói boost chuyển về trang Nguồn
     * cung cấp (/tinklh/nguoncungcap). KHO TOKEN đã BỎ 2026-12-02
     * 21:31: lib veyra-vault + bảng VaultToken giữ nguyên inert,
     * không bề mặt nào đọc/ghi nữa (các ca "kho:" ở trên chỉ kiểm
     * hàm thuần của lib còn sót lại, không phải hành vi hệ). */
    const driver = readFileSync("src/lib/veyra-boost.ts", "utf8");
    check("driver: key đọc từ Setting veyra_api_key", driver.includes('VEYRA_SETTING_KEY = "veyra_api_key"'));
    check("driver: token lưu mã hoá qua encryptSecret", driver.includes("encryptSecret(JSON.stringify(tokens))"));
    check("tool /boost đã gỡ hẳn (không còn trang/actions của tool)", !existsSync("src/app/d/(dash)/boost/page.tsx") && !existsSync("src/app/d/(dash)/boost/actions.ts"));
    const provPage = readFileSync("src/app/d/(dash)/providers/page.tsx", "utf8");
    check("Nguồn cung cấp: có khối Veyra (key + số dư) + gói boost, KHÔNG còn bề mặt kho token", provPage.includes("saveVeyraKeyAction") && provPage.includes("getVeyraBalance") && !provPage.includes("vaultCounts") && !provPage.includes("Kho token của shop") && provPage.includes("saveBoostPackageAction"));
    const provActions = readFileSync("src/app/d/(dash)/providers/actions.ts", "utf8");
    check("Nguồn cung cấp actions: chốt phiên dash + audit + key Veyra", provActions.includes("requireDashSession") && provActions.includes("dashAudit") && provActions.includes("saveVeyraKeyAction") && provActions.includes("VEYRA_SETTING_KEY"));
    const vaultLib = readFileSync("src/lib/veyra-vault.ts", "utf8");
    check("kho: lib có hash chống trùng + settle boost + backfill", vaultLib.includes("createHash(\"sha256\")") && vaultLib.includes("settleVaultTokensForBoost") && vaultLib.includes("backfillVaultFromOrders") && vaultLib.includes("skipDuplicates"));
    check("kho ĐÃ BỎ: mua token KHÔNG ghi vào kho nữa (driver không gọi addOrderTokensToVault)", !driver.includes("addOrderTokensToVault"));
    const inviteLib = readFileSync("src/lib/discord-invite.ts", "utf8");
    check("lib invite: gọi Discord API with_counts + with_expiration", inviteLib.includes("with_counts=true&with_expiration=true") && inviteLib.includes("extractInviteCode"));
    const layout = readFileSync("src/app/d/(dash)/layout.tsx", "utf8");
    check("menu dash: KHÔNG còn mục /boost, có Nguồn cung cấp lồng", !layout.includes('href: "/boost"') && layout.includes('href: "/tinklh/nguoncungcap"'));
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    check("schema: có model VeyraBoostRecord + VeyraTokenOrder", schema.includes("model VeyraBoostRecord") && schema.includes("model VeyraTokenOrder") && schema.includes("tokensEnc"));
    check("schema: có model VaultToken + tokenHash unique", schema.includes("model VaultToken") && schema.includes("tokenHash String    @unique"));
    check("kho: lib giữ đủ tải lên + hiện token kho + chốt sổ kho khi boost", vaultLib.includes("addUploadedTokensToVault") && vaultLib.includes("revealVaultToken") && vaultLib.includes("vaultAvailableForOrder"));
    check("kho: nguồn ORDER mới boost qua API được (token UPLOAD chỉ để giao khách)", vaultLib.includes('where: { source: "ORDER", orderRef: { not: null } }'));
  } finally {
    server.close();
  }

  console.log(`\n== ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
