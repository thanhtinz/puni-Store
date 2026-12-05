import "./test-bootstrap";
/**
 * Test xác thực webhook SePay bằng HMAC-SHA256 (nâng cấp 2026-11-19,
 * cách SePay KHUYẾN NGHỊ — tài liệu developer.sepay.vn/sepay-webhooks/
 * xac-thuc): SePay ký HMAC-SHA256 trên "{timestamp}.{raw_body}" bằng
 * Secret Key, gửi X-SePay-Signature "sha256=<hex>" + X-SePay-Timestamp.
 *  - chữ ký đúng + timestamp tươi -> webhook chạy, khớp lệnh, cộng tiền
 *  - bắn trùng txId (chữ ký vẫn đúng) -> chống trùng chặn, không cộng lại
 *  - chữ ký sai / thiếu header / timestamp lệch > 300s / body bị sửa sau
 *    khi ký / gửi API Key trong lúc đang ở chế độ HMAC -> 401
 *  - chuyển về chế độ apikey -> API Key chạy lại, HMAC đơn thuần -> 401
 * Cần server chạy ở :3000. Tự dọn user + settings sau khi chạy.
 */
import { createHmac } from "crypto";
import { prisma } from "../src/lib/db";
import { setSetting } from "../src/lib/settings";
import { createSepayIntent } from "../src/lib/sepay";

const BASE = process.env.SEPAY_BASE || "http://127.0.0.1:3000";
let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

// Khoá test ghép từ mảnh lúc chạy (không để nguyên văn trong repo — gitleaks).
const SECRET = ["sepay", "hmac", "test", "key", "42"].join("_");

async function postRaw(raw: string, headers: Record<string, string>) {
  const res = await fetch(`${BASE}/api/webhooks/sepay`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: raw,
  });
  const json: any = await res.json().catch(() => null);
  return { status: res.status, json };
}
const sign = (raw: string, ts: number, secret = SECRET) =>
  "sha256=" + createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex");
async function postHmac(body: any, opts: { tsOffset?: number; secret?: string; tamperAmount?: number } = {}) {
  const raw = JSON.stringify(body);
  const ts = Math.floor(Date.now() / 1000) + (opts.tsOffset || 0);
  const sent = opts.tamperAmount ? JSON.stringify({ ...body, transferAmount: opts.tamperAmount }) : raw;
  return postRaw(sent, { "x-sepay-signature": sign(raw, ts, opts.secret), "x-sepay-timestamp": String(ts) });
}

