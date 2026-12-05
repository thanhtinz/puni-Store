import { prisma } from "./db";

/**
 * KÊNH THỐNG KÊ SHOP TRÊN DISCORD (lệnh Tín 2026-11-21): một nhóm kênh
 * voice bị khoá Connect (khách chỉ XEM, không vào được) dùng làm bảng
 * hiển thị sống của shop: khách hàng, giờ hoạt động, trạng thái mở
 * cửa, đã bán, đánh giá, nhân viên trực ca. Tên kênh được bot làm mới
 * định kỳ (chỉ khi nội dung đổi). Cấu hình (giờ mở/đóng + role nhân
 * viên) đặt ngay trên bot qua /statsetup và /statconfig, lưu ở bộ
 * setting discord_stat_*; NHÃN của từng kênh sửa ở dashboard
 * (discord_stat_labels) — vòng làm mới đọc lại mỗi lần nên nhãn mới
 * tự áp ở vòng kế tiếp.
 */

export type StatChannelKey = "customers" | "open" | "status" | "sold" | "reviews" | "staff";
export const STAT_CHANNEL_KEYS: StatChannelKey[] = ["customers", "open", "status", "sold", "reviews", "staff"];

export type StatConfig = {
  open: string; // "HH:mm" giờ VN
  close: string; // "HH:mm" giờ VN
  roleId: string;
  categoryId: string;
  channels: Partial<Record<StatChannelKey, string>>;
  labels: Record<StatChannelKey, string>;
};

/** Nhãn mặc định của 6 kênh thống kê — đúng mẫu cứng trước đây.
 *  Từ 2026-11-22 nhãn sửa được ở dashboard (setting
 *  discord_stat_labels); bot đọc lại mỗi vòng làm mới nên đổi nhãn
 *  là vòng kế tiếp tự áp, không cần đường đổi tên riêng. */
export const STAT_DEFAULT_LABELS: Record<StatChannelKey, string> = {
  customers: "Khách hàng",
  open: "Open",
  status: "Trạng thái",
  sold: "Đã bán",
  reviews: "Đánh giá",
  staff: "Nhân viên",
};

/** Tên hiển thị + phần giá trị đi sau nhãn của từng kênh — dùng cho
 *  form sửa nhãn ở dashboard và thông báo lỗi (ghi rõ kênh nào). */
export const STAT_CHANNEL_META: Record<StatChannelKey, { name: string; valueDesc: string }> = {
  customers: { name: "Kênh khách hàng", valueDesc: "tổng số khách hàng" },
  open: { name: "Kênh giờ mở cửa", valueDesc: "khung giờ mở – đóng cửa" },
  status: { name: "Kênh trạng thái", valueDesc: "Đang mở cửa / Đang đóng cửa" },
  sold: { name: "Kênh đã bán", valueDesc: "tổng số đơn đã bán" },
  reviews: { name: "Kênh đánh giá", valueDesc: "tổng số đánh giá" },
  staff: { name: "Kênh nhân viên", valueDesc: "Đang trực ca / Đang nghỉ ngơi" },
};

/** Độ dài tối đa của phần GIÁ TRỊ sau "nhãn: " ở từng kênh (số liệu
 *  rất lớn / khung giờ dài nhất / câu trạng thái dài nhất) — để kiểm
 *  tổng tên kênh không vượt giới hạn 100 ký tự của Discord. */
export const STAT_VALUE_MAX_LEN: Record<StatChannelKey, number> = {
  customers: 15,
  open: 19, // "12:00 AM - 12:00 PM"
  status: 13, // "Đang đóng cửa"
  sold: 15,
  reviews: 15,
  staff: 14, // "Đang nghỉ ngơi"
};

/** Đọc nhãn kênh từ setting discord_stat_labels (JSON theo khoá
 *  kênh). Thiếu/hỏng/rỗng từng kênh thì lùi về nhãn mặc định. */
export function parseStatLabels(raw: string | null | undefined): Record<StatChannelKey, string> {
  let obj: any = {};
  try { obj = JSON.parse(raw || "{}") || {}; } catch { obj = {}; }
  const out = { ...STAT_DEFAULT_LABELS };
  for (const k of STAT_CHANNEL_KEYS) {
    const v = String(obj?.[k] ?? "").trim();
    if (v) out[k] = v.slice(0, 100);
  }
  return out;
}

