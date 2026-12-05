import { createHmac, createHash, timingSafeEqual } from "crypto";
import { getSettings } from "./settings";
import { prisma } from "./db";
import { DASH_APP_ID, dashAccessFor, fetchDiscordIdentity, parseDashAdmins } from "./discord-dash";
import { getOrCreateDiscordUser } from "./discord-shop";
import { discordMoneyText } from "./discord-money";
import { getPuniDiscordIdentity } from "./puni-discord-user";
import { capturePuniProfileEffect } from "./puni-profile-effect";
import { computePuniRank } from "./puni-rank";

/**
 * Mini App Discord (Activities) cho bot Puni — TỪ 2026-11-28 CHỈ
 * DÀNH CHO ADMIN (Tín lệnh 02:05 EST: bỏ hẳn mua hàng phía khách
 * trong Mini App, xoá các nút "Mua tự động" khỏi bot; mở app bằng
 * lệnh /admin — chỉ admin mới thấy lệnh).
 *
 * Đường đi: admin chạy /admin trên bot → bot kiểm allowlist (tầng
 * 2, dùng chung dashboard) → ghi launch intent đích "admin" theo
 * discordId (hạn 10 phút) → bot trả LAUNCH_ACTIVITY → Activity mở
 * trong Discord → trang vỏ /miniapp chạy Embedded App SDK:
 * authorize(scope identify) lấy code một lần → POST
 * /api/activity/token → server đổi code bằng client_secret của app
 * Puni (setting mã hoá discord_dash_oauth_secret — DÙNG CHUNG với
 * dashboard, không tạo secret mới) → server tự gọi GET /users/@me
 * lấy danh tính đã xác thực → ánh xạ getOrCreateDiscordUser về đúng
 * tài khoản bóng dc_<id> → cấp cookie phiên ký HMAC hạn 2 giờ.
 * SPA chỉ còn khu quản trị; người không có quyền admin chỉ thấy
 * màn "không có quyền truy cập", API khách đã gỡ hẳn.
 *
 * Lớp bảo mật (theo đúng cảnh báo trong tài liệu Networking của
 * Discord — KHÔNG tin dữ liệu user phía client):
 *  1) Danh tính chỉ lấy từ /users/@me phía server bằng access token
 *     đổi từ code một lần; client không gửi discordId nào được tin.
 *  2) Phiên là token ký HMAC-SHA256 (khoá dẫn xuất từ APP_ENC_KEY +
 *     OAuth secret, tách miền "discord-activity-session|"), hạn 2h.
 *  3) Mọi lỗi (thiếu secret, code sai/hết hạn, Discord API lỗi) đều
 *     fail-closed: trả lỗi rõ ràng, KHÔNG cấp phiên nửa vời.
 *  4) Cookie theo chỉ dẫn của Discord cho iframe qua proxy:
 *     Domain={clientId}.discordsays.com; SameSite=None; Partitioned;
 *     Secure; HttpOnly. SPA đồng thời giữ token ở bộ nhớ và gửi
 *     Bearer — phòng khi trình duyệt chặn cookie bên thứ ba.
 */

export const ACTIVITY_APP_ID = DASH_APP_ID; // app Puni 1505026090534568027
export const ACTIVITY_COOKIE = "activity_session";
export const ACTIVITY_COOKIE_DOMAIN = `${ACTIVITY_APP_ID}.discordsays.com`;
export const ACTIVITY_SESSION_TTL_MS = 2 * 3600 * 1000;
/** Hạn phiên riêng cho CỬA WEB (trình duyệt): 7 NGÀY — ngang hạn
 *  phiên dashboard. TTL 2 giờ của cửa Activity là do SDK Discord
 *  cấp lại phiên mỗi lần mở app nên không ai nhận ra; mang nguyên
 *  sang cửa web khiến khách vừa đăng nhập buổi sáng, vài giờ sau
 *  quay lại đã bị coi là chưa đăng nhập (header lại hiện nút Đăng
 *  nhập — Tín bắt lỗi 2026-12-02 11:34: đăng nhập 05:37 EST, tới
 *  11:34 phiên 2 giờ đã chết từ lâu). Chỉ áp khi KÝ phiên web
 *  (createWebActivitySession) + đặt cookie cửa web; phiên Mini
 *  App giữ nguyên 2 giờ. */
