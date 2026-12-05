import { NextRequest, NextResponse } from "next/server";
import { endPuniStaffShift, getPuniStaffShifts, startPuniStaffShift } from "@/lib/puni-store-db";
import { getPuniDiscordIdentity } from "@/lib/puni-discord-user";
import { readStaffJsonBody, requireActivityStaff } from "../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/** GET: ca đang mở của chính staff (nếu có) + 10 ca gần nhất của mình. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  try {
    const shifts = await getPuniStaffShifts(gate.staff.discordId, 10);
    return NextResponse.json({ ok: true, open: shifts.open, recent: shifts.recent });
  } catch (e) {
    return puniStaffError(e);
  }
}

/** POST {action:"on"|"off"}: bật/tắt ca của chính staff. "on"
 *  idempotent (đang có ca mở thì trả ca đó); "off" không có ca mở
 *  -> lỗi rõ. Mỗi ca = 1 dòng StaffShift. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  const body = await readStaffJsonBody(req);
  if (!body) return NextResponse.json({ ok: false, error: "Body không hợp lệ." }, { status: 400 });
  try {
    if (body.action === "on") {
      const identity = await getPuniDiscordIdentity(gate.staff.discordId).catch(() => null);
      const staffName = identity?.globalName || identity?.username || gate.staff.username;
      const shift = await startPuniStaffShift(gate.staff.discordId, staffName);
      return NextResponse.json({ ok: true, shift });
    }
    if (body.action === "off") {
      const shift = await endPuniStaffShift(gate.staff.discordId);
      return NextResponse.json({ ok: true, shift });
    }
    return NextResponse.json({ ok: false, error: "action phải là \"on\" hoặc \"off\"." }, { status: 400 });
  } catch (e) {
    return puniStaffError(e);
  }
}
