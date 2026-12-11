import "./test-bootstrap";
/**
 * Test Phase I — BỎ VÍ DISCORD, THANH TOÁN TRỰC TIẾP THEO ĐƠN
 * (Tín lệnh 2026-11-28):
 *  (1) đơn Premium (MANUAL): tạo đơn -> chọn cổng QR -> webhook đủ
 *      tiền -> PAID chờ giao tay; số dư ví KHÔNG đổi ở mọi bước.
 *  (2) đơn giao tự động (AUTO_STOCK): cùng luồng -> DELIVERED ngay.
 *  (3) tiền về cổng KHÔNG được chọn (mã phiên Crypto, tiền về QR)
 *      -> chờ đối soát: không giao, không cộng ví, có cờ + audit.
 *  (4) phiếu nạp ví CŨ còn treo (intent SePay cổng Discord): tiền
 *      về -> KHÔNG cộng ví, phiếu giữ PENDING đóng dấu chờ đối soát.
 *  (5) phiếu SePay cổng Discord KHÔNG gắn đơn (dạng phiếu mua
 *      Pass cũ): Pass đã gỡ 2026-11-28 -> tiền về rơi vào nhánh chờ
 *      đối soát như phiếu nạp ví cũ, KHÔNG cấp gì, ví không đổi.
 *  (6) phiếu Boltcoin cổng Discord KHÔNG gắn đơn: webhook
 *      CONFIRMED -> chờ đối soát tay; webhook trùng -> vẫn PENDING.
 *  (7) phiếu nạp Crypto cũ: tiền về -> chờ đối soát, không cộng ví.
 *  (8) quét nguồn: bot không còn lệnh deposit / modal nạp / nút
 *      trả bằng ví; không còn lệnh pass / cashback.
 * Chạy: npx tsx scripts/test-discord-direct-pay.ts
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import {
  createDiscordPendingOrder, discordMetaOf, activateSettledDiscordOrders, getOrCreateDiscordUser,
} from "../src/lib/discord-shop";
import { parsePurchaseData } from "../src/lib/purchase";
import { processSepayTransaction } from "../src/lib/sepay-process";
import { chooseDiscordGateway, settleDiscordBoltcoinEvent } from "../src/lib/discord-pay-choice";
import { createSepayIntentFromVnd, sepayDataOf } from "../src/lib/sepay";

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

const MOCK = "http://127.0.0.1:3997";
const DC_ID = "777666555444333222";
const DC2_ID = "777666555444333999";
const SETTING_KEYS = [
  "fx_manual_usd", "deposit_bonus_tiers", "deposit_min",
  "discord_pay_enabled", "discord_pay_secret", "discord_pay_auth_type",
  "discord_pay_bank_name", "discord_pay_bank_account", "discord_pay_bank_holder",
  "discord_boltcoin_enabled", "discord_boltcoin_api_key", "discord_boltcoin_webhook_secret", "discord_boltcoin_api_url", "discord_boltcoin_network",
];
const FROZEN = 777; // số dư ví "đóng băng" gieo sẵn — không luồng nào được đụng

async function main() {
  const mock: ChildProcess = spawn("node", ["scripts/mock-boltcoin.mjs"], { stdio: "ignore" });
  const snap = await prisma.setting.findMany({ where: { key: { in: SETTING_KEYS } } });
  const restore = async () => {
    await prisma.setting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
    for (const r of snap) await prisma.setting.create({ data: r });
  };
  const createdProductIds: number[] = [];
  try {
    for (let i = 0; i < 40; i++) { try { const r = await fetch(`${MOCK}/__log`); if (r.ok) break; } catch { /* chờ mock */ } await new Promise((r) => setTimeout(r, 250)); }

    await setSetting("fx_manual_usd", "25000");
    await setSetting("deposit_bonus_tiers", "[]");
    await setSetting("deposit_min", "500");
    await setSetting("discord_pay_enabled", "1");
    await setSetting("discord_pay_secret", "test-secret");
    await setSetting("discord_pay_bank_name", "TestBank");
    await setSetting("discord_pay_bank_account", "0123456789");
    await setSetting("discord_pay_bank_holder", "TEST HOLDER");
    await setSetting("discord_boltcoin_enabled", "1");
    await setSetting("discord_boltcoin_api_key", "Boltcoin_test_key");
    await setSetting("discord_boltcoin_webhook_secret", "Boltcoinwhsec_test");
    await setSetting("discord_boltcoin_api_url", MOCK);
    await setSetting("discord_boltcoin_network", "TRON");
    const user = await getOrCreateDiscordUser(DC_ID, "khach-i");
    await prisma.user.update({ where: { id: user.id }, data: { balance: FROZEN } });
    const user2 = await getOrCreateDiscordUser(DC2_ID, "khach-i2");
    await prisma.user.update({ where: { id: user2.id }, data: { balance: FROZEN } });
    const bal = async (id: number) => (await prisma.user.findUnique({ where: { id } }))?.balance ?? -1;

    const manualVariant = await prisma.premiumVariant.findFirst({ where: { active: true, product: { fulfillment: "MANUAL", active: true } }, orderBy: { id: "asc" } });
    if (!manualVariant) throw new Error("thiếu fixture MANUAL");
    const settings = await getSettings();

    /* (1) Premium MANUAL: trả trực tiếp -> PAID chờ giao tay */
    const o1 = await createDiscordPendingOrder({ discordId: DC_ID, discordName: "khach-i", variantId: manualVariant.id, qty: 1, viaBot: true });
    ok(o1.status === "AWAITING_PAYMENT" && !o1.purchasePaymentId, "1a đơn bot tạo ở trạng thái chờ, chưa gắn cổng/ví");
    const c1: any = await chooseDiscordGateway(o1.code, "SEPAY", DC_ID);
    ok(c1.ok && c1.pp?.method === "SEPAY", "1b chọn QR ngân hàng -> phiên SEPAY của đúng đơn");
    const pd1 = parsePurchaseData(c1.pp);
    const s1 = await processSepayTransaction(
      { content: String(pd1.content || ""), amountVnd: Number(pd1.vndAmount), txId: "TX-I1-1", gateway: "TestBank", transferType: "in", surface: "discord" },
      settings,
    );
    ok(s1.status === 200 && (s1.body as any).purchase === c1.pp.code, "1c webhook QR đủ tiền -> settle phiên");
    await activateSettledDiscordOrders();
    const o1After = await prisma.premiumOrder.findUnique({ where: { code: o1.code } });
    ok(o1After?.status === "PAID", "1d Premium MANUAL -> PAID (chờ admin giao tay trong Mini App)");
    ok((await bal(user.id)) === FROZEN, "1e số dư ví KHÔNG đổi sau khi đơn trả xong");

    /* (2) AUTO_STOCK: trả xong giao tự động */
    const cat = await prisma.premiumCategory.findFirst();
    if (!cat) throw new Error("seed thiếu PremiumCategory");
    const suffix = Date.now().toString(36);
    const stockProduct = await prisma.premiumProduct.create({
      data: { categoryId: cat.id, name: `TEST DirectPay Stock ${suffix}`, slug: `test-directpay-${suffix}`, fulfillment: "AUTO_STOCK", active: true },
    });
    createdProductIds.push(stockProduct.id);
    const stockVariant = await prisma.premiumVariant.create({ data: { productId: stockProduct.id, name: "Tài khoản test", price: 500, active: true } });
    await prisma.premiumStock.create({ data: { variantId: stockVariant.id, payload: "acc-directpay@test.local | pass" } });
    const o2 = await createDiscordPendingOrder({ discordId: DC_ID, discordName: "khach-i", variantId: stockVariant.id, qty: 1, viaBot: true });
    const c2: any = await chooseDiscordGateway(o2.code, "SEPAY", DC_ID);
    const pd2 = parsePurchaseData(c2.pp);
    await processSepayTransaction(
      { content: String(pd2.content || ""), amountVnd: Number(pd2.vndAmount), txId: "TX-I2-1", gateway: "TestBank", transferType: "in", surface: "discord" },
      settings,
    );
    await activateSettledDiscordOrders();
    const o2After = await prisma.premiumOrder.findUnique({ where: { code: o2.code } });
    ok(o2After?.status === "DELIVERED" && !!o2After?.deliveryData, "2 đơn giao tự động (kho) -> DELIVERED kèm nội dung giao");
    ok((await bal(user.id)) === FROZEN, "2b số dư ví vẫn nguyên");

    /* (3) Tiền về cổng không được chọn: mã phiên Crypto, tiền về QR */
    const o3 = await createDiscordPendingOrder({ discordId: DC_ID, discordName: "khach-i", variantId: manualVariant.id, qty: 1, viaBot: true });
    const c3: any = await chooseDiscordGateway(o3.code, "BOLTCOIN", DC_ID);
    ok(c3.ok && c3.pp?.method === "BOLTCOIN", "3a đơn khoá Crypto");
    const s3 = await processSepayTransaction(
      { content: String(c3.pp.code), amountVnd: 300000, txId: "TX-I3-1", gateway: "TestBank", transferType: "in", surface: "discord" },
      settings,
    );
    ok(s3.status === 200 && String((s3.body as any).skipped || "").includes("manual review"), "3b tiền về QR với mã phiên Crypto -> chờ đối soát");
    const o3After = await prisma.premiumOrder.findUnique({ where: { code: o3.code } });
    ok(o3After?.status === "AWAITING_PAYMENT" && !!discordMetaOf(o3After!).payManualReview, "3c đơn không giao + cờ payManualReview trên đơn");
    ok((await bal(user.id)) === FROZEN, "3d ví không cộng");

    /* (4) Phiếu nạp ví cũ (SePay cổng Discord) — tiền về không cộng ví */
    const intent = await createSepayIntentFromVnd(user.id, 250000, "discord", "discord");
    if (!intent.ok) throw new Error("không tạo được intent nạp cũ");
    const s4 = await processSepayTransaction(
      { content: intent.content, amountVnd: intent.vndAmount, txId: "TX-I4-1", gateway: "TestBank", transferType: "in", surface: "discord" },
      settings,
    );
    ok(s4.status === 200 && (s4.body as any).review === true, "4a webhook khớp phiếu nạp cũ -> nhánh chờ đối soát");
    const dep4 = await prisma.deposit.findUnique({ where: { code: intent.code } });
    const pd4 = sepayDataOf(dep4 || {});
    ok(dep4?.status === "PENDING" && pd4.walletRetired === true, "4b phiếu giữ PENDING + dấu walletRetired");
    ok((await bal(user.id)) === FROZEN, "4c ví KHÔNG cộng từ phiếu nạp cũ");

    /* (5) Phiếu SePay cổng Discord KHÔNG gắn đơn (dạng phiếu mua
     * Pass cũ — Pass đã gỡ): tiền về -> chờ đối soát, không cấp gì. */
    const intent5 = await createSepayIntentFromVnd(user2.id, 250000, "discord", "discord");
    if (!intent5.ok) throw new Error("không tạo được intent ca 5");
    const s5 = await processSepayTransaction(
      { content: intent5.content, amountVnd: intent5.vndAmount, txId: "TX-I5-1", gateway: "TestBank", transferType: "in", surface: "discord" },
      settings,
    );
    ok(s5.status === 200 && (s5.body as any).review === true, "5a webhook khớp phiếu không gắn đơn -> nhánh chờ đối soát (không còn nhánh cấp Pass)");
    const dep5 = await prisma.deposit.findUnique({ where: { code: intent5.code } });
    const pd5 = sepayDataOf(dep5 || {});
    ok(dep5?.status === "PENDING" && pd5.walletRetired === true, "5b phiếu giữ PENDING + dấu walletRetired");
    ok((await bal(user2.id)) === FROZEN, "5c ví khách 2 KHÔNG đổi");

    /* (6) Phiếu Boltcoin cổng Discord KHÔNG gắn đơn (dạng phiếu mua
     * Pass qua Crypto cũ): webhook CONFIRMED -> chờ đối soát tay. */
    const dep6 = await prisma.deposit.create({
      data: {
        code: "NAPDIRECTI6", userId: user2.id, method: "USDT", amount: 1000, bonus: 0, status: "PENDING",
        auto: true, content: "TRON", usdCents: 1000, externalId: "BoltcoinDiscord:NAPDIRECTI6",
        providerData: JSON.stringify({ gw: "discord", currency: "USDT", network: "TRON", cryptoAmount: "10" }),
      },
    });
    const r6 = await settleDiscordBoltcoinEvent({ externalOrderId: "NAPDIRECTI6", status: "CONFIRMED", paidAmount: 10, txHash: "tx_direct_6" });
    ok(r6.ok && r6.reason.includes("manual_review"), "6a webhook Crypto phiếu không gắn đơn -> chờ đối soát (không còn cấp Pass)");
    const dep6After = await prisma.deposit.findUnique({ where: { id: dep6.id } });
    ok(dep6After?.status === "PENDING" && String(dep6After?.providerData || "").includes('"manualReview"'), "6b phiếu giữ PENDING + dấu manualReview");
    const r6b = await settleDiscordBoltcoinEvent({ externalOrderId: "NAPDIRECTI6", status: "CONFIRMED", paidAmount: 10, txHash: "tx_direct_6" });
    const dep6b = await prisma.deposit.findUnique({ where: { id: dep6.id } });
    ok(r6b.ok && dep6b?.status === "PENDING", "6c webhook trùng -> phiếu vẫn PENDING chờ đối soát, không xử lý hai lần");
    ok((await bal(user2.id)) === FROZEN, "6d ví khách 2 vẫn nguyên");

    /* (7) Phiếu nạp Crypto cũ — tiền về chờ đối soát */
    const legacy = await prisma.deposit.create({
      data: {
        code: "NAPLEGACYI7", userId: user.id, method: "USDT", amount: 500, bonus: 0, status: "PENDING",
        auto: true, content: "TRON", usdCents: 500, externalId: "BoltcoinDiscord:NAPLEGACYI7",
        providerData: JSON.stringify({ gw: "discord", currency: "USDT", network: "TRON", cryptoAmount: "5" }),
      },
    });
    const r7 = await settleDiscordBoltcoinEvent({ externalOrderId: "NAPLEGACYI7", status: "CONFIRMED", paidAmount: 5, txHash: "tx_legacy_1" });
    ok(r7.ok && r7.reason.includes("manual_review"), "7a webhook phiếu nạp Crypto cũ -> chờ đối soát");
    const legacyAfter = await prisma.deposit.findUnique({ where: { id: legacy.id } });
    ok(legacyAfter?.status === "PENDING" && String(legacyAfter?.providerData || "").includes('"manualReview"'), "7b phiếu giữ PENDING + dấu manualReview");
    ok((await bal(user.id)) === FROZEN, "7c ví không cộng từ phiếu nạp Crypto cũ");

    /* (8) Quét nguồn: bề mặt ví đã gỡ khỏi bot */
    const botSrc = fs.readFileSync("bot/index.ts", "utf8");
    ok(!botSrc.includes('{ name: "deposit"'), "8a danh sách lệnh bot KHÔNG còn deposit");
    ok(!botSrc.includes('setCustomId("depositmodal")'), "8b bot không còn tạo modal nạp ví");
    ok(!botSrc.includes("pay_wallet:${"), "8c bot không còn nút Thanh toán qua ví");
    ok(!botSrc.includes("passpay:") && !botSrc.includes("passbuy:") && !botSrc.includes("cbbuy:"), "8d bot KHÔNG còn nút/handler mua Pass hay Cashback Shop");
    ok(!botSrc.includes('{ name: "pass"') && !botSrc.includes('{ name: "cashback"'), "8e danh sách lệnh bot KHÔNG còn pass / cashback");
    const txCount = await prisma.transaction.count({ where: { userId: user.id, type: "DEPOSIT" } });
    ok(txCount === 0, "8f không có Transaction cộng ví nào sinh ra trong toàn bộ luồng mới");

    console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  } finally {
    for (const uid of [DC_ID, DC2_ID]) {
      const shadow = await prisma.user.findUnique({ where: { username: `dc_${uid}` } });
      if (shadow) {
        const orders = await prisma.premiumOrder.findMany({ where: { userId: shadow.id }, select: { id: true, purchasePaymentId: true } });
        const ppIds = orders.map((o) => o.purchasePaymentId).filter(Boolean) as number[];
        if (ppIds.length) {
          await prisma.purchasePaymentReceipt.deleteMany({ where: { purchasePaymentId: { in: ppIds } } }).catch(() => {});
          await prisma.purchaseRefundClaim.deleteMany({ where: { purchasePaymentId: { in: ppIds } } }).catch(() => {});
        }
        await prisma.premiumOrder.deleteMany({ where: { userId: shadow.id } });
        if (ppIds.length) await prisma.purchasePayment.deleteMany({ where: { id: { in: ppIds } } });
        await prisma.deposit.deleteMany({ where: { userId: shadow.id } });
        await prisma.transaction.deleteMany({ where: { userId: shadow.id } });
        await prisma.user.delete({ where: { id: shadow.id } }).catch(() => {});
      }
    }
    for (const pid of createdProductIds) {
      await prisma.premiumStock.deleteMany({ where: { variant: { productId: pid } } }).catch(() => {});
      await prisma.premiumVariant.deleteMany({ where: { productId: pid } }).catch(() => {});
      await prisma.premiumProduct.delete({ where: { id: pid } }).catch(() => {});
    }
    await prisma.webhookReceipt.deleteMany({ where: { ref: { in: ["PUR:TX-I1-1", "TX-I1-1", "PUR:TX-I2-1", "TX-I2-1", "PUR:TX-I3-1", "TX-I3-1", "TX-I4-1", "TX-I5-1"] } } }).catch(() => {});
    // AuditLog của các ca test (dedupe đối soát tra theo ref trong
    // detail) — xoá hết hai action này trong DB test để lần chạy
    // sau không bị bản ghi cũ chặn.
    await prisma.auditLog.deleteMany({ where: { action: { in: ["discord.pay.manual_review"] } } }).catch(() => {});
    await restore();
    mock.kill();
  }
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