export const WEB_SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
/** Hạn của launch intent: 10 phút (trước đây 120 giây — quá ngắn:
 *  bootstrap Activity lần đầu (SDK + authorize + đổi code) có thể
 *  chậm hơn 120 giây khiến intent hết hạn trước khi /me đọc, admin
 *  mở bằng /user bị rơi về mặt admin — một nửa sự cố Tín báo
 *  2026-11-30 10:12. Nửa còn lại — iframe Activity được Discord
 *  giữ sống và mở lại không nạp lại trang — xử lý bằng cách GẮN
 *  đích vào chính token phiên lúc tạo (xem createActivitySessionFromCode)
 *  + vỏ tự bootstrap lại khi app hiện trở lại (activity-shell). */
export const ACTIVITY_INTENT_TTL_MS = 600 * 1000;

/** Công tắc tổng của Mini App: bật thì lệnh /admin mới chịu mở
 *  Activity. Mặc định TẮT (xem settings). */
export function activityEnabled(settings: Record<string, string> | null | undefined): boolean {
  return settings?.discord_activity_enabled === "1";
}

/* ---------------- Lệnh /admin mở Mini App (chỉ admin) ---------------- */

/** Đích launch intent "admin": khu quản trị, từ lệnh /admin (chỉ
 *  admin — xem prepareAdminLaunch ở lib/bot-bridge). Mọi đường mở
 *  app phía khách kiểu cũ (nút "Mua tự động" shopopen/shopbuy) đã
 *  gỡ hẳn theo lệnh Tín 2026-11-28. */
export const ADMIN_INTENT_TARGET = "admin";

/** Đích launch intent "user": giao diện NGƯỜI DÙNG (hồ sơ · đơn
 *  hàng của chính mình · bảng xếp hạng), từ lệnh /user trên bot —
 *  MỌI user Discord đều mở được, KHÔNG qua allowlist admin (Tín
 *  lệnh 2026-11-30: "kiểu /user sẽ mở miniapp của user bao gồm
 *  profile, đơn hàng, bxh... sau mở rộng thêm"). SPA thấy intent
 *  này thì vào thẳng mặt khách kể cả khi user là admin; dữ liệu
 *  mặt khách do /api/activity/user/* cấp, khoá theo đúng Discord
 *  ID của phiên (xem api/activity/user/_guard). */
export const USER_INTENT_TARGET = "user";

/** Đích launch intent "staff": APP NHÂN VIÊN (ca làm · tạo đơn ·
 *  xác nhận tiền · đánh giá của mình), từ lệnh staff trên bot —
 *  chỉ user có role Nhân viên/Quản lý trong guild mới ghi được
 *  intent này (xem prepareStaffLaunch ở lib/bot-bridge). SPA thấy
 *  intent này thì vào mặt staff; API /api/activity/staff/* kiểm
 *  role TƯƠI mỗi request nên intent chỉ là định tuyến hiển thị. */
export const STAFF_INTENT_TARGET = "staff";

/** Kiểm quyền admin Mini App theo Discord ID — allowlist DÙNG CHUNG
 *  với dashboard (setting discord_dash_admins + super-admin cố
 *  định), đọc settings MỚI NHẤT từ DB mỗi lần gọi (thu hồi quyền có
 *  hiệu lực ngay). Đây là tầng 2 của lệnh /admin: lệnh đã ẩn bằng
 *  default_member_permissions ở tầng đăng ký, handler kiểm lại ở
 *  đây trước khi ghi intent/mở app. */
export function activityAdminAccess(
  settings: Record<string, string> | null | undefined,
  discordId: string,
): { allowed: boolean; isSuper: boolean } {
  return dashAccessFor(parseDashAdmins(settings?.discord_dash_admins), discordId);
}

