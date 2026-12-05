import { prisma } from "./db";
import { getSettings } from "./settings";
import { hashPassword } from "./password";
import { randomKey } from "./format";

/**
 * ĐĂNG NHẬP MẠNG XÃ HỘI QUA OAuth: CHỈ Google và Facebook (lệnh Tín
 * 2026-11-20 — đăng nhập Discord và Telegram đã gỡ hẳn), mỗi hãng
 * dùng OAuth của ứng dụng RIÊNG của hãng đó. Cấu hình gom MỘT CHỖ ở
 * Admin → Bảo mật (bộ social_<provider>_*), cùng nhà với các cấu
 * hình đăng nhập khác.
 *
 * Luồng: web -> authorize URL của nhà cung cấp (kèm state chống giả
 * mạo, state nằm trong cookie httpOnly) -> callback đổi code lấy hồ
 * sơ -> resolveSocialUser: (1) tài khoản đã gắn ID nhà cung cấp,
 * (2) tài khoản có cùng email đã xác thực -> tự gắn liên kết,
 * (3) tạo tài khoản mới (email coi như đã xác thực khi nhà cung cấp
 * xác nhận). Phiên đăng nhập do route tạo (2FA vẫn áp dụng như các
 * luồng đăng nhập khác, tài khoản bị khoá vẫn bị chặn).
 */

export type SocialProvider = "google" | "facebook";
export const SOCIAL_PROVIDERS: SocialProvider[] = ["google", "facebook"];
export const SOCIAL_LABEL: Record<SocialProvider, string> = {
  google: "Google",
  facebook: "Facebook",
};

export function isSocialProvider(x: string): x is SocialProvider {
  return (SOCIAL_PROVIDERS as string[]).includes(x);
}

export type SocialConfig = { enabled: boolean; clientId: string; clientSecret: string; configured: boolean };

export function socialConfig(settings: Record<string, string>, provider: SocialProvider): SocialConfig {
  const enabled = settings[`social_${provider}_enabled`] === "1";
  const clientId = (settings[`social_${provider}_client_id`] || "").trim();
  const clientSecret = (settings[`social_${provider}_client_secret`] || "").trim();
  return { enabled, clientId, clientSecret, configured: enabled && !!clientId && !!clientSecret };
}

export async function getSocialConfig(provider: SocialProvider): Promise<SocialConfig> {
  return socialConfig(await getSettings(), provider);
}

/** Các nhà cung cấp đang bật + đủ cấu hình (để trang đăng nhập hiện nút). */
export async function enabledSocialProviders(): Promise<SocialProvider[]> {
  const s = await getSettings();
  return SOCIAL_PROVIDERS.filter((p) => socialConfig(s, p).configured);
}

export function socialRedirectUri(siteUrl: string, provider: SocialProvider): string {
  return `${siteUrl.replace(/\/+$/, "")}/api/auth/social/${provider}/callback`;
}

export function socialAuthorizeUrl(provider: SocialProvider, cfg: SocialConfig, redirectUri: string, state: string): string {
  const q = new URLSearchParams();
  if (provider === "google") {
    q.set("client_id", cfg.clientId);
    q.set("redirect_uri", redirectUri);
    q.set("response_type", "code");
    q.set("scope", "openid email profile");
    q.set("state", state);
    q.set("prompt", "select_account");
    return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
  }
  // facebook
  q.set("client_id", cfg.clientId);
  q.set("redirect_uri", redirectUri);
  q.set("scope", "email,public_profile");
  q.set("state", state);
  return `https://www.facebook.com/v19.0/dialog/oauth?${q.toString()}`;
}

export type SocialProfile = {
  providerUserId: string;
  email: string | null;
  emailVerified: boolean;
  name: string;
};

async function fetchJson(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(`provider_http_${res.status}`);
  return json;
}

/** Đổi code lấy hồ sơ người dùng từ nhà cung cấp. Ném lỗi khi nhà
 *  cung cấp từ chối (code sai/hết hạn) — route dịch thành thông báo. */