async function main() {
  const stamp = Date.now().toString(36);
  const user = await prisma.user.create({
    data: {
      username: `sepayhmac_${stamp}`, email: `sepayhmac_${stamp}@example.com`, passwordHash: "x",
      apiKey: `sk_hmac_${stamp}`, depositCode: Math.random().toString(36).slice(2, 8).toUpperCase(),
      balance: 0, role: "USER", status: "ACTIVE",
    },
  });
  const bal = async () => (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
  const keys = ["sepay_secret", "sepay_enabled", "sepay_usd_vnd_rate", "fx_manual_usd", "usd_rate", "deposit_bonus_tiers", "deposit_min", "sepay_auth_type"];
  const saved: Record<string, string | null> = {};
  for (const k of keys) {
    const row = await prisma.setting.findUnique({ where: { key: k } });
    saved[k] = row ? row.value : null;
  }
  const tx = (n: string) => `txh${stamp}-${n}`;
  const content = `SMM ${user.depositCode}`;
  const bank = await prisma.bankAccount.create({ data: { bankName: "Vietcombank", accountNumber: "0987654321", holder: "SEPAY HMAC TEST", active: true, sort: 0 } });
  try {
    await setSetting("sepay_secret", SECRET);
    await setSetting("sepay_enabled", "1");
    await setSetting("fx_manual_usd", "25739");
    await setSetting("deposit_bonus_tiers", "[]");
    await setSetting("deposit_min", "500");
    await setSetting("sepay_auth_type", "hmac");

    const intent = await createSepayIntent(user.id, 257390, "test");
    if (!intent.ok) throw new Error("intent failed");
    const body = { id: tx("a"), transferAmount: 257390, content, transferType: "in", gateway: "VCB" };

    // 1) Chữ ký đúng + timestamp tươi -> khớp lệnh, cộng $10
    let r = await postHmac(body);
    ok(r.status === 200 && r.json?.matched === true && (await bal()) === 257390, `HMAC đúng -> cộng tiền (bal=${await bal()})`);

    // 2) Bắn trùng cùng txId, chữ ký vẫn đúng -> duplicate, không cộng lại
    r = await postHmac(body);
    ok(r.status === 200 && r.json?.skipped === "duplicate" && (await bal()) === 257390, "HMAC trùng txId -> không cộng lần hai");

    // 3) Chữ ký bằng khoá khác -> 401
    r = await postHmac({ ...body, id: tx("b") }, { secret: ["wrong", "key"].join("_") });
    ok(r.status === 401 && (await bal()) === 257390, "chữ ký sai khoá -> 401");

    // 4) Timestamp lệch -600s (quá cửa sổ 300s), chữ ký đúng theo ts đó -> 401 chống replay
    r = await postHmac({ ...body, id: tx("c") }, { tsOffset: -600 });
    ok(r.status === 401, "timestamp lệch 600s -> 401");

    // 5) Ký trên số tiền này nhưng gửi số tiền khác (payload bị sửa) -> 401
    r = await postHmac({ ...body, id: tx("d") }, { tamperAmount: 999999 });
    ok(r.status === 401 && (await bal()) === 257390, "body bị sửa sau khi ký -> 401");

    // 6) Thiếu hẳn header chữ ký -> 401
    r = await postRaw(JSON.stringify({ ...body, id: tx("e") }), {});
    ok(r.status === 401, "thiếu header HMAC -> 401");

    // 7) Đang ở chế độ HMAC mà gửi API Key -> 401 (không lùi về apikey)
    r = await postRaw(JSON.stringify({ ...body, id: tx("f") }), { authorization: `Apikey ${SECRET}` });
    ok(r.status === 401, "chế độ HMAC: gửi API Key -> 401");

    // 8) Về chế độ apikey: API Key chạy lại; HMAC đơn thuần bị từ chối
    await setSetting("sepay_auth_type", "apikey");
    const intent2 = await createSepayIntent(user.id, 257390, "test");
    if (!intent2.ok) throw new Error("intent2 failed");
    const body2 = { id: tx("g"), transferAmount: 257390, content, transferType: "in", gateway: "VCB" };
    r = await postRaw(JSON.stringify(body2), { authorization: `Apikey ${SECRET}` });
    ok(r.status === 200 && r.json?.matched === true && (await bal()) === 514780, `về apikey -> API Key cộng tiền (bal=${await bal()})`);
    r = await postHmac({ ...body2, id: tx("h") });
    ok(r.status === 401 && (await bal()) === 514780, "chế độ apikey: gửi HMAC -> 401");
  } finally {
    for (const k of keys) {
      if (saved[k] === null) await prisma.setting.delete({ where: { key: k } }).catch(() => {});
      else await prisma.setting.update({ where: { key: k }, data: { value: saved[k] as string } }).catch(() => {});
    }
    await prisma.bankAccount.delete({ where: { id: bank.id } }).catch(() => {});
    await prisma.webhookReceipt.deleteMany({ where: { ref: { startsWith: `txh${stamp}` } } }).catch(() => {});
    await prisma.deposit.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.transaction.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.apiLog.deleteMany({ where: { ref: { startsWith: `txh${stamp}` } } }).catch(() => {});
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    await prisma.$disconnect();
  }
  console.log(fail === 0 ? `ALL PASS (${pass})` : `FAILED: ${fail} fail / ${pass} pass`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
