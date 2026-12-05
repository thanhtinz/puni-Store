/** Lọc tên nguồn khỏi văn bản NCC đưa lên bề mặt khách (luật Tín:
 *  phía khách KHÔNG BAO GIỜ hiện tên/loại nguồn — Eris/FZR/nguồn decor đời đầu/
 *  ThaTim...; mở rộng 2026-11-19 cho cả mô tả sản phẩm đồng bộ về).
 *  Mô tả catalog của NCC đôi khi chứa sẵn câu quảng cáo của họ (vd
 *  "Official FazerCards gift code ... reseller.fazercards.com") —
 *  hàm này gỡ token brand + domain brand rồi dọn dấu câu/v khoảng
 *  trắng thừa. Chỉ áp cho TEXT HIỂN THỊ lấy từ NCC; dữ liệu kỹ thuật
 *  (key trường, id) không đi qua đây. */
const BRAND_PATTERNS: RegExp[] = [
  /reseller\.fazercards\.com(?:\/redeem)?/gi,
  /api\.fazercards\.com/gi,
  /fazercards\.com/gi,
  /fazer\s?cards?/gi,
  /\bfzr\.cards\b/gi,
  /\bcheapcord(\.com)?\b/gi,
  /\berisclone\b/gi,
  /\bnaperis(\.com)?\b/gi,
  /\bthatim(\.vn)?\b/gi,
];

export function scrubProviderBrands(text: string | null | undefined): string {
  if (!text) return "";
  let out = String(text);
  for (const re of BRAND_PATTERNS) out = out.replace(re, "");
  // Domain redeem của NCC bị gỡ -> "Redeem at: ..." cụt, đổi thành "Redeem: ...".
  out = out.replace(/\bRedeem at:\s*/gi, "Redeem: ");
  return out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/:\s*:/g, ":")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
