import { NextRequest, NextResponse } from "next/server";
import { cancelActivityOrder } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/order/cancel { code, reason? } — huỷ
 *  đơn chưa giao theo luật fail-closed: chưa trả tiền → huỷ +
 *  vô hiệu phiên thanh toán; đã nhận tiền → huỷ + ghi dấu đối
 *  soát hoàn thủ công, TUYỆT ĐỐI không tự hoàn/không cộng ví.
 *  Quyền allowlist; semantics + audit ở lib (cancelActivityOrder). */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await cancelActivityOrder(gate.admin, body.code, body.reason);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
