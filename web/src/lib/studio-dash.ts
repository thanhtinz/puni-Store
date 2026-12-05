import { createHmac, createHash, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSettings } from "./settings";
import { DASH_APP_ID, DASH_SUPER_ADMIN_ID } from "./discord-dash";

/**
 * Discord Message Studio tại discorhook.bntshop.com — công cụ NỘI BỘ
 * của chủ shop: đăng nhập Discord OAuth qua APP SHOP (cùng client với
 * dashboard Puni, secret = setting discord_dash_oauth_secret) nhưng
 * cổng OWNER-ONLY tuyệt đối: chỉ super-admin cố định mới được cấp
 * phiên; mọi Discord id khác đều bị từ chối ở callback.
 *
 * Session = cookie ký HMAC-SHA256 (khoá dẫn xuất APP_ENC_KEY + OAuth
 * secret của app shop), httpOnly + secure, hạn 7 ngày. verify còn
 * kiểm lại discordId === super-admin (phòng thủ nhiều lớp).
 */

export const STUDIO_HOST = "discorhook.bntshop.com";
export const STUDIO_ORIGIN = `https://${STUDIO_HOST}`;
export const STUDIO_COOKIE = "sdash_session";
export const STUDIO_STATE_COOKIE = "sdash_oauth_state";
export const STUDIO_REDIRECT_URI = `https://${STUDIO_HOST}/auth/discord/callback`;
export const STUDIO_OWNER_ID = DASH_SUPER_ADMIN_ID;
const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;

export interface StudioSession {
  discordId: string;
  username: string;
}

export function studioOAuthSecret(s: Record<string, string>): string {
  return s.discord_dash_oauth_secret || "";
}

function hmacKey(keyMaterial: string): Buffer {
  return createHash("sha256").update(`studio-dash-session|${keyMaterial}`).digest();
}
function b64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function keyMaterial(s: Record<string, string>): Promise<string> {
  return `${process.env.APP_ENC_KEY || ""}|${studioOAuthSecret(s)}`;
}

export function signStudioToken(data: StudioSession, keyMaterial: string, now = Date.now()): string {
  const payload = b64url(Buffer.from(JSON.stringify({ ...data, exp: now + SESSION_TTL_MS }), "utf8"));
  const sig = b64url(createHmac("sha256", hmacKey(keyMaterial)).update(payload).digest());
  return `${payload}.${sig}`;
}

export function verifyStudioToken(token: string | null | undefined, keyMaterial: string, now = Date.now()): StudioSession | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expect = b64url(createHmac("sha256", hmacKey(keyMaterial)).update(payload).digest());
  const a = Buffer.from(sig); const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const d = JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    if (!d || typeof d.discordId !== "string" || typeof d.exp !== "number" || d.exp <= now) return null;
    if (d.discordId !== STUDIO_OWNER_ID) return null; // OWNER-ONLY: kể cả token ký đúng mà không phải chủ shop cũng vô hiệu
    return { discordId: d.discordId, username: String(d.username || "") };
  } catch { return null; }
}

export async function getStudioSession(): Promise<StudioSession | null> {
  const s = await getSettings();
  if (!studioOAuthSecret(s)) return null;
  const store = await cookies();
  return verifyStudioToken(store.get(STUDIO_COOKIE)?.value, await keyMaterial(s));
}

export async function requireStudioSession(): Promise<StudioSession> {
  const session = await getStudioSession();
  if (!session) redirect("/login");
  return session;
}

export async function makeStudioCookieValue(session: StudioSession): Promise<string> {
  const s = await getSettings();
  return signStudioToken(session, await keyMaterial(s));
}

export const studioCookieOptions = {
  httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: Math.floor(SESSION_TTL_MS / 1000),
};

export function studioAuthorizeUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: DASH_APP_ID,
    redirect_uri: STUDIO_REDIRECT_URI,
    response_type: "code",
    scope: "identify",
    state,
  });
  return `https://discord.com/oauth2/authorize?${q.toString()}`;
}

export async function exchangeStudioCode(s: Record<string, string>, code: string): Promise<string | null> {
  const sec = studioOAuthSecret(s);
  if (!sec) return null;
  try {
    const res = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: DASH_APP_ID,
        client_secret: sec,
        grant_type: "authorization_code",
        code,
        redirect_uri: STUDIO_REDIRECT_URI,
      }),
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    return typeof data?.access_token === "string" ? data.access_token : null;
  } catch { return null; }
}

export async function fetchDiscordIdentity(accessToken: string): Promise<{ id: string; username: string } | null> {
  try {
    const res = await fetch("https://discord.com/api/users/@me", { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return null;
    const d: any = await res.json().catch(() => null);
    return d?.id ? { id: String(d.id), username: String(d.global_name || d.username || d.id) } : null;
  } catch { return null; }
}
