import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getSettings } from "@/lib/settings";
import { discordAuthorizeUrl, DASH_ORIGIN, DASH_STATE_COOKIE } from "@/lib/discord-dash";

export const dynamic = "force-dynamic";

/** Bắt đầu OAuth: sinh state chống CSRF (cookie 10 phút) rồi chuyển sang
 *  Discord. Dashboard tắt / chưa có secret → quay về /login kèm lỗi rõ.
 *  Mọi redirect tuyệt đối dùng DASH_ORIGIN (không dùng origin của
 *  request — sau reverse proxy nó là localhost nội bộ). */
export async function GET() {
  const s = await getSettings();
  if (s.discord_dash_enabled !== "1" || !s.discord_dash_oauth_secret) {
    return NextResponse.redirect(new URL("/login?err=" + encodeURIComponent("Dashboard chưa sẵn sàng để đăng nhập."), DASH_ORIGIN));
  }
  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(discordAuthorizeUrl(state));
  res.cookies.set(DASH_STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  return res;
}
