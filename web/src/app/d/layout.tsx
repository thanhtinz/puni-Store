import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { dashBotName, DASH_BOT_NAME_FALLBACK } from "@/lib/discord-dash";

/** Layout chung của toàn bộ bề mặt store.puni.bot (trang đăng
 *  nhập, /denied và khu (dash)). Chỉ lo metadata: tiêu đề trang lấy
 *  từ TÊN BOT (bot tự báo trong discord_bot_status_json) — lệnh Tín
 *  2026-11-28: admin không còn hiện tên "BNT Shop" và không dùng
 *  setting site_name cho các bề mặt này nữa. */
export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings().catch(() => null);
  const name = s ? dashBotName(s) : DASH_BOT_NAME_FALLBACK;
  // Ghi đè cả og:site_name + apple-mobile-web-app-title mà layout
  // gốc đặt là tên shop — bề mặt admin chỉ hiện tên bot.
  return {
    title: name,
    openGraph: { siteName: name },
    twitter: { title: name },
    appleWebApp: { title: name },
  };
}

export default function DashRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
