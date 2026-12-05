import { prisma } from "./db";
import { getPriceChangeMarks } from "./price-marks";

/** SUẤT TỰ ĐIỀN cho mục "Sản phẩm nổi bật" trang chủ (Tín lệnh
 *  2026-12-04 22:25): ngoài sản phẩm GHIM, mục tự show thêm
 *  sản phẩm Premium MỚI RA hoặc MỚI ĐIỀU CHỈNH GIÁ; ghim đứng
 *  trước, suất tự điền xếp sau, tổng cả mục tối đa 10 thẻ
 *  (phần kẹp tổng nằm ở lưới phía khách).
 *
 *  Ứng viên = sản phẩm Premium ĐANG BẬT thuộc catalog hợp
 *  nhất (providerId == null, active), CHƯA ghim — KỂ CẢ sản
 *  phẩm CHƯA CÓ GÓI (từ chốt 2026-12-05 "chưa có gói thì
 *  hiện liên hệ": sản phẩm 0 gói là hạng mục bình thường của
 *  lưới, thẻ của nó hiện "Liên hệ"; trước đây ứng
 *  viên bị kẹp "có ít nhất 1 gói active giá > 0" nên sản
 *  phẩm chưa mở gói không bao giờ được tự điền). Độ mới
 *  của 1 sản phẩm = max(thời điểm tạo
 *  PremiumProduct.createdAt, mốc đổi giá gần nhất ở
 *  lib/price-marks); xếp độ mới giảm dần, hoà thì id lớn
 *  hơn đứng trước. */
export async function getFeaturedFillIds(excludeIds: number[], limit = 10): Promise<number[]> {
  const exclude = new Set(
    (excludeIds ?? []).map((n) => Math.floor(Number(n))).filter((n) => Number.isFinite(n) && n > 0),
  );
  const [products, marks] = await Promise.all([
    prisma.premiumProduct.findMany({
      where: { providerId: null, active: true },
      select: { id: true, createdAt: true },
    }),
    getPriceChangeMarks().catch(() => new Map<number, number>()),
  ]);
  const ranked = products
    .filter((p) => !exclude.has(p.id))
    .map((p) => ({ id: p.id, fresh: Math.max(p.createdAt.getTime(), marks.get(p.id) ?? 0) }))
    .sort((a, b) => b.fresh - a.fresh || b.id - a.id);
  return ranked.slice(0, Math.max(0, limit)).map((r) => r.id);
}
