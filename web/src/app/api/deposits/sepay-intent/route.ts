import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { rateLimitExceeded } from "@/lib/rate-limit";
import { createSepayIntent } from "@/lib/sepay";
import { vnd } from "@/lib/format";

export const dynamic = "force-dynamic";

/** Tạo LỆNH NẠP SePay cho chính khách đang đăng nhập (trang nạp tiền gọi
 *  khi khách chốt số VNĐ — GĐ3: tiền lõi là VNĐ nguyên): số VNĐ được
 *  khoá vào lệnh tại thời điểm tạo — xem lib/sepay.ts. Trả mã lệnh + số
 *  VNĐ phải chuyển + thông tin ngân hàng để panel hiển thị; tiền chỉ
 *  cộng khi webhook SePay báo giao dịch khớp lệnh. */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (rateLimitExceeded(`dep|${session.id}`, 10, 3600000)) {
    return NextResponse.json({ ok: false, error: "Thao tác quá nhanh, vui lòng thử lại sau ít phút" }, { status: 429 });
  }
  let body: any = null;
  try { body = await req.json(); } catch { body = null; }
  const amountVnd = Math.floor(Number(body?.amount_vnd || 0));
  if (!Number.isFinite(amountVnd) || amountVnd < 1) {
    return NextResponse.json({ ok: false, error: "Số tiền không hợp lệ" }, { status: 400 });
  }
  const r = await createSepayIntent(session.id, amountVnd, "web");
  if (!r.ok) {
    const msg =
      r.error === "min" ? "Số tiền nạp dưới mức tối thiểu"
      : r.error === "user" ? "Tài khoản không tồn tại"
      : "Nạp qua ngân hàng hiện không khả dụng";
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
  return NextResponse.json({
    ok: true,
    deposit_code: r.code,
    amount_vnd: r.vndAmount,
    amount: vnd(r.vndAmount),
    bank_name: r.bank.name,
    account_number: r.bank.account,
    account_holder: r.bank.holder,
    transfer_content: r.content,
  });
}
