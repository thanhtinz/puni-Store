import crypto from "crypto";
import { prisma } from "./db";
import { getSettings, intSetting, siteUrlFromSettings } from "./settings";
import { sendMail, smtpConfigured } from "./mailer";
import { siteBaseUrl } from "./email-verify";
import { hashPassword } from "./password";
import { writeAudit } from "./audit";
import { notifyUser } from "./notify";

/** Quên mật khẩu (fix5): cùng khuôn với xác thực email (lib/email-verify.ts) —
 *  token ngẫu nhiên chỉ lưu HASH sha256 trong DB, link sống theo setting
 *  password_reset_ttl_minutes (mặc định 60 phút), dùng 1 lần.
 *  Yêu cầu mới GHI ĐÈ token cũ (token cũ tự mất hiệu lực). Chưa cấu hình SMTP thì
 *  KHÔNG gửi và KHÔNG báo lỗi — token vẫn được phát hành, trang vẫn trả lời chung
 *  chung như nhau để không lộ email nào có tài khoản. */

function sha256Hex(v: string): string {
  return crypto.createHash("sha256").update(v).digest("hex");
}

/** Phát hành token đặt lại cho email này. Trả link (plaintext chỉ ở đây + email);
 *  email không tồn tại hoặc tài khoản bị BANNED -> null (nơi gọi vẫn trả lời chung). */
export async function requestPasswordReset(email: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status === "BANNED") return null;
  const s = await getSettings();
  const ttlMin = intSetting(s, "password_reset_ttl_minutes", 1, 10080);
  const token = crypto.randomBytes(32).toString("hex");
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordResetToken: sha256Hex(token), passwordResetExpiry: new Date(Date.now() + ttlMin * 60 * 1000) },
  });
  const link = `${siteUrlFromSettings(s) || siteBaseUrl()}/reset-password?token=${token}`;
  try {
    if (await smtpConfigured()) {
      await sendMail(
        [user.email],
        `Đặt lại mật khẩu tài khoản ${user.username} — ${s.site_name || "Puni Store"}`,
        `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto">
          <h2 style="color:#0f172a">Đặt lại mật khẩu</h2>
          <p>Chào ${user.username}, bấm nút bên dưới để đặt mật khẩu mới cho tài khoản của bạn. Liên kết có hiệu lực ${ttlMin} phút và chỉ dùng được một lần.</p>
          <p><a href="${link}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:600">Đặt lại mật khẩu</a></p>
          <p style="color:#64748b;font-size:13px">Nếu không bấm được, mở liên kết: ${link}</p>
          <p style="color:#64748b;font-size:13px">Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này — mật khẩu của bạn vẫn không thay đổi.</p>
        </div>`
      );
    }
  } catch {}
  return link;
}

export type ResetTokenState =
  | { state: "ok"; userId: number; username: string }
  | { state: "invalid" | "expired" };

/** Kiểm tra token (CHỈ ĐỌC — không tiêu thụ): dùng khi render trang đặt lại. */
export async function checkPasswordResetToken(token: string): Promise<ResetTokenState> {
  if (!token || token.length < 20) return { state: "invalid" };
  const user = await prisma.user.findFirst({
    where: { passwordResetToken: sha256Hex(token) },
    select: { id: true, username: true, passwordResetExpiry: true },
  });
  if (!user) return { state: "invalid" };
  if (!user.passwordResetExpiry || user.passwordResetExpiry.getTime() < Date.now()) return { state: "expired" };
  return { state: "ok", userId: user.id, username: user.username };
}

/** Tiêu thụ token + đặt mật khẩu mới (Argon2id qua hashPassword). Kèm theo:
 *  tăng sessionVersion + thu hồi mọi UserSession (đăng xuất mọi thiết bị — đúng
 *  như changePasswordAction), ghi AuditLog và chuông cảnh báo bảo mật cho khách. */
export async function resetPasswordByToken(
  token: string,
  newPassword: string,
  ip: string
): Promise<"ok" | "invalid" | "expired"> {
  const chk = await checkPasswordResetToken(token);
  if (chk.state !== "ok") return chk.state;
  const newHash = await hashPassword(newPassword);
  // P2-06 (audit 2026-11-13): tiêu thụ token bằng CLAIM NGUYÊN TỬ ngay trong
  // transaction — điều kiện where gồm đúng hash token + hạn còn hiệu lực, nên
  // hai request đồng thời cùng một token chỉ MỘT cái thắng; cái thua trả
  // "invalid" thay vì cùng đặt lại mật khẩu hai lần.
  let claimed = false;
  await prisma.$transaction(async (tx) => {
    const claim = await tx.user.updateMany({
      where: { id: chk.userId, passwordResetToken: sha256Hex(token), passwordResetExpiry: { gt: new Date() } },
      data: { passwordHash: newHash, passwordResetToken: null, passwordResetExpiry: null, sessionVersion: { increment: 1 } },
    });
    if (claim.count !== 1) return;
    claimed = true;
    await tx.userSession.updateMany({ where: { userId: chk.userId, revokedAt: null }, data: { revokedAt: new Date() } });
  });
  if (!claimed) return "invalid";
  await finalizePasswordReset(chk.userId, chk.username, ip, "liên kết email");
  return "ok";
}

