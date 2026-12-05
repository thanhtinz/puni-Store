import { NextRequest, NextResponse } from "next/server";
import { getPuniGiveawayHistory, getPuniRunningGiveaways } from "@/lib/puni-store-db";
import { blockWebDoor, requireActivityUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../_shared";

/**
 * Giveaway CHỈ có trong Mini App (Tín lệnh 2026-12-01 21:10: cửa
 * web gỡ hẳn mục này) — phiên via="web" gọi vào bị chặn fail-closed
 * ở cả GET lẫn POST join, cùng khuôn Đánh giá nhân viên
 * (blockWebDoor ở ../_guard — route.ts không export hàm phụ được).
 * Phiên Mini App (không có via) đi qua bình thường.
 */

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/giveaways — mục Giveaway của Mini App
 * người dùng (giai đoạn 2, Tín lệnh 2026-11-30):
 *  - running: giveaway ĐANG CHẠY của server Puni Store (giải
 *    thưởng, số người thắng, hạn kết thúc, số người tham gia ghi
 *    nhận được phía server = join qua app) + trạng thái CHÍNH
 *    khách đã tham gia qua app hay chưa.
 *  - history: các đợt ĐÃ KẾT THÚC khách từng tham gia (dấu vết từ
 *    bản chụp entries của bot + join qua app) kèm cờ đã trúng.
 * Mọi dữ liệu khoá theo Discord ID của phiên — không nhận ID nào
 * từ client.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const blocked = await blockWebDoor(req);
  if (blocked) return blocked;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const [running, history] = await Promise.all([
      getPuniRunningGiveaways(gate.user.discordId),
      getPuniGiveawayHistory(gate.user.discordId),
    ]);
    return NextResponse.json({ ok: true, running, history });
  } catch (e) {
    return puniUserError(e);
  }
}
