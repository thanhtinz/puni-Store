import { NextRequest, NextResponse } from "next/server";
import { listActivityModRequests } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/modrequests — lịch sử dọn kênh từ Mini
 *  App (bot ghi kết quả sau khi thực thi). Quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityModRequests();
  return NextResponse.json({ ok: true, ...data });
}
