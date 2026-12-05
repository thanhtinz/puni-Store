import { createHmac, createHash, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSettings, setSetting } from "./settings";
import { writeAudit } from "./audit";
import { prisma } from "./db";

/**
 * Dashboard quản lý bot Puni Shop tại store.puni.bot
 * (docs/DAC-TA-DASHBOARD-PUNI-v1.md; host chuyển từ discord.bntshop.com
 * sang store.puni.bot 2026-11-29 theo lệnh Tín — host cũ không còn
 * phục vụ đăng nhập dashboard).
 *
 * Bảo mật nhiều lớp:
 *  1) Chỉ vào được khi công tắc `discord_dash_enabled` bật.
 *  2) Đăng nhập Discord OAuth2 (scope identify) bằng app Puni.
 *  3) Phase F (Tín lệnh 2026-11-28): trang này CHỈ dành cho chủ shop —
 *     chỉ super-admin cố định trong code mới đăng nhập được, kiểm lại ở
 *     MỌI request. Admin phụ trong allowlist `discord_dash_admins`
 *     KHÔNG vào được trang này; chỗ của họ là khu admin trong Mini App
 *     (cổng Mini App vẫn dùng dashAccessFor như cũ — một allowlist, hai
 *     cổng khác nhau).
 *  4) Session là cookie ký HMAC-SHA256 (khoá dẫn xuất từ APP_ENC_KEY +
 *     OAuth secret), httpOnly + secure, hạn 7 ngày.
 *  5) Mọi thao tác ghi đều ghi AuditLog với actor là Discord ID.
 */

export const DASH_HOST = "store.puni.bot";
/** Origin công khai DUY NHẤT cho mọi redirect tuyệt đối của dashboard.
 *  TUYỆT ĐỐI không dựng URL chuyển hướng từ req.url/origin: sau reverse
 *  proxy, origin đó là địa chỉ nội bộ (http://localhost:3000) và trình
 *  duyệt của người dùng sẽ bị trỏ về localhost. */
export const DASH_ORIGIN = `https://${DASH_HOST}`;
export const DASH_APP_ID = "1505026090534568027"; // app id của bot Puni
export const DASH_SUPER_ADMIN_ID = "847746890808164383"; // Tín — super-admin cố định, không xoá được
export const DASH_COOKIE = "ddash_session";
/** Tên hiển thị của các bề mặt admin (dashboard này): lấy từ TÊN
 *  BOT do bot tự báo trong discord_bot_status_json — bot ghi
 *  trường botTag dạng "Tên#6121" (bot/index.ts writeStatus) nên
 *  tên = phần trước dấu #; có trường username thì ưu tiên nó.
 *  Lệnh Tín 2026-11-28 12:43: không còn "BNT Shop" nữa, tên
 *  trong admin lấy từ tên bot. Bot chưa báo nhịp tim nào thì
 *  rơi về tên app "Puni". KHÔNG dùng setting site_name cho các
 *  bề mặt này. */
export const DASH_BOT_NAME_FALLBACK = "Puni";
export function dashBotName(s: Record<string, string>): string {
  try {
    const st = s.discord_bot_status_json ? JSON.parse(s.discord_bot_status_json) : null;
    const u = st && typeof st.username === "string" ? st.username.trim() : "";
    if (u) return u;
    const tag = st && typeof st.botTag === "string" ? st.botTag.split("#")[0].trim() : "";
    return tag || DASH_BOT_NAME_FALLBACK;
  } catch {
    return DASH_BOT_NAME_FALLBACK;
  }
}
export const DASH_STATE_COOKIE = "ddash_oauth_state";
export const DASH_REDIRECT_URI = `https://${DASH_HOST}/auth/discord/callback`;
const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;

export interface DashAdminEntry {
  id: string;
  addedBy: string;
  addedAt: string;
  lastLoginAt: string | null;
}

export interface DashSession {
  discordId: string;
  username: string;
  isSuper: boolean;
}

/** Parse allowlist từ setting JSON — dữ liệu hỏng/thiếu = danh sách rỗng
 *  (super-admin vẫn vào được nhờ kiểm tra riêng trong dashAccessFor). */
export function parseDashAdmins(raw: string | null | undefined): DashAdminEntry[] {
  try {
    const arr = JSON.parse(raw || "[]");
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x && typeof x.id === "string" && /^\d{5,25}$/.test(x.id))
      .map((x) => ({
        id: x.id,
        addedBy: String(x.addedBy || ""),
        addedAt: String(x.addedAt || ""),
        lastLoginAt: typeof x.lastLoginAt === "string" ? x.lastLoginAt : null,
      }));
  } catch {
    return [];
  }
}

