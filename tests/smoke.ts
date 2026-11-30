// Smoke test đợt nền — chạy: npm test
// Chứng minh: (1) thiếu token -> config trả null an toàn; (2) /ping reply đúng;
// (3) secret-box mã hoá/giải mã khớp + sai khoá là lỗi; (4) format tiền/mã đơn đúng;
// (5) entry points thoát an toàn khi không có token (chạy ở bước shell riêng, xem README).
import * as assert from "assert";

// Đặt env kiểm soát TRƯỚC khi import các module đọc env.
delete process.env.DISCORD_BOT_TOKEN;
delete process.env.TICKET_BOT_TOKEN;
process.env.APP_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

async function main(): Promise<void> {
  const { getConfig, getEncKey } = await import("../src/lib/env");
  const cfg = getConfig();
  assert.strictEqual(cfg.shopBotToken, null, "không token -> shopBotToken phải là null");
  assert.strictEqual(cfg.ticketBotToken, null, "không token -> ticketBotToken phải là null");
  assert.strictEqual(cfg.boostWorkerEnabled, false, "mặc định boost worker phải tắt");
  assert.ok(getEncKey() && getEncKey()!.length === 32, "APP_ENC_KEY hex 64 ký tự -> 32 byte");
  console.log("PASS env: thiếu token an toàn, APP_ENC_KEY hợp lệ");

  const { buildPingCommand, buildPingReply } = await import("../src/lib/ping");
  const cmd = buildPingCommand().toJSON();
  assert.strictEqual(cmd.name, "ping");
  const reply = buildPingReply(1000, 42, 1123);
  assert.ok(reply.includes("123ms") && reply.includes("42ms"), `reply ping sai: ${reply}`);
  console.log("PASS ping:", reply);

  const { encryptSecret, decryptSecret, isEncrypted } = await import("../src/lib/secret-box");
  const enc = encryptSecret("puni-store-secret");
  assert.ok(isEncrypted(enc) && !enc.includes("puni-store-secret"), "cipher không được chứa plaintext");
  assert.strictEqual(decryptSecret(enc), "puni-store-secret");
  process.env.APP_ENC_KEY = "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
  assert.throws(() => decryptSecret(enc), "sai khoá phải ném lỗi (GCM auth)");
  console.log("PASS secret-box: roundtrip khớp, sai khoá bị chặn");

  const { formatVnd, makeOrderCode } = await import("../src/lib/format");
  assert.strictEqual(formatVnd(12220), "12.220đ");
  assert.strictEqual(formatVnd(1000000n), "1.000.000đ");
  assert.strictEqual(makeOrderCode(13), "PUNI100013");
  console.log("PASS format:", formatVnd(12220), makeOrderCode(13));

  console.log("ALL SMOKE PASS");
}

void main();
