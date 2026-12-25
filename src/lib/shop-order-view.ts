import { formatVnd } from "./format";

export interface OrderStatusView {
  code: string;
  status: string;
  totalVnd: bigint;
  items: readonly { productName: string; variantName: string; quantity: number }[];
}

/** Build a minimal status response from an explicit allowlist of fields. */
export function formatOrderStatusView(order: OrderStatusView): string {
  return [
    `**Đơn ${order.code}**`,
    `Trạng thái: **${order.status}**`,
    `Tổng tiền: **${formatVnd(order.totalVnd)}**`,
    ...order.items.map((item) => `• ${item.productName} — ${item.variantName} × ${item.quantity}`),
    "Nội dung giao hàng không hiển thị tại đây; khách xem tin nhắn giao hàng riêng từ bot.",
  ].join("\n");
}
