import type { ReactNode } from "react";
import Link from "next/link";
import { MobileSideNav, type NavEntry } from "@/components/nav";
import { DisplaySettings } from "@/components/display";
import { NotificationBell } from "@/components/notification-bell";
import { CartHeaderLink } from "@/components/cart";
import { HeaderSearch } from "@/components/header-search";
import { logoutAction } from "@/app/actions/auth";
import { AuthOpenLink } from "@/components/auth-modal";

export type TopBarUser = { username: string; balance: number; role: string; levelLabel: string };

/** Header TRẮNG của khu khách hàng — MỘT component duy nhất cho cả dashboard
 *  và khung công khai/cửa hàng/auth (lệnh Tín 2026-11-07 23:03: "header cũ" là
 *  header khu khách hàng, không phải pill của landing cũ). Bản đã đăng nhập =
 *  nguyên xi markup dashboard trước đây: logo trái; phải = chuông thông báo,
 *  giỏ hàng, Cài đặt hiển thị, chip cấp bậc, chip số dư, tên khách, Admin Panel
 *  (chỉ ADMIN), Đăng xuất. Bản khách chưa đăng nhập: giỏ + Cài đặt + nút
 *  Đăng nhập / Đăng ký theo đúng style nút của thanh này; ngăn kéo mobile
 *  dùng chung MobileSideNav (mục do nơi gọi truyền vào). Logo header =
 *  bản NGANG duy nhất và CHỈ hiện ở desktop (lg+) — mobile/tablet bỏ hẳn
 *  logo khỏi header, chỉ giữ trong menu trượt (lệnh Tín 2026-11-15). */
export function AppTopBar({ user, siteName, logoText, wideLogoUrl, drawerLogoUrl, items, menuFooter, L, M }: {
  user: TopBarUser | null;
  siteName: string;
  logoText: string;
  /** Logo NGANG duy nhất cho header mọi khổ (admin tự tải → logo Puni Store
   *  gói sẵn bản ngang, lib/brand). Co theo khung linh hoạt, không tràn. */
  wideLogoUrl: string;
  drawerLogoUrl: string | null;
  items: NavEntry[];
  menuFooter?: ReactNode;
  L: (t: string) => string;
  M: (n: number) => string;
}) {
  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
      <div className="max-w-[1400px] mx-auto px-3 sm:px-4 h-16 flex items-center gap-2 sm:gap-4">
        <MobileSideNav items={items} siteName={siteName} footer={menuFooter} logoUrl={drawerLogoUrl} logoText={logoText} />
        {/* Logo ngang CHỈ ở desktop (lg+). Mobile/tablet (< lg, đúng
            vùng nút burger hiện): header KHÔNG có logo — logo chỉ giữ
            trong menu trượt (lệnh Tín 2026-11-15, đồng nhất luật đã áp
            ở BNT SMM 2026-11-14; thay luật đợt 118 "logo ngang mọi khổ"
            ở dải < lg). */}
        <Link href="/" className="hidden min-w-0 shrink items-center lg:flex" aria-label={siteName}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={wideLogoUrl} alt={siteName} className="h-10 w-auto max-w-full object-contain object-left" />
        </Link>
        <div className="ml-auto flex items-center gap-1 sm:gap-2.5">
          <HeaderSearch placeholder={L("Tìm sản phẩm...")} searchLabel={L("Tìm kiếm")} closeLabel={L("Đóng")} />
          {user ? (
            <>
              <NotificationBell />
              <CartHeaderLink />
              <DisplaySettings />
              <span className="hidden h-10 items-center rounded-full bg-slate-100 px-3.5 text-xs font-semibold text-slate-600 sm:inline-flex">{L(user.levelLabel)}</span>
              <span className="inline-flex h-10 items-center rounded-full border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-700 sm:text-sm">{M(user.balance)}</span>
              <span className="hidden md:inline text-sm font-medium text-slate-700">{user.username}</span>
              {user.role === "ADMIN" && <Link href="/admin" className="hidden h-10 items-center rounded-full bg-slate-900 px-3.5 text-xs font-bold text-white transition hover:bg-slate-700 md:inline-flex">Admin Panel</Link>}
              <form action={logoutAction} className="hidden sm:block"><button className="btn-ghost btn-sm h-10 whitespace-nowrap">{L("Đăng xuất")}</button></form>
            </>
          ) : (
            <>
              <CartHeaderLink />
              <DisplaySettings />
              {/* <sm: ẩn nút Đăng nhập tại header để logo ngang có chỗ, không
                  chen lấn nút khác (lệnh Tín 2026-11-13). Cửa Đăng nhập vẫn còn
                  trong ngăn kéo mobile; nút Đăng ký giữ nguyên tại header. */}
              <AuthOpenLink mode="login" className="btn-ghost btn-sm h-10 !px-4 whitespace-nowrap max-sm:hidden">{L("Đăng nhập")}</AuthOpenLink>
              <AuthOpenLink mode="register" className="btn-primary btn-sm h-10 !px-4 whitespace-nowrap">{L("Đăng ký")}</AuthOpenLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
