import { redirect } from "next/navigation";
import { getSettings } from "@/lib/settings";
import { authPopupUrl, safeNextPath } from "@/lib/auth-popup";

/**
 * Trang /register RIÊNG ĐÃ GỠ (lệnh Tín 2026-11-23): đăng ký phía khách
 * chỉ còn qua POPUP trên trang chủ. Route này là cầu nối mỏng cho link
 * cũ + link giới thiệu (?ref=/?aff=): chuyển về trang chủ mở popup Đăng
 * ký, giữ ref để AffTracker đếm click và action gắn đúng người giới
 * thiệu như trước. Công tắc module Đăng ký tắt -> về thẳng trang chủ
 * (giữ hành vi cũ của trang đăng ký).
 */
export default async function RegisterPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ next?: string; err?: string; msg?: string; ref?: string; aff?: string }> }) {
  const sp = await searchParamsPromise;
  const settings = await getSettings().catch(() => null);
  if (settings?.module_register === "0") redirect("/");
  redirect(authPopupUrl("register", { next: safeNextPath(sp.next), err: sp.err, msg: sp.msg, ref: sp.ref || sp.aff }));
}
