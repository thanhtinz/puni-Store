import { NextRequest, NextResponse } from "next/server";
import { endActivityGiveaway } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/giveaway/end { id } — kết thúc sớm:
 *  rút endsAt về hiện tại, poller bot tự rút thăm. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await endActivityGiveaway(gate.admin, body.id);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
