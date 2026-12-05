import { NextRequest, NextResponse } from "next/server";
import { storeUploadedImage } from "@/lib/media";
import { requireActivityAdmin } from "../_guard";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/admin/image — tải lên ảnh dùng trong các
 * form admin Mini App KHÔNG thuộc nhóm sản phẩm (ảnh embed của
 * Autoresponder, ảnh giveaway…): Tín lệnh 2026-12-01 23:03 —
 * mọi trường ảnh chuyển sang TẢI LÊN thay vì dán link. (Route
 * ảnh SẢN PHẨM riêng đã đóng cho admin thường theo chốt chủ
 * shop giữ quyền ghi sản phẩm — route này không ghi sản phẩm,
 * chỉ lưu file ảnh qua storeUploadedImage như hạ tầng chung.)
 * FormData: file (ảnh, tối đa 5MB). Trả { ok, url } = /media/<id>.
 */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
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
