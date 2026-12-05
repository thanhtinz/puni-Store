import { NextRequest, NextResponse } from "next/server";
import { rerollActivityGiveaway } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/giveaway/reroll { id, count } — ghi
 *  yêu cầu quay lại vào hàng đợi cho bot xử lý. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await rerollActivityGiveaway(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
