import { NextRequest, NextResponse } from "next/server";
import { changeActivityOrderStatus } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/order/status
 *  { orderId, status, deliveryData?, adminNote? } — đổi trạng thái
 *  đơn giao tay theo whitelist dùng chung (PENDING/PAID/
 *  DELIVERED/COMPLETED/WARRANTY). REFUNDED/CANCELED bị chặn ở lib —
 *  huỷ/hoàn tiền giữ ở Admin Shop. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await changeActivityOrderStatus(gate.admin, body.orderId, body.status, {
    deliveryData: body.deliveryData,
    adminNote: body.adminNote,
  });
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
