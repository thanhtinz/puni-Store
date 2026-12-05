import { NextRequest, NextResponse } from "next/server";
import { upsertActivityReseller } from "@/lib/activity-admin";
import { badRequest, readJsonBody, requireActivityAdmin } from "../../_guard";

/** POST /api/activity/admin/resellers/save { discordId, percent?,
 *  mode? } — thêm reseller mới (chọn KIỂU GIẢM qua mode: "GLOBAL"
 *  | "PER_PRODUCT", thiếu = GLOBAL) hoặc sửa % giảm TOÀN CỤC
 *  (0–90) / đổi kiểu giảm của reseller đã có. Mode lạ bị chặn ở
 *  lib (fail-closed). Validate + audit ở lib. */
export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const body = await readJsonBody(req);
  if (!body) return badRequest("Body JSON không hợp lệ.");
  const r = await upsertActivityReseller(gate.admin, body);
  if (!r.ok) return badRequest(r.error);
  return NextResponse.json({ ok: true, ...r.data });
}
