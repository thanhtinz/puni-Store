import { NextRequest, NextResponse } from "next/server";
import { getActivityRankTiers, saveActivityRankTiers } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/rank — bậc rank chi tiêu Discord hiện
 *  hành (setting discord_rank_tiers, đã chuẩn hoá như bot đọc).
 *  POST { tiers: [{name, minVnd, roleId}] } — lưu toàn bộ danh sách
 *  (tối đa 50 bậc, validate ở lib; mảng rỗng = tắt rank). Rank chỉ
 *  là danh hiệu + role, KHÔNG giảm giá. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await getActivityRankTiers();
  return NextResponse.json({ ok: true, ...data });
}

export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await saveActivityRankTiers(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
