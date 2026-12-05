/**
 * TIỀN TỆ — hàm THUẦN (không import DB/mạng, dùng được cả client
 * lẫn server). Giá GỐC của shop luôn là VNĐ nguyên; các tiền tệ
 * khác chỉ là QUY ĐỔI HIỂN THỊ theo snapshot tỉ giá (lib/fx.ts),
 * trừ đơn PayMeGate tạo bằng đúng tiền tệ khách chọn (Pha 3).
 *
 * Quy tắc làm tròn hiển thị (chốt 2026-12-02):
 * - Số lẻ theo thông lệ: VND/JPY/KRW/IDR = 0 lẻ; còn lại 2 lẻ.
 * - Làm tròn nửa-lên tại đúng số lẻ đó (Intl.NumberFormat lo).
 * - KHÔNG bao giờ để một giá > 0 hiển thị thành 0: nếu quy đổi
 *   làm tròn về 0 ở số lẻ chuẩn, lùi về tối đa 4 chữ số có nghĩa
 *   (ví dụ món rất rẻ tính ra 0,004 USD -> hiện "0,004" thay vì 0).
 */

export const CURRENCIES = [
  { code: "VND", symbol: "₫", name: "Việt Nam Đồng", decimals: 0 },
  { code: "USD", symbol: "$", name: "US Dollar", decimals: 2 },
  { code: "EUR", symbol: "€", name: "Euro", decimals: 2 },
  { code: "GBP", symbol: "£", name: "British Pound", decimals: 2 },
  { code: "CNY", symbol: "¥", name: "Chinese Yuan", decimals: 2 },
  { code: "JPY", symbol: "¥", name: "Japanese Yen", decimals: 0 },
  { code: "KRW", symbol: "₩", name: "South Korean Won", decimals: 0 },
  { code: "THB", symbol: "฿", name: "Thai Baht", decimals: 2 },
  { code: "IDR", symbol: "Rp", name: "Indonesian Rupiah", decimals: 0 },
  { code: "PHP", symbol: "₱", name: "Philippine Peso", decimals: 2 },
  { code: "RUB", symbol: "₽", name: "Russian Ruble", decimals: 2 },
  { code: "INR", symbol: "₹", name: "Indian Rupee", decimals: 2 },
  { code: "AED", symbol: "د.إ", name: "UAE Dirham", decimals: 2 },
  { code: "BRL", symbol: "R$", name: "Brazilian Real", decimals: 2 },
  { code: "TRY", symbol: "₺", name: "Turkish Lira", decimals: 2 },
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number]["code"];

export const CURRENCY_CODES: string[] = CURRENCIES.map((c) => c.code);

export function isCurrencyCode(x: unknown): x is CurrencyCode {
  return typeof x === "string" && CURRENCY_CODES.includes(x);
}

export function currencySymbol(code: string): string {
  return CURRENCIES.find((c) => c.code === code)?.symbol ?? code;
}

/** Nhãn ngắn của tiền tệ cho hàng chọn gọn: VND hiện "VNĐ",
 *  còn lại hiện mã ISO (USD, EUR...). */
export function currencyShortLabel(code: string): string {
  return code === "VND" ? "VNĐ" : code;
}

export function currencyDecimals(code: string): number {
  return CURRENCIES.find((c) => c.code === code)?.decimals ?? 2;
}

/** Snapshot tỉ giá: rates[X] = số đơn vị X đổi được 1 USD
 *  (đúng định dạng open.er-api.com, base USD). fetchedAt = epoch ms. */
export interface FxSnapshot {
  base: "USD";
  rates: Record<string, number>;
  fetchedAt: number;
  /** true khi bản này là bản lưu gần nhất vì lần lấy mới lỗi. */
  stale: boolean;
}

/** VNĐ cho 1 đơn vị của `code` (code=VND -> 1). null khi thiếu tỉ giá. */
export function vndPerUnit(code: string, rates: Record<string, number>): number | null {
  if (code === "VND") return 1;
  const perUsdTarget = rates[code];
  const perUsdVnd = rates["VND"];
  if (!perUsdTarget || !perUsdVnd) return null;
  return perUsdVnd / perUsdTarget;
}

/** Quy đổi số tiền VNĐ -> số tiền theo `code` (chưa định dạng). */
export function convertVnd(vnd: number, code: string, rates: Record<string, number>): number | null {
  const per = vndPerUnit(code, rates);
  if (per == null) return null;
  return vnd / per;
}

/** Định dạng một số tiền ĐÃ quy đổi (đơn vị = `code`). */
export function formatConverted(amount: number, code: string, locale: string): string {
  const d = currencyDecimals(code);
  const rounded = Number(amount.toFixed(d));
  if (amount > 0 && rounded === 0) {
    // Giá trị thật > 0 nhưng làm tròn chuẩn về 0 -> giữ 4 chữ số
    // có nghĩa để khách không thấy giá "0" (xem luật đầu file).
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: 0,
      maximumSignificantDigits: 4,
    }).format(amount);
  }
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  }).format(amount);
}

/** Định dạng giá gốc VNĐ theo tiền tệ hiển thị đã chọn.
 *  Thiếu tỉ giá (rates null) hoặc code=VND -> format VNĐ gốc,
 *  KHÔNG bao giờ chặn hiển thị giá vì thiếu tỉ giá. */
export function formatMoney(
  vnd: number,
  code: string,
  rates: Record<string, number> | null,
  locale: string,
): string {
  if (code !== "VND" && rates) {
    const converted = convertVnd(vnd, code, rates);
    if (converted != null && Number.isFinite(converted)) {
      return formatConverted(converted, code, locale);
    }
  }
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "VND",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(vnd);
}

/** Số tiền dạng chuỗi thập phân CHÍNH XÁC cho API cổng thanh toán
 *  (PayMeGate: amount là string theo số lẻ ISO của currency). */
export function amountString(amount: number, code: string): string {
  const d = currencyDecimals(code);
  return amount.toFixed(d);
}
