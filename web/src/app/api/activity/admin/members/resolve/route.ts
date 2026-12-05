import { NextRequest, NextResponse } from "next/server";
import { resolveActivityCustomer } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/members/resolve { discordId } — chọn
 *  khách bằng Discord ID dán trực tiếp: tra tên trong guild (best
 *  effort) + tạo user bóng nếu chưa có. Quyền allowlist. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await resolveActivityCustomer(body.discordId);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