/** Quyền truy cập của một Discord ID: super-admin luôn qua; còn lại phải
 *  có tên trong allowlist. Đây là cổng của MINI APP admin (admin phụ
 *  vào được khu quản trị trong Discord). */
export function dashAccessFor(admins: DashAdminEntry[], discordId: string): { allowed: boolean; isSuper: boolean } {
  const isSuper = discordId === DASH_SUPER_ADMIN_ID;
  return { allowed: isSuper || admins.some((a) => a.id === discordId), isSuper };
}

/** Cổng của TRANG CHỦ SHOP store.puni.bot (Phase F): CHỈ
 *  super-admin cố định mới qua. Admin phụ (có tên trong allowlist,
 *  inAllowlist = true) vẫn bị từ chối ở trang này — quyền phụ của họ
 *  chỉ có hiệu lực trong Mini App admin. */
export function dashOwnerGate(
  admins: DashAdminEntry[],
  discordId: string,
): { allowed: boolean; isSuper: boolean; inAllowlist: boolean } {
  const access = dashAccessFor(admins, discordId);
  return { allowed: access.isSuper, isSuper: access.isSuper, inAllowlist: access.allowed };
}

function hmacKey(keyMaterial: string): Buffer {
  return createHash("sha256").update(`discord-dash-session|${keyMaterial}`).digest();
}

function b64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Ký token phiên: base64url(payload JSON {id, name, exp}) + "." + HMAC. */
export function signDashToken(data: { id: string; name: string }, keyMaterial: string, now = Date.now()): string {
  const payload = b64url(Buffer.from(JSON.stringify({ id: data.id, name: data.name, exp: now + SESSION_TTL_MS }), "utf8"));
  const sig = b64url(createHmac("sha256", hmacKey(keyMaterial)).update(payload).digest());
  return `${payload}.${sig}`;
}

/** Kiểm token phiên: chữ ký (so sánh hằng-thời-gian) + còn hạn. Sai bất
 *  cứ điểm nào = null. */
export function verifyDashToken(token: string | null | undefined, keyMaterial: string, now = Date.now()): { id: string; name: string } | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expect = b64url(createHmac("sha256", hmacKey(keyMaterial)).update(payload).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    if (!data || typeof data.id !== "string" || typeof data.exp !== "number") return null;
    if (data.exp <= now) return null;
    return { id: data.id, name: String(data.name || "") };
  } catch {
    return null;
  }
}

async function keyMaterial(settings: Record<string, string>): Promise<string> {
  return `${process.env.APP_ENC_KEY || ""}|${settings.discord_dash_oauth_secret || ""}`;
}

/** Phiên dashboard hiện tại (đọc cookie + kiểm chữ ký + kiểm LẠI quyền
 *  từ DB). Dashboard tắt = không có phiên nào hợp lệ. Phase F: cổng
 *  chủ shop — chỉ super-admin mới có phiên hợp lệ ở trang này; phiên
 *  cũ của admin phụ (nếu còn cookie) cũng bị vô hiệu ngay vì cổng này
 *  đọc lại DB mỗi request. */
export async function getDashSession(): Promise<DashSession | null> {
  const s = await getSettings();
  if (s.discord_dash_enabled !== "1") return null;
  const store = await cookies();
  const token = store.get(DASH_COOKIE)?.value;
  const verified = verifyDashToken(token, await keyMaterial(s));
  if (!verified) return null;
  const gate = dashOwnerGate(parseDashAdmins(s.discord_dash_admins), verified.id);
  if (!gate.allowed) return null;
  return { discordId: verified.id, username: verified.name, isSuper: gate.isSuper };
}

/** Như getDashSession nhưng chuyển về trang đăng nhập khi chưa hợp lệ —
 *  dùng ở đầu mọi trang/action thuộc khu quản trị. */
export async function requireDashSession(): Promise<DashSession> {
  const session = await getDashSession();
  if (!session) redirect("/login");
  return session;
}

/** Tạo giá trị cookie phiên mới cho một Discord ID (sau OAuth thành công). */
export async function makeDashCookieValue(discordId: string, username: string): Promise<string> {
  const s = await getSettings();
  return signDashToken({ id: discordId, name: username }, await keyMaterial(s));
}

export const dashCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: Math.floor(SESSION_TTL_MS / 1000),
};

/** Ghi AuditLog cho thao tác của dashboard: actor là Discord ID (gắn thêm
 *  actorId của user bóng dc_<id> nếu tài khoản đó tồn tại). */
