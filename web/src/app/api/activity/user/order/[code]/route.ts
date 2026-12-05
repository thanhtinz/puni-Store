import { NextRequest, NextResponse } from "next/server";
import { getPuniSelfOrder } from "@/lib/puni-store-db";
import { requireActivityUser } from "../../_guard";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/order/[code] — chi tiết 1 đơn của CHÍNH
 * khách mang phiên, đủ thông tin thay ảnh hoá đơn (trạng thái,
 * sản phẩm/gói, tiền, phương thức + trạng thái thanh toán, thời
 * gian; đơn đã giao kèm NỘI DUNG ĐÃ GIAO đã giải mã cho chính chủ
 * đơn — Tín chốt 2026-11-30: bỏ ảnh hoá đơn DM, khách xem trong
 * /user). Lib lọc cả mã đơn lẫn chủ đơn: mã đơn của người khác
 * (hoặc mã không tồn tại / sai định dạng) đều trả 404 not_found
 * như nhau — không lộ việc đơn có tồn tại hay không.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  const { code } = await params;
  const clean = (code || "").trim().toUpperCase();
  if (!/^PUNI\d{6,}$/.test(clean)) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }
  try {
    const detail = await getPuniSelfOrder(gate.user.discordId, clean);
    if (!detail) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...detail });
  } catch (e) {
    return puniUserError(e);
  }
}
