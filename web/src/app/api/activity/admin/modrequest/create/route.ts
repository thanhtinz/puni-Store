import { NextRequest, NextResponse } from "next/server";
import { createActivityModRequest } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/modrequest/create — ghi yêu cầu
 *  Clean/Nuke cho bot thực thi. Bắt buộc confirm=true (khối xác
 *  nhận 2 lớp ở SPA); thiếu xác nhận lib từ chối. Quyền allowlist. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await createActivityModRequest(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
