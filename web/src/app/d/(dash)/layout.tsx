import { redirect } from "next/navigation";
import localFont from "next/font/local";
import { getSettings } from "@/lib/settings";
import { getDashSession, dashBotName } from "@/lib/discord-dash";
import { getDashHomeStats } from "@/lib/discord-dash-stats";
import { TkShell, type TkNavItem, type TkStatusRow } from "./shell";
import "./tk.css";

export const dynamic = "force-dynamic";

/* Be Vietnam Pro đóng gói sẵn của repo (cùng bộ với Mini App /
 * trang pub) — hệ thiết kế /tinklh dùng font này qua --font-bvp. */
const beVietnamPro = localFont({
  src: [
    { path: "../../miniapp/fonts/BeVietnamPro-Regular.ttf", weight: "400", style: "normal" },
    { path: "../../miniapp/fonts/BeVietnamPro-SemiBold.ttf", weight: "600", style: "normal" },
    { path: "../../miniapp/fonts/BeVietnamPro-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-bvp",
  display: "swap",
});

/** Khung dashboard /tinklh — HỆ THIẾT KẾ MỚI (Tín duyệt mockup
 *  2026-12-04 16:02): sidebar navy cố định + topbar trắng + nền
 *  #F3F5F9, thay khung header + ngăn kéo burger cũ. Layout này vẫn
 *  là cổng bảo vệ như cũ: dashboard tắt → màn hình thông báo; chưa
 *  đăng nhập → /login. Menu gom 4 nhóm đúng mockup đã duyệt; các
 *  trang cũ ngoài menu (boards/giveaway/rank/sticky/saved...) vẫn
 *  còn route, chỉ không lên menu — như trước. */
/* Gộp cổng 2026-11-30: dashboard chỉ còn ĐÚNG MỘT mục "Cổng thanh
 * toán" trỏ /puni-gateway (route công khai /tinklh/congthanhtoan);
 * route /gateway cũ là redirect sang đó. */
const NAV: TkNavItem[] = [
  { href: "/tinklh", label: "Tổng quan", icon: "grid" },
  { href: "/tinklh/orders", label: "Đơn hàng", icon: "bag", group: "Bán hàng" },
  { href: "/tinklh/sanpham", label: "Sản phẩm", icon: "cart", group: "Bán hàng" },
  { href: "/tinklh/danhmuc", label: "Danh mục", icon: "layers3", group: "Bán hàng" },
  { href: "/tinklh/flash-sale", label: "Flash Sale", icon: "zap", group: "Bán hàng" },
  { href: "/tinklh/nguoncungcap", label: "Nguồn cung cấp", icon: "bank", group: "Vận hành" },
  { href: "/tinklh/congthanhtoan", label: "Cổng thanh toán", icon: "wallet", group: "Vận hành" },
  { href: "/tinklh/bot", label: "Vận hành bot", icon: "bot", group: "Vận hành" },
  { href: "/tinklh/channels", label: "Kênh Discord", icon: "hash", group: "Vận hành" },
  { href: "/tinklh/stat-channels", label: "Kênh thống kê", icon: "chart", group: "Vận hành" },
  { href: "/tinklh/anti-raid", label: "Chống raid", icon: "shield", group: "Vận hành" },
  { href: "/tinklh/banner", label: "Banner trang chủ", icon: "image", group: "Giao diện web" },
  { href: "/tinklh/home-sections", label: "Mục trang chủ", icon: "list", group: "Giao diện web" },
  { href: "/tinklh/cauhinhweb", label: "Cấu hình website & SEO", icon: "sliders", group: "Giao diện web" },
  { href: "/tinklh/ngonngu", label: "Ngôn ngữ & Tiền tệ", icon: "globe", group: "Giao diện web" },
  { href: "/tinklh/nhansu", label: "Nhân sự & Admin phụ", icon: "users", group: "Hệ thống" },
];

function parseStatus(raw: string | undefined): { online?: boolean; at?: string; username?: string } {
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
function fresh(at?: string): boolean {
  return !!at && Date.now() - new Date(at).getTime() < 90_000;
}

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  if (s.discord_dash_enabled !== "1") {
    return (
      <div className={`tk ${beVietnamPro.variable}`}>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div className="card" style={{ maxWidth: 460, width: "100%", padding: 24, textAlign: "center" }}>
            <h1 style={{ fontSize: 17, fontWeight: 800, color: "var(--ink)", margin: "0 0 8px" }}>Dashboard đang tắt</h1>
            <p style={{ fontSize: 13.5, color: "var(--muted)", margin: 0 }}>
              Dashboard quản lý bot chưa được bật. Vào trang Admin → Discord Bot → mục
              “Dashboard store.puni.bot” để bật và cấu hình lần đầu.
            </p>
          </div>
        </div>
      </div>
    );
  }
  const session = await getDashSession();
  if (!session) redirect("/login");
  /* Tên hiển thị = tên bot tự báo (lệnh Tín 2026-11-28). */
  const botName = dashBotName(s);

  /* Thẻ trạng thái dịch vụ cuối sidebar: nhịp tim THẬT của 2 bot
   * (cùng nguồn trang Tổng quan: *_status_json, tươi < 90 giây). */
  const stMain = parseStatus(s.discord_bot_status_json);
  const stTicket = parseStatus(s.ticket_bot_status_json);
  const mainOnline = !!(stMain.online && fresh(stMain.at));
  const ticketOnline = fresh(stTicket.at);
  const statusRows: TkStatusRow[] = [
    { label: stMain.username || "Puni bán hàng", text: mainOnline ? "Online" : "Offline", online: mainOnline },
    { label: stTicket.username || "Puni Ticket", text: ticketOnline ? "Online" : "Offline", online: ticketOnline },
    { label: "Mini App", text: s.discord_activity_enabled === "1" ? "Đang bật" : "Đang tắt", online: s.discord_activity_enabled === "1" },
  ];
  const stats = await getDashHomeStats().catch(() => null);

  return (
    <div className={`tk ${beVietnamPro.variable}`}>
      <TkShell
        items={NAV}
        username={session.username}
        isSuper={session.isSuper}
        botName={botName}
        statusRows={statusRows}
        pendingOrders={stats?.pendingDelivery || 0}
      >
        {children}
      </TkShell>
    </div>
  );
}
