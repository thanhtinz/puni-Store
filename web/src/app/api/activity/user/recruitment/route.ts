import { NextRequest, NextResponse } from "next/server";
import { listPuniOpenRecruitmentPosts } from "@/lib/puni-store-db";
import { requireActivityUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/recruitment — mục Tuyển dụng của Mini App
 * người dùng (Tín lệnh 2026-11-30): bài ĐANG TUYỂN của server Puni
 * Store + trạng thái đơn của CHÍNH khách (khoá theo phiên, không
 * nhận ID từ client).
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const posts = await listPuniOpenRecruitmentPosts(gate.user.discordId);
    return NextResponse.json({ ok: true, posts });
  } catch (e) {
    return puniUserError(e);
  }
}
