import { NextRequest, NextResponse } from "next/server";
import { listActivityGiveaways } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/giveaways — đang chạy + đã kết thúc +
 *  yêu cầu đang chờ bot đăng. Quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityGiveaways();
  return NextResponse.json({ ok: true, ...data });
}
