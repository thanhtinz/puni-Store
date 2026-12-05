import localFont from "next/font/local";
import { Bangers, BioRhyme, Caveat_Brush, Cherry_Bomb_One, Chicle, MuseoModerno, Pirata_One, Pixelify_Sans, Special_Elite, UnifrakturMaguntia, Zilla_Slab } from "next/font/google";

/**
 * Font cho các route WEB của bề mặt bot (/user /staff /admin) —
 * ĐÚNG bộ font của Mini App (src/app/miniapp/page.tsx: Be Vietnam
 * Pro + Baloo 2 qua file TTF đóng gói trong src/app/miniapp/fonts,
 * cộng bảng font kiểu-tên-hiển-thị Discord) để hai cửa trông như
 * một. Khai báo riêng ở đây thay vì import từ page của Mini App
 * (page không export các hằng font) — Mini App giữ nguyên 100%.
 */
const beVietnamPro = localFont({
  src: [
    { path: "../miniapp/fonts/BeVietnamPro-Regular.ttf", weight: "400", style: "normal" },
    { path: "../miniapp/fonts/BeVietnamPro-SemiBold.ttf", weight: "600", style: "normal" },
    { path: "../miniapp/fonts/BeVietnamPro-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-bvp",
  display: "swap",
});
const baloo2 = localFont({
  src: [
    { path: "../miniapp/fonts/Baloo2-Bold.ttf", weight: "700", style: "normal" },
    { path: "../miniapp/fonts/Baloo2-ExtraBold.ttf", weight: "800", style: "normal" },
  ],
  variable: "--font-baloo",
  display: "swap",
});

const nsFont1 = Bangers({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-1", display: "swap", preload: false });
const nsFont2 = BioRhyme({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-2", display: "swap", preload: false });
const nsFont3 = Cherry_Bomb_One({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-3", display: "swap", preload: false });
const nsFont4 = Chicle({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-4", display: "swap", preload: false });
const nsFont5 = Special_Elite({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-5", display: "swap", preload: false });
const nsFont6 = MuseoModerno({ weight: "700", subsets: ["latin", "latin-ext"], variable: "--font-ns-6", display: "swap", preload: false });
const nsFont7 = UnifrakturMaguntia({ weight: "400", subsets: ["latin"], variable: "--font-ns-7", display: "swap", preload: false });
const nsFont8 = Pixelify_Sans({ weight: "500", subsets: ["latin", "latin-ext"], variable: "--font-ns-8", display: "swap", preload: false });
const nsFont9 = Caveat_Brush({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-ns-9", display: "swap", preload: false });
const nsFont10 = Pirata_One({ weight: "400", subsets: ["latin"], variable: "--font-ns-10", display: "swap", preload: false });
const nsFont12 = Zilla_Slab({ weight: "600", subsets: ["latin", "latin-ext"], variable: "--font-ns-12", display: "swap", preload: false });

export const WEB_FONT_CLASSNAME = [
  beVietnamPro.variable,
  baloo2.variable,
  nsFont1.variable, nsFont2.variable, nsFont3.variable, nsFont4.variable, nsFont5.variable,
  nsFont6.variable, nsFont7.variable, nsFont8.variable, nsFont9.variable, nsFont10.variable, nsFont12.variable,
].join(" ");
