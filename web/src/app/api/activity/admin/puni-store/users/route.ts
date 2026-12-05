// ĐÃ GỠ (2026-11-29): bot Puni Store KHÔNG có số dư/ví khách —
// thanh toán trực tiếp từng đơn. Khu "Khách + số dư" bị bỏ hẳn;
// khách Discord của bot chỉ xem được trong chi tiết đơn hàng.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ ok: false, error: "gone" }, { status: 410 });
}
