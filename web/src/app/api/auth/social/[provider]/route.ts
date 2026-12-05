import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSiteUrl } from "@/lib/settings";
import { isSocialProvider, getSocialConfig, socialAuthorizeUrl, socialRedirectUri, SOCIAL_LABEL } from "@/lib/social-login";
import { randomKey } from "@/lib/format";
import { authPopupUrl, safeNextPath } from "@/lib/auth-popup";

export const dynamic = "force-dynamic";

/** Bắt đầu đăng nhập mạng xã hội: kiểm cấu hình -> đặt cookie state
 *  chống giả mạo -> chuyển sang trang ủy quyền của nhà cung cấp.
 *  Cơ chế popup (2026-11-23): lỗi quay về trang chủ mở popup Đăng nhập;
 *  đích "next" (nếu hợp lệ) được giữ trong cookie riêng để callback
 *  đưa khách về đúng trang sau khi đăng nhập xong. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  // Redirect nội bộ phải dựng từ site_url cấu hình (req.url sau reverse
  // proxy là localhost:3000 — trình duyệt khách sẽ hỏng).
  const site = await getSiteUrl();
  if (!isSocialProvider(provider)) return NextResponse.redirect(new URL(authPopupUrl("login"), site));
  const cfg = await getSocialConfig(provider);
  if (!cfg.configured) {
    return NextResponse.redirect(new URL(authPopupUrl("login", { err: `Đăng nhập bằng ${SOCIAL_LABEL[provider]} chưa được bật.` }), site));
  }
  const state = randomKey(24);
  const jar = await cookies();
  jar.set("social_state", `${provider}.${state}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/social",
    maxAge: 600,
  });
  const next = safeNextPath(req.nextUrl.searchParams.get("next"));
  if (next) {
    jar.set("social_next", next, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/auth/social",
      maxAge: 600,
    });
  }
  return NextResponse.redirect(socialAuthorizeUrl(provider, cfg, socialRedirectUri(site, provider), state));
}
