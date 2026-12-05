import { NextRequest, NextResponse } from "next/server";
import { cancelPuniOrderBySelf } from "@/lib/puni-store-db";
import { requireActivityUser } from "../../../_guard";
import { puniUserError, puniUserNotConfigured } from "../../../_shared";

export const dynamic = "force-dynamic";

/**
 * Khách TỰ HUỶ đơn chưa thanh toán trong Mini App /user (Đợt A
 * mục 3+4, Tín lệnh 2026-11-30 19:04 EST):
 *  POST /api/activity/user/order/[code]/cancel — huỷ đơn của
 *       CHÍNH khách mang phiên qua ĐÚNG lõi huỷ dùng chung với
 *       đường staff (cancelPuniOrderBySelf -> lõi transaction:
 *       CAS AWAITING_PAYMENT -> CANCELED + nhả kho RESERVED +
 *       thả coupon + hoàn slot/lượt Stock Sale). Chủ đơn chỉ
 *       lấy từ phiên — body không mang gì. Đơn của người khác /
 *       không tồn tại / sai định dạng mã -> 404 như nhau (không
 *       lộ việc đơn có tồn tại); đơn đã đổi trạng thái -> 400
 *       kèm lý do, không đổi gì (fail-closed).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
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
    const canceled = await cancelPuniOrderBySelf(gate.user.discordId, clean);
    return NextResponse.json({ ok: true, order: canceled });
  } catch (e) {
    if (e instanceof Error && e.message === "Không tìm thấy đơn.") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    return puniUserError(e);
  }
}