export async function fetchSocialProfile(provider: SocialProvider, cfg: SocialConfig, code: string, redirectUri: string): Promise<SocialProfile> {
  if (provider === "google") {
    const tok = await fetchJson("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: "authorization_code", code, redirect_uri: redirectUri }).toString(),
    });
    if (!tok.access_token) throw new Error("provider_token");
    const me = await fetchJson("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    });
    if (!me.sub) throw new Error("provider_profile");
    return { providerUserId: String(me.sub), email: me.email ? String(me.email).toLowerCase() : null, emailVerified: me.email_verified === true, name: String(me.name || "") };
  }
  if (provider === "facebook") {
    const q = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: redirectUri, code });
    const tok = await fetchJson(`https://graph.facebook.com/v19.0/oauth/access_token?${q.toString()}`, {});
    if (!tok.access_token) throw new Error("provider_token");
    const me = await fetchJson(`https://graph.facebook.com/v19.0/me?fields=id,name,email&access_token=${encodeURIComponent(tok.access_token)}`, {});
    if (!me.id) throw new Error("provider_profile");
    // Facebook chỉ trả email khi email đã xác nhận trên tài khoản FB.
    return { providerUserId: String(me.id), email: me.email ? String(me.email).toLowerCase() : null, emailVerified: !!me.email, name: String(me.name || "") };
  }
  throw new Error("provider_unknown");
}

const idColumn = (provider: SocialProvider) => (provider === "google" ? "googleId" : "facebookId") as "googleId" | "facebookId";

async function uniqueUsername(base: string): Promise<string> {
  const clean = base.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 40) || "user";
  let candidate = clean;
  for (let i = 0; i < 8; i++) {
    const exists = await prisma.user.findUnique({ where: { username: candidate }, select: { id: true } });
    if (!exists) return candidate;
    candidate = `${clean.slice(0, 34)}_${randomKey(5).toLowerCase()}`;
  }
  return `u_${randomKey(10).toLowerCase()}`;
}

/**
 * Tìm/tạo tài khoản web cho một hồ sơ mạng xã hội. Thứ tự: ID nhà
 * cung cấp đã gắn -> email đã xác thực trùng tài khoản có sẵn -> tạo
 * mới. Tài khoản BANNED bị chặn ở đây (lớp máy chủ, route không cần
 * kiểm lại). Email KHÔNG được nhà cung cấp xác thực thì không dùng
 * để khớp tài khoản cũ (chống chiếm tài khoản qua email giả).
 */
export async function resolveSocialUser(provider: SocialProvider, profile: SocialProfile): Promise<{ user: any; created: boolean }> {
  const col = idColumn(provider);
  const byId = await prisma.user.findUnique({ where: { [col]: profile.providerUserId } as any });
  if (byId) {
    if (byId.status === "BANNED") throw new Error("banned");
    return { user: byId, created: false };
  }
  if (profile.email && profile.emailVerified) {
    const byEmail = await prisma.user.findUnique({ where: { email: profile.email } });
    if (byEmail) {
      if (byEmail.status === "BANNED") throw new Error("banned");
      const linked = await prisma.user.update({ where: { id: byEmail.id }, data: { [col]: profile.providerUserId } as any }).catch(() => byEmail);
      return { user: linked, created: false };
    }
  }
  if (!profile.email) throw new Error("no_email");
  // Email đã thuộc về một tài khoản khác mà nhà cung cấp CHƯA xác
  // thực email này: không khớp, không tạo trùng (email là duy nhất)
  // — khách dùng tài khoản web sẵn có của mình để đăng nhập.
  const emailTaken = await prisma.user.findUnique({ where: { email: profile.email }, select: { id: true } });
  if (emailTaken) throw new Error("email_conflict");
  const username = provider === "facebook"
    ? await uniqueUsername(`fb_${profile.providerUserId}`)
    : await uniqueUsername(profile.email.split("@")[0]);
  const user = await prisma.user.create({
    data: {
      username,
      email: profile.email,
      fullName: profile.name || username,
      passwordHash: await hashPassword(randomKey(24)),
      apiKey: randomKey(32),
      depositCode: randomKey(6).toUpperCase(),
      refCode: randomKey(8).toUpperCase(),
      emailVerified: profile.emailVerified,
      [col]: profile.providerUserId,
    } as any,
  });
  return { user, created: true };
}
