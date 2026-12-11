import { NextRequest, NextResponse } from "next/server";
import { getActivityPaymentsConfig } from "@/lib/activity-admin";
import { requireActivitySuper } from "../../_guard";

/** GET /api/activity/admin/config/payments — ĐỌC trạng thái cổng
 *  thanh toán kênh Discord: SePay (discord_pay_*) + Boltcoin
 *  (discord_boltcoin_*). Secret CHỈ trả cờ đã-điền/chưa, không trả
 *  giá trị thô. CHỈ super-admin: admin phụ / không phiên = 403.
 *  Từ Phase H (Tín lệnh 2026-11-28 12:38): cấu hình cổng thanh
 *  toán nằm Ở WEB — endpoint GHI phía Mini App đã bỏ (POST =
 *  405); lib saveActivityPaymentsConfig giữ cho web dùng. */
export async function GET(req: NextRequest) {
  const gate = await requireActivitySuper(req);
  if (!gate.ok) return gate.res;
  const config = await getActivityPaymentsConfig();
  return NextResponse.json({ ok: true, config });
}
