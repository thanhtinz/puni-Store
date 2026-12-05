import { NextRequest, NextResponse } from "next/server";
import { getActivitySession } from "@/lib/discord-activity";
import { getPuniDiscordIdentity, isPuniStaffRoles } from "@/lib/puni-discord-user";

/**
 * Lớp cổng DÙNG CHUNG cho mọi route /api/activity/staff/* (APP
 * NHÂN VIÊN Puni Store — Tín lệnh 2026-11-30 18:52 EST). Ba lớp
 * kiểm, fail-closed theo thứ tự:
 *  1) PHIÊN Activity hợp lệ (cookie/Bearer, HMAC ở
 *     lib/discord-activity) — không có = 401.
 *  2) Đích phiên phải là "staff" (phiên mở bằng lệnh staff, đích
 *     gắn trong token lúc tạo phiên) — phiên khách ("user") /
 *     admin / không đích = 403: mặt staff không mở bằng lệnh khác
 *     được.
 *  3) Role staff TƯƠI mỗi request qua getPuniDiscordIdentity
 *     (cache danh tính 60 giây): roles phải giao {Nhân viên
 *     1505406310311657624, Quản lý 1505406211636592780} — bị thu
 *     role là mất quyền ngay, kể cả khi phiên còn hạn.
 * Discord ID dùng cho mọi truy vấn CHỈ lấy từ phiên ở đây, tuyệt
 * đối không nhận ID từ client.
 */
export type ActivityStaff = { discordId: string; username: string };

export async function requireActivityStaff(
  req: NextRequest,
): Promise<{ ok: true; staff: ActivityStaff } | { ok: false; res: NextResponse }> {
  const session = await getActivitySession(req);
  if (!session) {
    return { ok: false, res: NextResponse.json({ ok: false, error: "no_session" }, { status: 401 }) };
  }
  if (session.target !== "staff") {
    return { ok: false, res: NextResponse.json({ ok: false, error: "not_staff_target" }, { status: 403 }) };
  }
  const identity = await getPuniDiscordIdentity(session.discordId).catch(() => null);
  if (!identity || !isPuniStaffRoles(identity.roles)) {
    return { ok: false, res: NextResponse.json({ ok: false, error: "not_staff" }, { status: 403 }) };
  }
  return { ok: true, staff: { discordId: session.discordId, username: session.username } };
}

/** Đọc body JSON của POST — body hỏng/không phải object = null. */
export async function readStaffJsonBody(req: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const v = await req.json();
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch { /* body hỏng */ }
  return null;
}
