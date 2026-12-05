import "./test-bootstrap";
/**
 * Test MÃ XÁC NHẬN 6 SỐ (đợt auth 2026-11-15):
 *  - Xác thực email khi đăng ký: phát mã -> sai 4 lần vẫn "invalid" ->
 *    sai lần 5 "locked" + mã bị huỷ (mã đúng cũ cũng vô hiệu) -> gửi lại
 *    mã mới -> nhập đúng -> "ok" + emailVerified=true.
 *  - Mã hết hạn -> "expired".
 *  - Quên mật khẩu bằng mã: phát mã -> sai -> "invalid" -> đúng -> "ok",
 *    mật khẩu mới dùng được, phiên đăng nhập cũ bị thu hồi, dùng lại mã
 *    -> "invalid"; email lạ -> phát mã trả null + đặt lại "invalid".
 *  - Cột verifyGate mặc định false (tài khoản cũ không bị cổng mã chặn).
 * Chạy bằng tsx (không cần server HTTP). Tự dọn fixture sau khi chạy.
 */
import { prisma } from "../src/lib/db";
import { hashPassword, verifyPassword } from "../src/lib/password";
import { issueEmailCode, verifyEmailByCode } from "../src/lib/email-verify";
import { requestPasswordResetCode, resetPasswordByCode } from "../src/lib/password-reset";

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

async function main() {
  const stamp = Date.now().toString(36);
  let seq = 0;
  const mkUser = async (name: string, extra: any = {}) => prisma.user.create({
    data: {
      username: `${name}_${stamp}`, email: `${name}_${stamp}@example.com`, passwordHash: await hashPassword("Start@123"),
      apiKey: `otp_${name}_${stamp}`, depositCode: ("OT" + stamp.toUpperCase().slice(-3) + ++seq).slice(0, 6), refCode: ("OT" + Math.random().toString(36).slice(2, 10)).toUpperCase(),
      balance: 0, role: "USER", status: "ACTIVE", ...extra,
    },
  });
  const users: number[] = [];
  try {
    /* ---- Xác thực email bằng mã ---- */
    const u1 = await mkUser("otpverify", { verifyGate: true });
    users.push(u1.id);
    ok(u1.verifyGate === true && u1.emailVerified === false, "user đăng ký mới: verifyGate=true, chưa xác thực");
    const code1 = await issueEmailCode({ id: u1.id, email: u1.email, username: u1.username });
    ok(/^\d{6}$/.test(code1), "mã phát hành là 6 chữ số");
    const wrong = code1 === "000000" ? "000001" : "000000";
    for (let i = 1; i <= 4; i++) {
      ok((await verifyEmailByCode(u1.email, wrong)) === "invalid", `nhập sai lần ${i} -> invalid`);
    }
    ok((await verifyEmailByCode(u1.email, wrong)) === "locked", "nhập sai lần 5 -> locked");
    ok((await verifyEmailByCode(u1.email, code1)) === "invalid", "mã đúng cũ cũng vô hiệu sau khi bị huỷ vì khoá");
    // Hết khoá ngay trong DB để test đường gửi lại (khoá thật là 15 phút)
    await prisma.loginThrottle.deleteMany({ where: { key: `emailotp|${u1.id}` } });
    const code2 = await issueEmailCode({ id: u1.id, email: u1.email, username: u1.username });
    ok((await verifyEmailByCode(u1.email, code2)) === "ok", "gửi lại mã mới -> nhập đúng -> ok");
    const u1After = await prisma.user.findUnique({ where: { id: u1.id } });
    ok(u1After!.emailVerified === true && !u1After!.emailVerifyToken, "emailVerified=true + mã đã tiêu thụ");

    /* ---- Mã hết hạn ---- */
    const u2 = await mkUser("otpexpire", { verifyGate: true });
    users.push(u2.id);
    const codeE = await issueEmailCode({ id: u2.id, email: u2.email, username: u2.username });
    await prisma.user.update({ where: { id: u2.id }, data: { emailVerifyExpiry: new Date(Date.now() - 60000) } });
    ok((await verifyEmailByCode(u2.email, codeE)) === "expired", "mã quá hạn -> expired");

    /* ---- Quên mật khẩu bằng mã ---- */
    const u3 = await mkUser("otp reset".replace(" ", ""), {});
    users.push(u3.id);
    const sess = await prisma.userSession.create({ data: { userId: u3.id, sid: `otp-sess-${stamp}`, ip: "127.0.0.1" } });
    const rcode = await requestPasswordResetCode(u3.email);
    ok(!!rcode && /^\d{6}$/.test(rcode), "phát mã đặt lại 6 số");
    const rwrong = rcode === "000000" ? "000001" : "000000";
    ok((await resetPasswordByCode(u3.email, rwrong, "Newpass@123", "127.0.0.1")) === "invalid", "mã đặt lại sai -> invalid");
    ok((await resetPasswordByCode(u3.email, rcode!, "Newpass@123", "127.0.0.1")) === "ok", "mã đặt lại đúng -> ok");
    const u3After = await prisma.user.findUnique({ where: { id: u3.id } });
    ok(await verifyPassword(u3After!.passwordHash, "Newpass@123"), "mật khẩu mới dùng được");
    ok(u3After!.sessionVersion > u3.sessionVersion, "sessionVersion tăng (phiên JWT cũ huỷ)");
    const sessAfter = await prisma.userSession.findUnique({ where: { id: sess.id } });
    ok(!!sessAfter!.revokedAt, "phiên đăng nhập cũ bị thu hồi");
    ok((await resetPasswordByCode(u3.email, rcode!, "Another@123", "127.0.0.1")) === "invalid", "dùng lại mã -> invalid");
    ok((await requestPasswordResetCode(`khongco_${stamp}@example.com`)) === null, "email lạ -> phát mã trả null");
    ok((await resetPasswordByCode(`khongco_${stamp}@example.com`, "123456", "Newpass@123", "127.0.0.1")) === "invalid", "email lạ -> đặt lại invalid");

    /* ---- Cổng mã không đụng tài khoản cũ ---- */
    const u4 = await mkUser("otpold", {});
    users.push(u4.id);
    ok(u4.verifyGate === false, "tài khoản không đặt cờ -> verifyGate=false (không bị cổng mã chặn)");
  } finally {
    await prisma.userSession.deleteMany({ where: { userId: { in: users } } }).catch(() => {});
    await prisma.loginThrottle.deleteMany({ where: { OR: users.map((id) => ({ key: `emailotp|${id}` })), } }).catch(() => {});
    await prisma.loginThrottle.deleteMany({ where: { OR: users.map((id) => ({ key: `pwotp|${id}` })) } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { userId: { in: users } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { targetId: { in: users.map(String) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: users } } }).catch(() => {});
    await prisma.$disconnect();
  }
  console.log(fail === 0 ? `ALL PASS (${pass})` : `FAILED: ${fail} fail / ${pass} pass`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
