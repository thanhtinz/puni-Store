import { NextRequest, NextResponse } from "next/server";
import { getPuniOrder } from "@/lib/puni-store-db";
import { requireActivityStaff } from "../../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/** GET: chi tiết 1 đơn cho staff — getPuniOrder(code, false):
 *  KHÔNG giải mã nội dung đã giao ở mặt staff. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  const { code } = await ctx.params;
  try {
    const data = await getPuniOrder(decodeURIComponent(code), false);
    if (!data) return NextResponse.json({ ok: false, error: "Không tìm thấy đơn." }, { status: 404 });
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return puniStaffError(e);
  }
}
