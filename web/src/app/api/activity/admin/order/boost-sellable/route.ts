import { NextRequest, NextResponse } from "next/server";
import { listActivityBoostSellable } from "@/lib/activity-admin";
import { badRequest, requireActivityAdmin } from "../../_guard";

/** GET /api/activity/admin/order/boost-sellable — bảng gói Boost
 *  đang bán (1/3 tháng × số boost chẵn 2–200) kèm cờ tạm hết
 *  hàng theo tổ hợp, cho form Tạo đơn Boost của admin (Tín lệnh
 *  2026-12-03 19:31). Quyền allowlist như mọi route order của
 *  admin; tạo đơn qua POST /api/activity/admin/order/create với
 *  orderKind = "boost" (server kiểm lại gói + invite ở lib). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  try {
    const data = await listActivityBoostSellable();
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : "Lỗi không xác định.");
  }
}
