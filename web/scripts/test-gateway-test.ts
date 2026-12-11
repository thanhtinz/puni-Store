import "./test-bootstrap";
/* Test nút TEST KẾT NỐI cổng thanh toán kênh Discord (trang
 * /gateway — Tín lệnh 2026-11-28) + chọn NHIỀU mạng Boltcoin:
 *  1. discordBoltcoinNetworks (thuần): parse danh sách, khử trùng,
 *     lùi về khoá đơn cũ, cả hai trống -> [TRON].
 *  2. getDiscordBoltcoinConfig: defaultNetwork = mạng ĐẦU danh sách
 *     (API mỗi đơn chỉ nhận 1 mạng); giá trị đơn cũ vẫn chạy.
 *  3. Test SePay: chưa có API Token -> not_configured + KHÔNG gọi
 *     fetch; token + API 200 -> ok, tóm tắt có ngân hàng + 4 số
 *     cuối, KHÔNG chứa token; token + API 401 -> fail.
 *  4. Test Boltcoin: chưa đủ khoá -> not_configured + không gọi
 *     fetch; đủ khoá + API trả 404 cho đơn dò -> ok (BoltcoinPing);
 *     đủ khoá + API 401 -> fail; kết quả không chứa khoá bí mật.
 * Mọi lời gọi ra ngoài đều qua fetch giả (stub globalThis.fetch) —
 * không có mạng thật, không secret thật.
 * Chạy: npx tsx scripts/test-gateway-test.ts (cần DB test đã push). */
import { getSettings, setSetting } from "../src/lib/settings";
import { discordBoltcoinNetworks, getDiscordBoltcoinConfig } from "../src/lib/boltcoin";
import { testDiscordSepayConnection, testDiscordBoltcoinConnection } from "../src/lib/gateway-test";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const KEYS = [
  "discord_pay_api_token", "discord_pay_bank_name", "discord_pay_bank_account",
  "discord_boltcoin_api_key", "discord_boltcoin_webhook_secret", "discord_boltcoin_api_url",
  "discord_boltcoin_network", "discord_boltcoin_networks",
] as const;

let fetchCalls = 0;
let fetchImpl: (url: string) => Promise<Response> = async () =>
  new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
const realFetch = globalThis.fetch;