/** Kiểm một nhãn kênh TRƯỚC khi lưu: không rỗng + cả tên kênh khi
 *  ghép giá trị dài nhất vẫn ≤ 100 ký tự (giới hạn Discord). Trả
 *  thông báo lỗi hoặc null nếu hợp lệ. */
export function statLabelError(key: StatChannelKey, label: string): string | null {
  const v = String(label ?? "").trim();
  if (!v) return "nhãn không được để trống";
  const maxLabel = 100 - 2 - STAT_VALUE_MAX_LEN[key];
  if (v.length > maxLabel) return `nhãn quá dài (tối đa ${maxLabel} ký tự để cả tên kênh không vượt 100 ký tự)`;
  return null;
}

export function statConfigOf(s: Record<string, string>): StatConfig {
  let channels: StatConfig["channels"] = {};
  try { channels = JSON.parse(s.discord_stat_channels || "{}") || {}; } catch { channels = {}; }
  return {
    open: s.discord_stat_open || "08:00",
    close: s.discord_stat_close || "00:00",
    roleId: s.discord_stat_role || "",
    categoryId: s.discord_stat_category || "",
    channels,
    labels: parseStatLabels(s.discord_stat_labels),
  };
}

/** "08:00" -> 480 (phút từ 00:00). Sai định dạng -> null. */
export function parseHm(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || "").trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

/** 480 -> "8:00 AM", 0 -> "12:00 AM", 780 -> "1:00 PM" (đúng mẫu ảnh Tín gửi). */
export function formatHm12(mins: number): string {
  const h24 = Math.floor(mins / 60) % 24;
  const mi = mins % 60;
  const suffix = h24 < 12 ? "AM" : "PM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mi).padStart(2, "0")} ${suffix}`;
}

/**
 * Đang mở cửa? open == close = mở 24/7. close <= open = khung giờ qua
 * nửa đêm (vd 08:00 -> 00:00 nghĩa là tới nửa đêm; 22:00 -> 02:00 là
 * ca đêm). Mốc đóng cửa là ĐỘC QUYỀN (đúng giờ đóng = đã đóng).
 */
export function isOpenNow(openMin: number, closeMin: number, nowMin: number): boolean {
  if (openMin === closeMin) return true;
  if (closeMin > openMin) return nowMin >= openMin && nowMin < closeMin;
  return nowMin >= openMin || nowMin < closeMin;
}

/** Phút hiện tại theo giờ Việt Nam (Asia/Ho_Chi_Minh). */
export function vnNowMinutes(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return h * 60 + m;
}

export type ShopStats = { customers: number; sold: number; reviews: number };

/** Số liệu toàn shop. "Đã bán" dùng ĐÚNG định nghĩa catalog đang dùng
 *  cho từng sản phẩm (đơn PAID/PARTIAL/DELIVERED/COMPLETED — đơn huỷ
 *  và chờ thanh toán không tính). "Đánh giá" = tổng số review. */
export async function getShopStats(): Promise<ShopStats> {
  const [customers, sold, reviews] = await Promise.all([
    prisma.user.count(),
    prisma.premiumOrder.count({ where: { status: { in: ["PAID", "PARTIAL", "DELIVERED", "COMPLETED"] } } }),
    prisma.premiumReview.count(),
  ]);
  return { customers, sold, reviews };
}

/** Dựng 6 tên kênh theo đúng thứ tự hiển thị (khách hàng trước như
 *  ảnh mẫu): "nhãn: giá trị" — nhãn lấy từ cfg.labels (cấu hình ở
 *  dashboard), phần giá trị sống giữ nguyên cơ chế cũ. */
export function statChannelNames(cfg: StatConfig, stats: ShopStats, staffOnline: boolean, nowMin: number): Record<StatChannelKey, string> {
  const openMin = parseHm(cfg.open) ?? 480;
  const closeMin = parseHm(cfg.close) ?? 0;
  const openNow = isOpenNow(openMin, closeMin, nowMin);
  const L = { ...STAT_DEFAULT_LABELS, ...(cfg.labels || {}) };
  return {
    customers: `${L.customers}: ${stats.customers}`,
    open: `${L.open}: ${formatHm12(openMin)} - ${formatHm12(closeMin)}`,
    status: openNow ? `${L.status}: Đang mở cửa` : `${L.status}: Đang đóng cửa`,
    sold: `${L.sold}: ${stats.sold}`,
    reviews: `${L.reviews}: ${stats.reviews}`,
    staff: staffOnline ? `${L.staff}: Đang trực ca` : `${L.staff}: Đang nghỉ ngơi`,
  };
}
