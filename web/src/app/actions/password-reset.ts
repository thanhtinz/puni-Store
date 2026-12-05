"use server";
import { headers } from "next/headers";
import { authPopupUrl } from "@/lib/auth-popup";
import { redirect } from "next/navigation";
import { requestPasswordResetCode, resetPasswordByToken, resetPasswordByCode } from "@/lib/password-reset";
import { rateLimitExceeded, rateLimitExceededShared, clientIp } from "@/lib/rate-limit";
import { passwordError, verifyRecaptcha, verifyTurnstile } from "@/lib/security";
import { getSettings } from "@/lib/settings";

function back(path: string, key: "msg" | "err", text: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(text)}`);
}

const GENERIC_OK = "Nếu email này có trong hệ thống, chúng tôi đã gửi mã đặt lại mật khẩu. Hãy kiểm tra hộp thư rồi nhập mã ở trang Đặt lại mật khẩu.";

/** Yêu cầu đặt lại mật khẩu: LUÔN trả lời chung chung như nhau (email có hay
 *  không có tài khoản, bị chặn spam hay không) — không lộ thông tin tồn tại. */
export async function forgotPasswordAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const ip = clientIp((await headers()));
  // Giới hạn phát hành token bằng chính rate-limit.ts của hệ thống (theo IP +
  // theo email); vượt hạn thì bỏ qua lặng lẽ, câu trả lời không thay đổi.
  const overIp = rateLimitExceeded(`pwreset-ip|${ip}`, 10, 3600000) || (await rateLimitExceededShared(`pwreset-ip|${ip}`, 10, 3600000, { failClosed: true }));
  const overMail = rateLimitExceeded(`pwreset-mail|${email}`, 3, 3600000) || (await rateLimitExceededShared(`pwreset-mail|${email}`, 3, 3600000, { failClosed: true }));
  // Captcha (reCAPTCHA/Turnstile khi admin bật cho form quên mật khẩu):
  // trượt captcha thì BỎ QUA LẶNG LẼ như khi vượt rate-limit — trả lời
  // vẫn y hệt để không lộ email nào có tài khoản hay vì sao không gửi.
  const s = await getSettings();
  const captchaOk =
    (await verifyRecaptcha(String(formData.get("g-recaptcha-response") || "") || null, s.recaptcha_forgot === "1")) &&
    (await verifyTurnstile(String(formData.get("cf-turnstile-response") || "") || null, s.turnstile_forgot === "1"));
  if (!overIp && !overMail && captchaOk && /^\S+@\S+\.\S+$/.test(email)) {
    await requestPasswordResetCode(email).catch(() => null);
  }
  back("/forgot-password", "msg", GENERIC_OK);
}

/** Đặt mật khẩu mới bằng MÃ xác nhận gửi qua email (đợt auth 2026-11-15 —
 *  thay đường link làm đường chính; action theo link ở dưới giữ cho các
 *  link đã phát hành trước đó). Lỗi mã -> quay lại trang đặt lại kèm lý
 *  do chung, không lộ email có tài khoản hay không. */
export async function resetPasswordCodeAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const code = String(formData.get("code") || "");
  const password = String(formData.get("password") || "");
  const confirm = String(formData.get("confirmPassword") || "");
  const ip = clientIp((await headers()));
  const self = (key: "msg" | "err", text: string): never =>
    redirect(`/reset-password?email=${encodeURIComponent(email)}&${key}=${encodeURIComponent(text)}`);
  if (rateLimitExceeded(`pwreset-confirm|${ip}`, 10, 5 * 60 * 1000) || (await rateLimitExceededShared(`pwreset-confirm|${ip}`, 10, 5 * 60 * 1000, { failClosed: true })))
    back(authPopupUrl("login"), "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  if (!/^\S+@\S+\.\S+$/.test(email)) self("err", "Email không hợp lệ");
  if (confirm && confirm !== password) self("err", "Mật khẩu nhập lại không khớp, vui lòng kiểm tra lại.");
  const pwErr = passwordError(password, await getSettings());
  if (pwErr) self("err", pwErr);
  const r = await resetPasswordByCode(email, code, password, ip).catch(() => "invalid" as const);
  if (r === "locked") self("err", "Nhập sai mã quá nhiều lần — mã đã bị huỷ. Hãy yêu cầu mã mới và thử lại sau ít phút.");
  if (r === "expired") self("err", "Mã đã hết hạn — hãy yêu cầu mã mới ở trang Quên mật khẩu.");
  if (r !== "ok") self("err", "Mã đặt lại không đúng hoặc đã được sử dụng.");
  back(authPopupUrl("login"), "msg", "Đã đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.");
}

/** Đặt mật khẩu mới từ link email. Token sai/hết hạn/đã dùng -> quay lại trang
 *  đặt lại, trang tự render trạng thái lỗi trong thẻ (không 500, không lộ vết). */
export async function resetPasswordAction(formData: FormData) {
  const token = String(formData.get("token") || "");
  const password = String(formData.get("password") || "");
  const confirm = String(formData.get("confirmPassword") || "");
  const ip = clientIp((await headers()));
  const self = (key: "msg" | "err", text: string): never =>
    redirect(`/reset-password?token=${encodeURIComponent(token)}&${key}=${encodeURIComponent(text)}`);
  if (rateLimitExceeded(`pwreset-confirm|${ip}`, 10, 5 * 60 * 1000) || (await rateLimitExceededShared(`pwreset-confirm|${ip}`, 10, 5 * 60 * 1000, { failClosed: true })))
    back(authPopupUrl("login"), "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  if (confirm && confirm !== password) self("err", "Mật khẩu nhập lại không khớp, vui lòng kiểm tra lại.");
  const pwErr = passwordError(password, await getSettings());
  if (pwErr) self("err", pwErr);
  const r = await resetPasswordByToken(token, password, ip).catch(() => "invalid" as const);
  if (r !== "ok") redirect(`/reset-password?token=${encodeURIComponent(token)}`);
  back(authPopupUrl("login"), "msg", "Đã đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.");
}
