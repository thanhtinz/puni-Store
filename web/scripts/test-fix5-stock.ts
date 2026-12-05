import "./test-bootstrap";
/**
 * Test WS9 (kho theo gói + loại giao hàng) — phần KHO của Premium:
 *  MANUAL: stockQty=2 -> đặt 2 ok (kho 0) -> đặt nữa bị chặn "Gói đã hết hàng"
 *          -> hoàn đơn PENDING -> kho trả về 2; cờ outOfStock chặn đặt.
 * (Phần API qua mock FZR đã bỏ theo đợt gỡ FZR 2026-11-24 — kho của đơn
 * API do test-purchase-fulfillment-resume (mock SubSavr) phủ.)
 *   npx tsx scripts/test-fix5-stock.ts
 */
import { prisma } from "../src/lib/db";
import { createPremiumOrder } from "../src/lib/orders";
import { creditOrderRefund, refundableOf } from "../src/lib/refund-ledger";
import { restoreVariantStock } from "../src/lib/variant-stock";

let failures = 0;
const ok = (cond: boolean, label: string) => { console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); if (!cond) failures++; };
async function expectStockError(fn: () => Promise<any>): Promise<boolean> {
  try { await fn(); return false; } catch (e: any) { return String(e?.message || e).includes("hết hàng"); }
}

async function main() {
  try {
    const demo = await prisma.user.findUnique({ where: { username: "demo" } });
    if (!demo) throw new Error("no demo");
    const v1 = await prisma.premiumVariant.findUnique({ where: { id: 1 }, include: { product: { select: { fulfillment: true } } } });
    if (!v1 || v1.product.fulfillment !== "MANUAL") throw new Error("variant 1 không phải MANUAL");
    await prisma.user.update({ where: { id: demo.id }, data: { balance: 500000 } });

    /* ---------- MANUAL ---------- */
    await prisma.premiumVariant.update({ where: { id: 1 }, data: { stockQty: 2, outOfStock: false, deliveryType: null } });
    const o1 = await createPremiumOrder({ user: demo, variantId: 1, quantity: 2, buyerInfo: "demo@example.com" });
    let vNow = await prisma.premiumVariant.findUnique({ where: { id: 1 }, select: { stockQty: true } });
    ok(vNow?.stockQty === 0, `MANUAL: đặt 2 với kho 2 -> kho còn 0 (thực tế ${vNow?.stockQty})`);
    const balAfterBuy = (await prisma.user.findUnique({ where: { id: demo.id }, select: { balance: true } }))!.balance;
    ok(balAfterBuy === 500000 - o1.total, "MANUAL: ví trừ đúng tổng đơn");
    ok(await expectStockError(() => createPremiumOrder({ user: demo, variantId: 1, quantity: 1, buyerInfo: "demo@example.com" })), "MANUAL: kho 0 -> đặt nữa bị chặn 'Gói đã hết hàng'");
    const balAfterBlock = (await prisma.user.findUnique({ where: { id: demo.id }, select: { balance: true } }))!.balance;
    ok(balAfterBlock === balAfterBuy, "MANUAL: đơn bị chặn không trừ tiền");
    // Hoàn đơn THỦ CÔNG đi qua đường admin (adminPremiumOrderAction):
    // claim REFUNDED -> trả kho số đơn vị chưa hoàn (đơn PAID chưa giao)
    // -> cộng tiền qua sổ hoàn. refundPremiumOrder (đường poll/thực thi
    // API) chỉ trả kho cho đơn PENDING nên không dùng ở đây.
    let refunded = false;
    await prisma.$transaction(async (tx) => {
      const claim = await tx.premiumOrder.updateMany({
        where: { id: o1.id, status: { in: ["PENDING", "PAID", "PARTIAL", "DELIVERED", "COMPLETED", "WARRANTY"] } },
        data: { status: "REFUNDED" },
      });
      if (claim.count === 0) return;
      refunded = true;
      const cur = (await tx.premiumOrder.findUnique({ where: { id: o1.id } }))!;
      const remainingUnits = Math.max(0, cur.quantity - (cur.refundedUnits || 0));
      if (remainingUnits > 0) await restoreVariantStock(tx, cur.variantId, remainingUnits);
      await creditOrderRefund(tx, cur, refundableOf(cur), { reason: "Test WS9 hoàn đơn", units: remainingUnits });
    });
    vNow = await prisma.premiumVariant.findUnique({ where: { id: 1 }, select: { stockQty: true } });
    ok(refunded && vNow?.stockQty === 2, `MANUAL: hoàn đơn chưa giao -> kho trả về 2 (thực tế ${vNow?.stockQty})`);
    await prisma.premiumVariant.update({ where: { id: 1 }, data: { outOfStock: true, stockQty: 5 } });
    ok(await expectStockError(() => createPremiumOrder({ user: demo, variantId: 1, quantity: 1, buyerInfo: "demo@example.com" })), "MANUAL: cờ Hết hàng (outOfStock) chặn đặt dù kho còn 5");

    /* ---------- Dọn dẹp ---------- */
    await prisma.premiumOrder.deleteMany({ where: { id: o1.id } });
    await prisma.premiumVariant.update({ where: { id: 1 }, data: { stockQty: null, outOfStock: false, deliveryType: null } });
    await prisma.user.update({ where: { id: demo.id }, data: { balance: 500000 } });
    console.log("cleanup done");
  } finally {
    // không còn tiến trình mock nào để dọn
  }
  console.log(failures === 0 ? "ALL PASS" : `${failures} FAILURES`);
  await prisma.$disconnect();
  process.exit(failures === 0 ? 0 : 1);
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
