import "./test-bootstrap";
/**
 * Test TÁCH CỔNG THANH TOÁN DISCORD (lệnh Tín 2026-11-20):
 *  - Cổng "main" (web + Telegram) và cổng "discord" là hai bộ cấu hình
 *    riêng: khoá bí mật riêng, ngân hàng riêng, dấu cổng "gw" trong
 *    providerData của lệnh nạp + phiên mua. TỈ GIÁ thì KHÔNG còn riêng:
 *    từ 2026-11-22 cả hai cổng dùng tỉ giá TRUNG TÂM ở Quản lý tiền tệ
 *    (fx_manual_usd — gom theo lệnh Tín "chỉ setup tỉ giá ở 1 chỗ").
 *  - createSepayIntentFromVnd (nạp trong bot Discord): khoá ĐÚNG số
 *    VNĐ khách nhập, quy đổi USD theo tỉ giá trung tâm.
 *  - Webhook/đối soát cổng nào chỉ chốt phiên của cổng đó: tiền nạp
 *    Discord về cổng main KHÔNG cộng (ghi phiên chưa khớp của main),
 *    phiên mua Discord không chốt qua cổng main và ngược lại.
 *  - Discord chỉ VNĐ: discordMoneyText ưu tiên tỉ giá cổng Discord;
 *    availableDiscordMethods chỉ có SEPAY khi cổng Discord đủ cấu hình.
 *  - RÀNG BUỘC của Tín: đơn + đánh giá từ Discord VẪN tính vào "đã
 *    bán" và sao trên web (cùng phép cộng buildCardData dùng).
 * Chạy bằng tsx, chỉ cần DB (không cần server). Tự dọn fixture.
 */
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import { createSepayIntent, createSepayIntentFromVnd, sepayDataOf, sepayPrefixFor } from "../src/lib/sepay";
import { processSepayTransaction } from "../src/lib/sepay-process";
import { createPurchasePayment, availableDiscordMethods, parsePurchaseData } from "../src/lib/purchase";
import { discordMoneyText } from "../src/lib/discord-money";
import { discordNotifyChannelOf, discordPaymentNoticeText } from "../src/lib/discord-notify";

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

const KEYS = [
  "sepay_secret", "sepay_enabled", "sepay_usd_vnd_rate", "fx_manual_usd", "usd_rate", "direct_sepay_enabled", "deposit_min", "deposit_bonus_tiers",
  "discord_pay_enabled", "discord_pay_secret", "discord_pay_api_token", "discord_pay_usd_vnd_rate",
  "discord_pay_bank_name", "discord_pay_bank_account", "discord_pay_bank_holder", "discord_pay_bank_qr",
  "discord_pay_notify_channel", "discord_ch_orders", "discord_bot_token",
  "discord_pay_prefix", "deposit_prefix",
];

