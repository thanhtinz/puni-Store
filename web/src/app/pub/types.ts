/** Dữ liệu THẬT trang chủ công khai v10 — server component (page.tsx)
 *  đọc từ lib của repo rồi truyền xuống client component dưới dạng
 *  props thuần JSON. Không trường nào được bịa: giá/tên/đếm đều từ
 *  catalog bot, gói boost, decor web, FAQ hỗ trợ và BXH chi tiêu. */

export type PubCardKind = "product" | "boost" | "decor";
export type PubCoverKind = "capcut" | "premium" | "decor" | "boost" | "generic";

export type PubCard = {
  key: string;
  kind: PubCardKind;
  /** Nhóm lọc ở chips: premium | decor | boost */
  cat: "premium" | "decor" | "boost";
  cover: PubCoverKind;
  /** Ảnh bìa THẬT của sản phẩm — có thì thẻ dùng ảnh này
   *  (đúng ảnh trang chi tiết hiện), null mới lùi về bìa vẽ
   *  PubCover (đồng bộ ảnh mọi trang, Tín lệnh 2026-12-05). */
  image: string | null;
  title: string;
  /** Tên danh mục thật (sản phẩm) — hiển thị ở dòng .pcat */
  categoryName: string | null;
  /** Tên gói rẻ nhất của sản phẩm (meta phụ) */
  variantName: string | null;
  variantCount: number;
  /** Boost: số boost + số tháng của gói */
  boosts: number | null;
  months: number | null;
  /** Decor ghim: số bộ + tổng món thật */
  decorCollections: number | null;
  decorItems: number | null;
  /** Giá từ (VNĐ) — null = chưa có giá hiển thị */
  priceFrom: number | null;
  /** Kiểu giao cho pill trên bìa thẻ kk (đồng bộ thẻ chuẩn,
   *  Tín lệnh 2026-12-05 15:28): "auto" | "manual"; sản phẩm
   *  chưa có gói (giá null) -> không gắn pill nên để trống. */
  delivery?: "auto" | "manual" | null;
  /** Boost: cả 2 nguồn (Veyra + SubSavr) đều hết cho duration
   *  của gói này -> card hiện nhãn "Tạm hết hàng" thay nút. */
  outOfStock?: boolean;
  href: string;
  /** Thống kê THẬT cho dòng ★ của thẻ kk (mục danh mục / yêu
   *  thích ở trang chủ): điểm TB + số lượt đánh giá + đã bán.
   *  Thiếu = hiện "Chưa có đánh giá | Đã bán 0" trung thực. */
  rating?: number | null;
  reviewCount?: number;
  sold?: number;
};

export type PubFaq = { q: string; a: string };

export type PubLeaderRow = {
  rank: number;
  name: string;
  spentVnd: string;
  orders: number;
};

export type PubHomeData = {
  shopName: string;
  /** Slogan từ Cấu hình website (settings.site_tagline) — hiện ở
   *  chân trang thay cho câu mô tả mặc định khi chủ shop có đặt. */
  tagline: string;
  /** Dòng chữ chân trang riêng (settings.footer_text) — trống =
   *  không hiện. */
  footerText: string;
  /** Link liên hệ nhà phát triển (card "Lập trình bởi thanhtinz"). */
  devFacebookUrl: string;
  devDiscordUrl: string;
  /** Link "Vào server" — settings.discord_invite_url do chủ shop
   *  đặt ở /tinklh/cauhinhweb; trống thì rơi về "/user". */
  inviteHref: string;
  /** Người đang có PHIÊN WEB hợp lệ (header hiện avatar + tên
   *  thay nút Đăng nhập — Tín bắt 2026-12-01 20:34); null khi
   *  chưa đăng nhập. */
  viewer: { name: string; avatarUrl?: string | null; rankName?: string | null } | null;
  /** OAuth Google đã cấu hình đủ chưa (nút Google trong popup
   *  đăng nhập bật/tắt theo đây). */
  googleConfigured: boolean;
  /** Tự mở popup đăng nhập khi tải trang (vd quay lại từ nút
   *  Google lúc chưa cấu hình: ?login=google_pending). */
  autoLogin: boolean;
  googlePending: boolean;
  /** Email hỗ trợ chính thức (Setting support_email) — hiện ở
   *  footer trang chủ dạng mailto. */
  supportEmail: string;
  loginHref: string;
  /** Banner hero TẢI LÊN từ /tinklh/banner (chỉ banner đang
   *  bật, đã sắp theo thứ tự) — rỗng thì hero giữ hình Boost
   *  vẽ sẵn làm dự phòng. */
  banners: { imageUrl: string; href: string }[];
  /** Dữ kiện band FLASH SALE ở trang chủ: đợt đang chạy hoặc
   *  đợt sắp tới gần nhất, số THẬT từ lib/flash (không bịa);
   *  null = không có đợt nào -> ẨN band. */
  flashBand: { mode: "active" | "upcoming"; name: string; percent: number; fromPrice: number | null; targetIso: string } | null;
  /** GHIM cho mục "Sản phẩm nổi bật" (Setting home_pins —
   *  quản ở /tinklh/sanpham): lưới trang chủ ở chế độ nổi bật
   *  CHỈ hiện các sản phẩm/thẻ đã ghim này. */
  pins: { productIds: number[]; boost: boolean; decor: boolean };
  /** MỤC SHOW THEO DANH MỤC (Setting home_cat_sections — quản
   *  ở /tinklh/home-sections): mỗi mục 1 danh mục + title tuỳ
   *  ý, cards là sản phẩm thật thuộc danh mục (tối đa 8). */
  homeSections: { id: string; title: string; cards: PubCard[] }[];
  /** Thẻ cho mục "Sản phẩm yêu thích" (chỉ khi khách đã đăng
   *  nhập và có thả tim; rỗng = ẩn mục). */
  favoriteCards: PubCard[];
  cards: PubCard[];
  /** Bộ sưu tập decor THẬT cho band tối ở trang chủ (redesign
   *  2026-12-04): tên + bìa + số món, tối đa 8 bộ đầu. */
  decorCols: { name: string; slug: string; bannerUrl: string | null; productCount: number }[];
  faqs: PubFaq[];
  leaderboard: PubLeaderRow[];
  /** Sản phẩm dùng cho thẻ "Xem trước đơn hàng" ở hero (thật) */
  heroProduct: { title: string; variantName: string | null; price: number | null } | null;
  /** Giao diện theo mùa lễ (settings.web_seasonal_theme — chủ shop
   *  chọn ở /tinklh/cauhinhweb): "christmas" = tuyết rơi + dây
   *  đèn header ở trang chủ; khác = tắt. */
  seasonalTheme: "off" | "christmas";
  /** Nhãn chạy ở marquee dưới hero — tên dịch vụ thật */
  marqueeItems: string[];
  /** Ngôn ngữ + tiền tệ hiển thị ban đầu (cookie của khách,
   *  mặc định vi + VND) — client giữ state từ đây. */
  initialLang: import("./i18n").Lang;
  initialCurrency: import("@/lib/money").CurrencyCode;
  /** Snapshot tỉ giá (rates theo USD) để quy đổi giá hiển thị;
   *  null = chưa lấy được tỉ giá -> hiện giá VNĐ gốc. */
  fxRates: Record<string, number> | null;
};
