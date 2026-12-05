import { NextRequest, NextResponse } from "next/server";
import { fetchSocialProfile, getSocialConfig, resolveSocialUser } from "@/lib/social-login";
import {
  ACTIVITY_COOKIE, WEB_SESSION_TTL_MS, createWebActivitySession,
} from "@/lib/discord-activity";
import { DASH_ORIGIN } from "@/lib/discord-dash";
import { GOOGLE_STATE_COOKIE, googleWebRedirectUri } from "@/lib/web-auth";
import { writeAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Callback đăng nhập GOOGLE cho cửa web: khớp state cookie ->
 * đổi code lấy hồ sơ (lib/social-login dùng chung) -> ánh xạ về
 * TÀI KHOẢN WEB của shop (resolveSocialUser: khớp googleId ->
 * khớp email đã xác thực -> tạo mới; tài khoản bị khoá bị chặn
 * trong lib) -> cấp PHIÊN WEB mức khách: token Activity mang
 * id = "g<id tài khoản web>", pid = "google", tgt = "user",
 * via = "web". Phiên này mua hàng web như phiên Discord ở mức
 * khách (đơn gắn với danh tính "g<id>" — xem lib/puni-store-db:
 * đơn web tra theo userId chuỗi); các khu gắn chặt Discord
 * (staff/admin/tinklh + Mini App) KHÔNG nhận phiên Google —
 * cổng các khu đó kiểm provider và yêu cầu đăng nhập Discord.
 */
export async function GET(req: NextRequest) {
  const back = (qs: string) => {
    const res = NextResponse.redirect(new URL(`/profile${qs}`, DASH_ORIGIN));
    res.cookies.delete(GOOGLE_STATE_COOKIE);
    return res;
  };
  const url = req.nextUrl;
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const saved = req.cookies.get(GOOGLE_STATE_COOKIE)?.value || "";
  const savedState = saved.split(":")[0];
  if (!code || !state || !savedState || state !== savedState) {
    return back("?err=login_failed");
  }
  const cfg = await getSocialConfig("google");
  if (!cfg.configured) return back("?err=not_configured");
  try {
    const profile = await fetchSocialProfile("google", cfg, code, googleWebRedirectUri());
    const { user } = await resolveSocialUser("google", profile);
    const shadowId = `g${user.id}`;
    const displayName = String(user.name || profile.name || user.username || "Khách Google");
    const { token } = await createWebActivitySession(shadowId, displayName, "user", "google");
    await writeAudit({
      actorId: null,
      actorName: `google:${shadowId}`,
      role: "WEB_USER",
      action: "web.login.google",
      targetType: "web_surface",
      targetId: "user",
      detail: `Đăng nhập cửa web bằng Google (${displayName})`,
      ip: "",
    }).catch(() => {});
    const res = back("");
    res.cookies.set(ACTIVITY_COOKIE, token, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(WEB_SESSION_TTL_MS / 1000),
    });
    return res;
  } catch {
    return back("?err=login_failed");
  }
}
