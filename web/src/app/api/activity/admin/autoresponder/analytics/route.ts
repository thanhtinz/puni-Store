import { NextRequest, NextResponse } from "next/server";
import { getPuniArAnalytics } from "@/lib/puni-store-db";
import { getSettings } from "@/lib/settings";
import { requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../../puni-store/_shared";

/** GET /api/activity/admin/autoresponder/analytics — thống kê từ
 *  AutoresponderLog trong DB puni_store (đợt 6): lượt theo từng
 *  responder, top người dùng, top kênh, lịch sử kích hoạt gần nhất
 *  (kèm lỗi gửi nếu FAILED). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const s = await getSettings();
  try {
    const data = await getPuniArAnalytics(s.discord_guild_id || "");
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return puniError(e);
  }
}