async function main() {
  const stamp = Date.now().toString(36);
  const saved: Record<string, string | null> = {};
  for (const k of KEYS) {
    const row = await prisma.setting.findUnique({ where: { key: k } });
    saved[k] = row ? row.value : null;
  }
  const mkUser = async (name: string) => prisma.user.create({
    data: {
      username: `${name}_${stamp}`, email: `${name}_${stamp}@example.com`, passwordHash: "x",
      apiKey: `k${stamp}${name}`, depositCode: Math.random().toString(36).slice(2, 8).toUpperCase(),
      refCode: Math.random().toString(36).slice(2, 10).toUpperCase(), balance: 0, role: "USER", status: "ACTIVE",
    },
  });
  const webUser = await mkUser("gwweb");
  const dcUser = await prisma.user.create({
    data: {
      username: `dc_99${stamp.slice(-6)}`, email: `dc99${stamp}@discord.bntshop.local`, passwordHash: "x",
      apiKey: `k${stamp}dc`, depositCode: Math.random().toString(36).slice(2, 8).toUpperCase(),
      refCode: Math.random().toString(36).slice(2, 10).toUpperCase(), balance: 0, role: "USER", status: "ACTIVE",
    },
  });
  const bank = await prisma.bankAccount.create({ data: { bankName: "Vietcombank", accountNumber: "0987654321", holder: "MAIN TEST", active: true, sort: 0 } });
  const cat = await prisma.premiumCategory.findFirst();
  if (!cat) throw new Error("không có danh mục premium");
  const product = await prisma.premiumProduct.create({
    data: { categoryId: cat.id, name: `GW Test ${stamp}`, slug: `gw-test-${stamp}`, fulfillment: "MANUAL", variants: { create: [{ name: "Gói 250.000đ", price: 250000 }] } },
    include: { variants: true },
  });
  const variant = product.variants[0];
  const tx = (n: string) => `gwtx-${stamp}-${n}`;
  const bal = async (id: number) => (await prisma.user.findUnique({ where: { id }, select: { balance: true } }))!.balance;
  const createdPps: number[] = [];
  try {
    // ===== Cấu hình hai cổng =====
    await setSetting("sepay_enabled", "1");
    await setSetting("sepay_secret", "main-secret");
    await setSetting("fx_manual_usd", "25000"); // tỉ giá TRUNG TÂM duy nhất cho cả hai cổng
    await setSetting("direct_sepay_enabled", "1");
    await setSetting("deposit_min", "0");
    await setSetting("deposit_bonus_tiers", "");
    await setSetting("discord_pay_enabled", "1");
    await setSetting("discord_pay_secret", "dc-secret");
    await setSetting("discord_pay_bank_name", "Techcombank");
    await setSetting("discord_pay_bank_account", "1900123456");
    await setSetting("discord_pay_bank_holder", "DISCORD TEST");
    await setSetting("discord_pay_bank_qr", "");
    await setSetting("discord_bot_token", "");
    await setSetting("discord_pay_notify_channel", "");
    await setSetting("discord_ch_orders", "");
    const settings = await getSettings();

    // ===== G1: lệnh nạp cổng main như cũ =====
    const i1 = await createSepayIntent(webUser.id, 250000, "web"); // GĐ3: nhập thẳng VNĐ
    ok(i1.ok === true, "G1a tạo lệnh nạp main OK");
    if (i1.ok) {
      ok(i1.vndAmount === 250000, "G1b main: khoá đúng 250.000đ khách nhập (GĐ3: không tỉ giá)");
      const dep = await prisma.deposit.findUnique({ where: { code: i1.code } });
      ok(sepayDataOf(dep!).gw === "main", "G1c lệnh main mang dấu gw=main");
    }

    // ===== G2: lệnh nạp Discord từ số VNĐ nhập =====
    const i2 = await createSepayIntentFromVnd(dcUser.id, 260000, "discord", "discord");
    ok(i2.ok === true, "G2a tạo lệnh nạp Discord OK");
    if (i2.ok) {
      ok(i2.vndAmount === 260000, "G2b Discord: khoá ĐÚNG 260.000đ khách nhập");
      ok((i2 as any).usdCents === undefined, "G2c Discord: GĐ3 không còn quy đổi USD — lệnh thuần VNĐ");
      ok(i2.bank.account === "1900123456" && i2.bank.name === "Techcombank", "G2d Discord: ngân hàng nhận là ngân hàng RIÊNG của cổng Discord");
      const dep = await prisma.deposit.findUnique({ where: { code: i2.code } });
      ok(sepayDataOf(dep!).gw === "discord", "G2e lệnh Discord mang dấu gw=discord");
    }

    // ===== G3: cổng Discord tắt -> fail-closed =====
    await setSetting("discord_pay_enabled", "0");
    const i3 = await createSepayIntentFromVnd(dcUser.id, 260000, "discord", "discord");
    ok(i3.ok === false && i3.error === "disabled", "G3 cổng Discord tắt -> không tạo lệnh");
    await setSetting("discord_pay_enabled", "1");
    const settingsOn = await getSettings();

    // ===== G4: tiền nạp Discord về nhầm cổng main -> KHÔNG cộng =====
    const dcDepCode = dcUser.depositCode;
    const r4 = await processSepayTransaction({ content: `SMM ${dcDepCode}`, amountVnd: 260000, txId: tx("g4"), gateway: "TCB", transferType: "in", surface: "main" }, settingsOn);
    ok((r4.body as any).matched === false, "G4a cổng main không khớp lệnh Discord");
    ok((await bal(dcUser.id)) === 0, "G4b ví không đổi khi tiền về nhầm cổng");
    const depDc = await prisma.deposit.findFirst({ where: { userId: dcUser.id, status: "PENDING" }, orderBy: { id: "desc" } });
    ok(sepayDataOf(depDc!).gw === "main" && sepayDataOf(depDc!).unmatched === true, "G4c phiên chưa khớp ghi ở cổng main (gw=main, unmatched)");

    // ===== G5: cùng giao dịch qua cổng Discord -> khớp nhưng KHÔNG cộng ví (Phase I) =====
    // Phase I (Tín lệnh 2026-11-28 12:38 "bỏ phần ví đi ko còn nạp ví
    // nữa") đổi hành vi CÓ CHỦ ĐÍCH trong sepay-process.ts: tiền về
    // phiếu nạp ví Discord (không phải phiếu mua Pass) KHÔNG cộng ví —
    // phiếu giữ PENDING, đóng dấu walletRetired, chờ đối soát tay.
    // Kỳ vọng G5b cũ ("cộng đúng $10.40 vào ví") là của thời còn ví,
    // mâu thuẫn với chính G15k/G15l của file này và test-discord-direct-pay
    // (đã đối chứng: tại commit ngay trước Phase I, 0ea9e2f, G5b PASS).
    const r5 = await processSepayTransaction({ content: `SMM ${dcDepCode}`, amountVnd: 260000, txId: tx("g5"), gateway: "TCB", transferType: "in", surface: "discord" }, settingsOn);
    ok((r5.body as any).matched === true, "G5a cổng Discord khớp lệnh Discord");
    ok((r5.body as any).review === true, "G5b tiền về phiếu nạp ví cũ -> gắn cờ chờ đối soát (Phase I, không cộng ví)");
    ok((await bal(dcUser.id)) === 0, "G5c ví KHÔNG đổi (Phase I: ví Discord đã bỏ)");
    if (i2.ok) {
      const dep5 = await prisma.deposit.findUnique({ where: { code: i2.code } });
      ok(dep5!.status === "PENDING" && sepayDataOf(dep5!).walletRetired === true, "G5d phiếu giữ PENDING + dấu walletRetired chờ đối soát tay");
    }

    // ===== G6: lệnh main vẫn chốt qua cổng main (hồi quy) =====
    const r6 = await processSepayTransaction({ content: `SMM ${webUser.depositCode}`, amountVnd: 250000, txId: tx("g6"), gateway: "VCB", transferType: "in", surface: "main" }, settingsOn);
    ok((r6.body as any).matched === true && (await bal(webUser.id)) === 250000, "G6 lệnh main chốt bình thường qua cổng main (+250.000đ)");

    // ===== G7: phiên mua Discord khoá tỉ giá + ngân hàng Discord =====
    const pp = await createPurchasePayment({ userId: dcUser.id, method: "SEPAY", lines: [{ variantId: variant.id, qty: 1, custom: {} }], promoCode: "", gateway: "discord" });
    createdPps.push(pp!.id);
    const pd = parsePurchaseData(pp!);
    ok(pd.gw === "discord", "G7a phiên mua mang dấu gw=discord");
    ok(pd.vndAmount === 250000 && pd.rateVndPerUsd === 1, "G7b phiên mua khoá VNĐ 250.000 (GĐ3: rate danh tính 1)");
    ok(pd.bankName === "Techcombank" && pd.accountNumber === "1900123456", "G7c phiên mua dùng ngân hàng Discord");

    // ===== G8: phiên mua Discord không chốt qua cổng main =====
    const r8 = await processSepayTransaction({ content: `CK ${pp!.code}`, amountVnd: 250000, txId: tx("g8"), gateway: "VCB", transferType: "in", surface: "main" }, settingsOn);
    ok((r8.body as any).skipped === "purchase other gateway", "G8a cổng main bỏ qua phiên Discord");
    const ppAfter8 = await prisma.purchasePayment.findUnique({ where: { id: pp!.id } });
    ok(ppAfter8!.status === "PENDING", "G8b phiên vẫn PENDING sau webhook chéo");

    // ===== G9: chốt qua cổng Discord =====
    const r9 = await processSepayTransaction({ content: `CK ${pp!.code}`, amountVnd: 250000, txId: tx("g9"), gateway: "TCB", transferType: "in", surface: "discord" }, settingsOn);
    ok((r9.body as any).purchase === pp!.code, "G9a cổng Discord nhận phiên");
    const ppAfter9 = await prisma.purchasePayment.findUnique({ where: { id: pp!.id } });
    ok(ppAfter9!.status === "EXECUTED", "G9b phiên EXECUTED sau webhook Discord");

    // ===== G10: phiên mua web vẫn theo cổng main (hồi quy) =====
    const ppWeb = await createPurchasePayment({ userId: webUser.id, method: "SEPAY", lines: [{ variantId: variant.id, qty: 1, custom: {} }], promoCode: "" });
    createdPps.push(ppWeb!.id);
    const pdWeb = parsePurchaseData(ppWeb!);
    ok(pdWeb.gw === "main" && pdWeb.vndAmount === 250000, "G10 phiên web: gw=main, khoá VNĐ 250.000");

    // ===== G11: phương thức Discord =====
    const methods = await availableDiscordMethods();
    ok(methods.length === 1 && methods[0].id === "SEPAY", "G11a cổng Discord đủ cấu hình -> chỉ SEPAY");
    await setSetting("discord_pay_enabled", "0");
    ok((await availableDiscordMethods()).length === 0, "G11b tắt cổng -> không còn phương thức");
    await setSetting("discord_pay_enabled", "1");

    // ===== G12: hiển thị VNĐ của Discord theo tỉ giá TRUNG TÂM =====
    ok(discordMoneyText(250000) === "250.000đ", "G12 discordMoneyText định dạng thẳng VNĐ nguyên (GĐ3: không tỉ giá)");

    // ===== G13: đơn + đánh giá Discord vẫn tính lên web =====
    const dcOrder = await prisma.premiumOrder.create({
      data: { code: `GWDC${stamp}`.slice(0, 16), userId: dcUser.id, variantId: variant.id, quantity: 1, total: 1000, status: "DELIVERED", source: "DISCORD", discordUserId: "99" + stamp.slice(-6) },
    });
    await prisma.premiumReview.create({ data: { productId: product.id, userId: dcUser.id, rating: 5, content: "Đánh giá qua Discord" } });
    // Cùng phép cộng buildCardData (topup-groups.ts) dùng cho thẻ web:
    const soldRows = await prisma.premiumOrder.groupBy({ by: ["variantId"], where: { variantId: { in: [variant.id] }, status: { not: "CANCELED" } }, _count: { _all: true } });
    ok((soldRows[0]?._count._all || 0) >= 1, "G13a đơn Discord tính vào ĐÃ BÁN trên web");
    const ratingRows = await prisma.premiumReview.groupBy({ by: ["productId"], where: { productId: { in: [product.id] } }, _avg: { rating: true }, _count: { _all: true } });
    ok((ratingRows[0]?._count._all || 0) === 1 && Math.abs((ratingRows[0]?._avg.rating || 0) - 5) < 0.01, "G13b đánh giá Discord tính vào sao trên web");
    await prisma.premiumOrder.delete({ where: { id: dcOrder.id } });

    // ===== G14: thông báo kênh Discord =====
    ok(discordNotifyChannelOf({ discord_pay_notify_channel: "111", discord_ch_orders: "222" } as any) === "111", "G14a kênh thông báo riêng thắng");
    ok(discordNotifyChannelOf({ discord_pay_notify_channel: "", discord_ch_orders: "222" } as any) === "222", "G14b trống thì lùi về kênh đơn hàng");
    const notice = discordPaymentNoticeText({ kind: "deposit", mention: "<@123>", amountVnd: 260000, code: "NAP100099" });
    ok(notice.includes("260.000đ") && notice.includes("NAP100099") && !/sepay|fizr|eris|cheapcord/i.test(notice), "G14c nội dung thông báo trung tính, đúng số tiền + mã");

    // ===== G15: tiền tố MÃ NẠP riêng của cổng Discord (2026-11-28) =====
    // Trước đợt này thẻ SePay trên web KHÔNG có ô tiền tố: cổng Discord
    // âm thầm dùng tiền tố chung deposit_prefix. Nay có discord_pay_prefix
    // riêng; trống = lùi về tiền tố chung (hành vi cũ). Webhook khớp bằng
    // MÃ trong nội dung (mã nạp 6 ký tự / mã phiên MUA…) nên đổi tiền tố
    // không đụng cơ chế khớp.
    const sG15 = await getSettings();
    ok(sepayPrefixFor(sG15, "discord") === (sG15.deposit_prefix || "SMM"), "G15a chưa đặt tiền tố riêng -> Discord dùng tiền tố chung");
    await setSetting("discord_pay_prefix", "PUNI");
    const sPuni = await getSettings();
    ok(sepayPrefixFor(sPuni, "discord") === "PUNI" && sepayPrefixFor(sPuni, "main") !== "PUNI", "G15b tiền tố riêng chỉ áp cho cổng Discord, cổng main giữ tiền tố chung");
    // Lệnh nạp Discord (đường phiếu Pass dùng chung createSepayIntent):
    const i15 = await createSepayIntentFromVnd(dcUser.id, 130000, "discord", "discord");
    ok(i15.ok === true, "G15c tạo lệnh Discord với tiền tố riêng OK");
    if (i15.ok) {
      ok(i15.content === `PUNI ${dcDepCode}`, "G15d nội dung chuyển khoản = 'PUNI <mã nạp>' — đúng mã bot hiện cho khách + nhúng vào QR");
      ok(String(i15.bank.qr || "").includes(`addInfo=PUNI+${dcDepCode}`), "G15e VietQR tự sinh nhúng sẵn mã nạp vào addInfo");
      const dep15 = await prisma.deposit.findUnique({ where: { code: i15.code } });
      ok(dep15!.content === i15.content && String(sepayDataOf(dep15!).bankQr || "").includes("addInfo=PUNI+"), "G15f lệnh lưu đúng nội dung + QR chứa mã (describePassIntent của bot đọc từ đây)");
    }
    // Phiên mua ĐƠN HÀNG Discord: nội dung mang tiền tố riêng + mã phiên:
    const pp15 = await createPurchasePayment({ userId: dcUser.id, method: "SEPAY", lines: [{ variantId: variant.id, qty: 1, custom: {} }], promoCode: "", gateway: "discord" });
    createdPps.push(pp15!.id);
    const pd15 = parsePurchaseData(pp15!);
    ok(pd15.content === `PUNI ${pp15!.code}`, "G15g phiên mua Discord: nội dung = 'PUNI <mã phiên>' (paymentEmbed của bot hiện đúng chuỗi này)");
    ok(String(pd15.qr || "").includes(`addInfo=PUNI+${pp15!.code}`) && String(pd15.qr || "").includes("amount=250000"), "G15h QR của phiên nhúng sẵn mã nạp + số tiền");
    // Phiên mua WEB vẫn tiền tố chung (không bị tiền tố Discord lây):
    const pp15w = await createPurchasePayment({ userId: webUser.id, method: "SEPAY", lines: [{ variantId: variant.id, qty: 1, custom: {} }], promoCode: "" });
    createdPps.push(pp15w!.id);
    const pdShared = parsePurchaseData(pp15w!);
    ok(!String(pdShared.content || "").startsWith("PUNI "), "G15i phiên web KHÔNG dùng tiền tố riêng của Discord");
    // Webhook Discord khớp lệnh mang tiền tố mới (khớp bằng mã nạp bên
    // trong, tiền tố không tham gia khớp) -> chốt đúng lệnh đó:
    const balBefore15 = await bal(dcUser.id);
    const r15 = await processSepayTransaction({ content: `PUNI ${dcDepCode}`, amountVnd: 130000, txId: tx("g15"), gateway: "TCB", transferType: "in", surface: "discord" }, sPuni);
    ok((r15.body as any).matched === true, "G15j webhook Discord khớp lệnh có tiền tố PUNI");
    if (i15.ok) {
      const dep15b = await prisma.deposit.findUnique({ where: { code: i15.code } });
      ok(sepayDataOf(dep15b!).walletRetired === true, "G15k đúng lệnh PUNI được chốt (dấu walletRetired — Phase I không cộng ví)");
    }
    ok((await bal(dcUser.id)) === balBefore15, "G15l ví không đổi (Phase I: khớp lệnh nạp ví cũ chỉ chờ đối soát)");
    // Xoá tiền tố riêng -> lùi về tiền tố chung như cũ:
    await setSetting("discord_pay_prefix", "");
    const sBack = await getSettings();
    const i15b = await createSepayIntentFromVnd(dcUser.id, 130000, "discord", "discord");
    ok(i15b.ok === true && i15b.content === `${sepayPrefixFor(sBack, "discord")} ${dcDepCode}` && !i15b.content.startsWith("PUNI "), "G15m xoá tiền tố riêng -> nội dung lùi về tiền tố chung");

    console.log(fail === 0 ? `ALL PASS (${pass})` : `FAILED: ${fail} fail / ${pass} pass`);
  } finally {
    // Dọn fixture + khôi phục settings
    await prisma.premiumReview.deleteMany({ where: { productId: product.id } }).catch(() => {});
    await prisma.premiumOrder.deleteMany({ where: { variantId: variant.id } }).catch(() => {});
    if (createdPps.length) await prisma.purchasePayment.deleteMany({ where: { id: { in: createdPps } } }).catch(() => {});
    await prisma.deposit.deleteMany({ where: { userId: { in: [webUser.id, dcUser.id] } } }).catch(() => {});
    await prisma.webhookReceipt.deleteMany({ where: { ref: { startsWith: `gwtx-${stamp}` } } }).catch(() => {});
    await prisma.webhookReceipt.deleteMany({ where: { ref: { startsWith: "PUR:gwtx-" } } }).catch(() => {});
    await prisma.premiumVariant.deleteMany({ where: { productId: product.id } }).catch(() => {});
    await prisma.premiumProduct.delete({ where: { id: product.id } }).catch(() => {});
    await prisma.bankAccount.delete({ where: { id: bank.id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [webUser.id, dcUser.id] } } }).catch(() => {});
    for (const k of KEYS) {
      if (saved[k] === null) await prisma.setting.deleteMany({ where: { key: k } });
      else await setSetting(k, saved[k]!);
    }
  }
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
