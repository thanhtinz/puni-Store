// WEBHOOK CỔNG THANH TOÁN (SePay-style) của bot Puni Store — route
// CÔNG KHAI (không qua guard admin) nhưng xác thực bằng secret webhook
// lưu mã hoá trong Setting của DB puni_store. Khớp mã đơn + số tiền
// thì đặt đơn PAID; poller của bot sẽ giao hàng. Lõi ở lib
// puni-store-db (handlePuniSepayWebhook) để test được trực tiếp.
import { NextResponse } from "next/server";
import { handlePuniSepayWebhook } from "@/lib/puni-store-db";
import { handleBoostSepayWebhook } from "@/lib/puni-boost";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  try {
    // Đơn BOOST trên web (mã BST — namespace riêng, Tín lệnh
    // 2026-12-01): nội dung chứa mã BST thì rẽ sang lõi boost
    // (cùng secret + luật khớp tiền); còn lại giữ nguyên đường
    // đơn PUNI của bot như cũ.
    const hay = `${typeof body.content === "string" ? body.content : ""} ${typeof body.code === "string" ? body.code : ""}`.toUpperCase();
    if (/BST\d{6,}/.test(hay)) {
      const r = await handleBoostSepayWebhook(req.headers.get("authorization"), body);
      return NextResponse.json(r.payload, { status: r.httpStatus });
    }
    const r = await handlePuniSepayWebhook(req.headers.get("authorization"), body);
    return NextResponse.json(r.payload, { status: r.httpStatus });
  } catch {
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
