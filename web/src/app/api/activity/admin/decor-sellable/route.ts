import { NextRequest, NextResponse } from "next/server";
import { listActivityDecorSellable } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/decor-sellable — dữ liệu cho FORM TẠO
 *  ĐƠN TRANG TRÍ của admin: bộ sưu tập (mới nhất trước) + sản
 *  phẩm đang bán thuộc từng bộ kèm gói đang bán. Quyền allowlist.
 *  Tạo đơn đi qua POST /api/activity/admin/order/create với
 *  orderKind = "decor" (server kiểm lại bộ sưu tập ↔ sản phẩm). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityDecorSellable();
  return NextResponse.json({ ok: true, ...data });
}
