/* Test THUẦN cho client BNT Pay của bot (không DB, không mạng thật —
 * fetch được stub): chữ ký HMAC theo tài liệu (vector đối chiếu tính
 * độc lập bằng Python), ánh xạ mạng nội bộ -> mã API, quy đổi VNĐ ->
 * USDT + kẹp hạn phiên 15–60, parse danh sách mạng cấu hình, và hợp
 * đồng envelope của order/create (code===200 mới thành công, số USDT
 * phải trả lấy nguyên văn từ payment.amount).
 * Chạy: npx tsx tests/bntpay.test.ts */
import {
  bntPayApiNetwork, bntPayCreateOrder, bntPayExpiryMinutes, bntPaySign,
  usdtAmountFor, BntPayError,
} from "../src/lib/bntpay";
import { parseBntPayNetworks } from "../src/lib/pay-config";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

async function main() {
  // 1. Chữ ký: HMAC-SHA256(secret, "<ts>.<body>") — vector Python độc lập.
  check(
    "sign: khớp vector HMAC độc lập",
    bntPaySign("test-webhook-secret", "1700000000000", '{"amount":10}') ===
      "4e6c90fd69408f4eb108581ac61a5aedec070704dbb0060e604a39e83a1dc470",
  );

  // 2. Ánh xạ mạng.
  check("network: TRON->TRC20, BSC->BEP20, ETHEREUM->ERC20",
    bntPayApiNetwork("TRON") === "TRC20" && bntPayApiNetwork("BSC") === "BEP20" && bntPayApiNetwork("ETHEREUM") === "ERC20");
  check("network: mã lạ -> TRC20 (mặc định an toàn)", bntPayApiNetwork("XXX") === "TRC20");

  // 3. Quy đổi + hạn phiên.
  check("usdt: 260000 VNĐ / 26000 = 10", usdtAmountFor(260000n, 26000) === 10);
  check("usdt: làm tròn 6 số thập phân", usdtAmountFor(100000n, 30000) === 3.333333);
  check("usdt: tỉ giá 0 -> 0", usdtAmountFor(100000n, 0) === 0);
  check("expiry: kẹp 15–60", bntPayExpiryMinutes(15) === 15 && bntPayExpiryMinutes(5) === 15 && bntPayExpiryMinutes(120) === 60 && bntPayExpiryMinutes(30) === 30);

  // 4. Parse mạng cấu hình.
  check("networks: lọc mã hợp lệ + khử trùng + giữ thứ tự",
    JSON.stringify(parseBntPayNetworks("bsc,TRON,bsc,XXX")) === JSON.stringify(["BSC", "TRON"]));
  check("networks: trống -> [TRON]", JSON.stringify(parseBntPayNetworks("")) === JSON.stringify(["TRON"]));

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
    const created = await bntPayCreateOrder(cfg, {
      externalOrderId: "PUNI100001", amountUsdt: 10, network: "TRON",
      expiredMinutes: 15, orderDesc: "Puni Store PUNI100001",
    });
    check("create: lấy orderToken + checkoutUrl", created.orderToken === "tok123" && created.checkoutUrl === "https://pay.example/co/tok123");
    check("create: số USDT phải trả lấy NGUYÊN VĂN từ payment.amount", created.cryptoAmount === "10.000123", created.cryptoAmount);
    check("create: địa chỉ ví từ payment.address", created.paymentAddress === "TAddr123");
    const sentBody = JSON.parse(lastInit.body as string);
    check("create: body đúng hợp đồng (network TRC20, currency USDT, notifyUrl webhook bot)",
      sentBody.network === "TRC20" && sentBody.currency === "USDT" &&
      sentBody.notifyUrl === "https://store.puni.bot/api/puni-store/webhooks/bntpay" &&
      sentBody.externalOrderId === "PUNI100001" && sentBody.amount === 10);
    check("create: header có key + timestamp + signature đúng công thức",
      lastInit.headers["X-BntPay-Key"] === "KEY" &&
      lastInit.headers["X-BntPay-Signature"] === bntPaySign("SEC", lastInit.headers["X-BntPay-Timestamp"], lastInit.body));

    // HTTP 401 -> BntPayError.
    globalThis.fetch = (async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ message: "bad key" }) } as Response)) as typeof fetch;
    let threw401 = false;
    try { await bntPayCreateOrder(cfg, { externalOrderId: "PUNI100002", amountUsdt: 10, network: "TRON", expiredMinutes: 15, orderDesc: "x" }); }
    catch (e) { threw401 = e instanceof BntPayError && (e as BntPayError).httpStatus === 401; }
    check("create: HTTP 401 -> BntPayError(401)", threw401);

    // HTTP 200 nhưng envelope code != 200 -> BntPayError.
    globalThis.fetch = (async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ code: 400, message: "duplicate externalOrderId" }) } as Response)) as typeof fetch;
    let threwCode = false;
    try { await bntPayCreateOrder(cfg, { externalOrderId: "PUNI100001", amountUsdt: 10, network: "TRON", expiredMinutes: 15, orderDesc: "x" }); }
    catch (e) { threwCode = e instanceof BntPayError; }
    check("create: envelope code!=200 -> BntPayError", threwCode);
  } finally {
    globalThis.fetch = realFetch;
  }

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}

void main();
