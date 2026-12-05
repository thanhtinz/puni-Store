import { NextRequest, NextResponse } from "next/server";
import { getActivitySession } from "@/lib/discord-activity";

/**
 * Lớp cổng DÙNG CHUNG cho mọi route /api/activity/user/* (Mini App
 * NGƯỜI DÙNG, mở bằng lệnh /user — Tín lệnh 2026-11-30): chỉ cần
 * PHIÊN Activity hợp lệ (cookie activity_session hoặc Bearer, chữ
 * ký HMAC kiểm ở lib/discord-activity) — KHÔNG kiểm allowlist
 * admin như /api/activity/admin/*. Không có phiên = 401.
 *
 * Discord ID dùng cho mọi truy vấn dữ liệu CHỈ lấy từ phiên đã xác
 * thực ở đây (session.discordId), tuyệt đối không nhận ID từ
 * query/body phía client — đó là lớp khoá dữ liệu cá nhân của mặt
 * khách (user A không đọc được dữ liệu user B).
 */
export type ActivityUser = { discordId: string; username: string };

/**
 * Chặn CỬA WEB (phiên via="web") khỏi các tính năng CHỈ dành cho
 * Mini App trong Discord — cùng khuôn staff-ratings (đánh giá
 * nhân viên). Trả về response 403 miniapp_only nếu là phiên web,
 * null nếu được đi tiếp. Đặt ở _guard dùng chung vì route.ts
 * không được export hàm phụ (Next.js Route export hợp lệ chỉ gồm
 * các HTTP handler + config).
 */
export async function blockWebDoor(req: NextRequest): Promise<NextResponse | null> {
  const session = await getActivitySession(req).catch(() => null);
  if (session?.via === "web") {
    return NextResponse.json({ ok: false, error: "miniapp_only" }, { status: 403 });
  }
  return null;
}

export async function requireActivityUser(
  req: NextRequest,
): Promise<{ ok: true; user: ActivityUser } | { ok: false; res: NextResponse }> {
  const session = await getActivitySession(req);
  if (!session) {
    return { ok: false, res: NextResponse.json({ ok: false, error: "no_session" }, { status: 401 }) };
  }
  return { ok: true, user: { discordId: session.discordId, username: session.username } };
}
