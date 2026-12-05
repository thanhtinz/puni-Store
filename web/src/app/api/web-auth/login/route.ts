import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getSettings } from "@/lib/settings";
import { DASH_ORIGIN, discordAuthorizeUrl } from "@/lib/discord-dash";
import { ACTIVITY_COOKIE, getActivitySessionFromToken } from "@/lib/discord-activity";
import { WEB_STATE_COOKIE, WEB_STATE_TTL_SEC, isWebSurface } from "@/lib/web-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/web-auth/login?surface=user|staff|admin — bắt đầu đăng
 * nhập Discord OAuth cho CỬA WEB của bề mặt tương ứng (xem
 * lib/web-auth): đã có phiên web đúng bề mặt thì về thẳng trang;
 * chưa có thì sinh state chống CSRF (cookie riêng của luồng web,
 * mang theo bề mặt đích) rồi chuyển sang Discord. Redirect URI
 * dùng lại ĐÚNG URI của dashboard đã đăng ký ở Discord Portal —
 * callback /auth/discord/callback rẽ nhánh web khi state khớp
 * cookie này. Mọi redirect tuyệt đối dùng DASH_ORIGIN (origin của
 * request sau reverse proxy là localhost nội bộ).
 */
export async function GET(req: NextRequest) {
  const surfaceRaw = req.nextUrl.searchParams.get("surface") || "";
  if (!isWebSurface(surfaceRaw)) {
    return NextResponse.redirect(new URL("/", DASH_ORIGIN));
  }
  const surface = surfaceRaw;

  // Đã có phiên CỬA WEB đúng bề mặt này -> khỏi vòng OAuth lại.
  const existing = await getActivitySessionFromToken(req.cookies.get(ACTIVITY_COOKIE)?.value);
  if (existing && existing.via === "web" && existing.target === surface) {
    return NextResponse.redirect(new URL(`/${surface}`, DASH_ORIGIN));
  }

  const s = await getSettings();
  if (!s.discord_dash_oauth_secret) {
    return NextResponse.redirect(new URL(`/${surface}?err=not_configured`, DASH_ORIGIN));
  }
  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(discordAuthorizeUrl(state));
  res.cookies.set(WEB_STATE_COOKIE, `${state}:${surface}`, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: WEB_STATE_TTL_SEC,
  });
  return res;
}
