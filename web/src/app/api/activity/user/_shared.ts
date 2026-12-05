import { NextResponse } from "next/server";
import { puniStoreConfigured } from "@/lib/puni-store-db";

/**
 * Lớp phụ dùng chung cho route /api/activity/user/* (bản song song
 * của admin/puni-store/_shared): DB bot chưa cấu hình env = 503 rõ
 * ràng (không 500 mù), lỗi từ lib = 400 kèm message. Mặt khách chỉ
 * ĐỌC dữ liệu của chính chủ phiên — không có thao tác ghi nào ở
 * đây nên không cần lớp lỗi nghiệp vụ phức tạp hơn.
 */
export function puniUserNotConfigured() {
  if (puniStoreConfigured()) return null;
  return NextResponse.json(
    { ok: false, error: "DB Puni Store chưa cấu hình trên server (thiếu PUNI_STORE_DATABASE_URL)." },
    { status: 503 },
  );
}

export function puniUserError(e: unknown) {
  const msg = e instanceof Error ? e.message : "Lỗi không xác định.";
  console.error("[puni-store-user]", msg);
  return NextResponse.json({ ok: false, error: msg }, { status: 400 });
}