/* ---------------- Launch intent (đích đến theo user) ---------------- */

/** Ghi ý định mở app cho một user: đích "admin" (từ lệnh /admin)
 *  hoặc "user" (từ lệnh /user) — xem ADMIN_INTENT_TARGET /
 *  USER_INTENT_TARGET. Một user một ý định — chạy lại lệnh là ghi
 *  đè. Hạn 10 phút kể từ lúc ghi (ACTIVITY_INTENT_TTL_MS). */
export async function recordLaunchIntent(discordId: string, target: string, now = new Date()): Promise<void> {
  const expiresAt = new Date(now.getTime() + ACTIVITY_INTENT_TTL_MS);
  await prisma.activityLaunchIntent.upsert({
    where: { discordId },
    create: { discordId, target, createdAt: now, expiresAt },
    update: { target, createdAt: now, expiresAt },
  });
}

type LaunchIntentRow = { target: string; createdAt: Date; expiresAt: Date };

/** Đọc DÒNG ý định còn hạn của CHÍNH user này. Hết hạn → xoá luôn
 *  và trả null (dọn rác cơ hội, không cần cron riêng ở GĐ0). */
async function readLaunchIntentRow(discordId: string, now = new Date()): Promise<LaunchIntentRow | null> {
  const row = await prisma.activityLaunchIntent.findUnique({ where: { discordId } }).catch(() => null);
  if (!row) return null;
  if (row.expiresAt.getTime() <= now.getTime()) {
    await prisma.activityLaunchIntent.delete({ where: { discordId } }).catch(() => {});
    return null;
  }
  return { target: row.target, createdAt: row.createdAt, expiresAt: row.expiresAt };
}

/** Đọc ý định còn hạn của CHÍNH user này (chỉ đích). */
export async function readLaunchIntent(discordId: string, now = new Date()): Promise<string | null> {
  const row = await readLaunchIntentRow(discordId, now);
  return row?.target ?? null;
}

/** Tiêu thụ ý định SAU KHI đã gắn vào token phiên của lần mở đó:
 *  xoá đúng dòng đã đọc (khớp cả target + createdAt — nếu user
 *  vừa chạy lệnh khác ghi đè dòng mới thì KHÔNG xoá nhầm). Nhờ
 *  vậy lần mở app sau không qua lệnh (mở từ launcher của Discord)
 *  không bị đích của lần mở trước kéo theo. */
export async function consumeLaunchIntent(discordId: string, row: LaunchIntentRow): Promise<void> {
  await prisma.activityLaunchIntent
    .deleteMany({ where: { discordId, target: row.target, createdAt: row.createdAt } })
    .catch(() => {});
}

/* ---------------- Phiên HMAC (họ cơ chế với dashboard) ---------------- */

function hmacKey(keyMaterial: string): Buffer {
  return createHash("sha256").update(`discord-activity-session|${keyMaterial}`).digest();
}

function b64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function activityKeyMaterial(settings: Record<string, string>): Promise<string> {
  return `${process.env.APP_ENC_KEY || ""}|${settings.discord_dash_oauth_secret || ""}`;
}

/** Ký token phiên Activity: base64url(payload {id, name, exp}) + HMAC.
 *  `tgt` (đích mở app của LẦN MỞ tạo ra phiên này — "admin"/"user"/
 *  null) được gắn vào payload khi nơi gọi truyền: bề mặt của phiên
 *  là thuộc tính của chính lần mở đó, không còn phụ thuộc việc đọc
 *  lại launch intent ở các lần /me sau (intent có thể đã hết hạn
 *  hoặc bị lệnh khác ghi đè). Token đời cũ không có trường này ->
 *  verify trả tgt = undefined để /me lùi về đọc intent như trước.
 *  `via` (CỬA tạo ra phiên — Tín lệnh 2026-12-01: web và Mini App
 *  là HAI CỬA của cùng một lõi): chỉ phiên cấp qua đăng nhập
 *  Discord OAuth trên TRÌNH DUYỆT (luồng /api/web-auth) mới mang
 *  via = "web"; phiên cấp qua SDK trong Discord KHÔNG có trường
 *  này. Bề mặt MUA TRỰC TIẾP trên web (mục Mua hàng ở /user bản
 *  web — thanh toán TRỰC TIẾP TỪNG ĐƠN qua cổng SePay/BNT Pay,
 *  KHÔNG ví, KHÔNG số dư khách ở bất kỳ bề mặt nào — Tín chốt
 *  2026-12-01 11:44) kiểm via === "web" ở tầng API, fail-closed:
 *  phiên Mini App (không via) gọi vào = bị chặn — phía bot/Mini
 *  App mua hàng vẫn CHỈ qua mở ticket như chốt cũ. */
