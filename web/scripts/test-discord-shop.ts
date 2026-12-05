import "./test-bootstrap";
/**
 * Test tầng lõi bot Discord (lib/discord-shop) — KHÔNG cần Discord
 * thật: tạo đơn -> áp mã (2 lần, không cộng dồn) -> settle phiên như
 * webhook SePay -> kích hoạt (thủ công/kho) -> huỷ + hết hạn.
 * Chạy: npx tsx scripts/test-discord-shop.ts
 */
import { prisma } from "../src/lib/db";
import { setSetting } from "../src/lib/settings";
import { settlePurchasePayment, parsePurchaseData } from "../src/lib/purchase";
import {
  createDiscordOrder, applyDiscordPromo, cancelDiscordOrder,
  activateSettledDiscordOrders, expireDiscordOrders,
} from "../src/lib/discord-shop";
import { isPremiumOrderCode } from "../src/lib/format";

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

const SETTING_KEYS = ["direct_sepay_enabled", "sepay_enabled", "sepay_secret", "sepay_usd_vnd_rate", "fx_manual_usd", "usd_rate", "module_promo",
  "discord_pay_enabled", "discord_pay_secret", "discord_pay_usd_vnd_rate", "discord_pay_bank_name", "discord_pay_bank_account", "discord_pay_bank_holder"];
const DC_ID = "111222333444555666";

