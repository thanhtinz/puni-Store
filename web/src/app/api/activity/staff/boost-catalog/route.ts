import { NextRequest, NextResponse } from "next/server";
import { listActivityBoostSellable } from "@/lib/activity-admin";
import { requireActivityStaff } from "../_guard";

export const dynamic = "force-dynamic";

/** GET: dữ liệu cho FORM TẠO ĐƠN BOOST phía staff (Tín lệnh
 *  2026-12-03 19:31): bảng gói Boost đang bán (1/3 tháng × số
 *  boost chẵn 2–200) kèm cờ tạm hết hàng theo tổ hợp — cùng lõi
 *  listActivityBoostSellable với form admin. Tạo đơn đi qua
 *  POST /api/activity/staff/orders với kind = "boost" (server
 *  kiểm lại gói + invite ở lib dùng chung). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  try {
    const data = await listActivityBoostSellable();
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi không xác định.";
    console.error("[puni-store-staff]", msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
}
