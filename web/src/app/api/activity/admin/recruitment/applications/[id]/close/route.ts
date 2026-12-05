import { NextRequest, NextResponse } from "next/server";
import { closePuniRecruitmentApplication } from "@/lib/puni-store-db";
import { requireActivityAdmin } from "../../../../_guard";
import { puniError, puniNotConfigured } from "../../../../puni-store/_shared";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/admin/recruitment/applications/:id/close —
 * admin đóng/từ chối đơn (trạng thái -> CLOSED).
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const { id } = await ctx.params;
  try {
    const r = await closePuniRecruitmentApplication(id, gate.admin.discordId);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniError(e);
  }
}
