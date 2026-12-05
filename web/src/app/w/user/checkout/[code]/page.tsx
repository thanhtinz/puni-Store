import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getBotDisplayName } from "@/lib/discord-activity";
import WebSurfaceShell from "../../../_shell";

/**
 * Route WEB /user/checkout/<mã đơn> — TRANG CHECKOUT RIÊNG của
 * 1 đơn ở khu /user (Tín lệnh 2026-12-02 23:27: "mua hàng ->
 * trang checkout (nếu lỡ mất trang checkout thì vào Đơn hàng
 * vẫn hiện đến khi hết thời gian chờ) -> thanh toán -> giao
 * hàng"). Middleware rewrite /user/checkout/<mã> -> đây; mã
 * hợp lệ: PUNI<số> (đơn catalog + đơn Trang trí) hoặc BST<số>
 * (đơn Boost) — middleware đã lọc, redirect dưới đây là lớp
 * chặn phụ khi vào thẳng route nội bộ. Đây là NHÀ DUY NHẤT
 * của thanh toán ở cửa web: mọi form mua (chi tiết Premium/
 * Boost/Decor + giỏ hàng) tạo đơn xong đều điều hướng về đây,
 * và mục Đơn hàng mở lại đúng trang này cho đơn đang chờ
 * thanh toán. Nội dung (tóm tắt đơn + đồng hồ đếm ngược hạn
 * chờ + chọn/đổi phương thức + trạng thái tự cập nhật) nằm
 * trong CheckoutPage của shop v10, nhận mã qua checkoutCode.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const botName = await getBotDisplayName().catch(() => "Puni");
  return { title: `${botName} — Thanh toán`, robots: { index: false, follow: false } };
}

export default async function WebUserCheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ denied?: string; err?: string }>;
}) {
  const { code } = await params;
  if (!/^(PUNI|BST|PRE)\d{4,}$/.test(code)) redirect("/orders");
  return <WebSurfaceShell surface="user" initialTab="shop" checkoutCode={code} searchParams={searchParams} />;
}
