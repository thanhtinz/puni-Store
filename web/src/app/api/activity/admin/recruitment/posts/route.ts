import { NextRequest, NextResponse } from "next/server";
import { listPuniRecruitmentPosts, savePuniRecruitmentPost } from "@/lib/puni-store-db";
import { requireActivityAdmin, readJsonBody } from "../../_guard";
import { puniError, puniNotConfigured } from "../../puni-store/_shared";

export const dynamic = "force-dynamic";

/**
 * Tuyển dụng phía ADMIN (Tín lệnh 2026-11-30):
 *  GET  /api/activity/admin/recruitment/posts — mọi bài + số đơn.
 *  POST /api/activity/admin/recruitment/posts — tạo/sửa bài
 *       {id?, title, contentHtml, questions[], status}. Nội dung
 *       HTML được sanitize trong lib trước khi lưu.
 * Cổng allowlist admin ở _guard (kiểm lại phía server từng route).
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  try {
    const posts = await listPuniRecruitmentPosts();
    return NextResponse.json({ ok: true, posts });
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
    const r = await savePuniRecruitmentPost(body, gate.admin.discordId);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniError(e);
  }
}
