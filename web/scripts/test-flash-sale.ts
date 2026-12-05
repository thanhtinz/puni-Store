import "./test-bootstrap";
/**
 * Kiểm chứng FLASH SALE KHÔI PHỤC (Tín lệnh 2026-12-04 — cùng lượt xoá
 * Stock Sale): tầng % giảm nối lại vào ĐÚNG 2 đường tiền
 * computeCartPayable (giá khách trả) + createPremiumOrder (tiền đơn
 * ghi) và phải KHỚP NHAU; cửa sổ giờ fail-closed (chưa tới giờ / đã
 * hết giờ / đợt tắt / module tắt = giá gốc); trần % theo setting
 * flash_max_percent; phạm vi productIds; nhiều đợt chồng nhau chỉ lấy
 * % cao nhất; mã giảm giá áp SAU flash trên tổng đã giảm.
 *
 * CÁCH LY: DB TEST qua test-bootstrap (chặn production); fixture tự
 * dọn trong finally; setting module_flashsale khôi phục sau ca (g).
 *
 * Chạy: bash scripts/run-ci-tests.sh (hoặc runner PG local 5433).
 */
import { prisma } from "../src/lib/db";
import { getActiveFlashSale, flashPercentForProduct, applyFlashAmount } from "../src/lib/flash";
import { computeCartPayable } from "../src/lib/purchase";
import { createPremiumOrder } from "../src/lib/orders";
import { setSetting } from "../src/lib/settings";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra !== undefined ? ` — ${JSON.stringify(extra)}` : ""}`); }
}
const H = 3600_000;
const win = (hBack: number, hFwd: number) => ({ startsAt: new Date(Date.now() - hBack * H), endsAt: new Date(Date.now() + hFwd * H) });

async function main() {
  const suffix = Math.random().toString(36).slice(2, 8);
  const user = await prisma.user.create({ data: { username: `flash${suffix}`, email: `flash${suffix}@test.local`, passwordHash: "x", balance: 100_000_000, apiKey: `fk-${suffix}`, depositCode: `FD${suffix}`.toUpperCase() } });
  const cat = await prisma.premiumCategory.create({ data: { name: `FlashTest ${suffix}`, slug: `flashtest-${suffix}` } });
  const prodA = await prisma.premiumProduct.create({ data: { categoryId: cat.id, name: `FlashA ${suffix}`, slug: `flasha-${suffix}`, fulfillment: "MANUAL" } });
  const vA = await prisma.premiumVariant.create({ data: { productId: prodA.id, name: "Gói A", price: 200_000, cost: 1000, stockQty: 100 } });
  const prodB = await prisma.premiumProduct.create({ data: { categoryId: cat.id, name: `FlashB ${suffix}`, slug: `flashb-${suffix}`, fulfillment: "MANUAL" } });
  const vB = await prisma.premiumVariant.create({ data: { productId: prodB.id, name: "Gói B", price: 100_000, cost: 1000, stockQty: 100 } });
  const line = (variantId: number, qty: number) => [{ variantId, qty, custom: {} }];
  const campaignIds: number[] = [];
  const mk = async (data: Record<string, unknown>) => {
    const c = await prisma.flashSale.create({ data: { name: `T ${suffix}`, percent: 20, scope: "ALL", active: true, ...win(1, 2), ...(data as any) } });
    campaignIds.push(c.id);
    return c;
  };

  try {
    // (a) Chưa có đợt nào: giá gốc ở cả 2 đường.
    check("(a) không đợt -> flashPercent = 0", (await flashPercentForProduct(prodA.id)) === 0);
    check("(a) không đợt -> computeCartPayable giá gốc", (await computeCartPayable(line(vA.id, 2), "")).total === 400_000);

    // (b) Đợt đang chạy 20%, mọi sản phẩm: cả 2 đường cùng giảm, khớp nhau.
    await mk({});
    check("(b) đợt đang chạy -> percent 20", (await flashPercentForProduct(prodA.id)) === 20);
    const payable = await computeCartPayable(line(vA.id, 2), "");
    check("(b) computeCartPayable = 160.000 x 2", payable.total === 320_000, payable.total);
    const order = await createPremiumOrder({ user: user as any, variantId: vA.id, quantity: 2, buyerInfo: "flash@test.local", maxTotal: payable.total });
    check("(b) createPremiumOrder khớp tổng đã giảm", (order as any).total === 320_000, (order as any).total);

    // (c) Trần %: đợt 95% bị kẹp về trần 90 (setting mặc định).
    await prisma.flashSale.updateMany({ data: { percent: 95 } });
    check("(c) 95% kẹp về trần 90", (await flashPercentForProduct(prodA.id)) === 90);
    check("(c) computeCartPayable theo giá đã kẹp", (await computeCartPayable(line(vA.id, 1), "")).total === 20_000);
    await prisma.flashSale.updateMany({ data: { percent: 20 } });

    // (d) Phạm vi sản phẩm: chỉ B được giảm.
    await prisma.flashSale.updateMany({ data: { productIds: JSON.stringify([prodB.id]) } });
    check("(d) A ngoài phạm vi -> 0%", (await flashPercentForProduct(prodA.id)) === 0);
    check("(d) B trong phạm vi -> 20%", (await flashPercentForProduct(prodB.id)) === 20);
    check("(d) compute B = 80.000", (await computeCartPayable(line(vB.id, 1), "")).total === 80_000);
    await prisma.flashSale.updateMany({ data: { productIds: null } });

    // (e) Fail-closed theo giờ: đợt đã qua + đợt chưa tới đều không áp.
    await prisma.flashSale.updateMany({ data: { ...win(5, -1) } });
    check("(e) đã hết giờ -> 0%", (await flashPercentForProduct(prodA.id)) === 0);
    check("(e) đã hết giờ -> giá gốc", (await computeCartPayable(line(vA.id, 1), "")).total === 200_000);
    await prisma.flashSale.updateMany({ data: { startsAt: new Date(Date.now() + H), endsAt: new Date(Date.now() + 3 * H) } });
    check("(e) chưa tới giờ -> 0%", (await flashPercentForProduct(prodA.id)) === 0);
    await prisma.flashSale.updateMany({ data: { ...win(1, 2) } });

    // (f) Đợt tắt / nhiều đợt chồng: chỉ % cao nhất.
    await prisma.flashSale.updateMany({ data: { active: false } });
    check("(f) đợt tắt -> 0%", (await flashPercentForProduct(prodA.id)) === 0);
    await prisma.flashSale.updateMany({ data: { active: true } });
    await mk({ percent: 35 });
    check("(f) 2 đợt chồng -> lấy 35%", (await flashPercentForProduct(prodA.id)) === 35);
    await prisma.flashSale.deleteMany({ where: { id: { in: campaignIds.slice(1) } } });
    campaignIds.length = 1;

    // (g) Module tắt -> coi như không có đợt (điểm đọc duy nhất).
    await setSetting("module_flashsale", "0");
    try {
      check("(g) module tắt -> getActiveFlashSale null", (await getActiveFlashSale("PREMIUM")) === null);
      check("(g) module tắt -> giá gốc", (await computeCartPayable(line(vA.id, 1), "")).total === 200_000);
    } finally {
      await setSetting("module_flashsale", "1");
    }
    check("(g) bật lại module -> 20%", (await flashPercentForProduct(prodA.id)) === 20);

    // (h) Mã giảm giá áp SAU flash: 160.000 - 10% = 144.000.
    const code = `FLASH${suffix}`.toUpperCase();
    await prisma.discountCode.create({ data: { code, channel: "WEB", type: "PERCENT", value: 10, scope: "PREMIUM", active: true, minOrder: 0, maxDiscount: 0, usageLimit: 0, usedCount: 0 } as any });
    const withPromo = await computeCartPayable(line(vA.id, 1), code);
    check("(h) promo áp sau flash: 144.000", withPromo.total === 144_000, withPromo.total);
    await prisma.discountCode.deleteMany({ where: { code } });

    // (i) Hàm thuần: làm tròn + tối thiểu 1đ.
    check("(i) applyFlashAmount làm tròn", applyFlashAmount(199_999, 20) === 159_999 && applyFlashAmount(100, 100) === 1);
  } finally {
    await prisma.premiumOrder.deleteMany({ where: { userId: user.id } });
    await prisma.flashSale.deleteMany({ where: { id: { in: campaignIds } } });
    await prisma.premiumVariant.deleteMany({ where: { productId: { in: [prodA.id, prodB.id] } } });
    await prisma.premiumProduct.deleteMany({ where: { id: { in: [prodA.id, prodB.id] } } });
    await prisma.premiumCategory.delete({ where: { id: cat.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }

  console.log(`\nFLASH SALE: ${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
