import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSiteUrl } from "@/lib/settings";
import { isSocialProvider, getSocialConfig, fetchSocialProfile, resolveSocialUser, socialRedirectUri, SOCIAL_LABEL } from "@/lib/social-login";
import { createSession, createPending2fa } from "@/lib/auth";
import { authPopupUrl, safeNextPath } from "@/lib/auth-popup";

export const dynamic = "force-dynamic";

/** Callback OAuth: khớp state trong cookie -> đổi code lấy hồ sơ ->
 *  tìm/tạo tài khoản -> tạo phiên như đăng nhập thường (2FA vẫn áp
 *  dụng, tài khoản bị khoá vẫn bị chặn). Mọi lỗi quay về trang chủ mở
 *  popup Đăng nhập kèm thông báo (cơ chế popup 2026-11-23), không bao
 *  giờ tạo phiên nửa vời. Thành công: về đúng "next" đã giữ trong
 *  cookie lúc bắt đầu (nếu có), mặc định trang chủ. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  // Redirect nội bộ dựng từ site_url cấu hình (req.url sau reverse
  // proxy là localhost:3000 — trình duyệt khách sẽ hỏng).
  const siteBase = await getSiteUrl();
  const back = (path: string) => NextResponse.redirect(new URL(path, siteBase));
  if (!isSocialProvider(provider)) return back(authPopupUrl("login"));
  const label = SOCIAL_LABEL[provider];
  const fail = (msg: string) => back(authPopupUrl("login", { err: msg }));

  const cfg = await getSocialConfig(provider);
  if (!cfg.configured) return fail(`Đăng nhập bằng ${label} chưa được bật.`);

  const code = req.nextUrl.searchParams.get("code") || "";
  const state = req.nextUrl.searchParams.get("state") || "";
  if (req.nextUrl.searchParams.get("error") || !code || !state) {
    return fail(`Đăng nhập bằng ${label} đã bị huỷ hoặc thiếu mã xác nhận.`);
  }
  const jar = await cookies();
  const saved = jar.get("social_state")?.value || "";
  jar.delete("social_state");
  const next = safeNextPath(jar.get("social_next")?.value);
  jar.delete("social_next");
  if (saved !== `${provider}.${state}`) {
    return fail("Phiên đăng nhập đã hết hạn hoặc không hợp lệ — thử lại.");
  }

  let user: any;
  try {
    const profile = await fetchSocialProfile(provider, cfg, code, socialRedirectUri(siteBase, provider));
    user = (await resolveSocialUser(provider, profile)).user;
  } catch (e: any) {
    if (e?.message === "banned") return fail("Tài khoản đã bị khoá.");
    if (e?.message === "no_email") return fail(`Tài khoản ${label} của bạn chưa có email — bổ sung email trên ${label} rồi thử lại.`);
    if (e?.message === "email_conflict") return fail("Email này đã có tài khoản trên web — hãy đăng nhập bằng tài khoản đó.");
    return fail(`Không xác thực được với ${label} — thử lại sau ít phút.`);
  }

  if (user.totpEnabled) {
    await createPending2fa({ id: user.id, username: user.username });
    return back(authPopupUrl("2fa", { next }));
  }
  try {
    await createSession({ id: user.id, role: user.role, username: user.username });
  } catch {
    return fail("Không tạo được phiên đăng nhập — thử lại.");
  }
  return back(next ?? "/");
}