export function signActivityToken(data: { id: string; name: string; tgt?: string | null; via?: string | null; pid?: string | null }, keyMaterial: string, now = Date.now(), ttlMs: number = ACTIVITY_SESSION_TTL_MS): string {
  const payload = b64url(Buffer.from(JSON.stringify({
    id: data.id,
    name: data.name,
    exp: now + ttlMs,
    iat: now,
    ...(data.tgt !== undefined ? { tgt: data.tgt } : {}),
    ...(data.via !== undefined ? { via: data.via } : {}),
    ...(data.pid !== undefined ? { pid: data.pid } : {}),
  }), "utf8"));
  const sig = b64url(createHmac("sha256", hmacKey(keyMaterial)).update(payload).digest());
  return `${payload}.${sig}`;
}

/** Kiểm token phiên: chữ ký (hằng-thời-gian) + còn hạn + id đúng
 *  định dạng Discord. Sai bất cứ điểm nào = null. */
export function verifyActivityToken(token: string | null | undefined, keyMaterial: string, now = Date.now()): { id: string; name: string; tgt?: string | null; via?: string | null; pid?: string | null; iat?: number } | null {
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
    // Định dạng ID theo NHÀ CUNG CẤP danh tính (pid — Tín lệnh
    // 2026-12-01 20:28, đăng nhập Google ở cửa web): phiên Discord
    // (không pid) giữ nguyên chuẩn snowflake; phiên Google mang
    // id dạng "g<id tài khoản web>" (tài khoản web do
    // resolveSocialUser cấp) — hai không gian ID tách bạch, id
    // Google KHÔNG bao giờ khớp một Discord ID thật.
    const pid = "pid" in data ? (typeof data.pid === "string" ? data.pid : null) : undefined;
    const idOk = pid === "google" ? /^g\d{1,12}$/.test(data.id) : /^\d{5,25}$/.test(data.id);
    if (!idOk) return null;
    if (data.exp <= now) return null;
    const tgt = "tgt" in data ? (typeof data.tgt === "string" ? data.tgt : null) : undefined;
    const via = "via" in data ? (typeof data.via === "string" ? data.via : null) : undefined;
    const iat = typeof data.iat === "number" ? data.iat : undefined;
    return { id: data.id, name: String(data.name || ""), tgt, via, pid, iat };
  } catch {
    return null;
  }
}

/** Giá trị Set-Cookie cho phiên Activity — đúng chỉ dẫn cookie
 *  trong iframe của Discord (Networking guide): domain là host
 *  proxy của app, SameSite=None + Partitioned để trình duyệt cho
 *  qua trong ngữ cảnh bên thứ ba, Secure + HttpOnly. */
