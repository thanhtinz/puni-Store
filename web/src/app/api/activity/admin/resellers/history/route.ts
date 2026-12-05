import { NextRequest, NextResponse } from "next/server";
import { listActivityResellerHistory } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../../_guard";

/** GET /api/activity/admin/resellers/history — tab Lịch sử của trang
 *  Reseller (Phase H): các thao tác cấp/sửa/khoá/thu hồi reseller đã
 *  ghi AuditLog (action activity.reseller.*). Chỉ xem, quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityResellerHistory(50);
  return NextResponse.json({ ok: true, ...data });
}
