import { NextRequest, NextResponse } from "next/server";
import { listPuniSupportAdmin, savePuniSupportItem } from "@/lib/puni-store-db";
import { requireActivityAdmin, readJsonBody } from "../../_guard";
import { puniError, puniNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * Nội dung HỖ TRỢ phía ADMIN (Đợt B, Tín lệnh 2026-11-30): FAQ /
 * Knowledge Base / Product Guide / Wizard / Trạng thái dịch vụ /
 * Thông báo — tất cả qua DB puni_store của bot.
 *  GET  — toàn bộ dữ liệu quản trị (kể cả mục đang tắt).
 *  POST — {action, ...} tạo/sửa/xoá 1 mục (lib validate + sanitize,
 *         wizard validate cây fail-closed trước khi lưu).
 * Cổng allowlist admin ở _guard, kiểm lại phía server từng request.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  try {
    const data = await listPuniSupportAdmin();
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return puniError(e);
  }
}

export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  try {
    const r = await savePuniSupportItem(body, gate.admin.discordId);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniError(e);
  }
}
