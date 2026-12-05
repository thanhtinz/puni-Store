import { NextRequest, NextResponse } from "next/server";
import { listActivityResellers } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/resellers — danh sách reseller (hồ sơ
 *  BotReseller + override theo sản phẩm) và danh mục sản phẩm cấp
 *  được (từng sản phẩm Premium + MỘT mục Trang trí Discord).
 *  Quyền allowlist như các mục quản lý khác; thao tác ghi ở các
 *  route con đều audit. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityResellers();
  return NextResponse.json({ ok: true, ...data });
}

export const POST = GET;
