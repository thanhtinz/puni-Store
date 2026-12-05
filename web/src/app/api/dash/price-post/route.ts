import { NextRequest, NextResponse } from "next/server";
import { getDashSession } from "@/lib/discord-dash";
import { getPricePostStatusView } from "@/lib/price-post";

/**
 * POLL TRẠNG THÁI job ĐĂNG GIÁ LÊN DISCORD (nút "Đăng Discord" ở
 * /tinklh/sanpham + /tinklh/nguoncungcap): GET ?id=<jobId> trả
 * { state: pending|done|failed, message } để UI hiện tiến trình/
 * kết quả tại chỗ. Chỉ chủ shop (phiên dash + isSuper).
 */
export async function GET(req: NextRequest) {
  const session = await getDashSession();
  if (!session?.isSuper) {
    return NextResponse.json({ ok: false, error: "Chỉ chủ shop mới xem được trạng thái đăng giá." }, { status: 403 });
  }
  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  if (!id) return NextResponse.json({ ok: false, error: "Thiếu mã job." }, { status: 400 });
  const view = await getPricePostStatusView(id);
  if (!view) return NextResponse.json({ ok: false, error: "Không tìm thấy job đăng giá." }, { status: 404 });
  return NextResponse.json({ ok: true, ...view });
}
