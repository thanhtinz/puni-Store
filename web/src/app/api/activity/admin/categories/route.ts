import { NextRequest, NextResponse } from "next/server";
import { listActivityCategories } from "@/lib/activity-admin";
import { productWriteForbidden, requireActivityAdmin } from "../_guard";

/** GET: DANH MỤC SHOP (khu Premium) kèm số sản phẩm — KHÔNG gồm
 *  bộ sưu tập từ nguồn (các dòng đó ở /collections, chỉ xem).
 *  POST: tạo/sửa danh mục shop (có id = sửa) — validate slug + trùng
 *  slug + chặn vùng slug của bộ sưu tập ở lib, ghi AuditLog. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const categories = await listActivityCategories();
  return NextResponse.json({ ok: true, categories });
}

export async function POST(_req: NextRequest) {
  // ĐÃ ĐÓNG ở bề mặt admin thường (Tín chốt 2026-12-01 19:13):
  // xem docstring của productWriteForbidden trong _guard.ts.
  return productWriteForbidden();
}
