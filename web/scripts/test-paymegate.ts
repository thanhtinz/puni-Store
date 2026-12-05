import "./test-bootstrap";
/* Test THUẦN Pha 3 — driver PayMeGate (2026-12-02): chữ ký
 * webhook HMAC base64url theo contract OpenAPI (payload mẫu lấy
 * đúng báo cáo PAYMEGATE-API-REPORT §4.1), verify đúng/sai, cửa
 * sổ timestamp giây + mili-giây, khớp số tiền theo số lẻ ISO, và
 * createOrder bằng mock fetch (KHÔNG gọi API thật — chưa có key). */
import {
  pmgAmountMatches, pmgConfigFromSettings, pmgCreateOrder, pmgSignature, pmgVerifyWebhook,
  type PmgConfig,
} from "../src/lib/paymegate";

let pass = 0, fail = 0;
function ok(cond: boolean, name: string) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name); }
}
function eq(a: unknown, b: unknown, name: string) {
  ok(a === b, `${name} (got=${JSON.stringify(a)} want=${JSON.stringify(b)})`);
}

const SECRET = "whsec_fixture_not_real";
const NOW = 1_767_000_000_000; // ms

// Payload mẫu order.paid (đúng §4.1 của báo cáo nghiên cứu).
const BODY = JSON.stringify({
  id: "f15068cf-c0ea-4b67-91bb-4c45ec6eac88",
  type: "order.paid",
  createdAt: "2026-07-23T12:00:00.000Z",
  orderUUID: "9cb50d55-9e02-4fc0-a824-277ac39b4144",
  transactionUUID: "30569045-9e69-41cb-9083-8ac5e3d76a5e",
  transactionRef: "provider_transaction_reference",
  status: "PAID",
  amount: "20.00",
  currency: "USD",
  customerEmail: "customer@example.com",
  externalId: "PUNI100123",
  metadata: { orderCode: "PUNI100123" },
  paidAt: "2026-07-23T12:00:00.000Z",
});

function headers(ts: string, body = BODY, secret = SECRET) {
  return {
    event: "order.paid",
    eventId: "f15068cf-c0ea-4b67-91bb-4c45ec6eac88",
    timestamp: ts,
    signature: pmgSignature(secret, ts, body),
  };
}

