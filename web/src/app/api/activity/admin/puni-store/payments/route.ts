import { NextRequest, NextResponse } from "next/server";
import { listPuniPaymentHistory } from "@/lib/puni-store-db";
import { requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../_shared";

/**
 * GET: LỊCH SỬ THANH TOÁN của bot Puni Store — bề mặt DUY NHẤT về
 * tiền còn lại trong Mini App, và CHỈ ĐỂ XEM (lệnh Tín 2026-11-29
 * 22:35 EST: "Mini app chỉ xem được lịch sử thanh toán, còn trên web
 * tôi cấu hình cổng thanh toán"). Cấu hình cổng nằm ở Web vận
 * hành bot store.puni.bot/puni-gateway — route này không có POST,
 * không sửa gì.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  try {
    const payments = await listPuniPaymentHistory(100);
    return NextResponse.json({ ok: true, payments });
  } catch (e) {
    return puniError(e);
  }
}
