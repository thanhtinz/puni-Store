// Lõi THUẦN của Ticket BẢO HÀNH theo đơn (Tín lệnh 2026-11-30
// 18:43 EST) — không chạm DB/Discord để test độc lập: dựng nội
// dung tin mở kênh bảo hành từ snapshot đơn.
//
// LUẬT CỨNG: tin mở ticket CHỈ gồm mã đơn + sản phẩm/gói + MÃ
// SẢN PHẨM (Product.slug — định danh catalog, Tín bổ sung
// 19:15 EST) + thời gian mua + khách hàng. Nội dung ĐÃ GIAO
// (OrderItem.deliveryData — tài khoản/mật khẩu/key đã bán)
// TUYỆT ĐỐI không vào đây: hàm này chỉ nhận đúng các trường an
// toàn (productName/variantName/quantity qua summarizeOrderItems
// của feedback-core + slug catalog), không có đường nào để
// deliveryData lọt vào tin.
import { formatVnDateTime } from "./format";

/** Tiền tố lastError khi job bị chặn vì khách đang có ticket mở
 *  khác (trần 1 ticket mở/người của hệ ticket đợt 4). Web/bot đọc
 *  tiền tố này để phân biệt "bị chặn" với lỗi thường. */
export const WARRANTY_BLOCKED_MARKER = "BLOCKED_OTHER_TICKET";

/** Trạng thái đơn được mở ticket bảo hành (khớp điều kiện hiện
 *  nút Feedback trong /user — chỉ đơn ĐÃ GIAO). */
export const WARRANTY_ORDER_STATUSES: readonly string[] = ["DELIVERED", "COMPLETED"];

/** Topic của record/kênh ticket bảo hành — staff nhìn topic là
 *  biết ticket gắn với đơn nào. */
export function buildWarrantyTicketTopic(orderCode: string): string {
  return `Bảo hành đơn ${orderCode}`.slice(0, 200);
}

export interface WarrantyWelcomeData {
  title: string;
  description: string;
}

/** Gộp MÃ SẢN PHẨM (Product.slug — định danh duy nhất của sản
 *  phẩm trong catalog) của các dòng đơn thành 1 chuỗi: bỏ dòng
 *  không còn tra được slug (gói đã bị xoá), khử trùng giữ thứ
 *  tự; không có mã nào thì "—". */
export function summarizeProductCodes(
  items: { productSlug?: string | null }[],
): string {
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const it of items) {
    const slug = (it.productSlug ?? "").trim();
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      codes.push(slug);
    }
  }
  return codes.length > 0 ? codes.join(" · ") : "—";
}

/** Mốc "thời gian mua" của đơn: ưu tiên thời điểm THANH TOÁN
 *  thành công (Order.paidAt); đơn không có paidAt thì lấy thời
 *  điểm TẠO đơn (Order.createdAt). */
export function resolvePurchaseTime(input: {
  paidAt: Date | null;
  createdAt: Date;
}): Date {
  return input.paidAt ?? input.createdAt;
}

/** Chuỗi hiển thị thời gian mua: giờ Việt Nam tuyệt đối
 *  (dd/MM/yyyy HH:mm) + mốc tương đối của Discord (<t:...:R>
 *  tự dịch theo máy người xem). */
export function formatPurchaseTime(d: Date): string {
  const unix = Math.floor(d.getTime() / 1000);
  return `${formatVnDateTime(d)} (<t:${unix}:R>)`;
}

/** Dữ liệu embed chào trong kênh ticket bảo hành: chào khách +
 *  mã đơn + sản phẩm/gói + mã sản phẩm + thời gian mua của đơn
 *  + câu hướng dẫn. Mọi trường cắt trần theo giới hạn Discord
 *  (title 256, description 4096 — giữ phần thân dưới 3500 cho
 *  an toàn). */
export function buildWarrantyWelcomeData(input: {
  channelName: string;
  orderCode: string;
  customerName: string;
  productSummary: string;
  productCodeSummary?: string;
  purchasedAt?: Date | null;
}): WarrantyWelcomeData {
  const title = `🎫 ${input.channelName} — Bảo hành`.slice(0, 256);
  const lines = [
    `Đây là kênh bảo hành riêng cho **đơn ${input.orderCode}**.`,
    "",
    `**Khách hàng:** ${input.customerName || "Khách hàng"}`,
    `**Sản phẩm:** ${input.productSummary || "—"}`,
  ];
  if (input.productCodeSummary !== undefined) {
    lines.push(`**Mã sản phẩm:** ${input.productCodeSummary || "—"}`);
  }
  if (input.purchasedAt) {
    lines.push(`**Thời gian mua:** ${formatPurchaseTime(input.purchasedAt)}`);
  }
  lines.push(
    "",
    "Bạn mô tả lỗi đang gặp với sản phẩm của đơn này nhé — nhân viên sẽ vào hỗ trợ ngay.",
    "Khi đã xong, nhân viên sẽ bấm **Đóng ticket** ở tin này.",
  );
  const description = lines.join("\n").slice(0, 3500);
  return { title, description };
}
