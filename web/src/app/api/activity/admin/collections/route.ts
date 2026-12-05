import { NextRequest, NextResponse } from "next/server";
import { listActivityCollections } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET: BỘ SƯU TẬP từ nguồn của khu Trang trí (slug cc-/ss- do đồng
 *  bộ tạo) kèm số sản phẩm — CHỈ XEM để lọc sản phẩm; bộ sưu tập
 *  không thêm/sửa/tắt ở Mini App (đồng bộ nguồn quản). Khác hẳn
 *  /categories (danh mục SHOP của khu Premium). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const collections = await listActivityCollections();
  return NextResponse.json({ ok: true, collections });
}
