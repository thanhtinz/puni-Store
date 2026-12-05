import { NextRequest, NextResponse } from "next/server";
import { createActivityOrder } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/order/create { discordId, discordName,
 *  variantId, qty } — admin tạo đơn Discord chờ thanh toán (đúng
 *  lõi bot, không trừ ví). Quyền allowlist; audit ở lib. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await createActivityOrder(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
