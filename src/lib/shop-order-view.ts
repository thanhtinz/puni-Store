import { formatVnd, formatVnDateTime } from "./format";

export interface OrderStatusView {
  code: string;
  status: string;
  totalVnd: bigint;
  createdAt?: Date;
  expiresAt?: Date | null;
  items: readonly {
    productName: string;
    variantName: string;
    quantity: number;
  }[];
}

export function safeLabel(label: string): string {
  return label
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, " ")
    .replace(/[@<>*`~_|[\]\\]/gu, " ")
    .replace(/https?:\/\/\S+/giu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 68);
}
const statuses: Record<string, string> = {
  PENDING: "Đang xử lý",
  AWAITING_PAYMENT: "Chờ thanh toán",
  PAID: "Đã thanh toán, chờ giao",
  DELIVERED: "Đã giao",
  COMPLETED: "Hoàn thành",
  CANCELED: "Đã hủy",
  REFUNDED: "Đã hoàn tiền",
};
export function statusText(status: string): string {
  return Object.hasOwn(statuses, status) ? statuses[status] : "Đang cập nhật";
}
export function formatOrderStatusView(order: OrderStatusView): string {
  return [
    "**Đơn " + safeLabel(order.code) + " · Bot Puni**",
    "Trạng thái: **" +
      statusText(order.status) +
      "** (" +
      safeLabel(order.status) +
      ")",
    order.createdAt
      ? "Tạo lúc " + formatVnDateTime(order.createdAt) + " (giờ Việt Nam)"
      : "",
    order.status === "AWAITING_PAYMENT" && order.expiresAt
      ? "Hạn thanh toán: " +
        formatVnDateTime(order.expiresAt) +
        " (giờ Việt Nam)"
      : "",
    "Tổng tiền: **" + formatVnd(order.totalVnd) + "**",
    ...order.items
      .slice(0, 8)
      .map(
        (item) =>
          "• " +
          safeLabel(item.productName) +
          " — " +
          safeLabel(item.variantName) +
          " × " +
          item.quantity,
      ),
    "Nội dung giao hàng được ẩn khi tra cứu.",
  ]
    .filter(Boolean)
    .join("\n");
}
