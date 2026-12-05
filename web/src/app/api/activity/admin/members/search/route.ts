import { NextRequest, NextResponse } from "next/server";
import { searchActivityGuildMembers } from "@/lib/activity-admin";
import { badRequest, requireActivityAdmin } from "../../_guard";

/** GET /api/activity/admin/members/search?q= — tìm khách trong
 *  TOÀN BỘ thành viên guild qua Discord REST (token bot phía
 *  server). Dùng cho ô chọn khách của form Tạo đơn. Quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const r = await searchActivityGuildMembers(req.nextUrl.searchParams.get("q") || "");
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
