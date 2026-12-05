import { NextRequest, NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import {
  DASH_COOKIE, DASH_ORIGIN, DASH_STATE_COOKIE, dashCookieOptions, dashOwnerGate, parseDashAdmins,
  exchangeDiscordCode, fetchDiscordIdentity, makeDashCookieValue, touchDashAdminLogin,
} from "@/lib/discord-dash";
import { ACTIVITY_COOKIE, WEB_SESSION_TTL_MS, createWebActivitySession } from "@/lib/discord-activity";
import { WEB_STATE_COOKIE, parseWebStateCookie, webSurfaceGate } from "@/lib/web-auth";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Callback OAuth: kiểm state → đổi code → lấy danh tính Discord →
 *  kiểm cổng CHỦ SHOP (Phase F: chỉ super-admin). Không phải chủ shop
 *  (kể cả admin phụ trong allowlist): ghi audit dash.login.denied rồi
 *  sang /denied, KHÔNG cấp cookie phiên. Hợp lệ: cập nhật lastLoginAt,
 *  đặt cookie phiên, audit dash.login, về trang chủ. */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  // Redirect tuyệt đối LUÔN về DASH_ORIGIN — origin của req.url sau
  // reverse proxy là localhost nội bộ, trình duyệt sẽ bị trỏ sai.
  const fail = (text: string) =>
    NextResponse.redirect(new URL(`/login?err=${encodeURIComponent(text)}`, DASH_ORIGIN));

  /* NHÁNH CỬA WEB (Tín lệnh 2026-12-01 — xem lib/web-auth): luồng
   * đăng nhập cho /user /staff /admin bản web dùng CHUNG redirect
   * URI này. Chỉ rẽ nhánh khi cookie state RIÊNG của luồng web
   * khớp state trên URL; mọi trường hợp còn lại (không cookie web,
   * state không khớp) rơi xuống luồng dashboard ở dưới NGUYÊN VẸN
   * như trước — luồng dash không đổi một hành vi nào. */
  const webState = parseWebStateCookie(req.cookies.get(WEB_STATE_COOKIE)?.value);
  if (webState && url.searchParams.get("state") && url.searchParams.get("state") === webState.state) {
    const surface = webState.surface;
    const back = (qs: string) => {
      const res = NextResponse.redirect(new URL(`/${surface}${qs}`, DASH_ORIGIN));
      res.cookies.delete(WEB_STATE_COOKIE);
      return res;
    };
    const ws = await getSettings();
    const wsecret = ws.discord_dash_oauth_secret || "";
    if (!wsecret) return back("?err=not_configured");
    const wcode = url.searchParams.get("code") || "";
    if (!wcode) return back("?err=login_failed");
    const wAccess = await exchangeDiscordCode(wcode, wsecret);
    if (!wAccess) return back("?err=login_failed");
    const wIdentity = await fetchDiscordIdentity(wAccess);
    if (!wIdentity) return back("?err=login_failed");
    const gate = await webSurfaceGate(surface, wIdentity.id);
    if (!gate.allowed) {
      await writeAudit({
        actorId: null,
        actorName: `discord:${wIdentity.id}`,
        role: "WEB_DENIED",
        action: "web.login.denied",
        targetType: "web_surface",
        targetId: surface,
        detail: `Discord ${wIdentity.username} (${wIdentity.id}) đăng nhập web /${surface} nhưng không đủ vai (${gate.reason || "denied"})`,
        ip: "",
      }).catch(() => {});
      return back("?denied=1");
    }
    const { token } = await createWebActivitySession(wIdentity.id, wIdentity.username, surface);
    await writeAudit({
      actorId: null,
      actorName: `discord:${wIdentity.id}`,
      role: "WEB_USER",
      action: "web.login",
      targetType: "web_surface",
      targetId: surface,
      detail: `Đăng nhập cửa web /${surface} (${wIdentity.username})`,
      ip: "",
    }).catch(() => {});
    const res = NextResponse.redirect(new URL(`/${surface}`, DASH_ORIGIN));
    res.cookies.set(ACTIVITY_COOKIE, token, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(WEB_SESSION_TTL_MS / 1000),
    });
    res.cookies.delete(WEB_STATE_COOKIE);
    return res;
  }

  const s = await getSettings();
  if (s.discord_dash_enabled !== "1") return fail("Dashboard đang tắt.");
  const secret = s.discord_dash_oauth_secret || "";
  if (!secret) return fail("Dashboard chưa được cấu hình OAuth.");

  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const stateCookie = req.cookies.get(DASH_STATE_COOKIE)?.value || "";
  if (!code || !state || !stateCookie || state !== stateCookie) {
    return fail("Phiên đăng nhập không hợp lệ hoặc đã hết hạn — hãy thử lại.");
  }

  const accessToken = await exchangeDiscordCode(code, secret);
  if (!accessToken) return fail("Không đổi được mã đăng nhập với Discord — hãy thử lại.");
  const identity = await fetchDiscordIdentity(accessToken);
  if (!identity) return fail("Không đọc được danh tính Discord — hãy thử lại.");

  const gate = dashOwnerGate(parseDashAdmins(s.discord_dash_admins), identity.id);
  if (!gate.allowed) {
    await writeAudit({
      actorId: null,
      actorName: `discord:${identity.id}`,
      role: "DASH_DENIED",
      action: "dash.login.denied",
      targetType: "dashboard",
      targetId: null,
      detail: gate.inAllowlist
        ? `Discord ${identity.username} (${identity.id}) là admin phụ — trang chủ shop chỉ dành cho chủ shop, admin phụ dùng Mini App admin`
        : `Discord ${identity.username} (${identity.id}) đăng nhập trang chủ shop nhưng không có quyền`,
      ip: "",
    }).catch(() => {});
    const res = NextResponse.redirect(new URL("/denied", DASH_ORIGIN));
    res.cookies.delete(DASH_STATE_COOKIE);
    return res;
  }
  const access = gate;

  await touchDashAdminLogin(identity.id).catch(() => {});
  let actorId: number | null = null;
  try {
    const u = await prisma.user.findUnique({ where: { username: `dc_${identity.id}` }, select: { id: true } });
    actorId = u?.id ?? null;
  } catch { /* bỏ qua */ }
  await writeAudit({
    actorId,
    actorName: `discord:${identity.id}`,
    role: access.isSuper ? "DASH_SUPER" : "DASH_ADMIN",
    action: "dash.login",
    targetType: "dashboard",
    targetId: null,
    detail: `Đăng nhập dashboard quản lý bot (${identity.username})`,
    ip: "",
  }).catch(() => {});

  const res = NextResponse.redirect(new URL("/", DASH_ORIGIN));
  res.cookies.set(DASH_COOKIE, await makeDashCookieValue(identity.id, identity.username), dashCookieOptions);
  res.cookies.delete(DASH_STATE_COOKIE);
  return res;
}