export function activityCookieHeader(token: string): string {
  const maxAge = Math.floor(ACTIVITY_SESSION_TTL_MS / 1000);
  return `${ACTIVITY_COOKIE}=${token}; Path=/; Domain=${ACTIVITY_COOKIE_DOMAIN}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

/** Lấy token phiên từ request: ưu tiên cookie, dự phòng Bearer
 *  (SPA giữ token ở bộ nhớ khi cookie bên thứ ba bị chặn). */
export function extractActivityToken(req: Request): string | null {
  const auth = req.headers.get("authorization") || "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth);
  if (bearer) return bearer[1].trim();
  const cookie = req.headers.get("cookie") || "";
  for (const part of cookie.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() === ACTIVITY_COOKIE) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

/** Phiên Activity hợp lệ từ request (kiểm chữ ký bằng khoá hiện tại
 *  trong settings). Không có/không hợp lệ = null. `target` là đích
 *  mở app gắn trong token lúc tạo phiên (undefined với token đời
 *  cũ chưa có trường này). `via` là CỬA tạo phiên ("web" với phiên
 *  đăng nhập trình duyệt; undefined với phiên Mini App/SDK). */
export async function getActivitySession(req: Request): Promise<{ discordId: string; username: string; target?: string | null; via?: string | null; provider?: string | null; issuedAt?: number } | null> {
  const token = extractActivityToken(req);
  if (!token) return null;
  const s = await getSettings();
  const verified = verifyActivityToken(token, await activityKeyMaterial(s));
  if (!verified) return null;
  return { discordId: verified.id, username: verified.name, target: verified.tgt, via: verified.via, provider: verified.pid, issuedAt: verified.iat };
}

/** Kiểm một token phiên THÔ (không qua Request) — dùng cho các
 *  trang web phía server (server component đọc cookie rồi kiểm tại
 *  chỗ trước khi dựng bề mặt). Cùng chuẩn kiểm như getActivitySession. */
export async function getActivitySessionFromToken(
  token: string | null | undefined,
): Promise<{ discordId: string; username: string; target?: string | null; via?: string | null; provider?: string | null; issuedAt?: number } | null> {
  if (!token) return null;
  const s = await getSettings();
  const verified = verifyActivityToken(token, await activityKeyMaterial(s));
  if (!verified) return null;
  return { discordId: verified.id, username: verified.name, target: verified.tgt, via: verified.via, provider: verified.pid, issuedAt: verified.iat };
}

/** Giá trị Set-Cookie cho phiên ở CỬA WEB (trình duyệt thường):
 *  cookie CÙNG TÊN activity_session nhưng host-only trên chính
 *  domain web (không Domain discordsays.com như bản Activity),
 *  SameSite=Lax để sống sót vòng redirect OAuth quay về. extractActivityToken
 *  đọc theo tên nên cả hai cửa dùng chung một đường kiểm phiên. */
export function webActivityCookieHeader(token: string): string {
  const maxAge = Math.floor(WEB_SESSION_TTL_MS / 1000);
  return `${ACTIVITY_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

/** Launch intent ĐANG CHỜ của user (còn hạn, kèm mốc ghi) — /me
 *  dùng để báo cho vỏ biết user vừa chạy lệnh mở app khác (vd
 *  đang ở mặt admin mà chạy /user) trong lúc Activity còn sống:
 *  intent ghi SAU thời điểm phiên được tạo = một lần mở MỚI mà
 *  iframe chưa nạp lại trang để tiêu thụ. */
export async function getPendingLaunchIntent(discordId: string): Promise<{ target: string; createdAt: Date } | null> {
  const row = await readLaunchIntentRow(discordId);
  return row ? { target: row.target, createdAt: row.createdAt } : null;
}

/* ---------------- Đổi code OAuth (chỉ chạy phía server) ---------------- */

/** Đổi authorization code của SDK authorize lấy access token.
 *  Khác bản của dashboard (exchangeDiscordCode): luồng Activity
 *  KHÔNG dùng redirect_uri của web — theo đúng tutorial chính thức
 *  của Discord cho Activities, body chỉ gồm client_id +
 *  client_secret + grant_type + code. Secret không rời server. */
export async function exchangeActivityCode(code: string, clientSecret: string): Promise<string | null> {
  try {
    const res = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: ACTIVITY_APP_ID,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
      }),
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    return typeof data?.access_token === "string" ? data.access_token : null;
  } catch {
    return null;
  }
}

