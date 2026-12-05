// ĐÃ GỠ (2026-11-29): bot Puni Store KHÔNG có số dư/ví khách nên
// không còn thao tác cộng/trừ số dư. Thanh toán là trực tiếp từng
// đơn: xác nhận tiền qua webhook cổng hoặc nút "Xác nhận đã thanh
// toán" ở trang Đơn hàng của khu Bot Puni Store.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json({ ok: false, error: "gone" }, { status: 410 });
}
