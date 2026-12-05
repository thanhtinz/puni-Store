/**
 * Cơ chế ĐĂNG NHẬP / ĐĂNG KÝ BẰNG POPUP phía khách (lệnh Tín 2026-11-23,
 * giống hệt site top-up bntgame.com): xoá hẳn trang /login + /register
 * riêng — mọi luồng (guard trang bắt đăng nhập, action lỗi, OAuth lỗi…)
 * đều chuyển về trang chủ kèm tham số mở popup:
 *   /?auth=login|register|2fa&next=<đích>&err=<lỗi>&msg=<tin>&ref=<mã GT>
 * Module THUẦN (không import máy chủ) — dùng được cả phía client
 * (components/auth-modal) lẫn server (actions, guard, route OAuth).
 */

export type AuthPopupMode = "login" | "register" | "2fa";

export function isAuthPopupMode(v: unknown): v is AuthPopupMode {
  return v === "login" || v === "register" || v === "2fa";
}

/**
 * Chuẩn hoá tham số "next" (trang đích sau đăng nhập) — CHỐNG OPEN
 * REDIRECT nhiều lớp: chỉ nhận đường dẫn NỘI BỘ bắt đầu bằng "/" (không
 * "//", không backslash, không scheme), tối đa 512 ký tự, không trỏ về
 * chính các bề mặt auth/API (tránh vòng lặp popup) và không lồng tham số
 * auth= (tránh mở popup trong popup). Lạ/trống -> null (nơi gọi tự rơi
 * về đích mặc định theo vai trò).
 */
export function safeNextPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || v.length > 512) return null;
  if (!v.startsWith("/") || v.startsWith("//")) return null;
  if (v.includes("\\")) return null;
  if (/^\/(login|register|api)(\/|$|\?)/.test(v)) return null;
  if (/[?&]auth=(login|register|2fa)(&|$)/.test(v)) return null;
  return v;
}

/** Dựng URL trang chủ mở popup auth với các tham số đã chuẩn hoá. */
export function authPopupUrl(
  mode: AuthPopupMode,
  opts: { next?: string | null; err?: string; msg?: string; ref?: string } = {},
): string {
  const p = new URLSearchParams();
  p.set("auth", mode);
  const n = safeNextPath(opts.next);
  if (n) p.set("next", n);
  if (opts.err) p.set("err", opts.err);
  if (opts.msg) p.set("msg", opts.msg);
  const ref = (opts.ref || "").trim().toUpperCase();
  if (ref) p.set("ref", ref);
  return `/?${p.toString()}`;
}
