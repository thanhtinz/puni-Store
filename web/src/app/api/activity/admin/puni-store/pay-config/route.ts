// ĐÃ CHUYỂN (lệnh Tín 2026-11-29 22:35 EST + 2026-11-30): cấu hình
// CỔNG THANH TOÁN của bot Puni Store nay nằm ở WEB VẬN HÀNH BOT
// (store.puni.bot/puni-gateway, dùng chung lib puni-store-db) —
// Mini App CHỈ còn xem lịch sử thanh toán (/payments). Route này
// giữ stub 410 để client cũ gọi vào nhận thông báo rõ ràng thay
// vì 404 mù.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const gone = () =>
  NextResponse.json(
    { ok: false, error: "Cấu hình cổng thanh toán đã chuyển sang Web vận hành bot (store.puni.bot/puni-gateway). Mini App chỉ xem lịch sử thanh toán." },
    { status: 410 },
  );

export async function GET() {
  return gone();
}

export async function POST() {
  return gone();
}