async function main() {
  // Snapshot settings thô (kèm khoá mã hoá) để khôi phục nguyên trạng.
  const snap = await prisma.setting.findMany({ where: { key: { in: SETTING_KEYS } } });
  const restore = async () => {
    await prisma.setting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
    for (const r of snap) await prisma.setting.create({ data: r });
  };
  let bank: any = null, codeA: any = null, codeB: any = null, stockVariant: any = null, stockRow: any = null;
  try {
    await setSetting("direct_sepay_enabled", "1");
    await setSetting("sepay_enabled", "1");
    await setSetting("sepay_secret", "test-secret");
    await setSetting("fx_manual_usd", "25000");
    // Đơn Discord đi qua CỔNG RIÊNG của Discord (tách cổng 2026-11-20):
    // fixture cấu hình cổng Discord cùng tỉ giá 25.000 để các công thức
    // cũ giữ nguyên; ngân hàng lấy từ bộ discord_pay_bank_*.
    await setSetting("discord_pay_enabled", "1");
    await setSetting("discord_pay_secret", "test-secret");
    await setSetting("fx_manual_usd", "25000");
    await setSetting("discord_pay_bank_name", "TestBank");
    await setSetting("discord_pay_bank_account", "0123456789");
    await setSetting("discord_pay_bank_holder", "TEST HOLDER");
    bank = await prisma.bankAccount.create({ data: { bankName: "TestBank", accountNumber: "0123456789", holder: "TEST HOLDER", active: true } as any });
    codeA = await prisma.discountCode.create({ data: { code: "DCTEST10", channel: "DISCORD", type: "PERCENT", value: 10, scope: "ALL", active: true, minOrder: 0, maxDiscount: 0, usageLimit: 0, usedCount: 0 } as any });
    codeB = await prisma.discountCode.create({ data: { code: "DCTEST50", channel: "DISCORD", type: "FIXED", value: 50, scope: "ALL", active: true, minOrder: 0, maxDiscount: 0, usageLimit: 0, usedCount: 0 } as any });

    // Gói thủ công (seed: capcut-pro MANUAL) + gói kho tự động có sẵn hàng.
    const manualVariant = await prisma.premiumVariant.findFirst({ where: { active: true, product: { fulfillment: "MANUAL", active: true } }, orderBy: { id: "asc" } });
    if (!manualVariant) throw new Error("thiếu fixture MANUAL");
    const autoProduct = await prisma.premiumProduct.findFirst({ where: { fulfillment: "AUTO_STOCK", active: true }, include: { variants: { where: { active: true } } } });
    if (!autoProduct?.variants.length) throw new Error("thiếu fixture AUTO_STOCK");
    stockVariant = autoProduct.variants[0];
    stockRow = await prisma.premiumStock.create({ data: { variantId: stockVariant.id, payload: "ACC-TEST-001 / pass123", status: "AVAILABLE" } as any });

    /* 1) Tạo đơn */
    const b1 = await createDiscordOrder({ discordId: DC_ID, discordName: "khach-test", variantId: manualVariant.id, qty: 2, method: "SEPAY" });
    ok(b1.order.source === "DISCORD" && b1.order.status === "AWAITING_PAYMENT", "1a đơn DISCORD + AWAITING_PAYMENT");
    ok(b1.order.purchasePaymentId === b1.pp.id && b1.order.purchaseLineNo === 0, "1b đơn gắn khoá phiên (ppId, 0)");
    const pd = parsePurchaseData(b1.pp);
    ok(pd.sepayIntent === true && pd.vndAmount === b1.pp.amount, "1c phiên SePay chốt khoá đúng tổng VNĐ của đơn (GĐ3: danh tính, không quy đổi)");
    ok(pd.gw === "discord" && pd.bankName === "TestBank" && pd.accountNumber === "0123456789", "1e phiên thuộc cổng Discord + ngân hàng riêng của cổng Discord");
    const shadow = await prisma.user.findUnique({ where: { id: b1.order.userId } });
    ok(!!shadow && shadow.username === `dc_${DC_ID}`, "1d user bóng dc_<id> được tạo");
    ok(b1.order.code === `PUNI${100000 + b1.order.id}`, "1f mã đơn MỚI: tiền tố PUNI + dãy số 100000+id giữ nguyên");
    ok(isPremiumOrderCode(b1.order.code) && isPremiumOrderCode("PRE100001") && !isPremiumOrderCode("NAP100001"), "1g nhận diện mã đơn cả hai thế hệ (PUNI mới + PRE cũ); NAP không phải mã đơn");
    const baseTotal = b1.order.total;

    /* 2) Áp mã 10% rồi thay bằng mã cố định 500 — không cộng dồn */
    const p1 = await applyDiscordPromo(b1.order.code, "DCTEST10", DC_ID);
    ok(p1.order.promoCode === "DCTEST10" && p1.discount > 0 && p1.order.total === baseTotal - p1.discount, "2a áp mã 10%: tổng giảm đúng");
    const oldPp = await prisma.purchasePayment.findUnique({ where: { id: b1.pp.id } });
    ok(oldPp?.status === "CANCELED", "2b phiên cũ bị HUỶ khi áp mã");
    const p2 = await applyDiscordPromo(b1.order.code, "DCTEST50", DC_ID);
    ok(p2.order.promoCode === "DCTEST50" && p2.order.total === baseTotal - 50, "2c thay mã: tính lại từ giá gốc (base − 50)");
    ok(p2.discount === 50, "2d discount của mã mới = 50 (không cộng dồn mã cũ)");

    /* 3) Người khác áp mã -> chặn */
    let blocked = false;
    try { await applyDiscordPromo(b1.order.code, "DCTEST10", "999888777"); } catch { blocked = true; }
    ok(blocked, "3 chặn áp mã cho đơn của người khác");

    /* 4) Settle như webhook -> kích hoạt đơn thủ công -> PAID, mã dùng đúng 1 lần */
    const sr = await settlePurchasePayment(p2.pp.id, { paidVnd: p2.pp.amount, paidTxRef: "TX-TEST-1", finalIfUnderpaid: "wait" });
    ok(sr.ok, "4a settle ok");
    const ppAfter = await prisma.purchasePayment.findUnique({ where: { id: p2.pp.id } });
    ok(ppAfter?.status === "EXECUTED", "4b phiên EXECUTED");
    const orderAfterSettle = await prisma.premiumOrder.findUnique({ where: { code: b1.order.code } });
    ok(orderAfterSettle?.status === "AWAITING_PAYMENT" && orderAfterSettle?.id === b1.order.id, "4c settle NHẬN LẠI đúng đơn đã tạo (không tạo trùng)");
    const countOrders = await prisma.premiumOrder.count({ where: { purchasePaymentId: p2.pp.id } });
    ok(countOrders === 1, "4d đúng 1 đơn cho phiên");
    const act = await activateSettledDiscordOrders();
    const mine = act.find((o: any) => o.code === b1.order.code);
    ok(!!mine && mine.status === "PAID", "4e kích hoạt: đơn thủ công -> PAID chờ giao tay");
    const codeBUsed = await prisma.discountCode.findUnique({ where: { id: codeB.id } });
    const codeAUsed = await prisma.discountCode.findUnique({ where: { id: codeA.id } });
    ok(codeBUsed?.usedCount === 1 && codeAUsed?.usedCount === 0, "4f mã cuối dùng đúng 1 lần, mã bị thay không bị tính");

    /* 5) Đơn kho tự động -> DELIVERED ngay khi kích hoạt */
    const b2 = await createDiscordOrder({ discordId: DC_ID, discordName: "khach-test", variantId: stockVariant.id, qty: 1, method: "SEPAY" });
    await settlePurchasePayment(b2.pp.id, { paidVnd: b2.pp.amount, paidTxRef: "TX-TEST-2", finalIfUnderpaid: "wait" });
    const act2 = await activateSettledDiscordOrders();
    const mine2 = act2.find((o: any) => o.code === b2.order.code);
    ok(!!mine2 && mine2.status === "DELIVERED" && !!mine2.deliveryData, "5 kích hoạt kho: DELIVERED + có nội dung giao");
    const claimedRow = await prisma.premiumStock.findFirst({ where: { orderId: b2.order.id, status: "SOLD" } });
    ok(!!claimedRow && String(mine2.deliveryData).includes(claimedRow!.payload), "5b đúng dòng kho được claim (SOLD + gắn đơn) và nội dung khớp payload");

    /* 6) Huỷ đơn chờ */
    const b3 = await createDiscordOrder({ discordId: DC_ID, discordName: "khach-test", variantId: manualVariant.id, qty: 1, method: "SEPAY" });
    ok(await cancelDiscordOrder(b3.order.code), "6a huỷ đơn chờ -> true");
    const o3 = await prisma.premiumOrder.findUnique({ where: { code: b3.order.code } });
    const pp3 = await prisma.purchasePayment.findUnique({ where: { id: b3.pp.id } });
    ok(o3?.status === "CANCELED" && pp3?.status === "CANCELED", "6b đơn + phiên cùng CANCELED");

    /* 6+) Đơn THẾ HỆ CŨ (mã PRE… đã lưu) vẫn tra + huỷ được như đơn mới */
    const bOld = await createDiscordOrder({ discordId: DC_ID, discordName: "khach-test", variantId: manualVariant.id, qty: 1, method: "SEPAY" });
    const legacyCode = `PRE${100000 + bOld.order.id}`;
    await prisma.premiumOrder.update({ where: { id: bOld.order.id }, data: { code: legacyCode } });
    const foundOld = await prisma.premiumOrder.findUnique({ where: { code: legacyCode } });
    ok(foundOld?.id === bOld.order.id, "6c tra cứu exact-match thấy đơn mã PRE cũ");
    ok(await cancelDiscordOrder(legacyCode), "6d huỷ đơn mã PRE cũ -> true");
    const oOld = await prisma.premiumOrder.findUnique({ where: { code: legacyCode } });
    ok(oOld?.status === "CANCELED", "6e đơn mã PRE cũ sang CANCELED");

    /* 7) Hết hạn tự huỷ */
    const b4 = await createDiscordOrder({ discordId: DC_ID, discordName: "khach-test", variantId: manualVariant.id, qty: 1, method: "SEPAY" });
    await prisma.purchasePayment.update({ where: { id: b4.pp.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    const expired = await expireDiscordOrders();
    ok(expired.some((o: any) => o.code === b4.order.code), "7 đơn quá hạn được tự huỷ");
  } finally {
    // Dọn fixture: đơn/phiên/user bóng/kho/mã/ngân hàng tạo trong test.
    const shadowUser = await prisma.user.findUnique({ where: { username: `dc_${DC_ID}` } });
    if (shadowUser) {
      const orders = await prisma.premiumOrder.findMany({ where: { userId: shadowUser.id }, select: { id: true, purchasePaymentId: true } });
      await prisma.premiumStock.updateMany({ where: { orderId: { in: orders.map((o) => o.id) } }, data: { status: "AVAILABLE", orderId: null } });
      await prisma.premiumOrder.deleteMany({ where: { userId: shadowUser.id } });
      await prisma.purchasePayment.deleteMany({ where: { userId: shadowUser.id } });
      await prisma.transaction.deleteMany({ where: { userId: shadowUser.id } });
      await prisma.user.delete({ where: { id: shadowUser.id } }).catch(() => {});
    }
    if (stockRow) await prisma.premiumStock.delete({ where: { id: stockRow.id } }).catch(() => {});
    if (codeA) await prisma.discountCode.delete({ where: { id: codeA.id } }).catch(() => {});
    if (codeB) await prisma.discountCode.delete({ where: { id: codeB.id } }).catch(() => {});
    if (bank) await prisma.bankAccount.delete({ where: { id: bank.id } }).catch(() => {});
    await restore();
  }
  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
