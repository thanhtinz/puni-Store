import { NextRequest, NextResponse } from "next/server";
import { removeActivityReseller } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/resellers/remove { resellerId } — THU
 *  HỒI reseller: xoá hồ sơ + override (cascade); ví/đơn cũ giữ
 *  nguyên, khách quay về giá thường. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await removeActivityReseller(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
