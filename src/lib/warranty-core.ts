// Lõi THUẦN của Ticket BẢO HÀNH theo đơn (Tín lệnh 2026-11-30
// 18:43 EST) — không chạm DB/Discord để test độc lập: dựng nội
// dung tin mở kênh bảo hành từ snapshot đơn.
//
// LUẬT CỨNG: tin mở ticket CHỈ gồm mã đơn + sản phẩm/gói + khách
// hàng. Nội dung ĐÃ GIAO (OrderItem.deliveryData — tài khoản/mật
// khẩu/key đã bán) TUYỆT ĐỐI không vào đây: hàm này chỉ nhận đúng
// các trường an toàn (productName/variantName/quantity qua
// summarizeOrderItems của feedback-core), không có đường nào để
// deliveryData lọt vào tin.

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

/** Dữ liệu embed chào trong kênh ticket bảo hành: chào khách +
 *  mã đơn + sản phẩm/gói của đơn + câu hướng dẫn. Mọi trường cắt
 *  trần theo giới hạn Discord (title 256, description 4096 — giữ
 *  phần thân dưới 3500 cho an toàn). */
export function buildWarrantyWelcomeData(input: {
  channelName: string;
  orderCode: string;
  customerName: string;
  productSummary: string;
}): WarrantyWelcomeData {
  const title = `🎫 ${input.channelName} — Bảo hành`.slice(0, 256);
  const description = [
    `Đây là kênh bảo hành riêng cho **đơn ${input.orderCode}**.`,
    "",
    `**Khách hàng:** ${input.customerName || "Khách hàng"}`,
    `**Sản phẩm:** ${input.productSummary || "—"}`,
    "",
    "Bạn mô tả lỗi đang gặp với sản phẩm của đơn này nhé — nhân viên sẽ vào hỗ trợ ngay.",
    "Khi đã xong, nhân viên sẽ bấm **Đóng ticket** ở tin này.",
  ]
    .join("\n")
    .slice(0, 3500);
  return { title, description };
}
