import { NextRequest, NextResponse } from "next/server";
import { removeActivityResellerDiscount } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../../_guard";

/** POST /api/activity/admin/resellers/discount/remove
 *  { discountId } — xoá một override; phạm vi đó quay về % toàn cục. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await removeActivityResellerDiscount(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
