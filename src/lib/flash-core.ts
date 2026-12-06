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
  /** Id đợt ở DB web (bảng FlashSale). */
  id: number;
  name: string;
  /** % giảm ĐÃ kẹp trần flash_max_percent. */
  percent: number;
  endsAt: Date;
  /** JSON mảng id sản phẩm Premium của đợt (chuỗi thô từ DB web);
   *  null/rỗng/hỏng = áp toàn bộ sản phẩm — đúng idsInclude của web. */
  productIds: string | null;
  /** JSON map { "<productId>": <giới hạn lượt> } (chuỗi thô từ DB
   *  web, cột limitsJson); null/rỗng/hỏng = không giới hạn lượt —
   *  đúng parseFlashLimits của web. */
  limitsJson: string | null;
}

/** Port parseFlashLimits của web: JSON map productId -> giới hạn
 *  lượt sale; mục không hợp lệ bị bỏ, null/hỏng -> map rỗng. */
export function parseFlashLimits(limitsJson: string | null): Map<number, number> {
  const out = new Map<number, number>();
  if (!limitsJson || !limitsJson.trim()) return out;
  try {
    const obj = JSON.parse(limitsJson) as Record<string, unknown>;
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
    for (const [k, v] of Object.entries(obj)) {
      const pid = Number(k);
      const lim = Math.floor(Number(v));
      if (Number.isInteger(pid) && pid > 0 && Number.isFinite(lim) && lim > 0) out.set(pid, lim);
    }
  } catch {
    return new Map();
  }
  return out;
}

/** Giới hạn lượt của 1 sản phẩm trong đợt; null = không giới hạn. */
export function flashLimitForProduct(deal: FlashSaleDeal, productId: number): number | null {
  return parseFlashLimits(deal.limitsJson).get(productId) ?? null;
}

/** Số lượt CÒN LẠI của 1 sản phẩm theo map đã dùng (đọc từ bảng
 *  FlashSaleUsage của DB web): null = không giới hạn; sản phẩm
 *  ngoài phạm vi đợt -> 0. Port flashRemainingWithUsage của web. */
export function flashRemainingWithUsage(
  deal: FlashSaleDeal | null,
  productId: number,
  usage: Map<number, number>,
): number | null {
  if (!deal) return null;
  if (!flashAppliesToProduct(deal.productIds, productId)) return 0;
  const limit = flashLimitForProduct(deal, productId);
  if (limit == null) return null;
  const used = usage.get(productId) ?? 0;
  return Math.max(0, limit - used);
}

/** % flash HIỆU LỰC cho 1 sản phẩm KÈM lượt còn lại: hết lượt -> 0
 *  (sản phẩm quay về giá thường) — port flashPercentWithUsage của
 *  web, dùng cho MỌI bề mặt hiển thị phía bot. */
export function flashPercentWithUsage(
  deal: FlashSaleDeal | null,
  productId: number,
  usage: Map<number, number>,
): number {
  if (!deal) return 0;
  if (!flashAppliesToProduct(deal.productIds, productId)) return 0;
  const remaining = flashRemainingWithUsage(deal, productId, usage);
  if (remaining !== null && remaining <= 0) return 0;
  return deal.percent;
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
 *  bao phủ sản phẩm này. Có map `usage` (lượt đã dùng) thì hết
 *  lượt cũng về 0 — bề mặt nào có dữ kiện lượt PHẢI truyền vào. */
export function flashPercentForProduct(
  deal: FlashSaleDeal | null,
  productId: number,
  usage?: Map<number, number>,
): number {
  return flashPercentWithUsage(deal, productId, usage ?? new Map());
}
