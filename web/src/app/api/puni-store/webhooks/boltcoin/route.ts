// WEBHOOK BOLTCOIN của bot Puni Store — route CÔNG KHAI (không qua
// guard admin) nhưng xác thực bằng CHỮ KÝ HMAC với webhook secret của
// Boltcoin lưu mã hoá trong Setting của DB puni_store (cùng một cổng
// với SePay — Tín chốt 2026-11-30 chỉ 1 cổng gồm cả hai nhà cung cấp).
// Trạng thái cuối CONFIRMED/COMPLETED + khớp số USDT thì đặt đơn PAID;
// poller của bot sẽ giao hàng. Lõi ở lib puni-store-db
// (handlePuniBoltcoinWebhook). Chữ ký tính trên RAW BODY nên route này
// đọc body thô có giới hạn byte trước khi parse JSON.
import { NextResponse } from "next/server";
import { handlePuniBoltcoinWebhook, parsePuniBoltcoinExternalId } from "@/lib/puni-store-db";
import { handleBoostBoltcoinWebhook, isPuniBoostCode } from "@/lib/puni-boost";
import { readBodyCapped } from "@/lib/http-body";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const rawBody = await readBodyCapped(req);
  if (rawBody === null) {
    return NextResponse.json({ ok: false, error: "payload_too_large" }, { status: 413 });
  }
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    body = null;
  }
  try {
    const input = {
      timestamp: req.headers.get("x-boltcoin-webhook-timestamp") || req.headers.get("x-bntpay-webhook-timestamp"),
      signature: req.headers.get("x-boltcoin-webhook-signature") || req.headers.get("x-bntpay-webhook-signature"),
      rawBody,
      body,
    };
    // Đơn BOOST trên web (externalOrderId = mã BST, từ
    // 2026-12-02 mang thêm hậu tố "-<MẠNG>" — tách hậu tố
    // trước khi nhận diện namespace): rẽ sang lõi boost (hàm
    // boost tự xác thực chữ ký HMAC bằng đúng secret + thuật
    // toán của cổng trước khi đổi trạng thái). Đơn PUNI giữ
    // nguyên đường cũ.
    if (body && isPuniBoostCode(parsePuniBoltcoinExternalId(String(body.externalOrderId ?? "")).code)) {
      const r = await handleBoostBoltcoinWebhook(input);
      return NextResponse.json(r.payload, { status: r.httpStatus });
    }
    const r = await handlePuniBoltcoinWebhook(input);
    return NextResponse.json(r.payload, { status: r.httpStatus });
  } catch {
    return NextResponse.json({ ok: false, error: "internal" }, { status: 500 });
  }
}
