import { NextRequest, NextResponse } from "next/server";
import { listPuniUserTickets } from "@/lib/puni-store-db";
import { getSettings } from "@/lib/settings";
import { requireWebShopUser } from "../shop/_guard";
import { puniUserError, puniUserNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/tickets — màn "Ticket của tôi" ở cửa WEB
 * (Tín bắt lỗi 2026-12-01 21:10: mục này từng mở nhầm màn Bài
 * viết và hướng dẫn). Danh sách DiscordTicket THẬT của chính
 * khách (số/loại/trạng thái/thời gian + link kênh) đọc qua
 * listPuniUserTickets; Discord ID chỉ lấy từ phiên.
 * CHỈ cửa web (requireWebShopUser — cùng cổng với shop): màn này
 * là bề mặt của burger web; Mini App không có mục "Ticket của
 * tôi" riêng (giữ nguyên luồng cũ).
 */
export async function GET(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const [tickets, settings] = await Promise.all([
      listPuniUserTickets(gate.user.discordId),
      getSettings().catch(() => null),
    ]);
    return NextResponse.json({
      ok: true,
      tickets,
      supportEmail: settings?.support_email || "",
      inviteUrl: (settings?.discord_invite_url || "").trim(),
    });
  } catch (e) {
    return puniUserError(e);
  }
}
