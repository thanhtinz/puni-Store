/** LUẬT NỘP ĐÁNH GIÁ PREMIUM — MỘT BẢN DUY NHẤT dùng chung cho
 *  cả 2 đường nộp: server action của khu dashboard
 *  (submitPremiumReviewAction) và API của form đánh giá CÔNG
 *  KHAI ở trang chi tiết (route /api/pub/premium-review, form
 *  ReviewFormPub dùng chung mọi họ). Kiểm tra fail-closed y
 *  hệt luật cũ của action: khách phải có đơn chứa đúng sản
 *  phẩm với trạng thái không phải CANCELED/REFUNDED, mỗi
 *  khách 1 đánh giá/sản phẩm (upsert theo unique
 *  productId_userId), giới hạn tốc độ 30 lần/giờ. */
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { REVIEW_MIN_LENGTH, REVIEW_MAX_LENGTH } from "@/lib/limits";
import { rateLimitExceeded } from "@/lib/rate-limit";
import { getSession } from "@/lib/auth";
import { ACTIVITY_COOKIE, getActivitySessionFromToken } from "@/lib/discord-activity";

export class PremiumReviewError extends Error {}

/** Tra id tài khoản (bảng User) của khách mua qua kênh
 *  Discord/web theo ĐÚNG khoá đường mua dùng:
 *  getOrCreateDiscordUser (lib/discord-shop) gắn mọi
 *  PremiumOrder của khách cửa web/Discord vào User có
 *  username "dc_<id phiên>" — id phiên là Discord ID với
 *  khách Discord, "g<id tài khoản web>" với khách Google.
 *  CHỈ TRA, không tạo: khách chưa từng mua thì chưa có bản
 *  ghi -> null (xét như chưa có đơn, fail-closed). */
export async function findPremiumUserIdByDiscordId(discordId: string): Promise<number | null> {
  if (!discordId) return null;
  const username = `dc_${discordId}`.slice(0, 50);
  const u = await prisma.user.findUnique({ where: { username }, select: { id: true } }).catch(() => null);
  return u?.id ?? null;
}

/** DANH TÍNH ĐÁNH GIÁ PREMIUM — CÙNG nguồn sự thật với
 *  header công khai + panel mua (bản sửa 2026-12-05): phiên
 *  dashboard (smmv2_session) HOẶC phiên CỬA WEB
 *  (activity_session via="web" — khách đăng nhập popup
 *  Discord/Google CHỈ có phiên này). Trước đây form + API
 *  đánh giá chỉ nhìn phiên dashboard -> khách web đã đăng
 *  nhập bị coi là vãng lai (form hiện cảnh báo/nút Đăng
 *  nhập sai, nộp lên thì 401) trong khi đơn của họ vẫn gắn
 *  vào User dc_<id phiên> như trên.
 *  - loggedIn: có MỘT trong hai phiên hợp lệ.
 *  - userId: id User để xét đơn đã mua + đánh giá cũ —
 *    phiên dashboard cho thẳng; phiên web tra theo khoá
 *    đường mua; chưa từng mua -> null. */
export async function resolvePremiumReviewIdentity(): Promise<{ userId: number | null; loggedIn: boolean }> {
  const session = await getSession().catch(() => null);
  if (session) return { userId: session.id, loggedIn: true };
  try {
    const jar = await cookies();
    const s = await getActivitySessionFromToken(jar.get(ACTIVITY_COOKIE)?.value);
    if (!s || s.via !== "web" || !s.discordId) return { userId: null, loggedIn: false };
    return { userId: await findPremiumUserIdByDiscordId(s.discordId), loggedIn: true };
  } catch {
    return { userId: null, loggedIn: false };
  }
}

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
