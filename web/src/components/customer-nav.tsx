import type { ReactNode } from "react";
import { prisma } from "@/lib/db";
import { MenuBottomCluster, type NavEntry } from "@/components/nav";
import { I } from "@/components/ui";
import { getSettings } from "@/lib/settings";

type Settings = Awaited<ReturnType<typeof getSettings>>;
type NavUser = { id: number; fullName: string | null; username: string; email: string; role: string };

/** Menu khu khách hàng + cụm đáy menu — NGUỒN DUY NHẤT cho cả layout
 *  dashboard và khung công khai: từ 2026-11-07 23:03 cửa hàng dùng chung
 *  header trắng của khu khách hàng nên ngăn kéo mobile + menu phải giống hệt
 *  nhau ở mọi trang (trước đây đoạn này nằm inline trong dashboard/layout). */
export async function buildCustomerNav(
  user: NavUser,
  s: Settings,
  L: (t: string) => string
): Promise<{ items: NavEntry[]; menuFooter: ReactNode }> {
  const openTickets = await prisma.ticket.count({ where: { userId: user.id, status: "ANSWERED" } });
  const unreadNoti = await prisma.notification.count({ where: { userId: user.id, read: false } });
  const premiumOn = s.module_premium !== "0";
  const affiliateOn = s.module_affiliate !== "0";
  const ticketsOn = s.module_tickets !== "0";
  const apiOn = s.module_api !== "0";
  // Đợt 126 (luật module 2026-11-13): Ưu đãi theo module_promo — tắt ở
  // Admin → Mô-đun thì mục biến mất khỏi menu. Các khu Game Key / Gift
  // Card / Manual / Steam / Telegram ĐÃ GỠ HẲN 2026-11-24 và web shop
  // Trang trí Discord gỡ 2026-11-28 nên không còn mục nào trong menu.
  const promoOn = s.module_promo !== "0";
  // Menu gom nhóm dropdown cho gọn: nhóm nào đang chứa trang hiện tại thì tự mở.
  // Nhóm "Dịch vụ mạng xã hội" (SMM) ĐÃ GỠ (lệnh Tín 2026-11-12 — web tách
  // thành Digital Shop thuần, SMM làm web riêng).
  // Premium KHÔNG còn là nhóm dropdown (lệnh Tín 2026-11-07 23:36): nó là mặt
  // hàng chính nên thành 2 mục phẳng ngay sau Trang chủ — "Tất cả sản phẩm"
  // trỏ về mặt tiền cửa hàng /premium, "Đơn Premium của tôi" giữ lịch sử mua.
  // Tài chính (lệnh Tín 2026-11-13): Ưu đãi + Pass GỘP vào cùng dropdown
  // Tài chính với Lịch sử số dư + Giới thiệu bạn bè — menu chỉ còn ĐÚNG MỘT
  // nhóm "Tài chính" (NavLinks mở nhóm/chấm điểm theo nhãn nên hai nhóm
  // trùng nhãn sẽ xung đột trạng thái mở). Nhóm đứng ở vị trí mục Ưu đãi
  // phẳng trước đây. Ưu đãi: trang công khai gom mã giảm giá dùng cho tất
  // cả (lệnh Tín 2026-11-12); Pass: gói thành viên trả phí (lib/pass.ts) —
  // chỉ hiện khi admin bật pass_enabled, nhãn là tên gói admin đặt
  // (pass_name, trống = "Pass"). Link chữ "Xem mã ưu đãi" ở khối mã giảm
  // của giỏ hàng là cửa khác, giữ nguyên.
  const financeChildren = [
    ...(promoOn ? [{ href: "/uu-dai", label: L("Ưu đãi") }] : []),
    ...(s.pass_enabled === "1" ? [{ href: "/pass", label: (s.pass_name || "").trim() || "Pass" }] : []),
    { href: "/dashboard/giao-dich", label: L("Lịch sử số dư") },
    ...(affiliateOn ? [{ href: "/dashboard/kiem-tien", label: L("Giới thiệu bạn bè") }] : []),
  ];
  const supportChildren = [
    ...(ticketsOn ? [{ href: "/dashboard/ticket", label: L("Hỗ trợ / Ticket"), badge: openTickets }] : []),
    // FAQ đã gộp vào trang Hỗ trợ / Ticket (lệnh Tín 2026-11-09 19:12) — menu
    // chỉ còn một cửa duy nhất; /dashboard/faq redirect về /dashboard/ticket#faq.
    { href: "/dashboard/thong-bao", label: L("Thông báo"), badge: unreadNoti },
    ...(s.module_blog !== "0" ? [{ href: "/dashboard/bai-viet", label: L("Bài viết") }] : []),
  ];
  // Nhóm menu Trang trí Discord ĐÃ GỠ cùng web shop của khu (gỡ
  // nguồn decor đời đầu 2026-11-28) — Trang trí nay bán qua bot Discord.
  // (Đã bỏ phân đoạn nền tảng SMM riêng trong menu theo lệnh Tín 2026-11-07 20:33 —
  // khách đặt đơn qua mục Đặt đơn và tự chọn nền tảng/phân loại trong form.)
  const items: NavEntry[] = [
    { href: "/", label: L("Trang chủ"), icon: I.home },
    ...(premiumOn ? [{ href: "/premium", label: L("Tất cả sản phẩm"), icon: I.gem }] : []),
    { href: "/dashboard/don-premium", label: L("Đơn Premium của tôi"), icon: I.box },
    // Nhóm Tài chính đứng đúng vị trí mục Ưu đãi phẳng trước đây (gộp Ưu
    // đãi + Pass vào đây — xem financeChildren ở trên).
    { label: L("Tài chính"), icon: I.wallet, children: financeChildren },
    ...(apiOn ? [{ href: "/dashboard/api-docs", label: L("Tài liệu API"), icon: I.code }] : []),
    ...(supportChildren.length ? [{ label: L("Hỗ trợ"), icon: I.ticket, children: supportChildren }] : []),
    { href: "/dashboard/ho-so", label: L("Hồ sơ"), icon: I.user },
  ];
  // Cụm đáy menu ghim cố định: tài khoản + Nạp tiền + Admin Panel (chỉ đúng
  // tài khoản đang thấy link Admin Panel như hiện tại: role ADMIN) + Đăng xuất.
  const nameParts = (user.fullName || user.username).trim().split(/\s+/);
  const accountInitials = (nameParts.length > 1 ? nameParts[0][0] + nameParts[nameParts.length - 1][0] : (user.fullName || user.username).slice(0, 2)).toUpperCase();
  const menuFooter = <MenuBottomCluster accountName={user.fullName || user.username} accountEmail={user.email} accountInitials={accountInitials} depositLabel={L("Nạp tiền")} adminLabel={user.role === "ADMIN" ? "Admin Panel" : null} logoutLabel={L("Đăng xuất")} />;
  return { items, menuFooter };
}
