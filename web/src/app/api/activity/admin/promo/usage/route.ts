import { NextRequest, NextResponse } from "next/server";
import { listActivityDiscordCodeUsage } from "@/lib/activity-admin";
import { requireActivityAdmin } from "../../_guard";

/** GET /api/activity/admin/promo/usage — tab Lịch sử của trang Mã
 *  giảm giá: các đơn gần nhất đã dùng mã thuộc kho DISCORD (đọc từ
 *  promoCode/promoDiscount đã lưu trên đơn). Chỉ xem, quyền allowlist. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const data = await listActivityDiscordCodeUsage(50);
  return NextResponse.json({ ok: true, ...data });
}
