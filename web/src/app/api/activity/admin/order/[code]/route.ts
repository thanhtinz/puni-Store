import { NextRequest, NextResponse } from "next/server";
import { getActivityOrderByCode } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../../_guard";

/** GET /api/activity/admin/order/:code — chi tiết đơn: nội dung đã
 *  giao, thông tin khách điền (buyerInfo), giảm giá, khách hàng. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const code = (await ctx.params).code;
  const order = await getActivityOrderByCode(code);
  if (!order) return NextResponse.json({ ok: false, error: "Không tìm thấy đơn." }, { status: 404 });
  return NextResponse.json({ ok: true, order });
}
