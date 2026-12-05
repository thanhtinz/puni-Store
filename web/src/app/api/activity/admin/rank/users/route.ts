import { NextRequest, NextResponse } from "next/server";
import { listActivityRankUsers } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../../_guard";

/** GET /api/activity/admin/rank/users — tab Danh sách của trang Cấp
 *  bậc (Phase H): người dùng Discord + bậc hiện tại + tổng chi tiêu,
 *  suy từ ĐÚNG logic bảng xếp hạng của bot. Chỉ xem, quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityRankUsers(50);
  return NextResponse.json({ ok: true, ...data });
}
