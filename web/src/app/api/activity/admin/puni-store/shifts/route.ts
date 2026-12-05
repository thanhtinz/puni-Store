import { NextRequest, NextResponse } from "next/server";
import { listPuniStaffShiftsOverview } from "@/lib/puni-store-db";
import { requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/** GET: khối admin "Đang trong ca" — staff đang có ca mở
 *  (staffDiscordId, staffName, onAt) + 20 ca gần nhất toàn hệ.
 *  Bảng StaffShift phía bot chưa có -> 2 danh sách rỗng. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  try {
    const r = await listPuniStaffShiftsOverview(20);
    return NextResponse.json({ ok: true, onShift: r.onShift, recent: r.recent });
  } catch (e) {
    return puniError(e);
  }
}
