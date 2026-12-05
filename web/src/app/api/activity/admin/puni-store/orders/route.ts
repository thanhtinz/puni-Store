import { NextRequest, NextResponse } from "next/server";
import { listPuniOrders } from "@/lib/puni-store-db";
import { requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../_shared";

/** GET: đơn hàng gần nhất của bot Puni Store (không kèm dữ liệu giao). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  try {
    const orders = await listPuniOrders(50);
    return NextResponse.json({ ok: true, orders });
  } catch (e) {
    return puniError(e);
  }
}
