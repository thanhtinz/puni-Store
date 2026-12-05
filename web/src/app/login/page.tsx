import { redirect } from "next/navigation";
import { authPopupUrl, safeNextPath } from "@/lib/auth-popup";

/**
 * Trang /login RIÊNG ĐÃ GỠ (lệnh Tín 2026-11-23): đăng nhập phía khách
 * chỉ còn qua POPUP trên trang chủ. Route này chỉ là cầu nối mỏng cho
 * link cũ (email, bookmark, luồng ngoài) — chuyển về trang chủ kèm
 * tham số mở popup, giữ nguyên next/err/msg để không gãy ngữ cảnh.
 * Đăng nhập ADMIN cũng đi qua đây (guard /admin đá về ?next=/admin)
 * nên popup mở trên mọi host, gồm host Tailscale của khu quản trị.
 */
export default async function LoginPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ next?: string; err?: string; msg?: string }> }) {
  const sp = await searchParamsPromise;
  redirect(authPopupUrl("login", { next: safeNextPath(sp.next), err: sp.err, msg: sp.msg }));
}
