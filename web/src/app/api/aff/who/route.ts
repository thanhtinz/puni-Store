import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Tra TÊN người giới thiệu từ mã ref công khai (popup Đăng ký hiện
 *  dòng "Bạn được X giới thiệu" như trang đăng ký cũ vẫn hiện công
 *  khai). Chỉ trả username — không lộ thêm dữ liệu nào khác; mã lạ /
 *  module affiliate tắt -> { ok:false } êm, không lỗi. */
export async function GET(req: NextRequest) {
  try {
    const code = (req.nextUrl.searchParams.get("code") || "").trim().toUpperCase().slice(0, 12);
    if (!code) return NextResponse.json({ ok: false });
    const settings = await getSettings().catch(() => null);
    if (!settings || settings.module_affiliate === "0") return NextResponse.json({ ok: false });
    const referrer = await prisma.user.findUnique({ where: { refCode: code }, select: { username: true } });
    if (!referrer) return NextResponse.json({ ok: false });
    return NextResponse.json({ ok: true, username: referrer.username });
  } catch {
    return NextResponse.json({ ok: false });
  }
}
