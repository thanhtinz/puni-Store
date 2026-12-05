import { prisma } from "./db";
import { notifyUser } from "./notify";
import { alertMother } from "./alerts";
import { vnd } from "./format";
import { refundPremiumOrder } from "./refund-ledger";
import { sendCustomerMail } from "./customer-mail";
import {
  SubsavrError, ssCreateOrder, ssGetOrder, ssQuote, subsavrRequestId, mapSubsavrOrder,
} from "./subsavr";
import type { PremiumOrder, PremiumVariant, Provider } from "@prisma/client";

/**
 * Thực thi + đối soát đơn Trang trí Discord nguồn SubSavr — cùng
 * khuôn chống bug nhiều lớp với nguồn decor đời đầu (lib/luồng đơn nguồn đời đầu):
 * - Claim nguyên tử (dấu ssClaimAt trong providerRaw) trước khi gọi
 *   NCC — hai tiến trình không bao giờ cùng mua một đơn.
 * - request_id xác định từ mã đơn (subsavrRequestId): TRƯỚC khi tạo
 *   phải GET /orders/{request_id}; chỉ SUBSAVR_NOT_FOUND mới quote +
 *   tạo — phát lại/recovery không bao giờ trừ tiền hai lần.
 * - Lỗi DỨT ĐIỂM (400/401/403/404/409) trước khi tạo được đơn -> hoàn
 *   tiền toàn bộ qua sổ hoàn. Lỗi MƠ HỒ (mạng/429/503) -> giữ PENDING
 *   + ghi chú đối soát, KHÔNG hoàn vội.
 * - Giao hàng: completed + gift link http(s) -> DELIVERED (thiếu link
 *   so với số lượng -> lưu phần đã giao, giữ trạng thái chờ — PARTIAL
 *   đã bỏ 2026-11-29); completed chưa link -> giữ PENDING;
 *   cancelled -> hoàn tiền toàn bộ qua sổ hoàn.
 */

async function mailNames(order: PremiumOrder): Promise<{ product_name: string; variant_name: string }> {
  const v = await prisma.premiumVariant.findUnique({
    where: { id: order.variantId },
    select: { name: true, product: { select: { name: true } } },
  }).catch(() => null);
  return { product_name: v?.product.name || "", variant_name: v?.name || "" };
}

async function mailDelivered(order: PremiumOrder, deliveryContent: string) {
  const names = await mailNames(order);
  await sendCustomerMail(order.userId, "order_delivered", {
    order_code: order.code, product_name: names.product_name, variant_name: names.variant_name,
    delivery_content: deliveryContent || "",
  }).catch(() => {});
}

async function mailRefunded(order: PremiumOrder, refundAmount: number) {
  const names = await mailNames(order);
  const u = await prisma.user.findUnique({ where: { id: order.userId }, select: { balance: true } }).catch(() => null);
  await sendCustomerMail(order.userId, "order_refunded", {
    order_code: order.code, product_name: names.product_name, variant_name: names.variant_name,
    refund_amount: vnd(refundAmount), balance: vnd(u?.balance ?? 0),
  }).catch(() => {});
}

export async function executeSubsavrPremiumOrder(args: {
  order: PremiumOrder;
  variant: PremiumVariant;
  provider: Provider;
}): Promise<PremiumOrder> {
  const { order, variant, provider } = args;
  const claim = await prisma.premiumOrder.updateMany({
    where: { id: order.id, status: "PENDING", providerOrderId: null, providerRaw: null },
    data: { providerRaw: JSON.stringify({ ssClaimAt: new Date().toISOString() }) },
  });
  if (claim.count === 0) return (await prisma.premiumOrder.findUnique({ where: { id: order.id } })) || order;

  const itemId = variant.providerItemId!;
  const requestId = subsavrRequestId(order.code, 0);
  const cart = [{ id: itemId, qty: Math.max(1, order.quantity) }];

  try {
    // Idempotency lớp 1: đơn đã tồn tại phía SubSavr thì KHÔNG tạo lại.
    let existing: Awaited<ReturnType<typeof ssGetOrder>> | null = null;
    try {
      existing = await ssGetOrder(provider, requestId);
    } catch (e: any) {
      if (!(e instanceof SubsavrError) || e.code !== "SUBSAVR_NOT_FOUND") throw e;
    }
    if (!existing) {
      const total = await ssQuote(provider, cart);
      existing = await ssCreateOrder(provider, cart, total, requestId);
    }
    await prisma.premiumOrder.update({
      where: { id: order.id },
      data: { providerOrderId: requestId, providerRaw: JSON.stringify({ ssRequestId: requestId }) },
    });
    await prisma.apiLog.create({ data: { kind: "provider_out", ref: order.code, detail: `SubSavr order -> ${requestId} (${existing.status})` } }).catch(() => {});
    const fresh = (await prisma.premiumOrder.findUnique({ where: { id: order.id } })) || order;
    return applySubsavrResult(fresh, existing).catch(() => fresh);
  } catch (e: any) {
    const msg = String(e?.message || e);
    await prisma.apiLog.create({ data: { kind: "provider_out", ref: order.code, ok: false, detail: `SubSavr create failed: ${msg}`.slice(0, 900) } }).catch(() => {});
    if (e instanceof SubsavrError && e.definitive) {
      const fresh = (await prisma.premiumOrder.findUnique({ where: { id: order.id } })) || order;
      const ok = await refundPremiumOrder(fresh, "REFUNDED", `SubSavr từ chối đơn — hoàn tiền (${msg.slice(0, 120)})`);
      if (ok) void mailRefunded(fresh, fresh.total).catch(() => {});
      return (await prisma.premiumOrder.findUnique({ where: { id: order.id } })) || order;
    }
    await prisma.premiumOrder.update({
      where: { id: order.id },
      data: {
        providerRaw: JSON.stringify({ ssClaimAt: new Date().toISOString(), ssError: msg.slice(0, 500) }),
        adminNote: [order.adminNote, `SubSavr: lỗi mơ hồ khi tạo đơn (${msg.slice(0, 120)}) — kiểm tra phía SubSavr trước khi hoàn/giao tay`].filter(Boolean).join(" · ").slice(0, 900),
      },
    });
    return (await prisma.premiumOrder.findUnique({ where: { id: order.id } })) || order;
  }
}

