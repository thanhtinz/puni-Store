import { NextRequest, NextResponse } from "next/server";
import { toggleActivitySticky } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/sticky/toggle { channelId, off } —
 *  bật/tắt tạm sticky (giữ nội dung, bot ngừng ghim khi off). */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await toggleActivitySticky(gate.admin, body.channelId, body.off);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
