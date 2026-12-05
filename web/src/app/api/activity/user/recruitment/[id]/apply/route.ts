import { NextRequest, NextResponse } from "next/server";
import { submitPuniRecruitmentApplication } from "@/lib/puni-store-db";
import { requireActivityUser } from "../../../_guard";
import { puniUserError, puniUserNotConfigured } from "../../../_shared";

export const dynamic = "force-dynamic";

/** Ánh xạ lý do chặn nộp đơn -> HTTP status (message là MÃ ổn định
 *  để UI dịch sang tiếng Việt). */
const REASON_STATUS: Record<string, number> = {
  not_found: 404,
  closed: 409,
  missing_required: 400,
  not_ready: 503,
};

/**
 * POST /api/activity/user/recruitment/:id/apply { answers } — nộp
 * đơn ứng tuyển cho CHÍNH khách (userId chỉ từ phiên Activity —
 * body không có trường định danh nào được tin). Câu trả lời được
 * chốt theo bộ câu hỏi của bài trong lib; nộp trùng -> applied
 * kèm alreadyApplied (không tạo đơn thứ hai).
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  const { id } = await ctx.params;
  try {
    const body = (await req.json().catch(() => null)) as { answers?: unknown } | null;
    const r = await submitPuniRecruitmentApplication(gate.user.discordId, id, body?.answers);
    if (!r.ok) {
      return NextResponse.json(
        { ok: false, error: r.reason, missingLabel: r.reason === "missing_required" ? r.missingLabel : undefined },
        { status: REASON_STATUS[r.reason] ?? 400 },
      );
    }
    return NextResponse.json({ ok: true, applied: true, alreadyApplied: r.alreadyApplied });
  } catch (e) {
    return puniUserError(e);
  }
}
