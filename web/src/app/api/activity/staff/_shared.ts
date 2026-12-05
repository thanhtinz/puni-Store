import { NextResponse } from "next/server";
import { puniStoreConfigured } from "@/lib/puni-store-db";

/** Lớp phụ dùng chung route staff (bản song song user/_shared):
 *  DB bot chưa cấu hình = 503 rõ; lỗi nghiệp vụ từ lib = 400. */
export function puniStaffNotConfigured() {
  if (puniStoreConfigured()) return null;
  return NextResponse.json(
    { ok: false, error: "DB Puni Store chưa cấu hình trên server (thiếu PUNI_STORE_DATABASE_URL)." },
    { status: 503 },
  );
}

export function puniStaffError(e: unknown) {
  const msg = e instanceof Error ? e.message : "Lỗi không xác định.";
  console.error("[puni-store-staff]", msg);
  return NextResponse.json({ ok: false, error: msg }, { status: 400 });
}
