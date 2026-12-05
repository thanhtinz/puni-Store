import { NextRequest, NextResponse } from "next/server";
import { listActivityOrders, parsePageParams } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/orders?status=&source=&q=<mã đơn>&page=
 *  — danh sách đơn mọi nguồn (WEB/DISCORD), lọc trạng thái/nguồn,
 *  tìm theo mã đơn, phân trang. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const sp = req.nextUrl.searchParams;
  const { page, pageSize } = parsePageParams(sp);
  const data = await listActivityOrders({
    status: sp.get("status") || undefined,
    source: sp.get("source") || undefined,
    q: sp.get("q") || undefined,
    page,
    pageSize,
  });
  return NextResponse.json({ ok: true, ...data });
}