async function main() {
  /* ── 1. discordBoltcoinNetworks (thuần, không DB) ── */
  check("1a danh sách nhiều mạng giữ thứ tự", JSON.stringify(discordBoltcoinNetworks({ discord_boltcoin_networks: "BSC,TRON" })) === '["BSC","TRON"]');
  check("1b khử trùng + bỏ rác + hoa/thường", JSON.stringify(discordBoltcoinNetworks({ discord_boltcoin_networks: "tron, DOGE, TRON, solana" })) === '["TRON","SOLANA"]');
  check("1c danh sách trống -> lùi về khoá đơn cũ", JSON.stringify(discordBoltcoinNetworks({ discord_boltcoin_networks: "", discord_boltcoin_network: "SOLANA" })) === '["SOLANA"]');
  check("1d cả hai trống -> [TRON]", JSON.stringify(discordBoltcoinNetworks({})) === '["TRON"]');
  check("1e khoá đơn cũ rác -> [TRON]", JSON.stringify(discordBoltcoinNetworks({ discord_boltcoin_network: "DOGE" })) === '["TRON"]');

  /* ── Chụp + khôi phục settings đã đụng ── */
  const snap: Record<string, string> = {};
  {
    const s0 = await getSettings();
    for (const k of KEYS) snap[k] = s0[k] ?? "";
  }
  process.env.SEPAY_API_BASE_URL = "https://sepay-mock.invalid/v2";
  globalThis.fetch = (async (url: any) => { fetchCalls++; return fetchImpl(String(url)); }) as any;

  try {
    /* ── 2. getDiscordBoltcoinConfig: mạng đầu = mặc định ── */
    await setSetting("discord_boltcoin_networks", "BSC,TRON");
    await setSetting("discord_boltcoin_network", "BSC");
    let cfg = await getDiscordBoltcoinConfig();
    check("2a networks = [BSC, TRON], defaultNetwork = BSC (đầu danh sách)", JSON.stringify(cfg.networks) === '["BSC","TRON"]' && cfg.defaultNetwork === "BSC", cfg.networks);
    await setSetting("discord_boltcoin_networks", "");
    await setSetting("discord_boltcoin_network", "SOLANA");
    cfg = await getDiscordBoltcoinConfig();
    check("2b tương thích ngược: chỉ khoá đơn SOLANA -> networks [SOLANA], default SOLANA", JSON.stringify(cfg.networks) === '["SOLANA"]' && cfg.defaultNetwork === "SOLANA", cfg.networks);

    /* ── 3. Test SePay ── */
    await setSetting("discord_pay_api_token", "");
    fetchCalls = 0;
    let r = await testDiscordSepayConnection();
    check("3a SePay chưa có API Token -> fail 'chưa cấu hình' + KHÔNG gọi ra ngoài", !r.ok && r.error.includes("Chưa cấu hình") && fetchCalls === 0, r);

    await setSetting("discord_pay_api_token", "sepay-token-TEST-gateway");
    await setSetting("discord_pay_bank_name", "VCB");
    await setSetting("discord_pay_bank_account", "999988887777");
    fetchImpl = async () => new Response(JSON.stringify({
      data: [{ bank_brand_name: "Vietcombank", account_number: "001100223344" }],
      meta: { pagination: { has_more: false } },
    }), { status: 200, headers: { "content-type": "application/json" } });
    r = await testDiscordSepayConnection();
    check("3b SePay token đúng -> ok + tóm tắt ngân hàng + 4 số cuối từ API", r.ok && r.summary.includes("Vietcombank") && r.summary.includes("3344"), r);
    check("3c kết quả SePay KHÔNG chứa token", r.ok && !r.summary.includes("sepay-token-TEST-gateway"));

    fetchImpl = async () => new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } });
    r = await testDiscordSepayConnection();
    check("3d SePay 200 nhưng chưa có giao dịch -> ok + lùi về ngân hàng/tài khoản đã cấu hình", r.ok && r.summary.includes("VCB") && r.summary.includes("7777"), r);

    fetchImpl = async () => new Response(JSON.stringify({ message: "unauthorized" }), { status: 401 });
    r = await testDiscordSepayConnection();
    check("3e SePay token sai (401) -> fail rõ lý do", !r.ok && r.error.includes("401"), r);

    /* ── 4. Test Boltcoin ── */
    await setSetting("discord_boltcoin_api_key", "");
    await setSetting("discord_boltcoin_webhook_secret", "");
    fetchCalls = 0;
    r = await testDiscordBoltcoinConnection();
    check("4a Boltcoin chưa đủ khoá -> fail 'chưa cấu hình' + KHÔNG gọi ra ngoài", !r.ok && r.error.includes("Chưa cấu hình") && fetchCalls === 0, r);

    await setSetting("discord_boltcoin_api_key", "boltcoin-key-TEST-gateway");
    await setSetting("discord_boltcoin_webhook_secret", "boltcoin-secret-TEST-gateway");
    await setSetting("discord_boltcoin_api_url", "https://boltcoin-mock.invalid");
    fetchImpl = async () => new Response(JSON.stringify({ code: 404, message: "order not found" }), { status: 404, headers: { "content-type": "application/json" } });
    r = await testDiscordBoltcoinConnection();
    check("4b Boltcoin: đơn dò 404 = key + chữ ký hợp lệ -> ok", r.ok, r);
    check("4c kết quả Boltcoin KHÔNG chứa API key/secret", r.ok && !r.summary.includes("boltcoin-key-TEST-gateway") && !r.summary.includes("boltcoin-secret-TEST-gateway"));

    fetchImpl = async () => new Response(JSON.stringify({ code: 401, message: "bad key" }), { status: 401, headers: { "content-type": "application/json" } });
    r = await testDiscordBoltcoinConnection();
    check("4d Boltcoin khoá sai (401) -> fail rõ lý do", !r.ok && r.error.includes("401"), r);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.SEPAY_API_BASE_URL;
    for (const k of KEYS) await setSetting(k, snap[k]);
  }

  console.log(`\n== test-gateway-test: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
