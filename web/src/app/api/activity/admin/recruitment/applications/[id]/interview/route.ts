import { NextRequest, NextResponse } from "next/server";
import { requestPuniInterview } from "@/lib/puni-store-db";
import { requireActivityAdmin } from "../../../../_guard";
import { puniError, puniNotConfigured } from "../../../../puni-store/_shared";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/admin/recruitment/applications/:id/interview —
 * admin bấm PHỎNG VẤN: ghi job mở ticket vào DB bot; bot quét job
 * và tự mở kênh ticket riêng cho ứng viên, ghi ngược kênh + trạng
 * thái INTERVIEWING vào đơn. Bot/bridge lỗi -> job FAILED (admin
 * thấy lỗi, bấm lại để xếp hàng lại), trạng thái đơn không đổi.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const { id } = await ctx.params;
  try {
    const r = await requestPuniInterview(id, gate.admin.discordId);
    if (!r.ok) {
      const status = r.reason === "not_found" ? 404 : r.reason === "not_ready" ? 503 : 409;
      return NextResponse.json({ ok: false, error: r.reason }, { status });
    }
    return NextResponse.json({ ok: true, state: r.state });
  } catch (e) {
    return puniError(e);
  }
}
