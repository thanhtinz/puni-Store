import { NextRequest, NextResponse } from "next/server";
import { confirmPuniOrderPaid } from "@/lib/puni-store-db";
import { writeAudit } from "@/lib/audit";
import { requireActivityStaff } from "../../../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../../../_shared";

export const dynamic = "force-dynamic";

/** POST: staff xác nhận đã nhận tiền cho 1 đơn -> dùng ĐÚNG
 *  confirmPuniOrderPaid(code, staffDiscordId) như đường admin
 *  (đặt PAID, paymentRef giữ nguyên hành vi của hàm); việc GIAO
 *  do poller bot làm khi thấy PAID. Audit ghi rõ actor là STAFF
 *  (role "STAFF", actor = Discord ID của staff từ phiên). */
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  const { code } = await ctx.params;
  const clean = decodeURIComponent(code);
  try {
    const r = await confirmPuniOrderPaid(clean, gate.staff.discordId);
    await writeAudit({
      actorName: gate.staff.discordId,
      role: "STAFF",
      action: "puni_staff_order_confirm_paid",
      targetType: "PuniOrder",
      targetId: clean.trim().toUpperCase(),
      detail: `Staff ${gate.staff.username} (${gate.staff.discordId}) xác nhận đã nhận tiền qua App nhân viên${r.alreadyPaid ? " (đơn đã ở trạng thái đã thanh toán)" : ""}`,
    }).catch(() => {});
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniStaffError(e);
  }
}