export type ActivityProfile = {
  discordId: string;
  username: string;
  balanceVnd: number;
  balanceText: string;
  intent: string | null;
  /** URL avatar Discord THẬT (CDN theo id + hash, từ identity
   *  cache — cùng nguồn màn Hồ sơ /user dùng). Chỉ đặt khi
   *  discordId là snowflake Discord thật; phiên Google (id tổng
   *  hợp "g…", hệ thống không lưu ảnh Google) -> null, UI lùi về
   *  chữ cái đầu. */
  avatarUrl: string | null;
  /** Link mời vào server Discord của shop — đọc từ Setting
   *  discord_invite_url (Cấu hình website ở /tinklh), KHÔNG
   *  hardcode ở client. Trống = chưa cấu hình. */
  inviteUrl: string;
  /** Link liên hệ NHÀ PHÁT TRIỂN cho card "Lập trình bởi
   *  thanhtinz" ở footer cửa web — Setting dev_facebook_url /
   *  dev_discord_url (Cấu hình website ở /tinklh). */
  devFacebookUrl: string;
  devDiscordUrl: string;
  /** Tên RANK chi tiêu hiện tại của khách (dropdown user ở
   *  header công khai — Tín lệnh 2026-12-04): tính từ chi tiêu
   *  đã chốt trong DB bot + Setting discord_rank_tiers qua
   *  ĐÚNG lib/puni-rank như route profile. null = chưa có rank
   *  / rank tắt / lỗi đọc (fail-soft, chỉ phục vụ hiển thị). */
  rankName?: string | null;
};

async function profileFor(discordId: string, username: string, intent: string | null): Promise<ActivityProfile> {
  const s = await getSettings();
  // TÊN của user bóng: ưu tiên dữ liệu Discord THẬT mới nhất
  // (GET /users/{id}, cache 10' — lib/puni-discord-user). Tên đi
  // kèm phiên (payload token) có thể cũ/sai và TUYỆT ĐỐI không
  // dùng nó ghi đè fullName: đó chính là vòng lặp tự giữ tên sai
  // "probe-prefix" (DB bị ghi tên rác một lần -> phiên ký theo
  // tên rác -> /me lấy tên rác trong phiên ghi ngược lại DB).
  // Discord lỗi (fail-soft) mới lùi về tên đi kèm/oAuth như cũ.
  const identity = await getPuniDiscordIdentity(discordId).catch(() => null);
  const freshName = identity?.globalName || identity?.username || null;
  const user = await getOrCreateDiscordUser(discordId, freshName || username);
  /* RANK hiển thị ở dropdown user (header công khai): cùng
   * công thức route profile (chi tiêu đã chốt ở DB bot +
   * tiers trong Setting). Fail-soft toàn phần — lỗi đọc thì
   * rankName = null, hồ sơ vẫn trả bình thường. */
  let rankName: string | null = null;
  try {
    const { getPuniSelfProfile } = await import("./puni-store-db");
    const self = await getPuniSelfProfile(discordId).catch(() => null);
    rankName = computePuniRank((s as any).discord_rank_tiers, Number(self?.spentVnd) || 0).tierName;
  } catch { /* rank chỉ phục vụ hiển thị */ }
  return {
    discordId,
    username: user.fullName || freshName || username,
    balanceVnd: user.balance,
    balanceText: discordMoneyText(user.balance),
    intent,
    // Avatar thật từ identity cache (cùng nguồn màn Hồ sơ dùng);
    // id không phải snowflake Discord (phiên Google) -> null.
    avatarUrl: /^\d{5,25}$/.test(discordId) ? (identity?.avatarUrl ?? null) : null,
    inviteUrl: (s.discord_invite_url || "").trim(),
    devFacebookUrl: (s.dev_facebook_url || "").trim(),
    devDiscordUrl: (s.dev_discord_url || "").trim(),
    rankName,
  };
}

/** Luồng đổi code → phiên hoàn chỉnh cho POST /api/activity/token.
 *  Mọi nhánh lỗi đều fail-closed với mã lỗi rõ ràng để trang vỏ
 *  hiện chẩn đoán: not_configured (chưa có Client Secret) /
 *  exchange_failed (code sai, hết hạn, hoặc Discord từ chối) /
 *  identity_failed (không lấy được /users/@me). */
