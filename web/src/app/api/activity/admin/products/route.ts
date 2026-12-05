import { NextRequest, NextResponse } from "next/server";
import { listActivityProducts, parsePageParams } from "@/lib/activity-admin";
import { productWriteForbidden, requireActivityAdmin } from "../_guard";

/**
 * GET /api/activity/admin/products?scope=premium|decor&q=&categoryId=&collectionId=&page=
 *  - premium: sản phẩm tay (providerId NULL); categoryId = DANH MỤC SHOP.
 *  - decor:   sản phẩm có nguồn (providerId != NULL — theo provider,
 *             KHÔNG hard-code nguồn nào); collectionId = BỘ SƯU TẬP
 *             từ nguồn (về dữ liệu là categoryId do đồng bộ đặt,
 *             KHÔNG phải danh mục shop).
 * POST: ĐÃ ĐÓNG ở bề mặt admin thường (Tín chốt 2026-12-01
 * 19:13) — admin thường chỉ XEM danh sách; cấu hình sản phẩm
 * chỉ còn ở dash chủ shop /tinklh → Sản phẩm & Giá.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const sp = req.nextUrl.searchParams;
  const scope = sp.get("scope") === "decor" ? "decor" : "premium";
  const { page, pageSize } = parsePageParams(sp);
  const categoryId = parseInt(sp.get("categoryId") || "") || null;
  const collectionId = parseInt(sp.get("collectionId") || "") || null;
  const data = await listActivityProducts({
    scope,
    q: sp.get("q") || undefined,
    categoryId,
    collectionId,
    page,
    pageSize,
  });
  return NextResponse.json({ ok: true, scope, ...data });
}

export async function POST(_req: NextRequest) {
  // ĐÃ ĐÓNG ở bề mặt admin thường (Tín chốt 2026-12-01 19:13):
  // xem docstring của productWriteForbidden trong _guard.ts.
  return productWriteForbidden();
}