export async function dashAudit(
  session: DashSession,
  action: string,
  targetType: string | null,
  targetId: string | number | null,
  detail: string,
): Promise<void> {
  let actorId: number | null = null;
  try {
    const u = await prisma.user.findUnique({ where: { username: `dc_${session.discordId}` }, select: { id: true } });
    actorId = u?.id ?? null;
  } catch { /* audit vẫn ghi được khi thiếu actorId */ }
  await writeAudit({
    actorId,
    actorName: `discord:${session.discordId}`,
    role: session.isSuper ? "DASH_SUPER" : "DASH_ADMIN",
    action,
    targetType,
    targetId,
    detail,
    ip: "",
  }).catch(() => {});
}

/** Cập nhật lastLoginAt trong allowlist (super-admin được ghi một dòng
 *  hệ thống chỉ để hiển thị lần đăng nhập — quyền của super-admin không
 *  phụ thuộc dòng này). */
export async function touchDashAdminLogin(discordId: string): Promise<void> {
  const s = await getSettings();
  const admins = parseDashAdmins(s.discord_dash_admins);
  const now = new Date().toISOString();
  const found = admins.find((a) => a.id === discordId);
  if (found) found.lastLoginAt = now;
  else if (discordId === DASH_SUPER_ADMIN_ID) admins.push({ id: discordId, addedBy: "system", addedAt: "", lastLoginAt: now });
  else return;
  await setSetting("discord_dash_admins", JSON.stringify(admins));
}

/** Thêm một Discord ID vào allowlist. Trả lỗi dạng chữ khi không hợp lệ. */
export async function addDashAdmin(session: DashSession, rawId: string): Promise<{ ok: boolean; error?: string }> {
  const id = (rawId || "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(id)) return { ok: false, error: "ID Discord chưa đúng định dạng số." };
  if (id === DASH_SUPER_ADMIN_ID) return { ok: false, error: "Đây là super-admin cố định — đã luôn có quyền, không cần thêm." };
  const s = await getSettings();
  const admins = parseDashAdmins(s.discord_dash_admins);
  if (admins.some((a) => a.id === id)) return { ok: false, error: "ID này đã có trong danh sách quản lý." };
  admins.push({ id, addedBy: session.discordId, addedAt: new Date().toISOString(), lastLoginAt: null });
  await setSetting("discord_dash_admins", JSON.stringify(admins));
  await dashAudit(session, "dash.access.add", "discord_user", id, `Thêm Discord ID ${id} vào danh sách quản lý dashboard`);
  return { ok: true };
}

/** Xoá một Discord ID khỏi allowlist. Super-admin cố định không xoá được. */
export async function removeDashAdmin(session: DashSession, rawId: string): Promise<{ ok: boolean; error?: string }> {
  const id = (rawId || "").replace(/\D/g, "");
  if (id === DASH_SUPER_ADMIN_ID) return { ok: false, error: "Không thể xoá super-admin cố định." };
  if (id === session.discordId) return { ok: false, error: "Không thể tự xoá chính mình khỏi danh sách." };
  const s = await getSettings();
  const admins = parseDashAdmins(s.discord_dash_admins);
  const next = admins.filter((a) => a.id !== id);
  if (next.length === admins.length) return { ok: false, error: "ID này không có trong danh sách." };
  await setSetting("discord_dash_admins", JSON.stringify(next));
  await dashAudit(session, "dash.access.remove", "discord_user", id, `Xoá Discord ID ${id} khỏi danh sách quản lý dashboard`);
  return { ok: true };
}

/** URL uỷ quyền Discord OAuth2 (scope identify). */
export function discordAuthorizeUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: DASH_APP_ID,
    redirect_uri: DASH_REDIRECT_URI,
    response_type: "code",
    scope: "identify",
    state,
  });
  return `https://discord.com/oauth2/authorize?${q.toString()}`;
}

/** Đổi authorization code lấy access token (server-side, secret không rời server). */
export async function exchangeDiscordCode(code: string, clientSecret: string): Promise<string | null> {
  try {
    const res = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: DASH_APP_ID,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: DASH_REDIRECT_URI,
      }),
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    return typeof data?.access_token === "string" ? data.access_token : null;
  } catch {
    return null;
  }
}

/** Lấy danh tính Discord từ access token (id + username). */
export async function fetchDiscordIdentity(accessToken: string): Promise<{ id: string; username: string } | null> {
  try {
    const res = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    if (!data?.id) return null;
    return { id: String(data.id), username: String(data.global_name || data.username || data.id) };
  } catch {
    return null;
  }
}
