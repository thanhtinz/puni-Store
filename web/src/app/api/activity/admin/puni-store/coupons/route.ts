import { NextRequest, NextResponse } from "next/server";
import { listPuniCoupons, savePuniCoupon } from "@/lib/puni-store-db";
import { readJsonBody, requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/** GET: danh sách mã giảm giá của bot Puni Store (kèm lượt đã dùng). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  try {
    const coupons = await listPuniCoupons();
    return NextResponse.json({ ok: true, coupons });
  } catch (e) {
    return puniError(e);
  }
}

/** POST: tạo/sửa mã giảm giá (validate đầy đủ ở lib). */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ ok: false, error: "Body không hợp lệ." }, { status: 400 });
  try {
    const saved = await savePuniCoupon(body, gate.admin.discordId);
    return NextResponse.json({ ok: true, ...saved });
  } catch (e) {
    return puniError(e);
  }
}
