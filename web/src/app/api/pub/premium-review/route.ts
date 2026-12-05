import { NextRequest, NextResponse } from "next/server";
import { resolvePremiumReviewIdentity, submitPremiumReview, PremiumReviewError } from "@/lib/premium-review";

export const dynamic = "force-dynamic";

/**
 * POST /api/pub/premium-review — nộp đánh giá Premium từ FORM
 * ĐÁNH GIÁ CÔNG KHAI dùng chung (ReviewFormPub ở trang chi
 * tiết /premium + URL danh mục). Luật kiểm nằm ở
 * lib/premium-review — ĐÚNG bản mà submitPremiumReviewAction
 * của khu dashboard gọi (fail-closed: phải có đơn chứa đúng
 * sản phẩm, trạng thái không CANCELED/REFUNDED; 1 khách 1
 * đánh giá/sản phẩm). Body JSON: { slug, rating, content,
 * imageUrl? }. Chưa đăng nhập -> 401 (form chỉ hiện cảnh báo,
 * không tới được đây khi chưa đủ điều kiện — đây là lớp chặn
 * thứ hai ở server).
 * CỔNG PHIÊN (sửa 2026-12-05, cùng gốc rễ với form):
 * resolvePremiumReviewIdentity — phiên dashboard HOẶC phiên
 * CỬA WEB (activity_session via="web"), cùng nguồn sự thật
 * với header. Trước đây route chỉ nhận phiên dashboard ->
 * khách cửa web đủ điều kiện vẫn bị 401 khi nộp.
 */
export async function POST(req: NextRequest) {
  const identity = await resolvePremiumReviewIdentity();
  if (!identity.loggedIn) {
    return NextResponse.json({ ok: false, error: "Bạn cần đăng nhập để đánh giá." }, { status: 401 });
  }
  if (identity.userId == null) {
    /* Đã đăng nhập cửa web nhưng chưa từng có bản ghi người
     * mua -> chắc chắn chưa mua sản phẩm nào: chặn fail-closed
     * bằng ĐÚNG câu lỗi của luật nộp trong lib. */
    return NextResponse.json({ ok: false, error: "Chỉ khách đã mua sản phẩm mới được đánh giá" }, { status: 400 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "Dữ liệu không hợp lệ." }, { status: 400 });
  }
  try {
    const saved = await submitPremiumReview(identity.userId, {
      slug: String((body as any).slug || ""),
      rating: (body as any).rating,
      content: (body as any).content,
      imageUrl: (body as any).imageUrl,
    });
    return NextResponse.json({ ok: true, feedback: saved });
  } catch (e) {
    if (e instanceof PremiumReviewError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: 400 });
    }
    return NextResponse.json({ ok: false, error: "Không gửi được đánh giá, vui lòng thử lại" }, { status: 500 });
  }
}
