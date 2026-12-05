import { NextRequest, NextResponse } from "next/server";
import { listActivitySellableProducts } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../../_guard";

/** GET /api/activity/admin/order/sellable — sản phẩm ĐANG BÁN +
 *  gói đang bán (giá > 0) cho form Tạo đơn. Quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivitySellableProducts();
  return NextResponse.json({ ok: true, ...data });
}
