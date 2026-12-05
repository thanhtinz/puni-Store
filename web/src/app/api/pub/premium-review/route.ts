import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { submitPremiumReview, PremiumReviewError } from "@/lib/premium-review";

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
 */
export async function POST(req: NextRequest) {
  const session = await getSession().catch(() => null);
  if (!session) {
    return NextResponse.json({ ok: false, error: "Bạn cần đăng nhập để đánh giá." }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "Dữ liệu không hợp lệ." }, { status: 400 });
  }
  try {
    const saved = await submitPremiumReview(session.id, {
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
