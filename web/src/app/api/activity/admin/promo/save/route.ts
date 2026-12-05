import { NextRequest, NextResponse } from "next/server";
import { saveActivityDiscordCode } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/promo/save — tạo mã DISCORD mới hoặc
 *  sửa mã đã có (originalCode). Khoá cứng channel DISCORD ở lib;
 *  mã thuộc kho WEB bị lõi channel-promo chặn. Quyền allowlist. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await saveActivityDiscordCode(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
