/**
 * Các giới hạn nội dung/UX dùng chung — MỘT nguồn duy nhất.
 *
 * Trước đây các con số này nằm rải rác dạng literal trong actions
 * (audit nội bộ hardcode L9). Đây là hằng số KỸ THUẬT/UX, không phải
 * cấu hình nghiệp vụ theo khách — nếu sau này cần admin chỉnh, chuyển
 * sang DEFAULT_SETTINGS như các cấu hình nghiệp vụ khác.
 */

/** Thông báo trong hệ thống: tiêu đề / nội dung tối đa (ký tự). */
export const NOTIFICATION_TITLE_MAX = 150;
export const NOTIFICATION_BODY_MAX = 500;

/** Số ảnh tối đa của một sản phẩm Premium. */
export const MAX_PRODUCT_IMAGES = 10;

/** Đánh giá sản phẩm: độ dài nội dung tối thiểu / tối đa (ký tự). */
export const REVIEW_MIN_LENGTH = 3;
export const REVIEW_MAX_LENGTH = 1000;

/** Ảnh đính kèm gửi qua form admin (chuỗi base64) — trần dung lượng. */
export const ADMIN_IMAGE_BASE64_MAX = 14_000_000;

/** Phân đoạn "khách mới" trong email marketing: đăng ký trong N ngày. */
export const NEW_CUSTOMER_DAYS = 30;
