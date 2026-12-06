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
import { getActiveFlashSale, flashPercentForProduct, applyFlashAmount, getFlashUsageMap, releaseOrderFlashUnits } from "../src/lib/flash";
import { computeCartPayable } from "../src/lib/purchase";
import { createPremiumOrder } from "../src/lib/orders";
import { createDiscordPendingOrder, cancelDiscordOrder, expireDiscordOrders, applyDiscordPromo } from "../src/lib/discord-shop";
import { refundPremiumOrder } from "../src/lib/refund-ledger";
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

    /* ===== GIỚI HẠN LƯỢT SALE (Tín lệnh 2026-12-05) ===== */
    const saleId = campaignIds[0];
    const usedOf = async (pid: number) => (await getFlashUsageMap(saleId)).get(pid) || 0;
    const setLimits = async (limits: Record<number, number> | null) => {
      await prisma.flashSaleUsage.deleteMany({ where: { saleId } });
      await prisma.flashSale.update({ where: { id: saleId }, data: { limitsJson: limits ? JSON.stringify(limits) : null, productIds: null, percent: 20, active: true, ...win(1, 2) } });
    };

    // (j) Có giới hạn: trừ theo từng đơn tới khi hết lượt -> giá thường ở mọi đường đọc.
    await setLimits({ [prodA.id]: 2 });
    check("(j) còn lượt -> vẫn 20%", (await flashPercentForProduct(prodA.id)) === 20);
    const jo1 = await createPremiumOrder({ user: user as any, variantId: vA.id, quantity: 1, buyerInfo: "flash@test.local" });
    check("(j) đơn 1 giá sale 160.000", (jo1 as any).total === 160_000 && (jo1 as any).flashSaleId === saleId, (jo1 as any).total);
    check("(j) sau đơn 1: used = 1", (await usedOf(prodA.id)) === 1);
    const jo2 = await createPremiumOrder({ user: user as any, variantId: vA.id, quantity: 1, buyerInfo: "flash@test.local" });
    check("(j) đơn 2 giá sale, used = 2", (jo2 as any).total === 160_000 && (await usedOf(prodA.id)) === 2);
    check("(j) hết lượt -> percent 0", (await flashPercentForProduct(prodA.id)) === 0);
    check("(j) hết lượt -> computeCartPayable giá gốc", (await computeCartPayable(line(vA.id, 1), "")).total === 200_000);
    const jo3 = await createPremiumOrder({ user: user as any, variantId: vA.id, quantity: 1, buyerInfo: "flash@test.local" });
    check("(j) đơn 3 giá gốc + không giữ lượt", (jo3 as any).total === 200_000 && (jo3 as any).flashSaleId === null && (await usedOf(prodA.id)) === 2, (jo3 as any).total);

    // (k) Đua nhau ở lượt cuối: 2 khách cùng đặt, đúng 1 đơn được giá sale.
    await setLimits({ [prodB.id]: 1 });
    const user2 = await prisma.user.create({ data: { username: `flash2${suffix}`, email: `flash2${suffix}@test.local`, passwordHash: "x", balance: 100_000_000, apiKey: `fk2-${suffix}`, depositCode: `FE${suffix}`.toUpperCase() } });
    const race = await Promise.allSettled([
      createPremiumOrder({ user: user as any, variantId: vB.id, quantity: 1, buyerInfo: "race@test.local" }),
      createPremiumOrder({ user: user2 as any, variantId: vB.id, quantity: 1, buyerInfo: "race@test.local" }),
    ]);
    const raceOk = race.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<any>[];
    check("(k) đua lượt cuối: đúng 1 đơn thành công giá sale 80.000", raceOk.length === 1 && raceOk[0].value.total === 80_000, race.map((r) => r.status));
    check("(k) đua lượt cuối: used = 1, không vượt", (await usedOf(prodB.id)) === 1);
    await prisma.premiumOrder.deleteMany({ where: { userId: user2.id } });
    await prisma.user.delete({ where: { id: user2.id } }).catch(() => {});

    // (l) Đơn Discord: tạo -> trừ lượt; khách huỷ -> bù đúng 1 lần (huỷ lại + gọi bù trùng vẫn 0).
    await setLimits({ [prodA.id]: 1 });
    const dcId = `777${suffix.replace(/\D/g, "")}001`.slice(0, 18);
    const dOrder: any = await createDiscordPendingOrder({ discordId: dcId, discordName: "Flash Tester", variantId: vA.id, qty: 1 });
    check("(l) đơn Discord giá sale + giữ lượt", dOrder.total === 160_000 && dOrder.flashSaleId === saleId && (await usedOf(prodA.id)) === 1, dOrder.total);
    check("(l) đang giữ lượt -> percent 0 cho khách khác", (await flashPercentForProduct(prodA.id)) === 0);
    check("(l) huỷ đơn Discord thành công", (await cancelDiscordOrder(dOrder.code)) === true);
    check("(l) huỷ -> bù về 0, percent lại 20", (await usedOf(prodA.id)) === 0 && (await flashPercentForProduct(prodA.id)) === 20);
    check("(l) huỷ lại -> false", (await cancelDiscordOrder(dOrder.code)) === false);
    const dRow = await prisma.premiumOrder.findUnique({ where: { id: dOrder.id } });
    await releaseOrderFlashUnits(dRow as any);
    await releaseOrderFlashUnits(dRow as any);
    check("(l) gọi bù trùng -> used vẫn 0 (không âm)", (await usedOf(prodA.id)) === 0);

    // (m) Đơn Discord hết hạn (poller expire) -> bù lượt.
    const mOrder: any = await createDiscordPendingOrder({ discordId: dcId, discordName: "Flash Tester", variantId: vA.id, qty: 1, viaBot: true });
    check("(m) đơn chờ chọn cổng giữ lượt", mOrder.flashSaleId === saleId && (await usedOf(prodA.id)) === 1);
    await prisma.premiumOrder.update({ where: { id: mOrder.id }, data: { createdAt: new Date(Date.now() - 3 * H) } });
    const expired = await expireDiscordOrders();
    check("(m) poller hết hạn huỷ đúng đơn", expired.some((o: any) => o.id === mOrder.id));
    check("(m) hết hạn -> bù về 0", (await usedOf(prodA.id)) === 0);

    // (n) Áp mã cho đơn chờ: giá tính lại (flash + mã) nhưng vẫn giữ ĐÚNG 1 lượt;
    //     đợt kết thúc -> áp mã lại thì lượt được bù, giá về gốc trừ mã.
    await setLimits({ [prodA.id]: 5 });
    const nOrder: any = await createDiscordPendingOrder({ discordId: dcId, discordName: "Flash Tester", variantId: vA.id, qty: 1 });
    check("(n) đơn chờ giữ 1 lượt", nOrder.flashSaleId === saleId && (await usedOf(prodA.id)) === 1);
    const dcCode = `FLASHDC${suffix}`.toUpperCase();
    await prisma.discountCode.create({ data: { code: dcCode, channel: "DISCORD", type: "PERCENT", value: 10, scope: "PREMIUM", active: true, minOrder: 0, maxDiscount: 0, usageLimit: 0, usedCount: 0 } as any });
    const nPromo = await applyDiscordPromo(nOrder.code, dcCode, dcId);
    check("(n) áp mã: tổng = flash rồi mã (144.000)", nPromo.order.total === 144_000, nPromo.order.total);
    check("(n) áp mã xong vẫn giữ đúng 1 lượt", (await usedOf(prodA.id)) === 1);
    await prisma.flashSale.update({ where: { id: saleId }, data: { ...win(5, -1) } });
    const nPromo2 = await applyDiscordPromo(nOrder.code, dcCode, dcId);
    check("(n) hết khung giờ: tổng = giá gốc trừ mã (180.000)", nPromo2.order.total === 180_000, nPromo2.order.total);
    const nRow = await prisma.premiumOrder.findUnique({ where: { id: nOrder.id } });
    check("(n) hết khung giờ: lượt đã bù, đơn không còn giữ", (await usedOf(prodA.id)) === 0 && nRow?.flashSaleId === null);
    await prisma.flashSale.update({ where: { id: saleId }, data: { ...win(1, 2) } });
    await cancelDiscordOrder(nOrder.code);
    await prisma.discountCode.deleteMany({ where: { code: dcCode } });

    // (o) Đơn ví web: huỷ qua sổ hoàn (CANCELED) -> bù; REFUNDED -> KHÔNG bù.
    await setLimits({ [prodA.id]: 1 });
    const oOrder: any = await createPremiumOrder({ user: user as any, variantId: vA.id, quantity: 1, buyerInfo: "flash@test.local" });
    check("(o) đơn ví giữ lượt", oOrder.flashSaleId === saleId && (await usedOf(prodA.id)) === 1);
    await refundPremiumOrder(oOrder as any, "CANCELED", "test huỷ đơn");
    check("(o) huỷ CANCELED -> bù về 0", (await usedOf(prodA.id)) === 0);
    const oOrder2: any = await createPremiumOrder({ user: user as any, variantId: vA.id, quantity: 1, buyerInfo: "flash@test.local" });
    check("(o) đơn ví 2 giữ lượt", (await usedOf(prodA.id)) === 1);
    await refundPremiumOrder(oOrder2 as any, "REFUNDED", "test hoàn đơn");
    check("(o) REFUNDED -> không bù (used vẫn 1)", (await usedOf(prodA.id)) === 1);

    // (p) Bỏ giới hạn: used cao vẫn áp sale bình thường (không giới hạn = như cũ).
    await setLimits(null);
    await prisma.flashSaleUsage.upsert({ where: { saleId_productId: { saleId, productId: prodA.id } }, create: { saleId, productId: prodA.id, used: 99 }, update: { used: 99 } });
    check("(p) không giới hạn: used 99 vẫn 20%", (await flashPercentForProduct(prodA.id)) === 20);
    await prisma.flashSaleUsage.deleteMany({ where: { saleId } });

    // Dọn user bóng Discord của các ca (l)/(m)/(n).
    const dcUser = await prisma.user.findUnique({ where: { username: `dc_${dcId}` } });
    if (dcUser) {
      await prisma.premiumOrder.deleteMany({ where: { userId: dcUser.id } });
      await prisma.user.delete({ where: { id: dcUser.id } }).catch(() => {});
    }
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