export async function createActivitySessionFromCode(
  code: string,
): Promise<{ ok: true; token: string; profile: ActivityProfile } | { ok: false; error: string }> {
  const s = await getSettings();
  const secret = s.discord_dash_oauth_secret || "";
  if (!secret) return { ok: false, error: "not_configured" };
  const accessToken = await exchangeActivityCode(code, secret);
  if (!accessToken) return { ok: false, error: "exchange_failed" };
  const identity = await fetchDiscordIdentity(accessToken);
  if (!identity) return { ok: false, error: "identity_failed" };
  // BẮT HIỆU ỨNG HỒ SƠ (profile effect) ngay lúc access token
  // của chính user còn trong tay: bot token bị Discord chặn hẳn
  // ở endpoint profile (403 code 20001 — đã probe), nên đây là
  // khoảnh khắc DUY NHẤT có thể đọc effect của user. Capture
  // fail-soft + tự ghi log status từng đường gọi (bằng chứng
  // sống ở lần mở /user sau); token KHÔNG được lưu — chỉ dữ
  // liệu effect đã trích được lưu cache theo Discord ID. Chạy
  // đua với trần 6 giây để phiên không bị chặn lâu; capture
  // chạy tiếp nền trong cùng tiến trình nếu quá trần.
  await Promise.race([
    capturePuniProfileEffect(identity.id, accessToken),
    new Promise((resolve) => setTimeout(resolve, 6000)),
  ]).catch(() => {});
  // Đích của LẦN MỞ NÀY: đọc launch intent đúng một lần tại đây,
  // GẮN vào token phiên (payload tgt) rồi TIÊU THỤ dòng intent.
  // Mọi lần /me sau đó dùng đích trong token — phiên mở bằng /user
  // LUÔN là mặt khách kể cả khi bootstrap chậm quá hạn intent,
  // và lần mở sau không qua lệnh không bị đích cũ kéo theo.
  const intentRow = await readLaunchIntentRow(identity.id);
  const intent = intentRow?.target ?? null;
  const profile = await profileFor(identity.id, identity.username, intent);
  const token = signActivityToken({ id: identity.id, name: profile.username, tgt: intent }, await activityKeyMaterial(s));
  if (intentRow) await consumeLaunchIntent(identity.id, intentRow);
  return { ok: true, token, profile };
}

/** Cấp phiên cho CỬA WEB (Tín lệnh 2026-12-01: /user /staff /admin
 *  phải vào được BẰNG TRÌNH DUYỆT ngoài Discord, đăng nhập Discord
 *  OAuth — xem luồng ở lib/web-auth + nhánh web trong callback
 *  OAuth của dashboard). Danh tính đã được callback xác thực từ
 *  /users/@me bằng access token đổi từ code (cùng chuẩn như
 *  createActivitySessionFromCode); hàm này chỉ GẮN ĐÍCH bề mặt
 *  (target = "user"/"staff"/"admin") + dấu cửa via = "web" vào
 *  token rồi ký bằng ĐÚNG khoá phiên Activity — một lõi phiên cho
 *  hai cửa, mọi API /api/activity/* dùng chung không fork. Vai
 *  trò của bề mặt (staff/admin) do callback kiểm TRƯỚC khi gọi
 *  hàm này và các guard API vẫn kiểm lại tươi mỗi request. */
export async function createWebActivitySession(
  discordId: string,
  username: string,
  target: string,
  provider?: "google",
): Promise<{ token: string; profile: ActivityProfile }> {
  const s = await getSettings();
  const profile = await profileFor(discordId, username, target);
  const token = signActivityToken(
    { id: discordId, name: profile.username, tgt: target, via: "web", ...(provider ? { pid: provider } : {}) },
    await activityKeyMaterial(s),
    Date.now(),
    WEB_SESSION_TTL_MS,
  );
  return { token, profile };
}