/** Áp kết quả trạng thái SubSavr lên đơn nội bộ (dùng chung execute +
 *  poll): FAILED -> hoàn qua sổ hoàn; đủ link + DELIVERED -> chốt
 *  giao; thiếu link -> lưu phần đã giao, giữ trạng thái chờ (không
 *  còn PARTIAL); PROCESSING -> giữ nguyên chờ poll sau. */
export async function applySubsavrResult(order: PremiumOrder, remote: Parameters<typeof mapSubsavrOrder>[0]): Promise<PremiumOrder> {
  const mapped = mapSubsavrOrder(remote);
  if (mapped.status === "FAILED") {
    const ok = await refundPremiumOrder(order, "REFUNDED", "SubSavr báo huỷ đơn (cancelled) — hoàn khách");
    if (ok) void mailRefunded(order, order.total).catch(() => {});
    return (await prisma.premiumOrder.findUnique({ where: { id: order.id } })) || order;
  }
  if (mapped.status === "PROCESSING" || !mapped.links.length) return order;
  const full = mapped.links.length >= Math.max(1, order.quantity) && mapped.status === "DELIVERED";
  if (!full) {
    // Giao chưa đủ link: trạng thái PARTIAL đã BỎ (lệnh Tín
    // 2026-11-29) — lưu phần link đã giao + ghi chú đối soát, GIỮ
    // NGUYÊN trạng thái chờ để poll sau giao tiếp đến khi đủ.
    const updated = await prisma.premiumOrder.update({
      where: { id: order.id },
      data: {
        deliveryData: mapped.links.join("\n"),
        adminNote: [order.adminNote, `SubSavr: giao ${mapped.links.length}/${order.quantity} link quà — xử lý tay phần còn lại`].filter(Boolean).join(" · ").slice(0, 900),
      },
    });
    await alertMother("subsavr_partial", `Đơn SubSavr giao một phần: ${order.code}`, `Đơn ${order.code}: giao ${mapped.links.length}/${order.quantity} link`).catch(() => {});
    return updated;
  }
  const updated = await prisma.premiumOrder.update({
    where: { id: order.id },
    data: { status: "DELIVERED", deliveryData: mapped.links.join("\n") },
  });
  await notifyUser(order.userId, "Đơn hàng đã được giao", `Đơn ${order.code} đã giao — xem link quà trong chi tiết đơn`, "/dashboard/don-premium");
  void mailDelivered(updated, updated.deliveryData || "");
  return updated;
}

export async function pollSubsavrPremiumOrder(order: PremiumOrder, opts: { skipYoung?: boolean } = {}): Promise<PremiumOrder> {
  if (order.status !== "PENDING" && order.status !== "PARTIAL" && order.status !== "PAID") return order;
  if (!order.providerId || !order.providerOrderId) return order;
  if (opts.skipYoung && Date.now() - new Date(order.updatedAt).getTime() < 60_000) return order;
  const provider = await prisma.provider.findUnique({ where: { id: order.providerId } });
  if (!provider || provider.driver !== "SUBSAVR") return order;
  let remote: Awaited<ReturnType<typeof ssGetOrder>>;
  try {
    remote = await ssGetOrder(provider, order.providerOrderId);
  } catch {
    return order; // lỗi đối soát thoáng qua — cron thử lại sau
  }
  return applySubsavrResult(order, remote);
}

/** Đánh thức đối soát cho MỌI đơn SubSavr đang chờ (webhook
 *  order.updated gọi hàm này — KHÔNG tự chốt đơn ở webhook, chỉ poll
 *  lại qua đường đã kiểm chứng này). */
export async function pollPendingSubsavrOrders(limit = 50): Promise<number> {
  const orders = await prisma.premiumOrder.findMany({
    where: { status: { in: ["PENDING", "PARTIAL"] }, providerOrderId: { not: null }, provider: { driver: "SUBSAVR" } },
    take: limit, orderBy: { updatedAt: "asc" },
  });
  let n = 0;
  for (const o of orders) {
    try { await pollSubsavrPremiumOrder(o); n++; } catch { /* đơn lẻ lỗi không chặn cả vòng */ }
  }
  return n;
}
