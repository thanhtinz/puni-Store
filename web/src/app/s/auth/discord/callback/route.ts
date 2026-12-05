import { NextRequest, NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import {
  STUDIO_COOKIE, STUDIO_ORIGIN, STUDIO_STATE_COOKIE, STUDIO_OWNER_ID, studioCookieOptions, studioOAuthSecret,
  exchangeStudioCode, fetchDiscordIdentity, makeStudioCookieValue,
} from "@/lib/studio-dash";

export const dynamic = "force-dynamic";

/** Callback OAuth: kiểm state → đổi code → danh tính → CỔNG OWNER:
 *  chỉ Discord id của chủ shop mới được cấp cookie; id khác → /denied. */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const fail = (text: string) => NextResponse.redirect(new URL(`/login?err=${encodeURIComponent(text)}`, STUDIO_ORIGIN));
  const s = await getSettings();
  if (!studioOAuthSecret(s)) return fail("Studio chưa được cấu hình OAuth.");

  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const stateCookie = req.cookies.get(STUDIO_STATE_COOKIE)?.value || "";
  if (!code || !state || !stateCookie || state !== stateCookie) {
    return fail("Phiên đăng nhập không hợp lệ hoặc đã hết hạn — hãy thử lại.");
  }
  const accessToken = await exchangeStudioCode(s, code);
  if (!accessToken) return fail("Không đổi được mã đăng nhập với Discord — hãy thử lại.");
  const identity = await fetchDiscordIdentity(accessToken);
  if (!identity) return fail("Không đọc được danh tính Discord — hãy thử lại.");

  if (identity.id !== STUDIO_OWNER_ID) {
    const res = NextResponse.redirect(new URL("/denied", STUDIO_ORIGIN));
    res.cookies.delete(STUDIO_STATE_COOKIE);
    return res;
  }

  const res = NextResponse.redirect(new URL("/", STUDIO_ORIGIN));
  res.cookies.set(STUDIO_COOKIE, await makeStudioCookieValue({ discordId: identity.id, username: identity.username }), studioCookieOptions);
  res.cookies.delete(STUDIO_STATE_COOKIE);
  return res;
}
