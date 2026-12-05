import { NextRequest, NextResponse } from "next/server";
import { getActivitySession } from "@/lib/discord-activity";

/**
 * Cổng RIÊNG cho /api/activity/user/shop/* (MUA TRỰC TIẾP trên
 * web — Tín lệnh 2026-12-01): ngoài phiên Activity hợp lệ như
 * mặt khách thường (requireActivityUser), phiên BẮT BUỘC được
 * cấp qua CỬA WEB (via = "web" — đăng nhập Discord OAuth trên
 * trình duyệt). Phiên Mini App (không có via) gọi vào = 403
 * fail-closed: trong Discord/bot, mua hàng CHỈ qua mở ticket,
 * không mua trực tiếp — ranh giới này giữ ở tầng server chứ
 * không chỉ ẩn nút ở giao diện. Discord ID chỉ lấy từ phiên.
 */
export type WebShopUser = { discordId: string; username: string };

/** PHIÊN WEB TUỲ CHỌN cho các API ĐỌC CÔNG KHAI (tái cấu trúc
 *  2026-12-03: trang chủ = cửa hàng chính — khách CHƯA đăng
 *  nhập xem được lưới sản phẩm + decor ngay trên punistore.com).
 *  Trả user khi có phiên web hợp lệ, null khi khách vãng lai —
 *  KHÔNG bao giờ trả lỗi. Chỉ dùng cho route ĐỌC thuần
 *  (catalog, decor); mọi route mua/thanh toán/đánh giá vẫn qua
 *  requireWebShopUser fail-closed như cũ. */
export async function optionalWebShopUser(req: NextRequest): Promise<WebShopUser | null> {
  try {
    const session = await getActivitySession(req);
    if (!session || session.via !== "web") return null;
    return { discordId: session.discordId, username: session.username };
  } catch {
    return null;
  }
}

export async function requireWebShopUser(
  req: NextRequest,
): Promise<{ ok: true; user: WebShopUser } | { ok: false; res: NextResponse }> {
  const session = await getActivitySession(req);
  if (!session) {
    return { ok: false, res: NextResponse.json({ ok: false, error: "no_session" }, { status: 401 }) };
  }
  if (session.via !== "web") {
    return { ok: false, res: NextResponse.json({ ok: false, error: "web_door_required" }, { status: 403 }) };
  }
  return { ok: true, user: { discordId: session.discordId, username: session.username } };
}