async function main() {
  // Chữ ký: 43 ký tự base64url không padding, ổn định
  const sig = pmgSignature(SECRET, "1767000000", BODY);
  eq(sig.length, 43, "chữ ký dài 43 (base64url nopad)");
  ok(/^[A-Za-z0-9_-]{43}$/.test(sig), "chữ ký đúng định dạng base64url");
  eq(pmgSignature(SECRET, "1767000000", BODY), sig, "ký ổn định");

  // Verify: timestamp dạng GIÂY trong cửa sổ -> ok
  const tsSec = String(Math.floor(NOW / 1000));
  eq(pmgVerifyWebhook(SECRET, BODY, headers(tsSec), NOW).ok, true, "verify đúng (ts giây)");
  // Verify: timestamp dạng MILI-GIÂY -> ok (docs không ghi đơn vị)
  eq(pmgVerifyWebhook(SECRET, BODY, headers(String(NOW)), NOW).ok, true, "verify đúng (ts mili-giây)");
  // Sai chữ ký (secret khác) -> reject
  eq(pmgVerifyWebhook(SECRET, BODY, headers(tsSec, BODY, "whsec_khac"), NOW).ok, false, "secret sai -> reject");
  // Body bị sửa sau khi ký -> reject
  eq(pmgVerifyWebhook(SECRET, BODY.replace("20.00", "1.00"), headers(tsSec), NOW).ok, false, "body bị sửa -> reject");
  // Timestamp quá cũ (>5 phút) -> reject
  const oldTs = String(Math.floor(NOW / 1000) - 3600);
  eq(pmgVerifyWebhook(SECRET, BODY, headers(oldTs), NOW).reason, "stale_timestamp", "ts cũ -> stale");
  // Sai event -> reject
  eq(pmgVerifyWebhook(SECRET, BODY, { ...headers(tsSec), event: "payment.paid" }, NOW).reason, "wrong_event", "event khác order.paid -> reject");
  // Thiếu secret -> reject rõ lý do
  eq(pmgVerifyWebhook("", BODY, headers(tsSec), NOW).reason, "secret_not_configured", "chưa secret -> reject rõ");
  // Chữ ký sai định dạng -> reject
  eq(pmgVerifyWebhook(SECRET, BODY, { ...headers(tsSec), signature: "abc" }, NOW).reason, "bad_signature_format", "ký sai định dạng -> reject");

  // Khớp số tiền theo số lẻ ISO
  eq(pmgAmountMatches("20.00", "20", "USD"), true, "20.00 khớp 20 USD");
  eq(pmgAmountMatches("20.01", "20.00", "USD"), false, "lệch 0.01 USD -> không khớp");
  eq(pmgAmountMatches("160", "160.4", "JPY"), true, "JPY 0 lẻ: 160 khớp 160.4 (làm tròn 0 lẻ)");
  eq(pmgAmountMatches("15000", "15000", "VND"), true, "VND khớp nguyên");
  eq(pmgAmountMatches("abc", "20", "USD"), false, "số rác -> không khớp");

  // Cấu hình: chưa key -> configured=false (checkout ẩn)
  eq(pmgConfigFromSettings({}).configured, false, "trống -> chưa cấu hình");
  eq(pmgConfigFromSettings({ paymegate_enabled: "1" }).configured, false, "bật nhưng chưa key -> chưa cấu hình");
  const cfgOk = pmgConfigFromSettings({ paymegate_enabled: "1", paymegate_api_key: "pmg_live_x", paymegate_methods: "*" });
  eq(cfgOk.configured, true, "bật + key -> configured");
  eq(JSON.stringify(cfgOk.methods), '["*"]', "methods * -> ['*']");
  eq(JSON.stringify(pmgConfigFromSettings({ paymegate_methods: "crypto, stripe" }).methods), '["crypto","stripe"]', "methods liệt kê");

  // createOrder bằng mock fetch: body đúng contract (amount là
  // CHUỖI, externalId gắn mã đơn, header X-API-Key).
  let seenUrl = ""; let seenBody: any = null; let seenKey = "";
  const mockFetch = (async (url: string, init: any) => {
    seenUrl = String(url);
    seenBody = JSON.parse(init.body);
    seenKey = init.headers["x-api-key"];
    return {
      ok: true, status: 201,
      json: async () => ({ success: true, data: { orderUUID: "uuid-1", status: "UNPAID", amount: seenBody.amount, currency: seenBody.currency, externalId: seenBody.externalId, checkoutUrl: "https://www.paymegate.com/pay/uuid-1" } }),
    };
  }) as unknown as typeof fetch;
  const cfg: PmgConfig = { ...cfgOk, signingSecret: "s" };
  const made = await pmgCreateOrder(cfg, {
    amount: "20.00", currency: "USD", externalId: "PUNI100123",
    customerEmail: "order.puni100123@punistore.com", description: "CapCut (1 tháng) x1",
  }, mockFetch);
  eq(made.checkoutUrl, "https://www.paymegate.com/pay/uuid-1", "createOrder trả checkoutUrl");
  ok(seenUrl.endsWith("/v1/orders"), "đúng endpoint /v1/orders");
  eq(seenKey, "pmg_live_x", "header X-API-Key đúng");
  eq(seenBody.amount, "20.00", "amount là chuỗi thập phân");
  eq(seenBody.externalId, "PUNI100123", "externalId = mã đơn shop");
  eq(JSON.stringify(seenBody.paymentMethodsKeys), '["*"]', "paymentMethodsKeys theo cấu hình");

  // API lỗi -> throw paymegate_<code>
  const mockErr = (async () => ({
    ok: false, status: 422,
    json: async () => ({ success: false, error: { code: "payout_wallet_required", message: "no wallet" } }),
  })) as unknown as typeof fetch;
  let threw = "";
  try {
    await pmgCreateOrder(cfg, { amount: "1.00", currency: "USD", externalId: "PUNI100124", customerEmail: "a@b.c" }, mockErr);
  } catch (e) { threw = e instanceof Error ? e.message : ""; }
  eq(threw, "paymegate_payout_wallet_required", "lỗi API -> throw kèm code của cổng");

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
