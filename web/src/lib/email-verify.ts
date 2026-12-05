import crypto from "crypto";
import { prisma } from "./db";
import { getSettings, intSetting, siteUrlFromSettings, DEFAULT_SETTINGS } from "./settings";
import { sendMail, smtpConfigured } from "./mailer";

/** Xác thực email (đợt bổ sung): token ngẫu nhiên chỉ lưu HASH sha256 trong DB,
 *  link sống theo setting email_verify_ttl_hours (mặc định 24 giờ). Không khoá
 *  tính năng của user chưa xác thực — chỉ gắn cờ + nhắc. */

/** Gốc URL dự phòng CUỐI (chỉ env, đồng bộ): nguồn đọc CHÍNH là
 *  siteUrlFromSettings/getSiteUrl trong lib/settings (setting site_url ở
 *  DB thắng env — luật cấu hình đợt 120). Hàm này chỉ còn là tầng rơi cuối
 *  cho những chỗ chưa có bộ settings trong tay. */
export function siteBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export async function issueEmailVerification(user: { id: number; email: string; username: string }) {
  const s = await getSettings();
  const ttlHours = intSetting(s, "email_verify_ttl_hours", 1, 720);
  const token = crypto.randomBytes(32).toString("hex");
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerifyToken: hash, emailVerifyExpiry: new Date(Date.now() + ttlHours * 3600 * 1000) },
  });
  const link = `${siteUrlFromSettings(s) || siteBaseUrl()}/verify-email?token=${token}`;
  try {
    if (await smtpConfigured()) {
      await sendMail(
        [user.email],
        `Xác thực email tài khoản ${user.username} — ${s.site_name || DEFAULT_SETTINGS.site_name}`,
        `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto">
          <h2 style="color:#0f172a">Xác thực địa chỉ email</h2>
          <p>Chào ${user.username}, bấm nút bên dưới để xác thực email cho tài khoản của bạn. Liên kết có hiệu lực ${ttlHours} giờ.</p>
          <p><a href="${link}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:600">Xác thực email</a></p>
          <p style="color:#64748b;font-size:13px">Nếu không bấm được, mở liên kết: ${link}</p>
        </div>`
      );
    }
  } catch {}
  return link;
}

export async function verifyEmailByToken(token: string): Promise<"ok" | "invalid" | "expired"> {
  if (!token || token.length < 20) return "invalid";
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const user = await prisma.user.findFirst({ where: { emailVerifyToken: hash } });
  if (!user) return "invalid";
  if (!user.emailVerifyExpiry || user.emailVerifyExpiry.getTime() < Date.now()) return "expired";
  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerified: true, emailVerifyToken: null, emailVerifyExpiry: null },
  });
  return "ok";
}

/* ================= MÃ XÁC NHẬN 6 SỐ (đợt auth 2026-11-15) =================
 * Đăng ký mới BẮT BUỘC xác nhận email bằng MÃ mới kích hoạt tài khoản
 * (luồng link ở trên giữ cho đổi email/gửi lại trong Hồ sơ của khách đã
 * đăng nhập). Mã lưu hash trong cùng cột emailVerifyToken, hạn theo
 * setting email_code_ttl_minutes (mặc định 10 phút), sai 5 lần thì khoá
 * nhập 15 phút + huỷ mã (lib/otp). Trả mã gốc CHỈ cho nơi gọi phía máy
 * chủ (test) — giao diện không bao giờ nhận mã qua đường này. */

export async function issueEmailCode(user: { id: number; email: string; username: string }): Promise<string> {
  const { newSixDigitCode, sha256Hex, otpClear } = await import("./otp");
  const s = await getSettings();
  const ttlMin = intSetting(s, "email_code_ttl_minutes", 1, 120);
  const code = newSixDigitCode();
  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerifyToken: sha256Hex(code), emailVerifyExpiry: new Date(Date.now() + ttlMin * 60 * 1000) },
  });
  await otpClear("emailotp", user.id);
  try {
    if (await smtpConfigured()) {
      await sendMail(
        [user.email],
        `Mã xác thực email tài khoản ${user.username} — ${s.site_name || DEFAULT_SETTINGS.site_name}`,
        `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto">
          <h2 style="color:#0f172a">Xác thực địa chỉ email</h2>
          <p>Chào ${user.username}, nhập mã bên dưới để kích hoạt tài khoản của bạn. Mã có hiệu lực ${ttlMin} phút.</p>
          <p style="font-size:32px;font-weight:800;letter-spacing:8px;color:#2563eb;text-align:center;margin:24px 0">${code}</p>
          <p style="color:#64748b;font-size:13px">Nếu bạn không đăng ký tài khoản, hãy bỏ qua email này.</p>
        </div>`
      );
    }
  } catch {}
  return code;
}

export type EmailCodeResult = "ok" | "invalid" | "expired" | "locked";

export async function verifyEmailByCode(email: string, code: string): Promise<EmailCodeResult> {
  const { sha256Hex, hashEquals, otpLockedSeconds, otpRecordFail, otpClear } = await import("./otp");
  const clean = String(code || "").replace(/\D/g, "");
  const user = await prisma.user.findUnique({ where: { email: String(email || "").trim().toLowerCase() } });
  // Không có tài khoản / chưa phát mã -> "invalid" chung, không lộ chi tiết
  if (!user || !user.emailVerifyToken) return "invalid";
  if ((await otpLockedSeconds("emailotp", user.id)) > 0) return "locked";
  if (!user.emailVerifyExpiry || user.emailVerifyExpiry.getTime() < Date.now()) return "expired";
  if (clean.length !== 6 || !hashEquals(sha256Hex(clean), user.emailVerifyToken)) {
    const lockedNow = await otpRecordFail("emailotp", user.id, 5, 15);
    if (lockedNow) {
      // Chạm ngưỡng: huỷ mã hiện tại — hết khoá vẫn phải xin mã mới
      await prisma.user.update({ where: { id: user.id }, data: { emailVerifyToken: null, emailVerifyExpiry: null } });
      return "locked";
    }
    return "invalid";
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerified: true, emailVerifyToken: null, emailVerifyExpiry: null },
  });
  await otpClear("emailotp", user.id);
  return "ok";
}
