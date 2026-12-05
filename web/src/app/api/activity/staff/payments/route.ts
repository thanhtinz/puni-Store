import { NextRequest, NextResponse } from "next/server";
import { listPuniPaymentHistoryRange } from "@/lib/puni-store-db";
import { requireActivityStaff } from "../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/** GET ?from=&to=: lịch sử thanh toán CHỈ ĐỌC cho staff, lọc theo
 *  khoảng ngày trên paidAt (listPuniPaymentHistoryRange). Ngày
 *  không hợp lệ -> 400 rõ ràng, không lặng lẽ bỏ lọc. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  try {
    const from = req.nextUrl.searchParams.get("from");
    const to = req.nextUrl.searchParams.get("to");
    for (const [label, v] of [["from", from], ["to", to]] as const) {
      if (v && Number.isNaN(new Date(v).getTime())) {
        return NextResponse.json({ ok: false, error: `Tham số ${label} không đúng định dạng ngày.` }, { status: 400 });
      }
    }
    const payments = await listPuniPaymentHistoryRange({ from, to, limit: 100 });
    return NextResponse.json({ ok: true, payments });
  } catch (e) {
    return puniStaffError(e);
  }
}
