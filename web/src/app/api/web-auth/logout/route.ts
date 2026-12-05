import { NextRequest, NextResponse } from "next/server";
import { ACTIVITY_COOKIE } from "@/lib/discord-activity";
import { DASH_ORIGIN } from "@/lib/discord-dash";

export const dynamic = "force-dynamic";

/**
 * Đăng xuất cửa web: xoá cookie phiên Activity (host-only) rồi
 * về trang chủ. Chỉ xoá PHIÊN WEB — phiên dash (cookie riêng)
 * và phiên Mini App không bị đụng.
 */
export async function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL("/", DASH_ORIGIN));
  res.cookies.set(ACTIVITY_COOKIE, "", {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
