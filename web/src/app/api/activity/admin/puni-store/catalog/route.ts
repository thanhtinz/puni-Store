import { NextRequest, NextResponse } from "next/server";
import { listShopCatalog } from "@/lib/shop-catalog";
import { requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../_shared";

/** GET: toàn bộ catalog HỢP NHẤT của shop (danh mục + sản phẩm +
 *  gói kèm số kho còn/đã bán) — cùng nguồn /tinklh và web. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  try {
    const catalog = await listShopCatalog();
    return NextResponse.json({ ok: true, ...catalog });
  } catch (e) {
    return puniError(e);
  }
}
