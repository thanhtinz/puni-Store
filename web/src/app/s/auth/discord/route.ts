import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getSettings } from "@/lib/settings";
import { STUDIO_ORIGIN, STUDIO_STATE_COOKIE, studioAuthorizeUrl, studioOAuthSecret } from "@/lib/studio-dash";

export const dynamic = "force-dynamic";

/** Bắt đầu OAuth Discord cho Message Studio: state chống CSRF rồi
 *  chuyển sang Discord (app shop). Redirect tuyệt đối về STUDIO_ORIGIN. */
export async function GET() {
  const s = await getSettings();
  if (!studioOAuthSecret(s)) {
    return NextResponse.redirect(new URL("/login?err=" + encodeURIComponent("Studio chưa cấu hình OAuth — Client Secret của app shop chưa có trong hệ thống."), STUDIO_ORIGIN));
  }
  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(studioAuthorizeUrl(state));
  res.cookies.set(STUDIO_STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  return res;
}
