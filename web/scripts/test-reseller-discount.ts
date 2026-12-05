import "./test-bootstrap";
/* Test RESELLER DISCORD (Phase G — 2026-11-28; KIỂU GIẢM chốt lại
 * 2026-11-28 23:06) trên lõi tiền thật:
 *  - Mỗi reseller có ĐÚNG MỘT kiểu giảm (BotReseller.discountMode):
 *    GLOBAL = chỉ % toàn cục, BỎ QUA mọi dòng % riêng;
 *    PER_PRODUCT = chỉ các dòng BotResellerDiscount, % toàn cục bị
 *    bỏ qua, sản phẩm không có dòng riêng = KHÔNG giảm (không
 *    fallback toàn cục).
 *  - Kiểu được chọn qua API lúc cấp (upsertActivityReseller mode) và
 *    đổi qua lại được; mode lạ bị chặn fail-closed.
 *  - Decor tính là MỘT sản phẩm (scope DECOR) trong PER_PRODUCT.
 *  - Chống cộng dồn: dòng đã ăn reseller KHÔNG ăn mã giảm giá (dòng
 *    không ăn reseller vẫn ăn mã bình thường). Kênh WEB không áp.
 *    Hồ sơ khoá = hết giảm.
 * Chạy: npx tsx scripts/test-reseller-discount.ts (cần DB đã push). */
import { prisma } from "../src/lib/db";
import { computeCartPayable } from "../src/lib/purchase";
import { createDiscordWalletOrder, discordMetaOf } from "../src/lib/discord-shop";
import { getOrCreateDiscordUser } from "../src/lib/discord-shop";
import {
  listActivityResellers,
  parseResellerModeInput,
  parseResellerPercent,
  removeActivityReseller,
  setActivityResellerDiscount,
  setActivityResellerLocked,
  upsertActivityReseller,
  type ActivityAdmin,
} from "../src/lib/activity-admin";

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

const ADMIN: ActivityAdmin = { discordId: "847746890808164383", username: "test-super", isSuper: true };
const RESELLER_DC = "700000000000000001";
const PERPROD_DC = "700000000000000003";
const PLAIN_DC = "700000000000000002";
const SETTING_KEYS: string[] = [];

const line = (variantId: number) => [{ variantId, qty: 1, custom: {}, buyerInfo: null }];

