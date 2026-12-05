import { NextRequest, NextResponse } from "next/server";
import { getSocialConfig, socialAuthorizeUrl } from "@/lib/social-login";
import { GOOGLE_STATE_COOKIE, googleWebRedirectUri } from "@/lib/web-auth";
import { DASH_ORIGIN } from "@/lib/discord-dash";
import { randomKey } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * Bắt đầu đăng nhập GOOGLE cho cửa web (Tín lệnh 2026-12-01
 * 20:28 — nút Google trong popup đăng nhập). Dùng ĐÚNG cấu hình
 * OAuth Google sẵn có của shop (settings social_google_* — cùng
 * bộ cấu hình của luồng đăng nhập mạng xã hội cũ, lib/social-
 * login). Chưa cấu hình -> quay về trang chủ kèm cờ mở popup +
 * ghi chú chờ cấu hình (nút Google ở popup cũng tự khóa).
 * Redirect URI RIÊNG của luồng web:
 *   https://punistore.com/api/web-auth/google/callback
 * (cần đăng ký URI này trong Google Cloud Console của client —
 * xem báo cáo; URI cũ /api/auth/social/google/callback thuộc
 * luồng shop cũ, không đụng vào).
 * State chống giả mạo nằm trong cookie httpOnly riêng, mang bề
 * mặt đích (Google chỉ cấp bề mặt "user" — mức khách).
 */
export async function GET(req: NextRequest) {
  const cfg = await getSocialConfig("google");
  if (!cfg.configured) {
    return NextResponse.redirect(new URL("/?login=google_pending", DASH_ORIGIN));
  }
  const state = randomKey(24);
  const res = NextResponse.redirect(
    socialAuthorizeUrl("google", cfg, googleWebRedirectUri(), state),
  );
  res.cookies.set(GOOGLE_STATE_COOKIE, `${state}:user`, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/api/web-auth/google",
    maxAge: 600,
  });
  return res;
}
