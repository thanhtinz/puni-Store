import { NextRequest, NextResponse } from "next/server";
import { listActivityGiveawayParticipants } from "@/lib/activity-admin";
import { badRequest, requireActivityAdmin } from "../../_guard";

/** GET /api/activity/admin/giveaway/participants?id= — người đã
 *  tham gia (Discord REST bằng bot token, như dashboard). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const id = req.nextUrl.searchParams.get("id") || "";
  const r = await listActivityGiveawayParticipants(id);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
