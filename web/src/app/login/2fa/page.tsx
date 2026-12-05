import { redirect } from "next/navigation";
import { getPending2fa } from "@/lib/auth";
import { authPopupUrl, safeNextPath } from "@/lib/auth-popup";

export const dynamic = "force-dynamic";

/**
 * Trang nhập mã 2FA RIÊNG ĐÃ GỠ (lệnh Tín 2026-11-23): bước 2 của đăng
 * nhập sống NGAY TRONG POPUP (mode "2fa"). Route này là cầu nối mỏng:
 * còn cookie chờ (JWT purpose="2fa", hạn 10 phút) thì về trang chủ mở
 * popup ở bước nhập mã; hết/không có thì mở popup Đăng nhập lại từ đầu.
 */
export default async function LoginTwofaPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParamsPromise;
  const next = safeNextPath(sp.next);
  const pending = await getPending2fa();
  if (!pending) redirect(authPopupUrl("login", { next }));
  redirect(authPopupUrl("2fa", { next }));
}
