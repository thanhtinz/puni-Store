import type { Metadata } from "next";
import localFont from "next/font/local";
import { Bangers, BioRhyme, Caveat_Brush, Cherry_Bomb_One, Chicle, MuseoModerno, Pirata_One, Pixelify_Sans, Special_Elite, UnifrakturMaguntia, Zilla_Slab } from "next/font/google";
import ActivityShell from "./activity-shell";
import { getBotDisplayName } from "@/lib/discord-activity";

/* Font của Mini App theo mẫu BẢN SÁNG đã duyệt (Tín duyệt
 * 13:37 EST 2026-11-28): chữ thường Be Vietnam Pro, số liệu
 * Baloo 2. File TTF là bộ font dự án đã đóng gói sẵn cho thẻ
 * thành viên (bot/assets/fonts) — nạp RIÊNG cho route này qua
 * next/font/local, phơi qua biến CSS --font-bvp/--font-baloo
 * để vỏ + SPA dùng; không đổi font của phần web còn lại. */
const beVietnamPro = localFont({
  src: [
    { path: "./fonts/BeVietnamPro-Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/BeVietnamPro-SemiBold.ttf", weight: "600", style: "normal" },
    { path: "./fonts/BeVietnamPro-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-bvp",
  display: "swap",
});
const baloo2 = localFont({
  src: [
    { path: "./fonts/Baloo2-Bold.ttf", weight: "700", style: "normal" },
    { path: "./fonts/Baloo2-ExtraBold.ttf", weight: "800", style: "normal" },
  ],
  variable: "--font-baloo",
  display: "swap",
});

/* Font cho KIỂU TÊN HIỂN THỊ Discord (display_name_styles —
 * Tín lệnh 2026-11-30): Discord dùng font bản quyền riêng, KHÔNG
 * nhúng lậu — bảng dưới map font_id sang font MỞ gần nhất (nạp
 * qua next/font/google, file tự host trong build; preload tắt
 * nên chỉ tải khi thật có tên dùng font đó):
 *   1 Bangers        = Bangers (đúng mặt chữ Discord dùng)
 *   2 BioRhyme       = BioRhyme (đúng mặt chữ)
 *   3 Sakura         = Cherry Bomb One (đúng mặt chữ)
 *   4 Jellybean      = Chicle (đúng mặt chữ)
 *   5 Compagnon      ≈ Special Elite (gần đúng: máy chữ)
 *   6 Modern         = MuseoModerno (đúng mặt chữ)
 *   7 Medieval       ≈ UnifrakturMaguntia (gần đúng: blackletter)
 *   8 8Bit           = Pixelify Sans (đúng mặt chữ)
 *   9 Ribes          ≈ Caveat Brush (gần đúng: cọ viết tay)
 *  10 Vampyre        ≈ Pirata One (gần đúng: sắc tối)
 *  11 gg sans        = font mặc định của app (không nạp riêng)
 *  12 Tempo          = Zilla Slab (đúng mặt chữ)
 * Biến CSS --font-ns-<font_id> để activity-user dựng style tên. */
const nsFont1 = Bangers({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-1", display: "swap", preload: false });
const nsFont2 = BioRhyme({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-2", display: "swap", preload: false });
const nsFont3 = Cherry_Bomb_One({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-3", display: "swap", preload: false });
const nsFont4 = Chicle({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-4", display: "swap", preload: false });
const nsFont5 = Special_Elite({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-5", display: "swap", preload: false });
const nsFont6 = MuseoModerno({ weight: "700", subsets: ["latin", "latin-ext"], variable: "--font-ns-6", display: "swap", preload: false });
const nsFont7 = UnifrakturMaguntia({ weight: "400", subsets: ["latin"], variable: "--font-ns-7", display: "swap", preload: false });
const nsFont8 = Pixelify_Sans({ weight: "500", subsets: ["latin", "latin-ext"], variable: "--font-ns-8", display: "swap", preload: false });
const nsFont9 = Caveat_Brush({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-9", display: "swap", preload: false });
const nsFont10 = Pirata_One({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-10", display: "swap", preload: false });
const nsFont12 = Zilla_Slab({ weight: "600", subsets: ["latin", "latin-ext"], variable: "--font-ns-12", display: "swap", preload: false });
const NAME_STYLE_FONT_VARS = [nsFont1, nsFont2, nsFont3, nsFont4, nsFont5, nsFont6, nsFont7, nsFont8, nsFont9, nsFont10, nsFont12].map((f) => f.variable).join(" ");

/**
 * Trang vỏ Mini App Discord (Activities) — từ 2026-11-28 CHỈ
 * DÀNH CHO ADMIN (mở bằng lệnh /admin trên bot; đặc tả gốc ở
 * docs/DAC-TA-DISCORD-MINIAPP-v1.md).
 *
 * Discord nạp trang này qua proxy <client_id>.discordsays.com với
 * URL Mapping "/" → bntshop.com (middleware tự rewrite "/" →
 * "/miniapp" khi request mang tham số instance_id của Activity).
 * Toàn bộ logic SDK nằm ở client component; trang mở thẳng bằng
 * trình duyệt thường sẽ hiện màn CHẨN ĐOÁN (không treo, không
 * trắng) — xem activity-shell.tsx.
 *
 * Tiêu đề trang lấy theo TÊN BOT (động, Tín lệnh 2026-11-28
 * 12:43) — không hardcode tên shop.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const botName = await getBotDisplayName().catch(() => "Puni");
  return {
    title: `${botName} — Mini App Discord`,
    robots: { index: false, follow: false },
  };
}

export default function MiniAppPage() {
  return (
    <div className={`${beVietnamPro.variable} ${baloo2.variable} ${NAME_STYLE_FONT_VARS}`}>
      <ActivityShell />
    </div>
  );
}
