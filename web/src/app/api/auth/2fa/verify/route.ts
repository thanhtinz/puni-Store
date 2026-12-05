import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getPending2fa, clearPending2fa, createSession } from "@/lib/auth";
import { verifyLoginCode } from "@/lib/twofa";
import { recordLoginEvent } from "@/lib/login-events";
import { clientIp, rateLimitCount, rateLimitCountShared, rateLimitExceeded, rateLimitExceededShared } from "@/lib/rate-limit";
import { safeNextPath } from "@/lib/auth-popup";

/** Bước 2 của đăng nhập: kiểm mã TOTP / mã dự phòng từ cookie chờ (hạn 10 phút).
 *  Đúng mã mới tạo phiên thật + ghi LoginEvent thành công.
 *  Giới hạn tần suất CHỈ ĐẾM LẦN NHẬP SAI: tích luỹ đủ 10 lần sai / 10 phút /
 *  tài khoản+IP thì trả 429 nhưng GIỮ phiên chờ (hết cửa sổ là thử lại được,
 *  không bắt đăng nhập lại từ đầu); lần nhập đúng không tốn quota. Bộ đếm
 *  dùng chung lỗi hạ tầng thì lùi về bộ đếm bộ nhớ trong tiến trình — các
 *  lớp bảo vệ còn lại: đếm lần sai ở bộ nhớ + ghi LoginEvent từng lần thử. */
export async function POST(req: NextRequest) {
  const pending = await getPending2fa();
  if (!pending) return NextResponse.json({ ok: false, error: "Phiên xác thực đã hết hạn, vui lòng đăng nhập lại" }, { status: 401 });
  const ip = clientIp(req.headers);
  const ua = req.headers.get("user-agent") || "";
  const rlKey = `2fa|${pending.id}|${ip}`;
  const RL_LIMIT = 10;
  const RL_WINDOW = 10 * 60 * 1000;
  // Bước kiểm này chỉ ĐỌC bộ đếm (chưa ghi hit): shared trả null khi lỗi hạ
  // tầng -> dùng kết quả bộ đếm local thay vì chặn cứng.
  const localFails = rateLimitCount(rlKey, RL_WINDOW);
  const sharedFails = await rateLimitCountShared(rlKey, RL_WINDOW);
  if (Math.max(localFails, sharedFails ?? 0) >= RL_LIMIT) {
    return NextResponse.json({ ok: false, error: "Nhập sai quá nhiều lần, vui lòng đợi ít phút rồi thử lại" }, { status: 429 });
  }
  const body = await req.json().catch(() => ({}));
  const code = String(body.code || "").trim();
  // Đích sau đăng nhập do popup gửi kèm (cơ chế popup 2026-11-23) —
  // chuẩn hoá chống open redirect; trống -> mặc định theo vai trò.
  const next = safeNextPath(body.next);
  const user = await prisma.user.findUnique({ where: { id: pending.id } });
  if (!user || !user.totpEnabled || user.status === "BANNED") {
    await clearPending2fa();
    return NextResponse.json({ ok: false, error: "Phiên xác thực không hợp lệ, vui lòng đăng nhập lại" }, { status: 401 });
  }
  const kind = code ? await verifyLoginCode(user, code) : null;
  if (!kind) {
    // Chỉ lần nhập SAI mới ghi hit vào cả hai bộ đếm.
    rateLimitExceeded(rlKey, RL_LIMIT, RL_WINDOW);
    await rateLimitExceededShared(rlKey, RL_LIMIT, RL_WINDOW);
    await recordLoginEvent({ userId: user.id, username: user.username, success: false, reason: "Sai mã xác thực 2FA", ip, userAgent: ua });
    return NextResponse.json({ ok: false, error: "Mã xác thực không đúng, thử lại" }, { status: 400 });
  }
  await recordLoginEvent({ userId: user.id, username: user.username, success: true, reason: kind === "totp" ? "Đăng nhập bằng mật khẩu + mã 2FA" : "Đăng nhập bằng mật khẩu + mã dự phòng 2FA", ip, userAgent: ua });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await clearPending2fa();
  await createSession({ id: user.id, role: user.role, username: user.username });
  // GĐ3: tính lại điểm rủi ro nền sau đăng nhập
  void (async () => { const { evaluateUserRisk } = await import("@/lib/risk"); await evaluateUserRisk(user.id); })();
  return NextResponse.json({ ok: true, redirect: next ?? (user.role === "ADMIN" || user.role === "STAFF" ? "/admin" : "/") });
}
