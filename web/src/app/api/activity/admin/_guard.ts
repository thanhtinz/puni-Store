import { NextRequest, NextResponse } from "next/server";
import { getActivityAdmin, type ActivityAdmin } from "@/lib/activity-admin";

/**
 * Lớp cổng DÙNG CHUNG cho mọi route /api/activity/admin/*: không có
 * phiên Activity hợp lệ HOẶC Discord ID ngoài allowlist
 * `discord_dash_admins` (và không phải super-admin) = 403 JSON.
 * Kiểm phía server ở TỪNG endpoint — ẩn UI phía SPA không đủ.
 */
export async function requireActivityAdmin(
  req: NextRequest,
): Promise<{ ok: true; admin: ActivityAdmin } | { ok: false; res: NextResponse }> {
  const admin = await getActivityAdmin(req);
  if (!admin) {
    return { ok: false, res: NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 }) };
  }
  return { ok: true, admin };
}

/**
 * Cổng SUPER-ADMIN (Phase B1 — khu Cấu hình): ngoài điều kiện của
 * requireActivityAdmin (phiên Activity + allowlist), Discord ID
 * phải là super-admin cố định (isSuper từ dashAccessFor). Admin phụ
 * gọi các endpoint config = 403 JSON kể cả khi biết URL. Các hàm ghi
 * trong lib/activity-admin kiểm LẠI isSuper lần nữa (nhiều lớp).
 */
export async function requireActivitySuper(
  req: NextRequest,
): Promise<{ ok: true; admin: ActivityAdmin } | { ok: false; res: NextResponse }> {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate;
  if (!gate.admin.isSuper) {
    return { ok: false, res: NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 }) };
  }
  return gate;
}

/**
 * Cổng CHẶN GHI SẢN PHẨM ở bề mặt admin thường (Tín chốt
 * 2026-12-01 19:13): Mini App admin + cửa /admin CHỈ ĐƯỢC XEM
 * danh sách sản phẩm (chỉ đọc). Mọi thao tác tạo/sửa/xoá/đổi
 * giá/nhập kho/bật-tắt sản phẩm qua /api/activity/admin/* trả
 * 403 ngay ở tầng server (không chỉ ẩn nút ở UI) — cấu hình sản
 * phẩm CHỈ còn ở dash chủ shop /tinklh → "Sản phẩm & Giá"
 * (server actions + phiên dash, bề mặt khác hẳn). Fail-closed:
 * chặn bất kể phiên Activity là admin thường hay super-admin.
 */
export function productWriteForbidden() {
  return NextResponse.json(
    { ok: false, error: "product_config_owner_only" },
    { status: 403 },
  );
}

export function badRequest(error: string) {
  return NextResponse.json({ ok: false, error }, { status: 400 });
}

/** Đọc body JSON của POST — body hỏng/không phải object = null. */
export async function readJsonBody(req: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const v = await req.json();
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch { /* body hỏng */ }
  return null;
}
