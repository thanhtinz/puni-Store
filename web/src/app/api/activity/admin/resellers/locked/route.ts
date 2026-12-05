import { NextRequest, NextResponse } from "next/server";
import { setActivityResellerLocked } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/resellers/locked { resellerId, locked }
 *  — khoá = không áp discount nào nữa (hồ sơ giữ nguyên), mở khoá
 *  = áp lại như cũ. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await setActivityResellerLocked(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
