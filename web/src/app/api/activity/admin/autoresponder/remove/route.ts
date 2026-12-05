import { NextRequest, NextResponse } from "next/server";
import { deletePuniAutoresponder } from "@/lib/puni-store-db";
import { getSettings } from "@/lib/settings";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../../puni-store/_shared";

/** POST /api/activity/admin/autoresponder/remove — xoá hẳn một
 *  Autoresponder của bot Puni Store (DB puni_store; hàng đợi
 *  Pending xoá theo cascade, Log giữ lại với responderId NULL).
 *  Có audit. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const id = typeof body.id === "string" ? body.id.trim() : body.id != null ? String(body.id) : "";
  if (!id) return badRequest("Thiếu id Autoresponder.");
  const s = await getSettings();
  try {
    const r = await deletePuniAutoresponder(gate.admin, s.discord_guild_id || "", id);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniError(e);
  }
}
