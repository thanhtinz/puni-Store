import { NextRequest, NextResponse } from "next/server";
import { PUNI_BOOST_PRODUCT_SLUG } from "@/lib/puni-store-db";
import { listShopCatalog } from "@/lib/shop-catalog";
import { requireActivityStaff } from "../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/** GET: catalog sản phẩm/gói cho form tạo đơn (dùng lại listPuniCatalog).
 *  LỌC NGHIÊM Ở TẦNG API (Tín lệnh 2026-12-04 — 3 loại đơn tách
 *  bạch): sản phẩm NEO Boost (slug PUNI_BOOST_PRODUCT_SLUG — vỏ
 *  kỹ thuật giữ kênh đánh giá Boost, không phải sản phẩm Premium
 *  bán thường) bị loại khỏi đây cùng toàn bộ gói của nó, để tab
 *  đơn Premium của staff không bao giờ lẫn hàng Boost. listPuniCatalog
 *  gốc là catalog HỢP NHẤT (listShopCatalog). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  try {
    const catalog = await listShopCatalog();
    const anchorIds = new Set(
      catalog.products.filter((p) => p.slug === PUNI_BOOST_PRODUCT_SLUG).map((p) => p.id),
    );
    if (anchorIds.size) {
      catalog.products = catalog.products.filter((p) => !anchorIds.has(p.id));
      catalog.variants = catalog.variants.filter((v) => !anchorIds.has(v.productId));
    }
    return NextResponse.json({ ok: true, catalog });
  } catch (e) {
    return puniStaffError(e);
  }
}
