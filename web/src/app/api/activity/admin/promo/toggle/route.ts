import { NextRequest, NextResponse } from "next/server";
import { toggleActivityDiscordCode } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/promo/toggle — bật/tắt mã DISCORD
 *  (kind phải là enable|disable rõ ràng). Quyền allowlist. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await toggleActivityDiscordCode(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
