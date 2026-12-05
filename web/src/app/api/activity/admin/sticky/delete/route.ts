import { NextRequest, NextResponse } from "next/server";
import { deleteActivitySticky } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/sticky/delete { channelId } — xoá
 *  sticky khỏi setting dùng chung; bot ngừng ghim lại. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await deleteActivitySticky(gate.admin, body.channelId);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
