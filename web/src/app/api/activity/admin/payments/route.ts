import { NextRequest, NextResponse } from "next/server";
import { getActivityPayments, parsePageParams } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/payments?page= — lịch sử thanh toán
 *  CHỈ XEM: lệnh nạp ví qua cổng Discord (bảng Deposit, cùng phạm
 *  vi trang Thanh toán của dashboard) + biến động ví gần nhất của
 *  tài khoản Discord. Không có action ghi nào ở đây. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const { page, pageSize } = parsePageParams(req.nextUrl.searchParams);
  const data = await getActivityPayments(page, pageSize);
  return NextResponse.json({ ok: true, ...data });
}
