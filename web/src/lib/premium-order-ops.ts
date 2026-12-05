import { prisma } from "./db";

/**
 * Lõi xử lý tay cho đơn Premium — DÙNG CHUNG giữa Admin Shop
 * (adminPremiumOrderAction, kind "update") và dashboard Discord
 * (lib/discord-dash-orders). Một đường duy nhất cho thao tác giao
 * hàng/đổi trạng thái để không tồn tại đường tiền/đường giao thứ hai.
 *
 * Luật (giữ nguyên từ action admin, full-audit 3d1309c P2-05):
 *  - Đơn đã REFUNDED/CANCELED là KẾT THÚC — không sửa, không "hồi
 *    sinh" (hồi sinh rồi huỷ lại = hoàn tiền lần hai).
 *  - Trạng thái đích phải nằm trong whitelist bên dưới. REFUNDED và
 *    CANCELED không đặt trực tiếp được: hoàn tiền chỉ đi qua luồng
 *    huỷ riêng (sổ hoàn lib/refund-ledger). Trạng thái lạ = fail-closed.
 *  - Ghi bằng CAS lạc quan trên đúng (status, updatedAt) đã đọc: thao
 *    tác khác xen giữa làm CAS trượt -> báo tải lại, không ghi đè.
 *  - deliveryData/adminNote để trống = giữ nguyên giá trị hiện tại.
 *  - Vừa chuyển sang DELIVERED/COMPLETED (từ trạng thái chưa giao)
 *    -> gửi mail cho khách kèm nội dung đã giao (đợt 119).
 *    Đơn Discord còn được bot DM nội dung giao + hoá đơn qua poller
 *    của bot (bot/index.ts deliver-watch, cờ discordMeta) — đường đó
 *    bám theo status/deliveryData trong DB nên tự chạy với mọi nguồn
 *    cập nhật qua hàm này.
 */

export const PREMIUM_ORDER_MANUAL_STATUSES = [
  "PENDING",
  "PAID",
  "DELIVERED",
  "COMPLETED",
  "WARRANTY",
] as const;

export type PremiumOrderUpdateFail =
  | "NOT_FOUND"
  | "TERMINAL"
  | "BAD_STATUS"
  | "CAS_CONFLICT";

export type PremiumOrderUpdateResult =
  | { ok: true; prevStatus: string; status: string }
  | { ok: false; reason: PremiumOrderUpdateFail };

export async function updatePremiumOrderManual(args: {
  orderId: number;
  status: string;
  deliveryData?: string;
  adminNote?: string;
}): Promise<PremiumOrderUpdateResult> {
  const order = await prisma.premiumOrder.findUnique({
    where: { id: args.orderId },
    include: { variant: { include: { product: { select: { name: true } } } } },
  });
  if (!order) return { ok: false, reason: "NOT_FOUND" };
  if (order.status === "REFUNDED" || order.status === "CANCELED") {
    return { ok: false, reason: "TERMINAL" };
  }
  const status = args.status || order.status;
  if (!(PREMIUM_ORDER_MANUAL_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, reason: "BAD_STATUS" };
  }
  const deliveryData = args.deliveryData || order.deliveryData;
  const adminNote = args.adminNote || order.adminNote;
  const cas = await prisma.premiumOrder.updateMany({
    where: { id: order.id, status: order.status, updatedAt: order.updatedAt },
    data: { status: status as any, deliveryData, adminNote },
  });
  if (cas.count === 0) return { ok: false, reason: "CAS_CONFLICT" };
  if (
    (status === "DELIVERED" || status === "COMPLETED") &&
    order.status !== "DELIVERED" &&
    order.status !== "COMPLETED"
  ) {
    const { sendCustomerMail } = await import("./customer-mail");
    void sendCustomerMail(order.userId, "order_delivered", {
      order_code: order.code,
      product_name: order.variant.product.name,
      variant_name: order.variant.name,
      delivery_content: deliveryData || "",
    }).catch(() => {});
  }
  return { ok: true, prevStatus: order.status, status };
}
