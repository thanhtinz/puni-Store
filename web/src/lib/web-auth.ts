import { getSettings } from "./settings";
import { dashAccessFor, parseDashAdmins } from "./discord-dash";
import { getPuniDiscordIdentity, isPuniStaffRoles } from "./puni-discord-user";

/**
 * CỬA WEB cho các bề mặt của bot Puni Store (Tín chốt 2026-12-01:
 * "vừa có bot, web, vừa có thể vào bằng web, miniapp bot luôn" +
 * "Trên web, bot chung dữ liệu").
 *
 * Ba route web thật — /user (khách), /staff (app nhân viên),
 * /admin (quản trị thường của bot) — là CỬA THỨ HAI vào ĐÚNG các
 * bề mặt đang sống trong Mini App Discord (Activity): cùng shell
 * (activity-app), cùng API /api/activity/*, cùng lõi dữ liệu
 * (DB puni_store qua lib/puni-store-db + DB web cho phần dash).
 * Khác nhau duy nhất ở cách CẤP PHIÊN:
 *  - Trong Discord: SDK authorize -> POST /api/activity/token.
 *  - Trên trình duyệt: Discord OAuth2 (scope identify) qua ĐÚNG
 *    redirect URI đã đăng ký của dashboard
 *    (https://store.puni.bot/auth/discord/callback — dùng lại hạ
 *    tầng OAuth dash, KHÔNG tạo secret/URI mới): route bắt đầu
 *    /api/web-auth/login đặt cookie state riêng (mang theo bề
 *    mặt đích), callback OAuth của dash rẽ nhánh web khi thấy
 *    cookie state này khớp -> kiểm VAI theo bề mặt -> cấp phiên
 *    Activity mang tgt = bề mặt + via = "web" (lib/discord-activity
 *    createWebActivitySession) -> đặt cookie activity_session
 *    host-only rồi về /<bề mặt>.
 * Phiên hai cửa là MỘT lõi (cùng định dạng token HMAC, cùng hàm
 * kiểm getActivitySession) nên mọi guard API hiện hành áp nguyên
 * vẹn cho cửa web; riêng mục MUA TRỰC TIẾP trên /user bản web
 * (thanh toán trực tiếp từng đơn qua cổng — KHÔNG ví/không số dư)
 * còn kiểm thêm via === "web" vì phía Mini App/bot mua hàng chỉ
 * qua mở ticket.
 */

export const WEB_SURFACES = ["user", "staff", "admin"] as const;
export type WebSurface = (typeof WEB_SURFACES)[number];

export function isWebSurface(raw: string | null | undefined): raw is WebSurface {
  return raw === "user" || raw === "staff" || raw === "admin";
}

/** Cookie state của luồng OAuth cửa web: giá trị "<state>:<surface>".
 *  Tên riêng, KHÔNG đụng DASH_STATE_COOKIE của dashboard — callback
 *  phân biệt hai luồng bằng cookie này: state khớp cookie web thì
 *  đi nhánh web, còn lại giữ nguyên luồng dash từng byte. */
export const WEB_STATE_COOKIE = "pweb_oauth_state";
export const WEB_STATE_TTL_SEC = 600;

/** Cookie state RIÊNG của luồng đăng nhập Google cửa web (Tín
 *  lệnh 2026-12-01 20:28) + redirect URI riêng của luồng này
 *  (cần đăng ký trong Google Cloud Console — khác URI của luồng
 *  social cũ /api/auth/social/google/callback, không đụng vào
 *  luồng cũ). */
export const GOOGLE_STATE_COOKIE = "pweb_google_state";
export function googleWebRedirectUri(): string {
  return "https://punistore.com/api/web-auth/google/callback";
}

export function parseWebStateCookie(raw: string | null | undefined): { state: string; surface: WebSurface } | null {
  if (!raw) return null;
  const idx = raw.lastIndexOf(":");
  if (idx <= 0) return null;
  const state = raw.slice(0, idx);
  const surface = raw.slice(idx + 1);
  if (!state || !isWebSurface(surface)) return null;
  return { state, surface };
}

/** Cổng VAI theo bề mặt tại thời điểm cấp phiên web (fail-closed,
 *  kiểm TƯƠI từ nguồn thật — cùng chuẩn các guard API):
 *  - user: mọi tài khoản Discord đã xác thực.
 *  - staff: role Nhân viên/Quản lý trong guild, đọc tươi qua
 *    getPuniDiscordIdentity (cache 60s) — API staff còn kiểm lại
 *    mỗi request ở requireActivityStaff.
 *  - admin: allowlist quản trị dùng chung dashboard
 *    (discord_dash_admins + super-admin cố định) — API admin còn
 *    kiểm lại mỗi request ở requireActivityAdmin. */
export async function webSurfaceGate(
  surface: WebSurface,
  discordId: string,
): Promise<{ allowed: boolean; reason: "not_staff" | "not_admin" | null }> {
  if (surface === "user") return { allowed: true, reason: null };
  if (surface === "staff") {
    const identity = await getPuniDiscordIdentity(discordId).catch(() => null);
    return identity && isPuniStaffRoles(identity.roles)
      ? { allowed: true, reason: null }
      : { allowed: false, reason: "not_staff" };
  }
  const s = await getSettings();
  const access = dashAccessFor(parseDashAdmins(s.discord_dash_admins), discordId);
  return access.allowed ? { allowed: true, reason: null } : { allowed: false, reason: "not_admin" };
}
