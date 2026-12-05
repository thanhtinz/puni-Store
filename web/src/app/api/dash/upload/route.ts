import { NextRequest, NextResponse } from "next/server";
import { getDashSession } from "@/lib/discord-dash";
import { storeUploadedImage } from "@/lib/media";

/**
 * Tải ảnh lên cho KHU CHỦ SHOP (/tinklh) — cổng phiên dash +
 * isSuper (khác /api/admin/upload vốn dùng phiên admin web shop).
 * Dùng cho ảnh OG ở trang Cấu hình website & SEO: KHÔNG đóng dấu
 * watermark (ảnh thương hiệu để chia sẻ). FormData: file (ảnh,
 * tối đa 6MB). Trả { ok, url } — url là /media/<id> bền trong DB.
 */
export async function POST(req: NextRequest) {
  const session = await getDashSession();
  if (!session?.isSuper) {
    return NextResponse.json({ ok: false, error: "Chỉ chủ shop mới tải ảnh lên được." }, { status: 403 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "Chưa chọn file ảnh." }, { status: 400 });
  }
  if (file.size > 6 * 1024 * 1024) {
    return NextResponse.json({ ok: false, error: "Ảnh tối đa 6MB." }, { status: 400 });
  }
  try {
    const buf = Buffer.from(await file.arrayBuffer());
    const stored = await storeUploadedImage(buf, false);
    return NextResponse.json({ ok: true, url: stored.url });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Tải ảnh thất bại." }, { status: 400 });
  }
}
