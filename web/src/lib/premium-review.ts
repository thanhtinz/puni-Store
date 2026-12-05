/** LUẬT NỘP ĐÁNH GIÁ PREMIUM — MỘT BẢN DUY NHẤT dùng chung cho
 *  cả 2 đường nộp: server action của khu dashboard
 *  (submitPremiumReviewAction) và API của form đánh giá CÔNG
 *  KHAI ở trang chi tiết (route /api/pub/premium-review, form
 *  ReviewFormPub dùng chung mọi họ). Kiểm tra fail-closed y
 *  hệt luật cũ của action: khách phải có đơn chứa đúng sản
 *  phẩm với trạng thái không phải CANCELED/REFUNDED, mỗi
 *  khách 1 đánh giá/sản phẩm (upsert theo unique
 *  productId_userId), giới hạn tốc độ 30 lần/giờ. */
import { prisma } from "@/lib/db";
import { REVIEW_MIN_LENGTH, REVIEW_MAX_LENGTH } from "@/lib/limits";
import { rateLimitExceeded } from "@/lib/rate-limit";

export class PremiumReviewError extends Error {}

export async function submitPremiumReview(
  userId: number,
  input: { slug: string; rating: unknown; content: unknown; imageUrl?: unknown },
): Promise<{ rating: number; content: string; imageUrl: string | null }> {
  if (rateLimitExceeded(`review|${userId}`, 30, 3600000)) {
    throw new PremiumReviewError("Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  }
  const slug = String(input.slug || "");
  const product = await prisma.premiumProduct.findUnique({
    where: { slug },
    select: { id: true, variants: { select: { id: true } } },
  });
  if (!product) throw new PremiumReviewError("Không tìm thấy sản phẩm");
  const bought = await prisma.premiumOrder.findFirst({
    where: { userId, variantId: { in: product.variants.map((v) => v.id) }, status: { notIn: ["CANCELED", "REFUNDED"] } },
    select: { id: true },
  });
  if (!bought) throw new PremiumReviewError("Chỉ khách đã mua sản phẩm mới được đánh giá");
  const rating = Math.min(5, Math.max(1, parseInt(String(input.rating ?? "5")) || 5));
  const content = String(input.content || "").trim().slice(0, REVIEW_MAX_LENGTH);
  if (content.length < REVIEW_MIN_LENGTH) {
    throw new PremiumReviewError("Vui lòng viết vài dòng nhận xét về sản phẩm");
  }
  /* Ảnh đính kèm: chỉ nhận URL ảnh đã tải lên hệ thống (/media/)
   * hoặc https — cùng chuẩn route feedback phía bot, URL lạ
   * không lọt được vào bản ghi. */
  const rawImg = typeof input.imageUrl === "string" ? input.imageUrl.trim() : "";
  const imageUrl = rawImg && (rawImg.startsWith("/media/") || rawImg.startsWith("https://")) ? rawImg.slice(0, 500) : null;
  const saved = await prisma.premiumReview.upsert({
    where: { productId_userId: { productId: product.id, userId } },
    create: { productId: product.id, userId, rating, content, imageUrl },
    update: { rating, content, ...(imageUrl ? { imageUrl } : {}) },
    select: { rating: true, content: true, imageUrl: true },
  });
  return saved;
}
