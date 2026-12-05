import Link from "next/link";
import { redirect } from "next/navigation";
import { getStudioSession } from "@/lib/studio-dash";
import { StudioDrawer, type StudioNavItem } from "./drawer";

export const dynamic = "force-dynamic";

/** Điều hướng Message Studio: mỗi tính năng 1 trang riêng (luật "một
 *  chức năng một nhà"); nhóm chỉ là nhãn trình bày trong ngăn kéo. */
const NAV: StudioNavItem[] = [
  { href: "/", label: "Studio", icon: "send", group: "Soạn & gửi" },
  { href: "/designs", label: "Thiết kế của tôi", icon: "layers", group: "Soạn & gửi" },
  { href: "/webhooks", label: "Webhooks", icon: "link", group: "Soạn & gửi" },
  { href: "/templates", label: "Templates", icon: "file", group: "Thư viện" },
  { href: "/history", label: "Lịch sử gửi", icon: "history", group: "Thư viện" },
];

/** Khung Discord Message Studio (luật bố cục dashboard): HEADER RIÊNG
 *  (burger + tên khu + phiên) + MENU BURGER + FOOTER RIÊNG. Header nền
 *  trắng đặc, không backdrop-blur. Layout là cổng bảo vệ OWNER-ONLY:
 *  chưa đăng nhập → /login. */
export default async function StudioDashLayout({ children }: { children: React.ReactNode }) {
  const session = await getStudioSession();
  if (!session) redirect("/login");
  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4">
          <StudioDrawer items={NAV} username={session.username} />
          <Link href="/" className="min-w-0">
            <span className="block truncate text-[15px] font-extrabold leading-5 text-slate-900">Discord Message Studio</span>
            <span className="block text-[11px] leading-4 text-slate-400">Soạn &amp; gửi message qua Webhook</span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden max-w-[180px] truncate text-sm text-slate-500 md:block">{session.username}</span>
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-brand-700">OWNER</span>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5">{children}</main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-2 px-4 py-3 text-xs text-slate-400">
          <span>Discord Message Studio • Công cụ nội bộ của chủ shop</span>
          <span className="ml-auto">discorhook.bntshop.com</span>
        </div>
      </footer>
    </div>
  );
}
