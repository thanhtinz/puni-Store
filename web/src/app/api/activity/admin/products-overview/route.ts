import { NextRequest, NextResponse } from "next/server";
import { getAdminProductsOverview } from "@/lib/admin-products-overview";
import { requireActivityAdmin } from "../_guard";

/**
 * GET /api/activity/admin/products-overview — danh sách sản
 * phẩm CHỈ ĐỌC cho admin thường (Tín chốt 2026-12-01 19:13):
 * 3 họ Premium · Boost · Decor (giá, tồn kho, trạng thái bán).
 * Route này CHỈ có GET — mọi thao tác ghi sản phẩm ở bề mặt
 * admin thường đã đóng 403 (productWriteForbidden ở _guard),
 * cấu hình chỉ còn ở dash chủ shop /tinklh → Sản phẩm & Giá.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await getAdminProductsOverview();
  return NextResponse.json({ ok: true, ...data });
}
