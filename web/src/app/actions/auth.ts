"use server";
import { prisma } from "@/lib/db";
import { hashPassword, verifyPassword, isArgonHash, DUMMY_PASSWORD_HASH } from "@/lib/password";
import { lockdownState, userCanBypassLockdown } from "@/lib/lockdown";
import { headers } from "next/headers";

async function clientIp() {
  const { clientIp: ipOf } = await import("@/lib/rate-limit");
  return ipOf((await headers()));
}
async function assertNotBanned() {
  const ip = await clientIp();
  if (!ip) return;
  const ban = await prisma.ipBan
    .findFirst({ where: { ip } })
    .catch(() => null);
  if (ban) {
    // Phần cố định dịch ngay tại nguồn theo ngôn ngữ của request (lý do cấm là dữ liệu tự do, giữ nguyên) — tránh câu ghép không khớp từ điển ở popup.
    const { L } = await import("@/lib/lang-server").then((m) => m.getServerI18n());
    throw new Error(L("Địa chỉ IP của bạn đã bị chặn khỏi hệ thống") + (ban.reason ? `: ${ban.reason}` : ""));
  }
}
import { createSession, destroySession, createPending2fa } from "@/lib/auth";
import { cookies } from "next/headers";
import { AFF_COOKIE_REF } from "@/lib/affiliate";
import { recordLoginEvent } from "@/lib/login-events";
import { getSettings } from "@/lib/settings";
import { passwordError, loginLockSeconds, recordLoginFail, clearLoginFails, verifyRecaptcha, verifyTurnstile, isDisposableEmail, regIpExceeded, recordRegAttempt } from "@/lib/security";

/** Rào chắn đăng ký dùng chung: honeypot, mật khẩu theo chính sách, email dùng 1 lần, giới hạn IP. */
async function registrationGuard(formData: FormData, email: string, password: string, backPath: string) {
  const s = await getSettings();
  if (s.reg_honeypot === "1" && String(formData.get("website") || "")) back(backPath, "err", "Đăng ký không hợp lệ");
  const pwErr = passwordError(password, s);
  if (pwErr) back(backPath, "err", pwErr);
  if (isDisposableEmail(email, s)) back(backPath, "err", "Email dùng 1 lần không được chấp nhận, vui lòng dùng email thật");
  const ip = await clientIp();
  if (await regIpExceeded(ip)) back(backPath, "err", "IP của bạn đã đăng ký quá nhiều tài khoản trong 1 giờ, vui lòng thử lại sau");
  if (!(await verifyRecaptcha(String(formData.get("g-recaptcha-response") || "") || null, s.recaptcha_register === "1")))
    back(backPath, "err", "Vui lòng hoàn thành xác minh reCAPTCHA");
  if (!(await verifyTurnstile(String(formData.get("cf-turnstile-response") || "") || null, s.turnstile_register === "1")))
    back(backPath, "err", "Vui lòng hoàn thành xác minh Turnstile");
  return ip;
}
import { randomKey } from "@/lib/format";
import { redirect } from "next/navigation";
import { authPopupUrl, safeNextPath } from "@/lib/auth-popup";

