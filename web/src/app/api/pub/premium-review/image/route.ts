import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { storeUploadedImage } from "@/lib/media";

export const dynamic = "force-dynamic";

/**
 * POST /api/pub/premium-review/image — tải lên ẢNH ĐÍNH KÈM
 * cho form đánh giá Premium công khai (ReviewFormPub). Cổng
 * phiên TÀI KHOẢN WEB (cùng phiên với form mua Premium +
 * route nộp /api/pub/premium-review); ảnh qua
 * storeUploadedImage như route ảnh feedback phía bot (kiểm
 * định dạng bằng magic bytes, lưu bền /media/<id>, tối đa
 * 5MB). FormData: file.
 */
export async function POST(req: NextRequest) {
  const session = await getSession().catch(() => null);
  if (!session) {
    return NextResponse.json({ ok: false, error: "Bạn cần đăng nhập để tải ảnh." }, { status: 401 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "Chưa chọn file ảnh." }, { status: 400 });
  }
  if (file.size > 5 * 1024 * 1024) {
    return NextResponse.json({ ok: false, error: "Ảnh tối đa 5MB." }, { status: 400 });
  }
  try {
    const buf = Buffer.from(await file.arrayBuffer());
    const stored = await storeUploadedImage(buf, false);
    return NextResponse.json({ ok: true, url: stored.url });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Tải ảnh thất bại." }, { status: 400 });
  }
}
