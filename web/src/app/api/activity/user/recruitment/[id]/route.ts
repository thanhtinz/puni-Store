import { NextRequest, NextResponse } from "next/server";
import { getPuniRecruitmentPostForUser } from "@/lib/puni-store-db";
import { requireActivityUser } from "../../_guard";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/recruitment/:id — đọc 1 bài tuyển dụng +
 * bộ câu hỏi + đơn của CHÍNH khách (nếu đã nộp). Bài đã đóng mà
 * khách chưa nộp -> 404 như không tồn tại (danh sách đã ẩn).
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  const { id } = await ctx.params;
  try {
    const post = await getPuniRecruitmentPostForUser(gate.user.discordId, id);
    if (!post) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, post });
  } catch (e) {
    return puniUserError(e);
  }
}
