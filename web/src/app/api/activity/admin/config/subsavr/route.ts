import { NextRequest, NextResponse } from "next/server";
import { getActivitySubsavrConfig } from "@/lib/activity-admin";
import { requireActivitySuper } from "../../_guard";

/** GET /api/activity/admin/config/subsavr — ĐỌC trạng thái nhà
 *  cung cấp SubSavr (Phase B2): công tắc, markup, URL API, cờ
 *  đã-điền của API key/webhook secret (KHÔNG trả giá trị thô),
 *  lastSyncAt, số sản phẩm/gói, số dư EUR khi đã có key (lỗi thì
 *  báo gọn trong status.balanceError). CHỈ super-admin.
 *  Từ Phase H (Tín lệnh 2026-11-28 12:38): cấu hình nhà cung cấp
 *  nằm Ở WEB (store.puni.bot → Nhà cung cấp, dùng chung lõi
 *  saveActivitySubsavrConfig/syncActivitySubsavr) — endpoint GHI
 *  phía Mini App đã bỏ (POST = 405); ở đây chỉ còn đường ĐỌC. */
export async function GET(req: NextRequest) {
  const gate = await requireActivitySuper(req);
  if (!gate.ok) return gate.res;
  const config = await getActivitySubsavrConfig();
  return NextResponse.json({ ok: true, config });
}
