import { NextRequest, NextResponse } from "next/server";
import { listPuniFeedback } from "@/lib/puni-store-db";
import { requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/admin/puni-store/feedback?page=N — danh sách
 * feedback theo đơn cho ADMIN (mới nhất trước, kèm mã đơn + khách +
 * trạng thái job đăng kênh). Chỉ đọc.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const page = parseInt(req.nextUrl.searchParams.get("page") ?? "1", 10);
  try {
    const r = await listPuniFeedback(Number.isFinite(page) ? page : 1, 20);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniError(e);
  }
}
