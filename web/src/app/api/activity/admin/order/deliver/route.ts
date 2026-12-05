import { NextRequest, NextResponse } from "next/server";
import { deliverActivityOrder } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/order/deliver { orderId, content } —
 *  giao tay: đơn MANUAL/API đang PAID + nội dung bắt buộc
 *  (≤8000 ký tự) → DELIVERED qua lõi premium-order-ops dùng chung.
 *  KHÔNG có đường huỷ/hoàn tiền ở khu này. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await deliverActivityOrder(gate.admin, body.orderId, body.content);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
