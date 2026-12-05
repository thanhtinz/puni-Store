/** Logic THUẦN về trạng thái form đánh giá công khai — module
 *  trung tính (không "use client", không server-only) để cả
 *  component server (detail-shared/ReviewsSection) lẫn client
 *  (detail-client/ReviewFormPub) cùng dùng được. */
import type { PubReviewFormData } from "./detail-client";

/** Khách có bị CHẶN viết đánh giá không (chỉ khách có đơn ĐÃ
 *  GIAO của đúng sản phẩm — state can_review, hoặc chế độ
 *  general còn sản phẩm chưa đánh giá trong các đơn đã giao —
 *  mới viết được). Từ UX 2026-12-04 19:34: form SHOW RA LUÔN
 *  cho mọi khách, hàm này không còn dùng để thay form bằng
 *  panel khoá — nó chỉ cho biết khách có đủ điều kiện hay
 *  chưa (để hiện cảnh báo khi khách chạm vào thao tác đánh
 *  giá + chọn câu mời đánh giá đầu tiên ở danh sách trống).
 *  Khách đã đánh giá rồi thì hiện chính đánh giá của họ
 *  (không tính là khoá — nhánh own trong ReviewFormPub chạy
 *  trước). */
export function reviewFormLocked(form: PubReviewFormData): boolean {
  if (!form.loggedIn) return true;
  if (form.mode === "product") return form.state === "no_order" || form.state === "order_used";
  if (form.mode === "premium") return form.state === "no_order";
  return form.choices.length === 0 || form.choices.every((c) => c.reviewed);
}
