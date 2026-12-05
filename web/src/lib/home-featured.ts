import { prisma } from "./db";
import { getPriceChangeMarks } from "./price-marks";

/** SUẤT TỰ ĐIỀN cho mục "Sản phẩm nổi bật" trang chủ (Tín lệnh
 *  2026-12-04 22:25): ngoài sản phẩm GHIM, mục tự show thêm
 *  sản phẩm Premium MỚI RA hoặc MỚI ĐIỀU CHỈNH GIÁ; ghim đứng
 *  trước, suất tự điền xếp sau, tổng cả mục tối đa 10 thẻ
 *  (phần kẹp tổng nằm ở lưới phía khách).
 *
 *  Ứng viên = sản phẩm Premium ĐANG BÁN thuộc catalog hợp
 *  nhất (providerId == null, active, có ít nhất 1 gói active
 *  giá > 0 — đúng điều kiện API catalog phía khách dùng để
 *  đưa sản phẩm vào lưới), CHƯA ghim. Độ mới của 1 sản phẩm
 *  = max(thời điểm tạo PremiumProduct.createdAt, mốc đổi giá
 *  gần nhất ở lib/price-marks); xếp độ mới giảm dần, hoà thì
 *  id lớn hơn đứng trước. */
export async function getFeaturedFillIds(excludeIds: number[], limit = 10): Promise<number[]> {
  const exclude = new Set(
    (excludeIds ?? []).map((n) => Math.floor(Number(n))).filter((n) => Number.isFinite(n) && n > 0),
  );
  const [products, priced, marks] = await Promise.all([
    prisma.premiumProduct.findMany({
      where: { providerId: null, active: true },
      select: { id: true, createdAt: true },
    }),
    prisma.premiumVariant.groupBy({
      by: ["productId"],
      where: { active: true, price: { gt: 0 }, product: { providerId: null, active: true } },
    }).catch(() => [] as { productId: number }[]),
    getPriceChangeMarks().catch(() => new Map<number, number>()),
  ]);
  const sellable = new Set((priced as { productId: number }[]).map((r) => r.productId));
  const ranked = products
    .filter((p) => sellable.has(p.id) && !exclude.has(p.id))
    .map((p) => ({ id: p.id, fresh: Math.max(p.createdAt.getTime(), marks.get(p.id) ?? 0) }))
    .sort((a, b) => b.fresh - a.fresh || b.id - a.id);
  return ranked.slice(0, Math.max(0, limit)).map((r) => r.id);
}
