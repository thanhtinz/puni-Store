import { NextRequest, NextResponse } from "next/server";
import { getPuniDiscordIdentity } from "@/lib/puni-discord-user";
import { getPuniStaffShifts } from "@/lib/puni-store-db";
import { requireActivityStaff } from "../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/** GET: hồ sơ staff của CHÍNH người mang phiên (tên/avatar từ
 *  Discord identity) + trạng thái ca hiện tại (ca đang mở nếu có). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  try {
    const [identity, shifts] = await Promise.all([
      getPuniDiscordIdentity(gate.staff.discordId),
      getPuniStaffShifts(gate.staff.discordId, 1),
    ]);
    return NextResponse.json({
      ok: true,
      staff: {
        discordId: gate.staff.discordId,
        username: identity.username || gate.staff.username,
        globalName: identity.globalName,
        avatarUrl: identity.avatarUrl,
      },
      shift: shifts.open,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return puniStaffError(e);
  }
}