/** Hồ sơ cho GET /api/activity/me: đọc số dư MỚI NHẤT từ DB theo
 *  phiên đã xác thực (không tin dữ liệu client gửi lên). Đích bề
 *  mặt lấy từ TOKEN PHIÊN (sessionTarget — thuộc tính của lần mở
 *  tạo ra phiên); token đời cũ không mang đích (undefined) mới
 *  lùi về đọc launch intent hiện tại như hành vi trước. */
export async function getActivityProfile(discordId: string, username: string, sessionTarget?: string | null): Promise<ActivityProfile> {
  const intent = sessionTarget !== undefined ? sessionTarget : await readLaunchIntent(discordId);
  return profileFor(discordId, username, intent);
}

/** Tên shop hiển thị ở các bề mặt ADMIN (Tín lệnh 2026-11-28
 *  12:43: "ko còn BNT Shop nữa — tên shop trong admin phải lấy
 *  từ tên bot"): đọc tên bot tự báo trong discord_bot_status_json
 *  (bot ghi botTag mỗi heartbeat, vd "Puni bán hàng#6121" → lấy
 *  phần tên trước dấu #). Chưa có dữ liệu → fallback "Puni".
 *  Hàm này KHÔNG BAO GIỜ ném lỗi (tên hiển thị không được làm
 *  hỏng luồng chính). */
export async function getBotDisplayName(): Promise<string> {
  try {
    const s = await getSettings();
    const raw = (s as any).discord_bot_status_json as string | undefined;
    if (raw) {
      const j = JSON.parse(raw);
      const tag = String(j?.username || j?.botTag || "").trim();
      const name = tag.split("#")[0].trim();
      if (name) return name;
    }
  } catch { /* rơi xuống fallback */ }
  return "Puni";
}

/* ---------------- Handler lệnh /admin cho bot (lõi tách để test) ---------------- */

/** Lõi xử lý lệnh `/admin` — bot/index.ts chỉ dispatch vào đây.
 *  Thứ tự kiểm (fail-closed, nhiều lớp):
 *   1) Allowlist admin Mini App (dùng chung dashboard + super cố
 *      định) — ngoài allowlist: trả lời ẩn từ chối, KHÔNG ghi
 *      intent, KHÔNG mở app. (Lệnh còn được ẩn ở tầng đăng ký bằng
 *      default_member_permissions "0" như statsetup/statconfig —
 *      lớp này là tầng 2 bắt buộc.)
 *   2) Công tắc Mini App — đang tắt: trả lời ẩn, không mở.
 *   3) Ghi launch intent đích "admin" → trả LAUNCH_ACTIVITY qua
 *      interaction.launchActivity() của discord.js. Mở app lỗi
 *      (vd Activities chưa bật ở Portal) → bắt lỗi, trả lời ẩn
 *      thân thiện, không làm sập handler của bot. */
export async function handleAdminCommandInteraction(interaction: any): Promise<void> {
  const s = await getSettings();
  const access = activityAdminAccess(s, interaction.user.id);
  if (!access.allowed) {
    await interaction.reply({ content: "Bạn không có quyền quản trị — lệnh này chỉ dành cho admin của shop.", ephemeral: true }).catch(() => {});
    return;
  }
  if (!activityEnabled(s)) {
    await interaction.reply({ content: "Mini App quản trị đang tắt — bật lại ở Admin Shop → Discord Bot (Mini App) hoặc Dashboard → Bot & Token nhé.", ephemeral: true }).catch(() => {});
    return;
  }
  await recordLaunchIntent(interaction.user.id, ADMIN_INTENT_TARGET).catch((e) => console.error("[activity] recordLaunchIntent", e));
  try {
    await interaction.launchActivity();
  } catch (e) {
    console.error("[activity] launchActivity", e);
    await interaction.reply({ content: "Chưa mở được Mini App quản trị lúc này — thử lại sau ít phút nhé.", ephemeral: true }).catch(() => {});
  }
}
