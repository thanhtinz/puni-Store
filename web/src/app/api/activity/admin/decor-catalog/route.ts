import { NextRequest, NextResponse } from "next/server";
import { listActivityDecorCatalog } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/decor-catalog?q= — KHU TRANG TRÍ
 *  DISCORD (làm lại, Tín lệnh 2026-11-30 22:33): bộ sưu tập MỚI
 *  NHẤT trước (kèm ẢNH BÌA) + sản phẩm trong từng bộ (kèm ẢNH
 *  sản phẩm) để admin xem như danh mục hàng bình thường. q lọc
 *  theo tên sản phẩm phía server. Quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityDecorCatalog(req.nextUrl.searchParams.get("q") || undefined);
  return NextResponse.json({ ok: true, ...data });
}
