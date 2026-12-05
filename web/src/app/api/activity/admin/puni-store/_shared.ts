import { NextResponse } from "next/server";
import { puniStoreConfigured } from "@/lib/puni-store-db";

/**
 * Lớp phụ dùng chung cho route /api/activity/admin/puni-store/*:
 * DB bot chưa cấu hình env = 503 rõ ràng (không 500 mù), lỗi nghiệp
 * vụ từ lib (validate/trùng slug/số dư âm...) = 400 kèm message.
 */
export function puniNotConfigured() {
  if (puniStoreConfigured()) return null;
  return NextResponse.json(
    { ok: false, error: "DB Puni Store chưa cấu hình trên server (thiếu PUNI_STORE_DATABASE_URL)." },
    { status: 503 },
  );
}

export function puniError(e: unknown) {
  const msg = e instanceof Error ? e.message : "Lỗi không xác định.";
  console.error("[puni-store-admin]", msg);
  return NextResponse.json({ ok: false, error: msg }, { status: 400 });
}
