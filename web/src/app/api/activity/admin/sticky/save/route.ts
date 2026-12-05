import { NextRequest, NextResponse } from "next/server";
import { saveActivitySticky } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/sticky/save — tạo/sửa sticky (theo
 *  channelId) vào setting discord_stickies dùng chung. Quyền
 *  allowlist; validate + audit ở lib. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await saveActivitySticky(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
