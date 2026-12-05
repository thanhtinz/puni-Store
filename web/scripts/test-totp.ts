import "./test-bootstrap";
/**
 * Test 2FA TOTP + route verify đăng nhập (sửa 2026-11-21, từ sự cố
 * 2026-11-20: mã Authenticator ĐÚNG bị từ chối vì khớp ở độ lệch +30s —
 * sát mép cửa sổ ±1; rate-limit cũ đếm MỌI lần POST nên cả lần đúng cũng
 * tốn quota và vượt ngưỡng là huỷ luôn phiên chờ):
 *  A. verifyTotp thuần: cửa sổ ±2 chu kỳ — mã lệch -2..+2 chu kỳ ĐƯỢC
 *     nhận, ±3 BỊ từ chối; mã sai bị từ chối; mã có khoảng trắng và mã
 *     có số 0 đầu được nhận; mã rác (thiếu/thừa số, chữ, rỗng) bị từ chối.
 *  B. Route POST /api/auth/2fa/verify qua HTTP (cần server :3000 +
 *     AUTH_SECRET chung với server để tự ký cookie chờ):
 *     - sai 3 lần -> 400, phiên chờ KHÔNG bị huỷ; nhập đúng sau đó -> 200.
 *     - mã dự phòng dùng được 1 lần, dùng lại -> 400 (CAS giữ nguyên).
 *     - sai đủ 10 lần -> lần 11 trả 429; mã đúng trong lúc khoá vẫn 429
 *       nhưng response KHÔNG xoá cookie chờ (phiên còn sống).
 *  Tự dọn fixture sau khi chạy. Chạy: npx tsx scripts/test-totp.ts
 */
import { readFileSync } from "fs";
import { SignJWT } from "jose";
import { prisma } from "../src/lib/db";
import { hashPassword } from "../src/lib/password";
import { generateTotpSecret, totpNow, verifyTotp } from "../src/lib/totp";
import { hashBackupCodes, storeTotpSecret } from "../src/lib/twofa";

let pass = 0, fail = 0;
function ok(cond: boolean, label: string) { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } }

const BASE = process.env.TEST_BASE || "http://127.0.0.1:3000";
const PLAIN_SECRET = "JBSWY3DPEHPK3PXP";
const BACKUP_CODE = "TEST-BACK1";

function authSecret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  try {
    const m = readFileSync(".env", "utf8").match(/^AUTH_SECRET=(.*)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  } catch { /* không có .env */ }
  return "";
}

async function pendingToken(user: { id: number; username: string }, secret: string): Promise<string> {
  return new SignJWT({ uid: user.id, username: user.username, purpose: "2fa" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(secret));
}

async function postVerify(token: string, code: string) {
  const res = await fetch(`${BASE}/api/auth/2fa/verify`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `smmv2_2fa_pending=${token}` },
    body: JSON.stringify({ code }),
  });
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const setCookies = getSetCookie ? getSetCookie.call(res.headers) : [];
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  return { status: res.status, json, setCookies };
}

/** Response có xoá cookie chờ 2FA không (dấu hiệu phiên bị huỷ)? */
function clearsPendingCookie(setCookies: string[]): boolean {
  return setCookies.some((c) => c.startsWith("smmv2_2fa_pending=") && (c.startsWith("smmv2_2fa_pending=;") || c.includes("Max-Age=0")));
}

/** Chọn một mã 6 số chắc chắn SAI ở thời điểm hiện tại (ngoài cửa sổ ±3 + khác mã dự phòng) */
function wrongCodeNow(): string {
  const now = Date.now();
  const valid = new Set<string>();
  for (let d = -3; d <= 3; d++) valid.add(totpNow(PLAIN_SECRET, now + d * 30000));
  for (const cand of ["000000", "111111", "222222", "333333", "444444", "555555", "666666", "777777", "888888", "999999", "123456", "654321"]) {
    if (!valid.has(cand)) return cand;
  }
  return "135790";
}

