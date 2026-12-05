import { NextRequest, NextResponse } from "next/server";
import { listActivityAccess } from "@/lib/activity-admin";
import { requireActivitySuper } from "../../_guard";

/** GET /api/activity/admin/config/access — allowlist quản lý Mini
 *  App + dashboard (setting discord_dash_admins dùng chung): dòng
 *  super-admin cố định + các admin phụ. CHỈ super-admin: admin phụ
 *  hoặc không phiên = 403. */
export async function GET(req: NextRequest) {
  const gate = await requireActivitySuper(req);
  if (!gate.ok) return gate.res;
  const access = await listActivityAccess();
  return NextResponse.json({ ok: true, ...access });
}

/** POST cùng nội dung GET (kiểm chứng production: POST không phiên
 *  → 403 như Phase A đã làm ở admin/stats). */
export const POST = GET;
