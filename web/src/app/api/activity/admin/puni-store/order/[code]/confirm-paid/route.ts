// Admin xác nhận đã nhận tiền cho 1 đơn của bot -> đặt PAID.
// Việc GIAO HÀNG do poller của bot thực hiện khi thấy PAID (giống
// hệt đường webhook cổng) — route này không tự giao.
import { NextRequest, NextResponse } from "next/server";
import { requireActivityAdmin } from "../../../../_guard";
import { confirmPuniOrderPaid } from "@/lib/puni-store-db";
import { puniError, puniNotConfigured } from "../../../_shared";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const { code } = await ctx.params;
  try {
    const r = await confirmPuniOrderPaid(decodeURIComponent(code), gate.admin.discordId);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniError(e);
  }
}
