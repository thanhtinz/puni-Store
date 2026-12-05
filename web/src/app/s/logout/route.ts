import { NextResponse } from "next/server";
import { STUDIO_COOKIE, STUDIO_ORIGIN } from "@/lib/studio-dash";

export const dynamic = "force-dynamic";

export async function GET() {
  const res = NextResponse.redirect(new URL("/login", STUDIO_ORIGIN));
  res.cookies.delete(STUDIO_COOKIE);
  return res;
}
