import { NextRequest, NextResponse } from "next/server";
import { savePuniAutoresponder } from "@/lib/puni-store-db";
import { getSettings } from "@/lib/settings";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../../puni-store/_shared";

/** POST /api/activity/admin/autoresponder/save — tạo/sửa
 *  Autoresponder của bot Puni Store (ghi DB puni_store; validate
 *  fail-closed bằng planAutoresponder dùng chung: regex phải biên
 *  dịch được, URL nút phải http(s), màu embed hex…, có audit). */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const s = await getSettings();
  try {
    const r = await savePuniAutoresponder(gate.admin, s.discord_guild_id || "", body);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniError(e);
  }
}
