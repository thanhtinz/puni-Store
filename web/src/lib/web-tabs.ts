/**
 * DANH SÁCH MỤC của ba bề mặt WEB (Pha 4 — Tín lệnh 2026-12-02
 * 20:04/20:05: cửa web dùng TRANG RIÊNG theo đường dẫn thật
 * /<bề mặt>/<key>, KHÔNG còn ?tab=). Module THUẦN (không import
 * gì) để middleware (edge) + chrome client + page server dùng
 * chung một nguồn sự thật:
 * - /user/<key>: key thuộc WEB_USER_TAB_KEYS (khớp NAV của
 *   WebUserChrome).
 * - /staff/<key>: khớp STAFF_WEB_NAV trong activity-app.
 * - /admin/<key>: khớp ADMIN_WEB_NAV trong activity-app.
 * Mini App Discord KHÔNG dùng module này — cơ chế tab trong
 * Activity giữ nguyên 100%.
 */
export type WebSurfaceKey = "user" | "staff" | "admin";

export const WEB_USER_TAB_KEYS = [
  "profile", "shop", "orders", "tickets", "recruit", "board", "coupons", "support", "faq",
] as const;

export const WEB_STAFF_TAB_KEYS = [
  "create", "orders", "payments", "ratings", "shift",
] as const;

export const WEB_ADMIN_TAB_KEYS = [
  "stats", "orders", "payments", "products", "rank", "reseller", "promo",
  "sticky", "giveaway", "modclean", "autoresponder", "recruit", "aisupport", "staffratings",
  "supportcontent",
] as const;

export const WEB_TAB_KEYS: Record<WebSurfaceKey, readonly string[]> = {
  user: WEB_USER_TAB_KEYS,
  staff: WEB_STAFF_TAB_KEYS,
  admin: WEB_ADMIN_TAB_KEYS,
};

/** Mục mặc định khi vào /<bề mặt> trần — GIỮ NGUYÊN hành vi hiện
 *  hành trước Pha 4 (user=profile, staff=orders, admin=stats). */
export const WEB_DEFAULT_TAB: Record<WebSurfaceKey, string> = {
  user: "profile",
  staff: "orders",
  admin: "stats",
};

export function isWebTabKey(surface: string, key: string | null | undefined): key is string {
  if (!key) return false;
  const list = (WEB_TAB_KEYS as Record<string, readonly string[]>)[surface];
  return !!list && list.includes(key);
}
