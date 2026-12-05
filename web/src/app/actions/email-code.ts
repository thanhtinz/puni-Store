"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { issueEmailCode, verifyEmailByCode } from "@/lib/email-verify";
import { createSession } from "@/lib/auth";
import { rateLimitExceeded, rateLimitExceededShared, clientIp } from "@/lib/rate-limit";

/** Actions cho luồng MÃ xác thực email khi đăng ký (đợt auth 2026-11-15):
 *  nhập mã -> kích hoạt + tạo phiên ngay; gửi lại mã -> luôn trả lời
 *  chung chung như nhau (không lộ email nào có tài khoản chưa kích hoạt). */

function back(email: string, key: "msg" | "err", text: string): never {
  redirect(`/verify-email?email=${encodeURIComponent(email)}&${key}=${encodeURIComponent(text)}`);
}

export async function verifyEmailCodeAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const code = String(formData.get("code") || "");
  const ip = clientIp((await headers()));
  if (rateLimitExceeded(`emailcode-verify|${ip}`, 20, 15 * 60 * 1000) || (await rateLimitExceededShared(`emailcode-verify|${ip}`, 20, 15 * 60 * 1000, { failClosed: true })))
    back(email, "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  if (!/^\S+@\S+\.\S+$/.test(email)) back(email, "err", "Email không hợp lệ");
  const r = await verifyEmailByCode(email, code).catch(() => "invalid" as const);
  if (r === "locked") back(email, "err", "Nhập sai quá nhiều lần — mã đã bị huỷ. Hãy bấm Gửi lại mã và thử lại sau ít phút.");
  if (r === "expired") back(email, "err", "Mã đã hết hạn — bấm Gửi lại mã để nhận mã mới.");
  if (r !== "ok") back(email, "err", "Mã xác thực không đúng, vui lòng kiểm tra lại.");
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) back(email, "err", "Mã xác thực không đúng, vui lòng kiểm tra lại.");
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => {});
  await createSession({ id: user.id, role: user.role, username: user.username });
  redirect("/");
}

export async function resendEmailCodeAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const ip = clientIp((await headers()));
  const overIp = rateLimitExceeded(`emailcode-ip|${ip}`, 10, 3600000) || (await rateLimitExceededShared(`emailcode-ip|${ip}`, 10, 3600000, { failClosed: true }));
  const overMail = rateLimitExceeded(`emailcode-mail|${email}`, 3, 3600000) || (await rateLimitExceededShared(`emailcode-mail|${email}`, 3, 3600000, { failClosed: true }));
  if (!overIp && !overMail && /^\S+@\S+\.\S+$/.test(email)) {
    const user = await prisma.user.findUnique({ where: { email } }).catch(() => null);
    if (user && !user.emailVerified) {
      await issueEmailCode({ id: user.id, email: user.email, username: user.username }).catch(() => {});
    }
  }
  back(email, "msg", "Nếu email này có tài khoản chưa kích hoạt, chúng tôi đã gửi lại mã xác thực. Hãy kiểm tra hộp thư của bạn.");
}
