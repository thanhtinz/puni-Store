import { NextRequest, NextResponse } from "next/server";
import { setActivityResellerDiscount } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/resellers/discount
 *  { resellerId, scope: "PRODUCT"|"DECOR", productId?, percent }
 *  — đặt/sửa % riêng theo sản phẩm (ghi đè % toàn cục cho phạm vi
 *  đó). DECOR = toàn bộ Trang trí Discord tính là một sản phẩm. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await setActivityResellerDiscount(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