async function main() {
  const snap = await prisma.setting.findMany({ where: { key: { in: SETTING_KEYS } } });
  const restore = async () => {
    await prisma.setting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
    for (const r of snap) await prisma.setting.create({ data: r });
  };
  const created: { products: number[]; variants: number[]; providers: number[]; users: number[]; codes: string[] } = { products: [], variants: [], providers: [], users: [], codes: [] };
  try {
    /* Fixture: 2 sản phẩm Premium tay (10000) + 1 sản phẩm decor
     * (có Provider, 20000) + mã giảm DISCORD 10%. */
    const prem = await prisma.premiumProduct.create({
      data: { name: "Resell Test Premium", slug: `resell-test-premium-${Date.now()}`, fulfillment: "MANUAL", active: true },
    });
    created.products.push(prem.id);
    const premVar = await prisma.premiumVariant.create({ data: { productId: prem.id, name: "1 tháng", price: 10000, active: true } });
    created.variants.push(premVar.id);
    const prem2 = await prisma.premiumProduct.create({
      data: { name: "Resell Test Premium 2", slug: `resell-test-premium2-${Date.now()}`, fulfillment: "MANUAL", active: true },
    });
    created.products.push(prem2.id);
    const prem2Var = await prisma.premiumVariant.create({ data: { productId: prem2.id, name: "1 tháng", price: 10000, active: true } });
    created.variants.push(prem2Var.id);

    const provider = await prisma.provider.create({
      data: { name: "Resell Test Provider", driver: "SUBSAVR", kind: "PREMIUM", apiUrl: "https://example.invalid", apiKey: "x", currency: "EUR", exchangeRate: 1, markupPercent: 0, active: true } as any,
    });
    created.providers.push(provider.id);
    const decor = await prisma.premiumProduct.create({
      data: { name: "Resell Test Decor", slug: `resell-test-decor-${Date.now()}`, fulfillment: "API", providerId: provider.id, active: true },
    });
    created.products.push(decor.id);
    const decorVar = await prisma.premiumVariant.create({ data: { productId: decor.id, name: "Gói decor", price: 20000, active: true } });
    created.variants.push(decorVar.id);

    const promo = await prisma.discountCode.create({
      data: { code: "RESELL10", channel: "DISCORD", type: "PERCENT", value: 10, scope: "ALL", active: true, minOrder: 0, maxDiscount: 0, usageLimit: 0, usedCount: 0 } as any,
    });
    created.codes.push(promo.code);

    const resellerUser = await getOrCreateDiscordUser(RESELLER_DC, "reseller-test");
    const perprodUser = await getOrCreateDiscordUser(PERPROD_DC, "perprod-test");
    const plainUser = await getOrCreateDiscordUser(PLAIN_DC, "plain-test");
    created.users.push(resellerUser.id, perprodUser.id, plainUser.id);

    /* 0) Validate thuần + tầng quản lý */
    ok(parseResellerPercent(0) === 0 && parseResellerPercent(90) === 90, "0a % biên 0/90 hợp lệ");
    ok(parseResellerPercent(91) === null && parseResellerPercent(-1) === null && parseResellerPercent("abc") === null, "0b % ngoài 0–90 / rác bị chặn");
    ok(parseResellerModeInput("GLOBAL") === "GLOBAL" && parseResellerModeInput("per_product") === "PER_PRODUCT", "0c mode hợp lệ (không phân biệt hoa thường)");
    ok(parseResellerModeInput("HALF") === null && parseResellerModeInput("") === null && parseResellerModeInput(42) === null, "0d mode lạ bị chặn (fail-closed)");
    const badUpsert = await upsertActivityReseller(ADMIN, { discordId: RESELLER_DC, percent: 95 });
    ok(!badUpsert.ok, "0e upsert reseller 95% bị chặn");
    const badMode = await upsertActivityReseller(ADMIN, { discordId: RESELLER_DC, percent: 20, mode: "HALF" });
    ok(!badMode.ok, "0f upsert với mode lạ bị chặn (fail-closed)");

    /* 1) Cấp reseller kiểu GLOBAL qua API (mode tường minh) */
    const up = await upsertActivityReseller(ADMIN, { discordId: RESELLER_DC, percent: 20, mode: "GLOBAL" });
    ok(up.ok && up.data.created && up.data.globalPercent === 20 && up.data.mode === "GLOBAL", "1a cấp reseller GLOBAL 20% qua API");
    const resellerRow = await prisma.botReseller.findUnique({ where: { discordId: RESELLER_DC } });
    ok(!!resellerRow && resellerRow.userId === resellerUser.id && (resellerRow as any).discountMode === "GLOBAL", "1b hồ sơ lưu đúng mode GLOBAL + user bóng");
    const p1 = await computeCartPayable(line(premVar.id), "", resellerUser.id, "DISCORD");
    ok(p1.total === 8000 && p1.resellerPercents[0] === 20, "1c GLOBAL: Premium 10000 -20% = 8000");

    /* 2) GLOBAL: dòng % riêng tồn tại vẫn bị BỎ QUA hoàn toàn */
    const ov = await setActivityResellerDiscount(ADMIN, { resellerId: resellerRow!.id, scope: "PRODUCT", productId: prem.id, percent: 30 });
    ok(ov.ok, "2a đặt dòng riêng Premium 30% (dữ liệu vẫn lưu được khi GLOBAL)");
    const ovD = await setActivityResellerDiscount(ADMIN, { resellerId: resellerRow!.id, scope: "DECOR", percent: 50 });
    ok(ovD.ok, "2b đặt dòng riêng DECOR 50%");
    const p2 = await computeCartPayable(line(premVar.id), "", resellerUser.id, "DISCORD");
    ok(p2.total === 8000 && p2.resellerPercents[0] === 20, "2c GLOBAL: Premium vẫn ăn 20% toàn cục (dòng riêng 30% bị bỏ qua) -> 8000");
    const d2 = await computeCartPayable(line(decorVar.id), "", resellerUser.id, "DISCORD");
    ok(d2.total === 16000 && d2.resellerPercents[0] === 20, "2d GLOBAL: Decor vẫn ăn 20% toàn cục (dòng DECOR 50% bị bỏ qua) -> 16000");
    const gOrder = await createDiscordWalletOrder({ discordId: RESELLER_DC, discordName: "reseller-test", variantId: premVar.id, qty: 1, viaBot: true });
    const gOrderDb = await prisma.premiumOrder.findUnique({ where: { id: gOrder.id } });
    ok(gOrder.total === 8000 && discordMetaOf(gOrderDb!).resellerPercent === 20, "2e GLOBAL: đơn ví 8000 + meta resellerPercent=20 (không phải 30 của dòng riêng)");
    await prisma.premiumOrder.deleteMany({ where: { id: gOrder.id } });

    /* 3) Đổi sang PER_PRODUCT (chỉ gửi mode — % toàn cục giữ nguyên
     * trong hồ sơ nhưng bị bỏ qua khi tính giá) */
    const sw = await upsertActivityReseller(ADMIN, { discordId: RESELLER_DC, mode: "PER_PRODUCT" });
    ok(sw.ok && !sw.data.created && sw.data.mode === "PER_PRODUCT" && sw.data.globalPercent === 20, "3a đổi kiểu qua API: PER_PRODUCT, % toàn cục vẫn lưu 20");
    const modeAudit = await prisma.auditLog.findFirst({ where: { action: "activity.reseller.mode", targetId: String(resellerRow!.id) } });
    ok(!!modeAudit, "3b đổi kiểu có audit activity.reseller.mode");
    const p3 = await computeCartPayable(line(premVar.id), "", resellerUser.id, "DISCORD");
    ok(p3.total === 7000 && p3.resellerPercents[0] === 30, "3c PER_PRODUCT: Premium ăn dòng riêng 30% -> 7000 (toàn cục 20% bị chặn)");
    const d3 = await computeCartPayable(line(decorVar.id), "", resellerUser.id, "DISCORD");
    ok(d3.total === 10000 && d3.resellerPercents[0] === 50, "3d PER_PRODUCT: Decor ăn dòng DECOR 50% -> 10000");
    const pNoRow = await computeCartPayable(line(prem2Var.id), "", resellerUser.id, "DISCORD");
    ok(pNoRow.total === 10000 && pNoRow.resellerPercents[0] === 0, "3e PER_PRODUCT: sản phẩm KHÔNG có dòng riêng = 0% (không fallback toàn cục) -> 10000");

    /* 4) Giỏ hỗn hợp trong PER_PRODUCT: mỗi dòng đi đúng track */
    const mixed = await computeCartPayable(
      [line(premVar.id)[0], line(prem2Var.id)[0], line(decorVar.id)[0]],
      "", resellerUser.id, "DISCORD",
    );
    ok(mixed.shares[0] === 7000 && mixed.shares[1] === 10000 && mixed.shares[2] === 10000 && mixed.total === 27000
      && mixed.resellerPercents[0] === 30 && mixed.resellerPercents[1] === 0 && mixed.resellerPercents[2] === 50,
      "4 giỏ hỗn hợp PER_PRODUCT: [7000, 10000, 10000] tổng 27000, % từng dòng [30, 0, 50]");

    /* 5) Chống cộng dồn trong PER_PRODUCT: dòng ăn reseller không
     * ăn mã; dòng KHÔNG ăn reseller vẫn ăn mã bình thường */
    const withPromoRow = await computeCartPayable(line(premVar.id), "RESELL10", resellerUser.id, "DISCORD");
    ok(withPromoRow.total === 7000, "5a PER_PRODUCT dòng có % riêng + mã 10%: vẫn 7000 (mã không cộng dồn)");
    const withPromoNoRow = await computeCartPayable(line(prem2Var.id), "RESELL10", resellerUser.id, "DISCORD");
    ok(withPromoNoRow.total === 9000, "5b PER_PRODUCT dòng không % riêng + mã 10%: 9000 (mã vẫn áp được)");
    let promoErr = "";
    try {
      await createDiscordWalletOrder({ discordId: RESELLER_DC, discordName: "reseller-test", variantId: premVar.id, qty: 1, promoCode: "RESELL10", viaBot: true });
    } catch (e: any) { promoErr = String(e?.message || e); }
    ok(promoErr.includes("không áp thêm mã giảm giá"), "5c PER_PRODUCT: tạo đơn ví kèm mã cho sản phẩm có % riêng -> bị từ chối rõ ràng");
    const ppOrder = await createDiscordWalletOrder({ discordId: RESELLER_DC, discordName: "reseller-test", variantId: premVar.id, qty: 1, viaBot: true });
    const ppOrderDb = await prisma.premiumOrder.findUnique({ where: { id: ppOrder.id } });
    ok(ppOrder.total === 7000 && discordMetaOf(ppOrderDb!).resellerPercent === 30, "5d PER_PRODUCT: đơn ví 7000 + meta resellerPercent=30");
    await prisma.premiumOrder.deleteMany({ where: { id: ppOrder.id } });

    /* 6) Đổi NGƯỢC về GLOBAL: hành vi lật lại đúng */
    const back = await upsertActivityReseller(ADMIN, { discordId: RESELLER_DC, percent: 20, mode: "GLOBAL" });
    ok(back.ok && back.data.mode === "GLOBAL", "6a đổi ngược về GLOBAL qua API");
    const p6 = await computeCartPayable(line(premVar.id), "", resellerUser.id, "DISCORD");
    ok(p6.total === 8000 && p6.resellerPercents[0] === 20, "6b GLOBAL trở lại: Premium 8000 (dòng riêng 30% lại bị bỏ qua)");
    const p6b = await computeCartPayable(line(prem2Var.id), "", resellerUser.id, "DISCORD");
    ok(p6b.total === 8000 && p6b.resellerPercents[0] === 20, "6c GLOBAL trở lại: sản phẩm từng không giảm nay ăn toàn cục 20% -> 8000");

    /* 7) Cấp reseller PER_PRODUCT NGAY TỪ ĐẦU qua API (không % toàn
     * cục) — đúng luồng dropdown lúc tạo */
    const upPp = await upsertActivityReseller(ADMIN, { discordId: PERPROD_DC, mode: "PER_PRODUCT" });
    ok(upPp.ok && upPp.data.created && upPp.data.mode === "PER_PRODUCT" && upPp.data.globalPercent === 0, "7a cấp mới PER_PRODUCT không cần % toàn cục");
    const ppRow = await prisma.botReseller.findUnique({ where: { discordId: PERPROD_DC } });
    const before = await computeCartPayable(line(premVar.id), "", perprodUser.id, "DISCORD");
    ok(before.total === 10000 && before.resellerPercents[0] === 0, "7b PER_PRODUCT chưa đặt dòng riêng nào: giá thường 10000");
    await setActivityResellerDiscount(ADMIN, { resellerId: ppRow!.id, scope: "PRODUCT", productId: prem.id, percent: 40 });
    const after = await computeCartPayable(line(premVar.id), "", perprodUser.id, "DISCORD");
    ok(after.total === 6000 && after.resellerPercents[0] === 40, "7c PER_PRODUCT: đặt dòng riêng 40% -> 6000");
    const afterDecor = await computeCartPayable(line(decorVar.id), "", perprodUser.id, "DISCORD");
    ok(afterDecor.total === 20000 && afterDecor.resellerPercents[0] === 0, "7d PER_PRODUCT chưa có dòng DECOR: decor 0% -> 20000 (không lọt toàn cục)");

    /* 8) Khoá hồ sơ = hết giảm ở cả hai kiểu; kênh WEB không áp */
    await upsertActivityReseller(ADMIN, { discordId: PERPROD_DC, mode: "PER_PRODUCT" });
    const lock = await setActivityResellerLocked(ADMIN, { resellerId: ppRow!.id, locked: true });
    ok(lock.ok && lock.data.locked, "8a khoá reseller PER_PRODUCT");
    const pLocked = await computeCartPayable(line(premVar.id), "", perprodUser.id, "DISCORD");
    ok(pLocked.total === 10000 && pLocked.resellerPercents[0] === 0, "8b đã khoá: hết giảm dù có dòng riêng 40% -> 10000");
    await setActivityResellerLocked(ADMIN, { resellerId: ppRow!.id, locked: false });
    const web = await computeCartPayable(line(premVar.id), "", perprodUser.id, "WEB");
    ok(web.total === 10000 && web.resellerPercents[0] === 0, "8c kênh WEB: giá thường 10000 (reseller chỉ kênh Discord)");

    /* 9) Đối chứng khách thường + danh sách quản lý thấy mode */
    const plainPromo = await computeCartPayable(line(premVar.id), "RESELL10", plainUser.id, "DISCORD");
    ok(plainPromo.total === 9000, "9a đối chứng: khách thường mã 10% -> 9000");
    const plainOrder = await createDiscordWalletOrder({ discordId: PLAIN_DC, discordName: "plain-test", variantId: premVar.id, qty: 1, viaBot: true });
    ok(plainOrder.total === 10000 && !discordMetaOf(plainOrder).resellerPercent, "9b khách thường: đơn ví 10000, không meta reseller");
    await prisma.premiumOrder.deleteMany({ where: { id: plainOrder.id } });
    const list = await listActivityResellers();
    const mineG = list.resellers.find((r) => r.discordId === RESELLER_DC);
    const mineP = list.resellers.find((r) => r.discordId === PERPROD_DC);
    ok(!!mineG && mineG.mode === "GLOBAL" && mineG.globalPercent === 20, "9c list: reseller 1 mode GLOBAL 20%");
    ok(!!mineP && mineP.mode === "PER_PRODUCT", "9d list: reseller 2 mode PER_PRODUCT");
    ok(list.products.some((p) => p.scope === "DECOR") && list.products.some((p) => p.scope === "PRODUCT" && p.productId === prem.id), "9e list: danh mục cấp được (Premium + 1 mục DECOR)");

    /* 10) Thu hồi = hết giảm + cascade xoá dòng riêng */
    const rm = await removeActivityReseller(ADMIN, { resellerId: ppRow!.id });
    ok(rm.ok, "10a thu hồi reseller PER_PRODUCT");
    const pRevoked = await computeCartPayable(line(premVar.id), "", perprodUser.id, "DISCORD");
    ok(pRevoked.total === 10000 && pRevoked.resellerPercents[0] === 0, "10b đã thu hồi: giá thường 10000");
    const gone = await prisma.botResellerDiscount.count({ where: { resellerId: ppRow!.id } });
    ok(gone === 0, "10c thu hồi xoá sạch dòng riêng (cascade)");
  } finally {
    await prisma.botReseller.deleteMany({ where: { discordId: { in: [RESELLER_DC, PERPROD_DC, PLAIN_DC] } } });
    await prisma.discountCode.deleteMany({ where: { code: { in: created.codes } } });
    await prisma.premiumVariant.deleteMany({ where: { id: { in: created.variants } } });
    await prisma.premiumProduct.deleteMany({ where: { id: { in: created.products } } });
    await prisma.provider.deleteMany({ where: { id: { in: created.providers } } });
    await prisma.user.deleteMany({ where: { id: { in: created.users } } });
    await restore();
  }
  console.log(`\n== test-reseller-discount: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => { console.error(e); process.exit(1); });
