import { prisma } from "./db";
import { releaseOrderFlashUnits } from "./flash";
import { applyBalance, clawbackReferralCommission } from "./wallet";
import { clawbackPassCashback } from "./pass";
import { notifyUser } from "./notify";
import { restoreVariantStock } from "./variant-stock";
import { sendCustomerMail } from "./customer-mail";
import { vnd } from "./format";
import type { PremiumOrder } from "@prisma/client";

/**
 * Sổ hoàn tiền theo đơn (full-audit 3d1309c P2-01).
 *
 * Trước bản này, một đơn API nhiều lượt được hoàn một phần ở bước thực
 * thi rồi vẫn có thể bị hoàn TOÀN BỘ ở poll/admin huỷ —
 * khách nhận vượt số đã trả. Nay PremiumOrder mang refundedAmount +
 * refundedUnits; mọi đường hoàn đều qua creditOrderRefund để:
 *   - số cộng thật = min(mong muốn, total - refundedAmount);
 *   - sổ tăng nguyên tử trong CÙNG transaction với lần cộng ví;
 *   - trả kho cũng chỉ trả phần đơn vị chưa từng hoàn/trả.
 * Tính nguyên tử theo đơn được bảo đảm thêm bởi các claim trạng thái/CAS
 * vốn đã gác từng đường hoàn (claim thực thi, claim chuyển REFUNDED ở
 * poll/admin/đồng bộ) — chỉ một lượt thắng claim mới tới được đây.
 */
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export function refundableOf(order: Pick<PremiumOrder, "total" | "refundedAmount">): number {
  return Math.max(0, order.total - (order.refundedAmount || 0));
}

export async function creditOrderRefund(
  tx: Tx,
  order: Pick<PremiumOrder, "id" | "userId" | "code" | "total" | "refundedAmount">,
  want: number,
  opts: { reason: string; units?: number }
): Promise<number> {
  const amount = Math.min(Math.max(0, want), refundableOf(order));
  if (amount <= 0) return 0;
  await tx.premiumOrder.update({
    where: { id: order.id },
    data: {
      refundedAmount: { increment: amount },
      ...(opts.units ? { refundedUnits: { increment: opts.units } } : {}),
    },
  });
  await applyBalance(tx, order.userId, amount, "REFUND", order.code, opts.reason);
  return amount;
}

/** Tên sản phẩm/gói của 1 đơn cho biến thư ({{product_name}} / {{variant_name}}). */
async function orderMailNames(order: PremiumOrder): Promise<{ product_name: string; variant_name: string }> {
  const v = await prisma.premiumVariant.findUnique({
    where: { id: order.variantId },
    select: { name: true, product: { select: { name: true } } },
  }).catch(() => null);
  return { product_name: v?.product.name || "", variant_name: v?.name || "" };
}

/** Đợt 119: gửi mail order_refunded cho 1 đơn đã hoàn tiền. */
async function mailOrderRefunded(order: PremiumOrder, refundAmount: number) {
  const names = await orderMailNames(order);
  const u = await prisma.user.findUnique({ where: { id: order.userId }, select: { balance: true } }).catch(() => null);
  await sendCustomerMail(order.userId, "order_refunded", {
    order_code: order.code, product_name: names.product_name,
    refund_amount: vnd(refundAmount), balance: vnd(u?.balance ?? 0),
  });
}

/** Hoàn tiền toàn bộ cho khách qua claim trạng thái nguyên tử — dùng chung cho
 *  đường thực thi (lỗi dứt khoát) và đường poll (provider báo refund/huỷ).
 *  (Hàm này trước đây nằm ở lib của driver nguồn đã gỡ; khi dọn
 *  2026-11-24, nó được chuyển về sổ hoàn — nhà chung của mọi đường
 *  hoàn — giữ nguyên thân hàm.) */
export async function refundPremiumOrder(
  order: PremiumOrder,
  target: "REFUNDED" | "CANCELED",
  reason: string
): Promise<boolean> {
  let claimed = false;
  let credited = 0;
  await prisma.$transaction(async (tx) => {
    const claim = await tx.premiumOrder.updateMany({
      where: { id: order.id, status: { in: ["PENDING", "PAID", "PARTIAL", "DELIVERED", "COMPLETED", "WARRANTY"] } },
      data: { status: target, adminNote: [order.adminNote, reason].filter(Boolean).join(" · ").slice(0, 900) },
    });
    if (claim.count === 0) return;
    claimed = true;
    // Sổ hoàn (P2-01): đọc lại TRONG transaction rồi chỉ hoàn phần NET
    // chưa hoàn — đơn từng hoàn một phần ở bước thực thi chỉ nhận nốt
    // phần còn lại, tổng REFUND không bao giờ vượt total. Trả kho cũng
    // chỉ trả số đơn vị chưa từng hoàn/trả trước đó.
    const cur = await tx.premiumOrder.findUnique({ where: { id: order.id } });
    if (!cur) return;
    const remainingUnits = order.status === "PENDING"
      ? Math.max(0, cur.quantity - (cur.refundedUnits || 0))
      : 0;
    if (remainingUnits > 0) await restoreVariantStock(tx, cur.variantId, remainingUnits);
    credited = await creditOrderRefund(tx, cur, refundableOf(cur), {
      reason,
      units: remainingUnits,
    });
  });
  if (claimed) {
    // Đơn bị HUỶ (target CANCELED) thì BÙ LẠI lượt Flash Sale đơn
    // đang giữ — đúng 1 lần nhờ cờ flashReleased (lib/flash). Đơn
    // REFUNDED (đã qua tay nhà cung cấp/khách đã nhận xử lý hoàn)
    // KHÔNG bù: lượt sale của đơn đó coi như đã dùng.
    if (target === "CANCELED") {
      await releaseOrderFlashUnits(order).catch(() => {});
    }
  }
  if (claimed && credited > 0) {
    await clawbackReferralCommission(order.userId, credited, order.code);
    await clawbackPassCashback(order.userId, credited, order.code);
    await notifyUser(order.userId, "Đơn Premium đã được hoàn tiền", `Đơn ${order.code}: ${reason}`, "/dashboard/don-premium");
    void mailOrderRefunded(order, credited);
  }
  return claimed;
}
