import { prisma } from "./db";

/** ================================================================
 *  GIÁ RESELLER KÊNH DISCORD (Phase G — Tín lệnh 2026-11-28;
 *  KIỂU GIẢM chốt lại 2026-11-28 23:06): admin cấp discount cho
 *  một user Discord (hồ sơ BotReseller, quản lý ở Mini App admin)
 *  theo ĐÚNG MỘT TRONG HAI KIỂU (BotReseller.discountMode, chọn
 *  ngay lúc tạo reseller bằng dropdown ở Mini App):
 *   - "GLOBAL" (giảm toàn bộ): CHỈ áp % toàn cục
 *     (BotReseller.discountPercent) cho mọi sản phẩm; các dòng %
 *     riêng BotResellerDiscount bị BỎ QUA hoàn toàn dù có tồn tại.
 *   - "PER_PRODUCT" (giảm từng sản phẩm): CHỈ áp các dòng
 *     BotResellerDiscount — scope PRODUCT = một sản phẩm Premium
 *     tay; scope DECOR = TOÀN BỘ catalog Trang trí Discord (luật
 *     Tín: decor tính là MỘT sản phẩm). % toàn cục bị BỎ QUA;
 *     sản phẩm KHÔNG có dòng riêng = KHÔNG giảm (tuyệt đối không
 *     fallback về % toàn cục — luật chặn toàn cục của Tín).
 *  Áp PHÍA SERVER trong computeCartPayable kênh DISCORD sau flash
 *  sale. QUY TẮC CHỐNG CỘNG DỒN: dòng nào đã ăn discount reseller
 *  thì KHÔNG ăn thêm mã giảm giá. (Pass + Cashback đã gỡ hoàn toàn
 *  2026-11-28 — giảm giá chỉ còn mã giảm giá + reseller.) Kênh WEB
 *  không bao giờ chạm tới đây.
 *  Hồ sơ bị khoá (locked) = coi như không có discount.
 *  ================================================================ */

export type ResellerDiscountMode = "GLOBAL" | "PER_PRODUCT";

/** Chuẩn hoá mode đọc từ DB: chỉ đúng "PER_PRODUCT" mới là giảm
 *  từng sản phẩm; mọi giá trị khác (kể cả dữ liệu cũ thiếu trường)
 *  = "GLOBAL" — mặc định tương thích ngược của schema. */
export function resellerModeOf(raw: unknown): ResellerDiscountMode {
  return raw === "PER_PRODUCT" ? "PER_PRODUCT" : "GLOBAL";
}

export type ResellerGrant = {
  resellerId: number;
  discordId: string;
  /** Kiểu giảm đang hiệu lực — quyết định đọc track nào. */
  mode: ResellerDiscountMode;
  globalPercent: number;
  /** productId -> percent (scope PRODUCT). */
  productPercents: Map<number, number>;
  /** percent cho toàn bộ decor (scope DECOR), null = chưa cấp. */
  decorPercent: number | null;
};

/** Sản phẩm thuộc khu TRANG TRÍ khi có nguồn đứng sau (providerId
 *  khác NULL) — cùng định nghĩa productScopeWhere("decor") của
 *  Mini App admin; sản phẩm tay (providerId NULL) là Premium. */
export function isDecorProduct(p: { providerId: number | null | undefined }): boolean {
  return p.providerId != null;
}

/** % hiệu lực cho MỘT sản phẩm — đọc MODE TRƯỚC (Tín chốt
 *  2026-11-28 23:06):
 *   - GLOBAL: luôn là % toàn cục; dòng riêng (nếu có) bị bỏ qua.
 *   - PER_PRODUCT: chỉ dòng riêng của đúng phạm vi đó (PRODUCT
 *     theo productId; DECOR cho mọi sản phẩm decor); không có
 *     dòng riêng = 0 — KHÔNG fallback về % toàn cục. */
export function resellerPercentForProduct(
  grant: ResellerGrant,
  product: { id: number; providerId: number | null | undefined },
): number {
  if (grant.mode === "GLOBAL") return grant.globalPercent;
  if (isDecorProduct(product)) {
    return grant.decorPercent != null ? grant.decorPercent : 0;
  }
  const own = grant.productPercents.get(product.id);
  return own != null ? own : 0;
}

/** Số tiền giảm reseller trên `amount` (sau flash): floor(amount ×
 *  %), luôn chừa ít nhất 1 cent phải trả để không bao giờ sinh đơn
 *  0đ qua discount. */
export function resellerDiscountAmount(amount: number, pct: number): number {
  if (amount <= 1 || pct <= 0) return 0;
  return Math.min(Math.floor((amount * pct) / 100), amount - 1);
}

/** Nạp grant của reseller theo userId tài khoản bóng (dc_). Không
 *  có hồ sơ / hồ sơ bị khoá = null (giá thường). */
export async function getResellerGrantForUser(userId: number): Promise<ResellerGrant | null> {
  const row = await prisma.botReseller.findFirst({
    where: { userId },
    include: { discounts: true },
  });
  if (!row || row.locked) return null;
  const productPercents = new Map<number, number>();
  let decorPercent: number | null = null;
  for (const d of row.discounts) {
    if (d.scope === "DECOR") decorPercent = d.percent;
    else if (d.scope === "PRODUCT" && d.productId != null) productPercents.set(d.productId, d.percent);
  }
  return {
    resellerId: row.id,
    discordId: row.discordId,
    mode: resellerModeOf((row as { discountMode?: unknown }).discountMode),
    globalPercent: row.discountPercent,
    productPercents,
    decorPercent,
  };
}

/** % reseller hiệu lực cho một variantId cụ thể (tiện cho tầng tạo
 *  đơn ghi meta đối soát + chặn mã giảm giá): 0 = không áp. */
export async function resellerPercentForVariant(userId: number, variantId: number): Promise<number> {
  const grant = await getResellerGrantForUser(userId);
  if (!grant) return 0;
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: variantId },
    select: { product: { select: { id: true, providerId: true } } },
  });
  if (!variant) return 0;
  return resellerPercentForProduct(grant, variant.product);
}
