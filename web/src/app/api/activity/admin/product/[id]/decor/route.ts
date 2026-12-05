import { NextRequest } from "next/server";
import { productWriteForbidden } from "../../../_guard";

/** POST /api/activity/admin/product/:id/decor — sửa tên/mô tả sản phẩm có nguồn.
 * ĐÃ ĐÓNG ở bề mặt admin thường (Tín chốt 2026-12-01 19:13):
 * admin thường chỉ XEM danh sách sản phẩm; tạo/sửa/xoá/đổi giá/
 * nhập kho sản phẩm chỉ còn ở dash chủ shop /tinklh → Sản phẩm
 * & Giá. Chặn 403 ở tầng server, không chỉ ẩn nút ở UI. */
export async function POST(_req: NextRequest) {
  return productWriteForbidden();
}