function back(path: string, key: "msg" | "err", text: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(text)}`);
}

export async function registerAction(formData: FormData) {
  // Cơ chế popup (2026-11-23): lỗi đăng ký quay về trang chủ mở popup
  // Đăng ký kèm lỗi ngay trong popup; đích "next" + mã giới thiệu được
  // giữ qua mọi vòng lỗi để khách không mất ngữ cảnh.
  const next = safeNextPath(formData.get("next"));
  const refEarly = (String(formData.get("ref") || "").trim() || (await cookies()).get(AFF_COOKIE_REF)?.value || "").trim().toUpperCase();
  const regUrl = authPopupUrl("register", { next, ref: refEarly || undefined });
  if ((await getSettings()).module_register === "0") redirect("/");
  try { await assertNotBanned(); } catch (e: any) { back(regUrl, "err", String(e?.message || "IP bị chặn")); }
  const username = String(formData.get("username") || "").trim().toLowerCase();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const fullName = String(formData.get("fullName") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  if (!/^[a-z0-9_.]{4,30}$/.test(username)) back(regUrl, "err", "Tên đăng nhập 4-30 ký tự, chỉ gồm chữ thường, số, dấu . và _");
  if (!/^\S+@\S+\.\S+$/.test(email)) back(regUrl, "err", "Email không hợp lệ");
  const regIp = await registrationGuard(formData, email, password, regUrl);
  const exists = await prisma.user.findFirst({ where: { OR: [{ username }, { email }] } });
  if (exists) back(regUrl, "err", "Tên đăng nhập hoặc email đã được sử dụng");
  // Mã giới thiệu: ưu tiên mã trong form (?ref= trên link đăng ký); không có thì
  // lấy cookie aff_ref do link ?aff= đặt trước đó (first-touch). Không bao giờ
  // tự ghi đè — tài khoản mới tạo chưa có người giới thiệu nào khác.
  const ref = refEarly;
  const referrer = ref ? await prisma.user.findUnique({ where: { refCode: ref }, select: { id: true } }) : null;
  // Đợt auth 2026-11-15: đăng ký BẮT BUỘC xác nhận email bằng MÃ mới
  // kích hoạt — nhưng CHỈ khi SMTP đã cấu hình (mã gửi được thật). Chưa
  // có SMTP mà bật cổng thì khách mới bị khoá ngoài vĩnh viễn, nên khi
  // đó giữ luồng cũ (tạo + đăng nhập ngay + gửi link xác thực gắn cờ).
  const { smtpConfigured } = await import("@/lib/mailer");
  const gateByCode = await smtpConfigured().catch(() => false);
  const user = await prisma.user.create({
    data: {
      username,
      email,
      phone: phone || null,
      fullName: fullName || null,
      passwordHash: await hashPassword(password),
      apiKey: randomKey(32),
      depositCode: randomKey(6).toUpperCase(),
      refCode: randomKey(8).toUpperCase(),
      referredById: referrer?.id ?? null,
      verifyGate: gateByCode,
    },
  }).catch((e: any) => { if (e?.code === "P2002") back(regUrl, "err", "Tên đăng nhập hoặc email đã được sử dụng"); throw e; });
  await recordRegAttempt(regIp);
  void (async () => { const { alertMother } = await import("@/lib/alerts"); await alertMother("new_user", "Khách đăng ký mới", `${username} (${email}) vừa tạo tài khoản`); })();
  if (gateByCode) {
    const { issueEmailCode } = await import("@/lib/email-verify");
    await issueEmailCode({ id: user.id, email: user.email, username: user.username }).catch(() => {});
    redirect(`/verify-email?email=${encodeURIComponent(email)}&msg=${encodeURIComponent("Đăng ký thành công! Nhập mã xác thực vừa được gửi tới email của bạn để kích hoạt tài khoản.")}`);
  }
  void (async () => { const { issueEmailVerification } = await import("@/lib/email-verify"); await issueEmailVerification({ id: user.id, email: user.email, username: user.username }); })();
  await createSession({ id: user.id, role: user.role, username: user.username });
  redirect(next ?? "/");
}

export async function loginAction(formData: FormData) {
  const login = String(formData.get("login") || "").trim().toLowerCase();
  // Cơ chế popup (2026-11-23): mọi lỗi quay về trang chủ mở popup Đăng
  // nhập kèm lỗi ngay trong popup; "next" (trang đích khách vừa bấm)
  // được giữ qua mọi vòng lỗi và dùng làm đích sau khi đăng nhập xong.
  const next = safeNextPath(formData.get("next"));
  const loginUrl = authPopupUrl("login", { next });
  const password = String(formData.get("password") || "");
  const ip = await clientIp();
  const ua = (await headers()).get("user-agent") || "";
  const ev = (input: { userId?: number | null; success: boolean; reason?: string }) =>
    recordLoginEvent({ username: login, ip, userAgent: ua, ...input });
  try { await assertNotBanned(); } catch (e: any) {
    await ev({ success: false, reason: String(e?.message || "IP bị chặn") });
    back(loginUrl, "err", String(e?.message || "IP bị chặn"));
  }
  const gs = await getSettings();
  const lockSec = await loginLockSeconds(ip, login);
  if (lockSec > 0) {
    await ev({ success: false, reason: "Bị khoá tạm do đăng nhập sai nhiều lần" });
    back(loginUrl, "err", `Đăng nhập sai quá nhiều lần — thử lại sau ${Math.ceil(lockSec / 60)} phút`);
  }
  if (!(await verifyRecaptcha(String(formData.get("g-recaptcha-response") || "") || null, gs.recaptcha_login === "1"))) {
    await ev({ success: false, reason: "Chưa hoàn thành reCAPTCHA" });
    back(loginUrl, "err", "Vui lòng hoàn thành xác minh reCAPTCHA");
  }
  if (!(await verifyTurnstile(String(formData.get("cf-turnstile-response") || "") || null, gs.turnstile_login === "1"))) {
    await ev({ success: false, reason: "Chưa hoàn thành Turnstile" });
    back(loginUrl, "err", "Vui lòng hoàn thành xác minh Turnstile");
  }
  const user = await prisma.user.findFirst({ where: { OR: [{ username: login }, { email: login }] } });
  if (!user) {
    // Chạy verify với hash giả để thời gian phản hồi giống hệt trường hợp sai mật khẩu
    await verifyPassword(DUMMY_PASSWORD_HASH, password);
    await recordLoginFail(ip, login);
    await ev({ success: false, reason: "Sai tài khoản hoặc mật khẩu" });
    back(loginUrl, "err", "Sai tài khoản hoặc mật khẩu");
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    await recordLoginFail(ip, login);
    await ev({ userId: user.id, success: false, reason: "Sai tài khoản hoặc mật khẩu"});
    back(loginUrl, "err", "Sai tài khoản hoặc mật khẩu");
  }
  await clearLoginFails(ip, login);
  // GĐ2: mật khẩu đúng mà hash còn là bcrypt cũ -> tự nâng cấp sang Argon2id
  if (!isArgonHash(user.passwordHash)) {
    const upgraded = await hashPassword(password).catch(() => null);
    if (upgraded) await prisma.user.update({ where: { id: user.id }, data: { passwordHash: upgraded } }).catch(() => null);
  }
  if (user.status === "BANNED") {
    await ev({ userId: user.id, success: false, reason: "Tài khoản đã bị khoá"});
    back(loginUrl, "err", "Tài khoản đã bị khoá, vui lòng liên hệ hỗ trợ");
  }
  // GĐ2: khoá khẩn cấp — khách thường không đăng nhập mới được (quản trị được miễn)
  {
    const ld = await lockdownState();
    if (ld.on && !(await userCanBypassLockdown(user))) {
      await ev({ userId: user.id, success: false, reason: "Bị chặn do khoá khẩn cấp (lockdown)"});
      // Dịch hai phần cố định tại nguồn (lý do khoá là dữ liệu tự do của admin, giữ nguyên) để popup hiện đúng một ngôn ngữ.
      const { L } = await import("@/lib/lang-server").then((m) => m.getServerI18n());
      back(loginUrl, "err", `${L("Hệ thống đang tạm khoá khẩn cấp")}${ld.reason ? `: ${ld.reason}` : ""}. ${L("Vui lòng quay lại sau.")}`);
    }
  }
  // Đợt auth 2026-11-15: tài khoản đăng ký mới thuộc diện cổng mã
  // (verifyGate) mà chưa xác thực email thì CHƯA cho vào — dẫn sang
  // trang nhập mã. Tài khoản cũ verifyGate=false nên không bao giờ
  // bị chặn bởi cổng này.
  if (user.verifyGate && !user.emailVerified) {
    await ev({ userId: user.id, success: false, reason: "Chưa xác thực email bằng mã" });
    redirect(`/verify-email?email=${encodeURIComponent(user.email)}&err=${encodeURIComponent("Tài khoản chưa kích hoạt — nhập mã xác thực đã gửi tới email của bạn để tiếp tục.")}`);
  }
  // Đã qua mật khẩu: tài khoản bật 2FA thì CHƯA tạo phiên — cấp cookie chờ 5 phút, sang trang nhập mã.
  // Sự kiện đăng nhập thành công chỉ ghi khi qua nốt bước mã (ở /api/auth/2fa/verify).
  if (user.totpEnabled) {
    await createPending2fa({ id: user.id, username: user.username });
    redirect(authPopupUrl("2fa", { next }));
  }
  await ev({ userId: user.id, success: true, reason: "Đăng nhập bằng mật khẩu"});
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await createSession({ id: user.id, role: user.role, username: user.username });
  // GĐ3: tính lại điểm rủi ro nền sau đăng nhập (dùng chung IP/thiết bị là 1 tín hiệu)
  void (async () => { const { evaluateUserRisk } = await import("@/lib/risk"); await evaluateUserRisk(user.id); })();
  redirect(next ?? (user.role === "ADMIN" || user.role === "STAFF" ? "/admin" : "/"));
}

export async function logoutAction() {
  await destroySession();
  redirect("/");
}
