import { NextResponse } from "next/server";
import { DASH_COOKIE, DASH_ORIGIN, DASH_STATE_COOKIE } from "@/lib/discord-dash";

export const dynamic = "force-dynamic";

/** Đăng xuất dashboard: xoá cookie phiên rồi về trang đăng nhập.
 *  Redirect về DASH_ORIGIN — không dựng từ req.url (sau reverse proxy
 *  origin của request là localhost nội bộ). */
export async function GET() {
  const res = NextResponse.redirect(new URL("/login", DASH_ORIGIN));
  res.cookies.delete(DASH_COOKIE);
  res.cookies.delete(DASH_STATE_COOKIE);
  return res;
}
