import { NextRequest, NextResponse } from "next/server";
import { listPuniAutoresponders } from "@/lib/puni-store-db";
import { getSettings } from "@/lib/settings";
import { requireActivityAdmin } from "../_guard";
import { puniError, puniNotConfigured } from "../puni-store/_shared";

/** GET /api/activity/admin/autoresponder — toàn bộ Autoresponder
 *  của BOT Puni Store (đọc DB puni_store — đợt 6 nối lại từ DB web
 *  cũ, giữ nguyên hợp đồng trả về), xếp priority giảm dần. Quản lý
 *  CHỈ ở Mini App admin — không có slash/prefix command nào cho
 *  tính năng này. Quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const s = await getSettings();
  try {
    const responders = await listPuniAutoresponders(s.discord_guild_id || "");
    return NextResponse.json({ ok: true, responders });
  } catch (e) {
    return puniError(e);
  }
}
