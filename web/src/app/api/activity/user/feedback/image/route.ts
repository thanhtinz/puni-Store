import { NextRequest, NextResponse } from "next/server";
import { storeUploadedImage } from "@/lib/media";
import { requireActivityUser } from "../../_guard";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/user/feedback/image — tải lên ẢNH ĐÍNH KÈM
 * cho form feedback (Tín chốt 2026-12-01 23:03: ảnh là TẢI LÊN
 * file, không dán link). Cổng phiên Activity/web như mọi route
 * user; ảnh qua storeUploadedImage (kiểm định dạng bằng magic
 * bytes qua sharp, chuẩn hoá, lưu bền /media/<id>). FormData:
 * file (ảnh, tối đa 5MB). Trả { ok, url } để form feedback gửi
 * kèm khi submit; server feedback chỉ nhận URL /media/ hoặc
 * https nên URL lạ không lọt được vào bản ghi.
 */
export async function POST(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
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
