import { NextRequest, NextResponse } from "next/server";
import { cancelPuniOrderByStaff } from "@/lib/puni-store-db";
import { writeAudit } from "@/lib/audit";
import { requireActivityStaff } from "../../../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../../../_shared";

export const dynamic = "force-dynamic";

/** POST: staff huỷ 1 đơn đang chờ thanh toán — cancelPuniOrderByStaff
 *  (CAS AWAITING_PAYMENT + nhả kho RESERVED + thả coupon + hoàn
 *  slot/lượt Stock Sale, bám semantics bot). Audit actor = staff. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  const { code } = await ctx.params;
  const clean = decodeURIComponent(code);
  try {
    const r = await cancelPuniOrderByStaff(clean, gate.staff.discordId);
    await writeAudit({
      actorName: gate.staff.discordId,
      role: "STAFF",
      action: "puni_staff_order_cancel",
      targetType: "PuniOrder",
      targetId: r.code,
      detail: `Staff ${gate.staff.username} (${gate.staff.discordId}) huỷ đơn qua App nhân viên`,
    }).catch(() => {});
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniStaffError(e);
  }
}
