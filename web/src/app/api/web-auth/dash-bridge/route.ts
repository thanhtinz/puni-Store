import { NextRequest, NextResponse } from "next/server";
import { ACTIVITY_COOKIE, getActivitySessionFromToken } from "@/lib/discord-activity";
import {
  DASH_COOKIE, DASH_ORIGIN, dashCookieOptions, dashOwnerGate, makeDashCookieValue,
  parseDashAdmins, touchDashAdminLogin,
} from "@/lib/discord-dash";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * CẦU PHIÊN WEB -> DASH CHỦ SHOP (Tín lệnh 2026-12-01 20:28:
 * một phiên cho cả 4 khu): người đã đăng nhập web bằng Discord
 * (phiên Activity via="web") vào /tinklh KHÔNG phải đăng nhập
 * dash riêng nữa. Route này kiểm lại TỪ ĐẦU, fail-closed đúng
 * chuẩn cổng dash hiện hành:
 *  - phiên web phải hợp lệ + via="web" + KHÔNG phải phiên
 *    Google (khu chủ shop gắn chặt danh tính Discord);
 *  - công tắc dash phải đang bật (discord_dash_enabled);
 *  - Discord ID phải qua dashOwnerGate (super-admin cố định
 *    hoặc danh sách admin phụ) — đọc TƯƠI từ Settings.
 * Đủ điều kiện mới cấp cookie dash (makeDashCookieValue — đúng
 * định dạng phiên dash hiện hành; phiên dash cũ cấp qua OAuth
 * vẫn sống song song tới khi hết hạn tự nhiên). Không đủ ->
 * về trang đăng nhập dash với thông báo lỗi như luồng thường.
 */
export async function GET(req: NextRequest) {
  const fail = (msg: string) =>
    NextResponse.redirect(new URL(`/login?err=${encodeURIComponent(msg)}`, DASH_ORIGIN));

  const token = req.cookies.get(ACTIVITY_COOKIE)?.value;
  const session = await getActivitySessionFromToken(token);
  if (!session || session.via !== "web") {
    return fail("Chưa có phiên web — hãy đăng nhập bằng Discord trước.");
  }
  if (session.provider === "google") {
    return fail("Khu chủ shop yêu cầu đăng nhập bằng Discord — phiên Google chỉ dùng ở mức khách.");
  }
  const s = await getSettings();
  if (s.discord_dash_enabled !== "1") return fail("Dashboard đang tắt.");
  const gate = dashOwnerGate(parseDashAdmins(s.discord_dash_admins), session.discordId);
  if (!gate.allowed) {
    return fail("Tài khoản Discord của bạn không nằm trong danh sách quản lý của khu này.");
  }
  await touchDashAdminLogin(session.discordId).catch(() => {});
  const res = NextResponse.redirect(new URL("/tinklh", DASH_ORIGIN));
  res.cookies.set(DASH_COOKIE, await makeDashCookieValue(session.discordId, session.username), dashCookieOptions);
  return res;
}
