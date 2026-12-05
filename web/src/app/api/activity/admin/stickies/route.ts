import { NextRequest, NextResponse } from "next/server";
import { listActivityStickies } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/stickies — mọi sticky hiện có (đọc từ
 *  setting dùng chung với bot + dashboard). Quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityStickies();
  return NextResponse.json({ ok: true, ...data });
}
