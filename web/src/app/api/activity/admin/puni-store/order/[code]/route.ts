import { NextRequest, NextResponse } from "next/server";
import { getPuniOrder } from "@/lib/puni-store-db";
import { requireActivityAdmin } from "../../../_guard";
import { puniError, puniNotConfigured } from "../../_shared";

/** GET: chi tiết 1 đơn của bot Puni Store. Mặc định KHÔNG trả nội
 *  dung đã giao — chỉ khi owner chủ động bấm xem (?reveal=1) mới
 *  giải mã deliveryData của từng item ở phía server. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const { code } = await ctx.params;
  try {
    const reveal = req.nextUrl.searchParams.get("reveal") === "1";
    const data = await getPuniOrder(decodeURIComponent(code), reveal);
    if (!data) return NextResponse.json({ ok: false, error: "Không tìm thấy đơn." }, { status: 404 });
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return puniError(e);
  }
}
