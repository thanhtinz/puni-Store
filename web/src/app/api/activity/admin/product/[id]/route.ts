import { NextRequest, NextResponse } from "next/server";
import { getActivityProduct } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../../_guard";

/** GET /api/activity/admin/product/:id — chi tiết sản phẩm kèm gói
 *  + tồn kho (AUTO_STOCK đếm dòng AVAILABLE; gói nguồn hiện
 *  providerStock phía nhà cung cấp). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const id = parseInt((await ctx.params).id, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ ok: false, error: "Id sản phẩm không hợp lệ." }, { status: 400 });
  }
  const product = await getActivityProduct(id);
  if (!product) return NextResponse.json({ ok: false, error: "Không tìm thấy sản phẩm." }, { status: 404 });
  return NextResponse.json({ ok: true, product });
}
