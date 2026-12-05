import { NextRequest, NextResponse } from "next/server";
import { setPuniCouponActive } from "@/lib/puni-store-db";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../../_guard";
import { puniError, puniNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/** POST: bật/tắt 1 mã giảm giá của bot Puni Store. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const body = await readJsonBody(req);
  if (!body || typeof body.id !== "string" || typeof body.active !== "boolean") return badRequest("Thiếu id/active.");
  try {
    await setPuniCouponActive(body.id, body.active);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return puniError(e);
  }
}
