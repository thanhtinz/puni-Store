/**
 * Định dạng tiền cho kênh Discord (bot + các bề mặt đọc dữ liệu kênh).
 *
 * LỊCH SỬ: lệnh Tín 2026-11-28 "Bot discord giá vnd" — bot KHÔNG BAO GIỜ
 * hiện "$"/"USD"; khi tiền lõi còn là USD cent, module này quy đổi hiển
 * thị qua tỉ giá trung tâm (lib/rates.ts). GĐ3 (lệnh Tín 2026-11-28
 * 22:11 EST "quét lại toàn bộ chuyển qua vnđ hết"): tiền lõi ĐÃ LÀ VNĐ
 * nguyên — module này chỉ còn là định dạng, KHÔNG quy đổi, KHÔNG phụ
 * thuộc tỉ giá. Giá khách thấy không đổi so với trước (58 cent × 260 =
 * 15.080đ — đúng số đã quy đổi hiển thị trước đây).
 */

/** 1350000 -> "1.350.000đ" (chấm phân cách nghìn kiểu Việt Nam). */
export function formatVnd(vnd: number): string {
  const n = Math.round(vnd);
  const sign = n < 0 ? "-" : "";
  const digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}${digits}đ`;
}

/** Số tiền (ĐÃ LÀ VNĐ nguyên — tiền lõi) -> chuỗi hiển thị cho Discord. */
export function discordMoneyText(vndAmount: number): string {
  return formatVnd(vndAmount);
}
