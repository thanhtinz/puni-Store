import { NextRequest, NextResponse } from "next/server";
import { listActivityDecorSellable } from "@/lib/activity-admin";
import { requireActivityStaff } from "../_guard";

export const dynamic = "force-dynamic";

/** GET: dữ liệu cho FORM TẠO ĐƠN TRANG TRÍ DISCORD phía staff
 *  (Tín lệnh 2026-11-30 22:33 — tạo đơn chia 2 loại cả ở app
 *  nhân viên): bộ sưu tập (mới nhất trước) + sản phẩm đang bán
 *  thuộc từng bộ kèm gói, đọc từ kho hàng Trang trí (DB web —
 *  cùng lõi listActivityDecorSellable với form admin). Tạo đơn
 *  đi qua POST /api/activity/staff/orders với kind = "decor"
 *  (server kiểm lại bộ sưu tập ↔ sản phẩm ở lib dùng chung). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  try {
    const data = await listActivityDecorSellable();
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi không xác định.";
    console.error("[puni-store-staff]", msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
}
