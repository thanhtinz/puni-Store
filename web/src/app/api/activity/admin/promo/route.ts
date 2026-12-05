import { NextRequest, NextResponse } from "next/server";
import { listActivityDiscordCodes } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/promo — danh sách mã giảm giá kho
 *  DISCORD (qua lõi lib/channel-promo.ts; kho WEB không xuất hiện
 *  ở đây — luật tách kênh). Quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityDiscordCodes();
  return NextResponse.json({ ok: true, ...data });
}
