// Lõi THUẦN của FLASH SALE phía BOT — port nguyên cơ chế của web
// (src/lib/flash.ts phía web), KHÔNG tự chế đợt flash riêng:
// đợt flash là dữ kiện của WEB (bảng FlashSale + Setting ở DB web,
// quản trị ở /tinklh/flash-sale phía web). Bot chỉ ĐỌC để các bề
// mặt Discord hiển thị giá KHỚP số tiền web tính trong đơn —
// computeCartPayable phía web áp flash cho MỌI kênh (gồm DISCORD,
// qua cầu nối createCatalogOrder), fail-closed ngoài khung giờ.
// File này không chạm DB/Discord để test độc lập; phần đọc DB web
// nằm ở lib/web-catalog (fetchActiveFlashSale).

/** Một đợt flash đang chạy (đã qua cổng module + trần % của web). */
export interface FlashSaleDeal {
  name: string;
  /** % giảm ĐÃ kẹp trần flash_max_percent. */
  percent: number;
  endsAt: Date;
  /** JSON mảng id sản phẩm Premium của đợt (chuỗi thô từ DB web);
   *  null/rỗng/hỏng = áp toàn bộ sản phẩm — đúng idsInclude của web. */
  productIds: string | null;
}

/** Port flashAppliesToProduct/idsInclude của web: JSON
 *  null/rỗng/không phải mảng/mảng rỗng/hỏng -> áp toàn bộ (true). */
export function flashAppliesToProduct(productIdsJson: string | null, productId: number): boolean {
  if (!productIdsJson || !productIdsJson.trim()) return true;
  try {
    const ids = JSON.parse(productIdsJson) as number[];
    return !Array.isArray(ids) || ids.length === 0 || ids.includes(productId);
  } catch {
    return true;
  }
}

/** Port applyFlashAmount của web: % áp trên giá MỘT đơn vị,
 *  làm tròn, tối thiểu 1đ; percent <= 0 -> giữ nguyên giá. */
export function applyFlashAmount(amount: number, percent: number): number {
  if (!percent || percent <= 0) return amount;
  return Math.max(1, Math.round(amount * (1 - percent / 100)));
}

/** Kẹp % của đợt theo trần admin đặt — port logic trong
 *  getActiveFlashSale của web: trần đọc từ Setting
 *  flash_max_percent; không parse được -> mặc định 90
 *  (DEFAULT_SETTINGS.flash_max_percent phía web); trần kẹp 0..100. */
export function clampFlashPercent(percent: number, capRaw: string | null | undefined): number {
  const raw = parseInt(capRaw || "");
  const cap = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 90;
  return Math.min(percent, cap);
}

/** % flash áp cho 1 sản phẩm: 0 khi không có đợt hoặc đợt không
 *  bao phủ sản phẩm này. */
export function flashPercentForProduct(deal: FlashSaleDeal | null, productId: number): number {
  if (!deal) return 0;
  return flashAppliesToProduct(deal.productIds, productId) ? deal.percent : 0;
}
