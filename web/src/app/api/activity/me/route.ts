import { NextRequest, NextResponse } from "next/server";
import { getActivityProfile, getActivitySession, getBotDisplayName, getPendingLaunchIntent } from "@/lib/discord-activity";
import { getActivityAdmin } from "@/lib/activity-admin";

/**
 * GET /api/activity/me — hồ sơ Mini App của CHÍNH user mang phiên
 * (cookie activity_session hoặc Bearer). Số dư đọc mới từ DB tại
 * lúc gọi; không có phiên hợp lệ = 401. Trang vỏ /miniapp gọi
 * endpoint này sau khi đổi code để chứng minh phiên chạy trọn vòng.
 * Kèm isAdmin/isSuper (allowlist dashboard dùng chung) để SPA biết
 * có hiện khu Admin hay không — quyền thật vẫn kiểm ở từng endpoint
 * /api/activity/admin/* phía server.
 */
export async function GET(req: NextRequest) {
  const session = await getActivitySession(req);
  if (!session) return NextResponse.json({ ok: false, error: "no_session" }, { status: 401 });
  const profile = await getActivityProfile(session.discordId, session.username, session.target);
  const admin = await getActivityAdmin(req);
  const botName = await getBotDisplayName();
  // Intent mở app MỚI ghi sau khi phiên này được tạo (vd đang ở
  // mặt admin, user chạy /user): iframe Activity còn sống không
  // tự nạp lại trang nên không tiêu thụ được intent đó — báo
  // pendingTarget để vỏ tự nạp lại trang (bootstrap mới sẽ tiêu
  // thụ intent + gắn đích mới vào phiên). Intent cùng đích với
  // phiên hiện tại thì không báo (tránh nạp lại vô ích).
  const pending = await getPendingLaunchIntent(session.discordId);
  // Dung sai 2 giây quanh mốc tạo phiên: intent bị lệnh khác ghi
  // đè NGAY trong lúc bootstrap đang tạo phiên (sau lúc đọc để
  // gắn đích nhưng trước lúc tiêu thụ) thì createdAt có thể lệch
  // vài ms so với iat của token — vẫn phải coi là lần mở mới.
  // Intent cùng đích với phiên bị loại ở điều kiện sau nên dung
  // sai này không gây nạp lại vô ích.
  const pendingTarget =
    pending && pending.createdAt.getTime() > (session.issuedAt ?? 0) - 2000 && pending.target !== profile.intent
      ? pending.target
      : null;
  return NextResponse.json({
    ok: true,
    profile: { ...profile, botName, isAdmin: !!admin, isSuper: admin?.isSuper ?? false, pendingTarget },
  });
}
