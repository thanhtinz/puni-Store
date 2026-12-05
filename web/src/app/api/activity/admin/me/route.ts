import { NextRequest, NextResponse } from "next/server";
import { requireActivityAdmin } from "../_guard";

/**
 * GET /api/activity/admin/me — quyền admin Mini App của phiên hiện
 * tại: { isAdmin, isSuper }. Cả admin phụ lẫn super-admin đều qua
 * được khu Phase A; isSuper để UI/Phase B (cấu hình) dùng tiếp.
 * Không phải admin = 403 như mọi endpoint admin khác.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  return NextResponse.json({
    ok: true,
    isAdmin: true,
    isSuper: gate.admin.isSuper,
    discordId: gate.admin.discordId,
    username: gate.admin.username,
  });
}
