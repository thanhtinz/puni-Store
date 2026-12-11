/* Test THUẦN cho client Boltcoin của bot (không DB, không mạng thật —
 * fetch được stub): chữ ký HMAC theo tài liệu (vector đối chiếu tính
 * độc lập bằng Python), ánh xạ mạng nội bộ -> mã API, quy đổi VNĐ ->
 * USDT + kẹp hạn phiên 15–60, parse danh sách mạng cấu hình, và hợp
 * đồng envelope của order/create (code===200 mới thành công, số USDT
 * phải trả lấy nguyên văn từ payment.amount).
 * Chạy: npx tsx tests/boltcoin.test.ts */
import * as fs from "fs";
import * as path from "path";
import {
  boltcoinApiNetwork, boltcoinCreateOrder, boltcoinExpiryMinutes, boltcoinQrPayload, boltcoinSign,
  usdtAmountFor, BoltcoinError,
} from "../src/lib/boltcoin";
import { BOLTCOIN_DEFAULT_API_URL, PAY_KEYS, parseBoltcoinNetworks } from "../src/lib/pay-config";
import { renderPaymentQrPng } from "../src/lib/pay-qr";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

async function main() {
  // 1. Chữ ký: HMAC-SHA256(secret, "<ts>.<body>") — vector Python độc lập.
  check(
    "sign: khớp vector HMAC độc lập",
    boltcoinSign("test-webhook-secret", "1700000000000", '{"amount":10}') ===
      "4e6c90fd69408f4eb108581ac61a5aedec070704dbb0060e604a39e83a1dc470",
  );

  // 2. Ánh xạ mạng.
  check("network: TRON->TRC20, BSC->BEP20, ETHEREUM->ERC20",
    boltcoinApiNetwork("TRON") === "TRC20" && boltcoinApiNetwork("BSC") === "BEP20" && boltcoinApiNetwork("ETHEREUM") === "ERC20");
  check("network: mã lạ -> TRC20 (mặc định an toàn)", boltcoinApiNetwork("XXX") === "TRC20");

  // 3. Quy đổi + hạn phiên.
  check("usdt: 260000 VNĐ / 26000 = 10", usdtAmountFor(260000n, 26000) === 10);
  check("usdt: làm tròn 6 số thập phân", usdtAmountFor(100000n, 30000) === 3.333333);
  check("usdt: tỉ giá 0 -> 0", usdtAmountFor(100000n, 0) === 0);
  check("expiry: kẹp 15–60", boltcoinExpiryMinutes(15) === 15 && boltcoinExpiryMinutes(5) === 15 && boltcoinExpiryMinutes(120) === 60 && boltcoinExpiryMinutes(30) === 30);

  // 4. Parse mạng cấu hình.
  check("networks: lọc mã hợp lệ + khử trùng + giữ thứ tự",
    JSON.stringify(parseBoltcoinNetworks("bsc,TRON,bsc,XXX")) === JSON.stringify(["BSC", "TRON"]));
  check("networks: trống -> [TRON]", JSON.stringify(parseBoltcoinNetworks("")) === JSON.stringify(["TRON"]));
  check("config: setting key pay_boltcoin_* + API mặc định api.boltcoin.co",
    PAY_KEYS.boltcoinEnabled === "pay_boltcoin_enabled" &&
    PAY_KEYS.boltcoinApiUrl === "pay_boltcoin_api_url" &&
    PAY_KEYS.boltcoinApiKey === "pay_boltcoin_api_key" &&
    PAY_KEYS.boltcoinWebhookSecret === "pay_boltcoin_webhook_secret" &&
    PAY_KEYS.boltcoinNetworks === "pay_boltcoin_networks" &&
    PAY_KEYS.boltcoinRateVnd === "pay_boltcoin_rate_vnd" &&
    BOLTCOIN_DEFAULT_API_URL === "https://api.boltcoin.co");

  // 5. order/create qua fetch stub.
  const cfg = { apiUrl: "https://pay.example", apiKey: "KEY", webhookSecret: "SEC" };
  const realFetch = globalThis.fetch;
  let lastInit: any = null;
  try {
    globalThis.fetch = (async (_url: string, init: any) => {
      lastInit = init;
      return {
        ok: true, status: 200,
        text: async () => JSON.stringify({
          code: 200, message: "ok", timestamp: 1,
          data: {
            orderToken: "tok123", checkoutUrl: "https://pay.example/co/tok123",
            payment: { address: "TAddr123", amount: "10.000123" },
            status: "PENDING", time: { expireTimestamp: 1700001800000 },
          },
        }),
      } as Response;
    }) as typeof fetch;
    const created = await boltcoinCreateOrder(cfg, {
      externalOrderId: "PUNI100001", amountUsdt: 10, network: "TRON",
      expiredMinutes: 15, orderDesc: "Puni Store PUNI100001",
    });
    check("create: lấy orderToken + checkoutUrl", created.orderToken === "tok123" && created.checkoutUrl === "https://pay.example/co/tok123");
    check("create: số USDT phải trả lấy NGUYÊN VĂN từ payment.amount", created.cryptoAmount === "10.000123", created.cryptoAmount);
    check("create: địa chỉ ví từ payment.address", created.paymentAddress === "TAddr123");
    const sentBody = JSON.parse(lastInit.body as string);
    check("create: body đúng hợp đồng (network TRC20, currency USDT, notifyUrl webhook bot)",
      sentBody.network === "TRC20" && sentBody.currency === "USDT" &&
      sentBody.notifyUrl === "https://punistore.com/api/puni-store/webhooks/boltcoin" &&
      sentBody.externalOrderId === "PUNI100001" && sentBody.amount === 10);
    check("create: header Boltcoin + alias cũ có key + timestamp + signature đúng công thức",
      lastInit.headers["X-Boltcoin-Key"] === "KEY" &&
      lastInit.headers["X-Boltcoin-Signature"] === boltcoinSign("SEC", lastInit.headers["X-Boltcoin-Timestamp"], lastInit.body) &&
      lastInit.headers["X-BntPay-Key"] === "KEY" &&
      lastInit.headers["X-BntPay-Timestamp"] === lastInit.headers["X-Boltcoin-Timestamp"] &&
      lastInit.headers["X-BntPay-Signature"] === lastInit.headers["X-Boltcoin-Signature"]);

    // 6. QR thanh toán: payload = checkoutUrl (cổng không có trường
    // QR riêng); lùi về địa chỉ ví khi thiếu checkoutUrl; cả hai
    // trống -> null. Ảnh QR phải sinh được từ payload của đơn mock.
    check("qr: payload ưu tiên checkoutUrl", boltcoinQrPayload(created) === "https://pay.example/co/tok123");
    check("qr: thiếu checkoutUrl -> lùi về địa chỉ ví",
      boltcoinQrPayload({ orderToken: "t", paymentAddress: "TAddr123" }) === "TAddr123");
    check("qr: cả hai trống -> null",
      boltcoinQrPayload({ orderToken: "t" }) === null);
    const qrPng = await renderPaymentQrPng({
      payload: boltcoinQrPayload(created) as string,
      amountLabel: `${created.cryptoAmount} USDT`,
      networkLabel: "TRON",
      orderCode: "PUNI100001",
    });
    check("qr: sinh được ảnh PNG hợp lệ từ payload đơn mock",
      Buffer.isBuffer(qrPng) && qrPng.length > 5000 &&
      qrPng[0] === 0x89 && qrPng[1] === 0x50 && qrPng[2] === 0x4e && qrPng[3] === 0x47,
      qrPng.length);

    // 7. Nhãn mặt khách: trả BẰNG USDT, không còn "Mua Crypto".
    // (Stock Sale đã gỡ 2026-12-04 — mặt khách còn lại là
    // shop-commands.ts + payment-notice.ts; cả hai phải sạch chuỗi
    // "Mua Crypto".)
    const shopCmdSrc = fs.readFileSync(path.join(__dirname, "../src/lib/shop-commands.ts"), "utf8");
    const noticeSrc = fs.readFileSync(path.join(__dirname, "../src/lib/payment-notice.ts"), "utf8");
    check("label: không còn chuỗi 'Mua Crypto' ở mặt khách", !shopCmdSrc.includes("Mua Crypto") && !noticeSrc.includes("Mua Crypto"));
    check("label: hoá đơn khách hiện 'Crypto', không lộ tên cổng",
      shopCmdSrc.includes('? "Crypto" : "Chuyển khoản"') && !shopCmdSrc.includes('"USDT (Boltcoin)"') && !noticeSrc.includes("Boltcoin"));

    // HTTP 401 -> BoltcoinError.
    globalThis.fetch = (async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ message: "bad key" }) } as Response)) as typeof fetch;
    let threw401 = false;
    try { await boltcoinCreateOrder(cfg, { externalOrderId: "PUNI100002", amountUsdt: 10, network: "TRON", expiredMinutes: 15, orderDesc: "x" }); }
    catch (e) { threw401 = e instanceof BoltcoinError && (e as BoltcoinError).httpStatus === 401; }
    check("create: HTTP 401 -> BoltcoinError(401)", threw401);

    // HTTP 200 nhưng envelope code != 200 -> BoltcoinError.
    globalThis.fetch = (async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ code: 400, message: "duplicate externalOrderId" }) } as Response)) as typeof fetch;
    let threwCode = false;
    try { await boltcoinCreateOrder(cfg, { externalOrderId: "PUNI100001", amountUsdt: 10, network: "TRON", expiredMinutes: 15, orderDesc: "x" }); }
    catch (e) { threwCode = e instanceof BoltcoinError; }
    check("create: envelope code!=200 -> BoltcoinError", threwCode);
  } finally {
    globalThis.fetch = realFetch;
  }

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}

void main();