/** Việc sau khi mật khẩu đã được thay + mọi phiên đã thu hồi (dùng chung
 *  cho cả đường link và đường MÃ): ghi AuditLog + chuông cảnh báo bảo mật. */
async function finalizePasswordReset(userId: number, username: string, ip: string, via: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { username: true, role: true } }).catch(() => null);
  await writeAudit({
    actorId: userId,
    actorName: u?.username || username,
    role: u?.role || "USER",
    action: "user.password_reset",
    targetType: "user",
    targetId: userId,
    detail: `Đặt lại mật khẩu qua ${via} (quên mật khẩu) — mọi phiên đăng nhập đã bị thu hồi`,
    ip,
  }).catch(() => {});
  await notifyUser(
    userId,
    "Mật khẩu đã được đặt lại",
    "Mật khẩu tài khoản của bạn vừa được đặt lại và mọi phiên đăng nhập trước đó đã bị đăng xuất. Nếu không phải bạn, hãy liên hệ hỗ trợ ngay.",
    "/dashboard/ho-so?tab=security",
    "security"
  );
}

/* ================= MÃ ĐẶT LẠI 6 SỐ (đợt auth 2026-11-15) =================
 * Quên mật khẩu gửi MÃ xác nhận thay cho link (lệnh Tín): mã lưu hash
 * trong cùng cột passwordResetToken, hạn theo password_reset_ttl_minutes,
 * sai 5 lần thì khoá nhập 15 phút + huỷ mã (lib/otp). Đường link ở trên
 * giữ nguyên cho các link đã phát hành trước đó. */

/** Phát hành MÃ đặt lại cho email này. Trả mã gốc chỉ cho nơi gọi phía
 *  máy chủ (test); email không tồn tại hoặc BANNED -> null (nơi gọi vẫn
 *  trả lời chung chung như nhau). */
export async function requestPasswordResetCode(email: string): Promise<string | null> {
  const { newSixDigitCode, otpClear } = await import("./otp");
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status === "BANNED") return null;
  const s = await getSettings();
  const ttlMin = intSetting(s, "password_reset_ttl_minutes", 1, 10080);
  const code = newSixDigitCode();
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordResetToken: sha256Hex(code), passwordResetExpiry: new Date(Date.now() + ttlMin * 60 * 1000) },
  });
  await otpClear("pwotp", user.id);
  try {
    if (await smtpConfigured()) {
      await sendMail(
        [user.email],
        `Mã đặt lại mật khẩu tài khoản ${user.username} — ${s.site_name || "Puni Store"}`,
        `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto">
          <h2 style="color:#0f172a">Đặt lại mật khẩu</h2>
          <p>Chào ${user.username}, nhập mã bên dưới cùng mật khẩu mới để đặt lại mật khẩu. Mã có hiệu lực ${ttlMin} phút và chỉ dùng được một lần.</p>
          <p style="font-size:32px;font-weight:800;letter-spacing:8px;color:#2563eb;text-align:center;margin:24px 0">${code}</p>
          <p style="color:#64748b;font-size:13px">Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này — mật khẩu của bạn vẫn không thay đổi.</p>
        </div>`
      );
    }
  } catch {}
  return code;
}

export type ResetCodeResult = "ok" | "invalid" | "expired" | "locked";

/** Đặt mật khẩu mới bằng MÃ: kiểm mã (đếm sai/khoá qua lib/otp) rồi tiêu
 *  thụ bằng CLAIM NGUYÊN TỬ như đường link — hai request đồng thời cùng
 *  một mã chỉ một cái thắng. Kèm sessionVersion + thu hồi mọi phiên. */
export async function resetPasswordByCode(
  email: string,
  code: string,
  newPassword: string,
  ip: string
): Promise<ResetCodeResult> {
  const { hashEquals, otpLockedSeconds, otpRecordFail, otpClear } = await import("./otp");
  const clean = String(code || "").replace(/\D/g, "");
  const user = await prisma.user.findUnique({ where: { email: String(email || "").trim().toLowerCase() } });
  if (!user || user.status === "BANNED" || !user.passwordResetToken) return "invalid";
  if ((await otpLockedSeconds("pwotp", user.id)) > 0) return "locked";
  if (!user.passwordResetExpiry || user.passwordResetExpiry.getTime() < Date.now()) return "expired";
  if (clean.length !== 6 || !hashEquals(sha256Hex(clean), user.passwordResetToken)) {
    const lockedNow = await otpRecordFail("pwotp", user.id, 5, 15);
    if (lockedNow) {
      await prisma.user.update({ where: { id: user.id }, data: { passwordResetToken: null, passwordResetExpiry: null } });
      return "locked";
    }
    return "invalid";
  }
  const newHash = await hashPassword(newPassword);
  let claimed = false;
  await prisma.$transaction(async (tx) => {
    const claim = await tx.user.updateMany({
      where: { id: user.id, passwordResetToken: sha256Hex(clean), passwordResetExpiry: { gt: new Date() } },
      data: { passwordHash: newHash, passwordResetToken: null, passwordResetExpiry: null, sessionVersion: { increment: 1 } },
    });
    if (claim.count !== 1) return;
    claimed = true;
    await tx.userSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  });
  if (!claimed) return "invalid";
  await otpClear("pwotp", user.id);
  await finalizePasswordReset(user.id, user.username, ip, "mã xác nhận email");
  return "ok";
}
