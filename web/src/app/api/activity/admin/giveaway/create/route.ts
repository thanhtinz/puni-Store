import { NextRequest, NextResponse } from "next/server";
import { createActivityGiveaway } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/giveaway/create — ghi yêu cầu vào
 *  hàng đợi discord_giveaway_requests cho bot đăng (như
 *  dashboard). Quyền allowlist; validate + audit ở lib. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await createActivityGiveaway(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
