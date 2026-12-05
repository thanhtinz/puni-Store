import { NextRequest, NextResponse } from "next/server";
import { listPuniRecruitmentApplications } from "@/lib/puni-store-db";
import { requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../../puni-store/_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/admin/recruitment/applications?postId=... —
 * đơn ứng tuyển của 1 bài (kèm trạng thái job mở ticket phỏng vấn).
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const postId = req.nextUrl.searchParams.get("postId") || "";
  if (!postId) return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  try {
    const applications = await listPuniRecruitmentApplications(postId);
    return NextResponse.json({ ok: true, applications });
  } catch (e) {
    return puniError(e);
  }
}