async function main() {
  /* ============ A. verifyTotp thuần ============ */
  const t0 = 1_700_000_040_000; // bội số của 30000 -> counter sạch
  const winCodes = new Map<number, string>();
  for (let d = -3; d <= 3; d++) winCodes.set(d, totpNow(PLAIN_SECRET, t0 + d * 30000));
  for (const d of [-2, -1, 0, 1, 2]) ok(verifyTotp(PLAIN_SECRET, winCodes.get(d)!, t0), `A: mã lệch ${d} chu kỳ được nhận`);
  for (const d of [-3, 3]) ok(!verifyTotp(PLAIN_SECRET, winCodes.get(d)!, t0), `A: mã lệch ${d} chu kỳ bị từ chối`);
  const winSet = new Set(winCodes.values());
  const wrongA = ["000000", "111111", "222222", "333333", "444444", "555555", "666666", "777777", "888888", "999999"].find((c) => !winSet.has(c))!;
  ok(!verifyTotp(PLAIN_SECRET, wrongA, t0), "A: mã sai bị từ chối");
  const c0 = winCodes.get(0)!;
  ok(verifyTotp(PLAIN_SECRET, `${c0.slice(0, 3)} ${c0.slice(3)}`, t0), "A: mã có khoảng trắng ở giữa được nhận");
  ok(verifyTotp(PLAIN_SECRET, `  ${c0} `, t0), "A: mã có khoảng trắng hai đầu được nhận");
  let leadZero: { code: string; at: number } | null = null;
  for (let k = 0; k < 500 && !leadZero; k++) {
    const at = t0 + k * 30000;
    const c = totpNow(PLAIN_SECRET, at);
    if (c.startsWith("0")) leadZero = { code: c, at };
  }
  ok(!!leadZero, "A: tìm được mã có số 0 đầu để test");
  if (leadZero) {
    ok(leadZero.code.length === 6 && verifyTotp(PLAIN_SECRET, leadZero.code, leadZero.at), `A: mã có số 0 đầu (${leadZero.code}) được nhận, giữ đủ 6 ký tự`);
  }
  for (const bad of ["12345", "1234567", "abcdef", ""]) ok(!verifyTotp(PLAIN_SECRET, bad, t0), `A: mã rác ${JSON.stringify(bad)} bị từ chối`);
  const s2 = generateTotpSecret();
  ok(verifyTotp(s2, totpNow(s2)), "A: secret ngẫu nhiên mới sinh -> mã hiện tại được nhận");

  /* ============ B. Route verify qua HTTP ============ */
  const secret = authSecret();
  ok(!!secret, "B: có AUTH_SECRET để ký cookie chờ giống server");
  const health = await fetch(`${BASE}/`).catch(() => null);
  ok(!!health, "B: server :3000 đang chạy");
  if (!secret || !health) throw new Error("thiếu điều kiện chạy phần B");

  const stamp = Date.now().toString(36);
  let seq = 0;
  const mkTotpUser = async (name: string) => prisma.user.create({
    data: {
      username: `${name}_${stamp}`, email: `${name}_${stamp}@example.com`, passwordHash: await hashPassword("Start@123"),
      apiKey: `totp_${name}_${stamp}`, depositCode: ("TP" + stamp.toUpperCase().slice(-3) + ++seq).slice(0, 6),
      refCode: ("TP" + Math.random().toString(36).slice(2, 10)).toUpperCase(),
      balance: 0, role: "USER", status: "ACTIVE",
      totpEnabled: true, totpSecret: storeTotpSecret(PLAIN_SECRET), backupCodes: await hashBackupCodes([BACKUP_CODE]),
    },
  });
  const userIds: number[] = [];
  try {
    /* --- B1: sai vài lần không huỷ phiên, đúng sau đó vẫn vào được --- */
    const u1 = await mkTotpUser("totpflow");
    userIds.push(u1.id);
    const tok1 = await pendingToken(u1, secret);
    for (let i = 1; i <= 3; i++) {
      const r = await postVerify(tok1, wrongCodeNow());
      ok(r.status === 400, `B1: lần sai ${i} -> 400`);
    }
    const rOk = await postVerify(tok1, totpNow(PLAIN_SECRET));
    ok(rOk.status === 200 && rOk.json.ok === true, "B1: nhập đúng sau 3 lần sai -> 200 (phiên chờ không bị huỷ, lần đúng không tốn quota)");
    const evFail = await prisma.loginEvent.count({ where: { userId: u1.id, success: false, reason: "Sai mã xác thực 2FA" } });
    ok(evFail >= 3, `B1: LoginEvent thất bại được ghi (${evFail} dòng)`);
    const evOk = await prisma.loginEvent.count({ where: { userId: u1.id, success: true } });
    ok(evOk >= 1, "B1: LoginEvent thành công được ghi");

    /* --- B1b: mã dự phòng dùng 1 lần (giữ nguyên hành vi CAS) --- */
    const tok1b = await pendingToken(u1, secret);
    const rBackup = await postVerify(tok1b, BACKUP_CODE);
    ok(rBackup.status === 200 && rBackup.json.ok === true, "B1b: mã dự phòng đúng -> 200");
    const tok1c = await pendingToken(u1, secret);
    const rBackup2 = await postVerify(tok1c, BACKUP_CODE);
    ok(rBackup2.status === 400, "B1b: dùng lại mã dự phòng đã tiêu -> 400");

    /* --- B2: đủ 10 lần sai -> 429, phiên chờ VẪN SỐNG --- */
    const u2 = await mkTotpUser("totplock");
    userIds.push(u2.id);
    const tok2 = await pendingToken(u2, secret);
    let all400 = true;
    for (let i = 1; i <= 10; i++) {
      const r = await postVerify(tok2, wrongCodeNow());
      if (r.status !== 400) all400 = false;
    }
    ok(all400, "B2: 10 lần sai đầu đều -> 400 (chưa khoá trước ngưỡng)");
    const r11 = await postVerify(tok2, wrongCodeNow());
    ok(r11.status === 429, "B2: lần thứ 11 -> 429");
    ok(!clearsPendingCookie(r11.setCookies), "B2: response 429 KHÔNG xoá cookie chờ (phiên không bị huỷ)");
    const r12 = await postVerify(tok2, totpNow(PLAIN_SECRET));
    ok(r12.status === 429, "B2: mã đúng trong lúc khoá vẫn 429 (đúng ngữ nghĩa khoá theo cửa sổ)");
    ok(!clearsPendingCookie(r12.setCookies), "B2: response 429 cho mã đúng cũng KHÔNG xoá cookie chờ");
  } finally {
    for (const id of userIds) {
      await prisma.loginEvent.deleteMany({ where: { userId: id } }).catch(() => {});
      await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: `2fa|${id}|` } } }).catch(() => {});
      await prisma.user.delete({ where: { id } }).catch(() => {});
    }
  }

  console.log(`== test-totp: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error("test-totp lỗi:", e); process.exit(1); });
