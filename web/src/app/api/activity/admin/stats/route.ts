import { NextRequest, NextResponse } from "next/server";
import { getActivityStats } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/stats — tổng quan: đơn + doanh thu hôm
 *  nay / 7 ngày (doanh thu chỉ tính đơn DELIVERED/COMPLETED như
 *  dashboard), số khách Discord, sản phẩm đang bán 2 khu, đơn chờ
 *  giao tay. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const stats = await getActivityStats();
  return NextResponse.json({ ok: true, stats });
}

/** POST cùng nội dung GET (SPA/kiểm chứng production dùng POST —
 *  vẫn qua đúng cổng admin, không phiên admin = 403). */
export const POST = GET;
