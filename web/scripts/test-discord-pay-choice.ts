import "./test-bootstrap";
/**
 * Test Phase C — KHOÁ CỔNG thanh toán cho ĐƠN BOT kênh Discord:
 *  (a) chọn QR ngân hàng rồi chọn Crypto -> bị chặn, cổng giữ nguyên;
 *  (b) tiền về cổng KHÔNG được chọn -> CHỜ ĐỐI SOÁT (Phase I: ví
 *      Discord đã bỏ — không cộng ví nữa), đơn KHÔNG giao;
 *  (c) webhook trùng ở cả 2 cổng -> xử lý đúng 1 lần;
 *  (d) intent hết hạn -> chọn lại cổng khác được;
 *  (e) webhook cổng đã chọn SAI số tiền -> không giao, chờ xử lý tay;
 *  (g) nhãn khách: "QR ngân hàng"/"Crypto", không còn "SePay"/"USDT"
 *      ở chuỗi nút hướng khách của kênh Discord.
 * (Nạp ví Discord đã GỠ HẲN ở Phase I — khách trả trực tiếp theo
 * đơn; luồng nạp/trừ ví chỉ còn trong test-discord-direct-pay.)
 * Boltcoin đi qua mock chính thức (scripts/mock-boltcoin.mjs, cổng 3997)
 * bằng bộ khoá RIÊNG của kênh Discord (discord_boltcoin_*).
 * Chạy: npx tsx scripts/test-discord-pay-choice.ts
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import { createDiscordWalletOrder, discordMetaOf, activateSettledDiscordOrders } from "../src/lib/discord-shop";
import { parsePurchaseData } from "../src/lib/purchase";
import { processSepayTransaction } from "../src/lib/sepay-process";
import {
  PAY_GATEWAY_LABEL, chooseDiscordGateway, settleDiscordBoltcoinEvent,
  discordGatewaysAvailable, claimOrderGateway,
} from "../src/lib/discord-pay-choice";
import { availableDiscordMethods } from "../src/lib/purchase";

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

const MOCK = "http://127.0.0.1:3997";
const DC_ID = "777666555444333222";
const SETTING_KEYS = [
  "fx_manual_usd", "deposit_bonus_tiers", "deposit_min",
  "discord_pay_enabled", "discord_pay_secret", "discord_pay_auth_type",
  "discord_pay_bank_name", "discord_pay_bank_account", "discord_pay_bank_holder",
  "discord_boltcoin_enabled", "discord_boltcoin_api_key", "discord_boltcoin_webhook_secret", "discord_boltcoin_api_url", "discord_boltcoin_network",
];

async function main() {
  const mock: ChildProcess = spawn("node", ["scripts/mock-boltcoin.mjs"], { stdio: "ignore" });
  const snap = await prisma.setting.findMany({ where: { key: { in: SETTING_KEYS } } });
  const restore = async () => {
    await prisma.setting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
    for (const r of snap) await prisma.setting.create({ data: r });
  };
  const orderCodes: string[] = [];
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

    const manualVariant = await prisma.premiumVariant.findFirst({ where: { active: true, product: { fulfillment: "MANUAL", active: true } }, orderBy: { id: "asc" } });
    if (!manualVariant) throw new Error("thiếu fixture MANUAL");
    ok(manualVariant.price >= 100, "0 fixture: gói MANUAL giá >= 1 USD (đủ tối thiểu Crypto)");

    const bal = async () => {
      const u = await prisma.user.findUnique({ where: { username: `dc_${DC_ID}` } });
      return u?.balance ?? 0;
    };
    const newOrder = async () => {
      const o = await createDiscordWalletOrder({ discordId: DC_ID, discordName: "khach-c", variantId: manualVariant.id, qty: 1, viaBot: true });
      orderCodes.push(o.code);
      return o;
    };

    /* (g) Nhãn khách */
    ok(PAY_GATEWAY_LABEL.SEPAY === "QR ngân hàng" && PAY_GATEWAY_LABEL.BOLTCOIN === "Crypto", "g1 nhãn khách: QR ngân hàng / Crypto");
    const methods = await availableDiscordMethods();
    ok(methods.length === 2 && methods.every((m) => !/sepay/i.test(m.name)), "g2 availableDiscordMethods: 2 cổng, nhãn không chứa SePay");
    const botSrc = fs.readFileSync("bot/index.ts", "utf8");
    ok(botSrc.includes("pay_choose:") && botSrc.includes("PAY_GATEWAY_LABEL"), "g3 bot có nút chọn cổng pay_choose + nhãn khách");
    ok(!botSrc.includes("Đổi sang USDT") && botSrc.includes("Đổi sang Crypto"), "g4 bot: nút đổi cổng ghi Crypto, không còn USDT");
    const invoiceSrc = fs.readFileSync("src/lib/invoice-send.ts", "utf8");
    ok(invoiceSrc.includes('BOLTCOIN: "Crypto"'), "g5 hoá đơn khách: BOLTCOIN hiển thị Crypto");

    /* (a) Chọn SePay rồi chọn Boltcoin -> chặn */
    const oA = await newOrder();
    const cA1: any = await chooseDiscordGateway(oA.code, "SEPAY", DC_ID);
    ok(cA1.ok && cA1.pp?.method === "SEPAY", "a1 chọn QR ngân hàng: tạo phiên SEPAY");
    const metaA = discordMetaOf((await prisma.premiumOrder.findUnique({ where: { code: oA.code } }))!);
    ok(metaA.payChoice?.gateway === "SEPAY" && metaA.payChoice?.intentId === cA1.pp?.code, "a2 payChoice khoá SEPAY trên discordMeta");
    const cA2 = await chooseDiscordGateway(oA.code, "BOLTCOIN", DC_ID);
    ok(!cA2.ok && cA2.reason === "locked" && (cA2 as any).message?.includes("QR ngân hàng"), "a3 chọn Crypto sau -> bị chặn + báo đã khoá QR ngân hàng");
    const metaA2 = discordMetaOf((await prisma.premiumOrder.findUnique({ where: { code: oA.code } }))!);
    ok(metaA2.payChoice?.gateway === "SEPAY", "a4 cổng giữ nguyên SEPAY sau lượt chọn thua");
    const claimRace = await claimOrderGateway(oA.id, "BOLTCOIN", "MUAXXXXXX", new Date(Date.now() + 600000));
    ok(!claimRace.ok && claimRace.locked?.gateway === "SEPAY", "a5 claim CAS trực tiếp cũng bị chặn");

    /* (d) Intent hết hạn -> chọn lại cổng khác */
    const oD = await newOrder();
    const cD1: any = await chooseDiscordGateway(oD.code, "SEPAY", DC_ID);
    ok(cD1.ok, "d1 chọn QR ngân hàng ok");
    const metaD = discordMetaOf((await prisma.premiumOrder.findUnique({ where: { code: oD.code } }))!);
    await prisma.premiumOrder.update({
      where: { code: oD.code },
      data: { discordMeta: JSON.stringify({ ...metaD, payChoice: { ...metaD.payChoice!, expiresAt: new Date(Date.now() - 60000).toISOString() } }) },
    });
    const cD2: any = await chooseDiscordGateway(oD.code, "BOLTCOIN", DC_ID);
    ok(cD2.ok && cD2.pp?.method === "BOLTCOIN", "d2 intent hết hạn -> chọn lại Crypto được");
    const metaD2 = discordMetaOf((await prisma.premiumOrder.findUnique({ where: { code: oD.code } }))!);
    ok(metaD2.payChoice?.gateway === "BOLTCOIN", "d3 payChoice ghi đè sang BOLTCOIN");

    /* (b) Tiền về cổng không được chọn -> CHỜ ĐỐI SOÁT, không giao
       đơn, KHÔNG cộng ví (Phase I: ví đã bỏ).
       Đơn oD đang khoá Crypto (phiên cD2). Cho intent Crypto hết hạn
       rồi chọn lại QR ngân hàng -> phiên Crypto cũ bị huỷ; webhook
       Crypto của phiên cũ về tiền -> ghi đối soát, không giao. */
    const oldCryptoPpCode = cD2.pp.code as string;
    const metaD3 = discordMetaOf((await prisma.premiumOrder.findUnique({ where: { code: oD.code } }))!);
    await prisma.premiumOrder.update({
      where: { code: oD.code },
      data: { discordMeta: JSON.stringify({ ...metaD3, payChoice: { ...metaD3.payChoice!, expiresAt: new Date(Date.now() - 60000).toISOString() } }) },
    });
    const cD3: any = await chooseDiscordGateway(oD.code, "SEPAY", DC_ID);
    ok(cD3.ok && cD3.pp?.method === "SEPAY", "b1 đổi sang QR ngân hàng sau khi Crypto hết hạn");
    const oldPp = await prisma.purchasePayment.findUnique({ where: { code: oldCryptoPpCode } });
    ok(oldPp?.status === "CANCELED", "b2 phiên Crypto cũ đã bị huỷ khi phát hành lại");
    const balBeforeB = await bal();
    const totalUsd = (cD2.pp.amount as number) / 100;
    const rB = await settleDiscordBoltcoinEvent({ externalOrderId: oldCryptoPpCode, status: "CONFIRMED", paidAmount: totalUsd, txHash: "tx_misroute_1" });
    ok(rB.ok && rB.reason.includes("nonchosen"), "b3 webhook cổng không được chọn -> nhánh chờ đối soát");
    ok((await bal()) === balBeforeB, "b4 ví Discord KHÔNG đổi (không cộng ví nữa)");
    const oldPpAfter = await prisma.purchasePayment.findUnique({ where: { code: oldCryptoPpCode } });
    ok(String(oldPpAfter?.providerData || "").includes('"manualReview"'), "b4b phiên cũ đóng dấu manualReview (hiện ở lịch sử thanh toán Mini App)");
    const reviewAudit = await prisma.auditLog.findFirst({ where: { action: "discord.pay.manual_review", detail: { contains: `ref=MISROUTE-${oldCryptoPpCode}` } } });
    ok(!!reviewAudit, "b4c AuditLog chờ đối soát đã ghi đúng ref");
    const oDafter = await prisma.premiumOrder.findUnique({ where: { code: oD.code } });
    ok(oDafter?.status === "AWAITING_PAYMENT", "b5 đơn KHÔNG được giao (vẫn chờ thanh toán)");
    /* (c1) webhook Crypto trùng -> không ghi đối soát lần 2, ví vẫn nguyên */
    const rB2 = await settleDiscordBoltcoinEvent({ externalOrderId: oldCryptoPpCode, status: "CONFIRMED", paidAmount: totalUsd, txHash: "tx_misroute_1" });
    const reviewCount = await prisma.auditLog.count({ where: { action: "discord.pay.manual_review", detail: { contains: `ref=MISROUTE-${oldCryptoPpCode}` } } });
    ok(rB2.ok && (await bal()) === balBeforeB && reviewCount === 1, "c1 webhook Crypto trùng -> không ghi đối soát lần 2, ví không đổi");

    /* (c2) SePay: settle đúng cổng đã chọn 1 lần, webhook trùng bị chặn */
    const oC = await newOrder();
    const cC: any = await chooseDiscordGateway(oC.code, "SEPAY", DC_ID);
    if (!cC.ok) throw new Error("không chọn được SEPAY cho ca (c2)");
    const pdC = parsePurchaseData(cC.pp);
    const settings = await getSettings();
    const balBeforeC = await bal();
    const txC = { content: String(pdC.content || ""), amountVnd: Number(pdC.vndAmount), txId: "TX-C2-1", gateway: "TestBank", transferType: "in", surface: "discord" as const };
    const s1 = await processSepayTransaction(txC, settings);
    ok(s1.status === 200 && (s1.body as any).purchase === cC.pp.code, "c2a webhook QR ngân hàng đúng cổng/số tiền -> settle phiên");
    const act = await activateSettledDiscordOrders();
    const mineC = act.find((o: any) => o.code === oC.code);
    ok(!!mineC && mineC.status === "PAID", "c2b đơn được kích hoạt đúng 1 lần -> PAID (giao tay)");
    const s2 = await processSepayTransaction(txC, settings);
    ok((s2.body as any).skipped === "duplicate purchase tx" || (s2.body as any).skipped === "purchase already settled", "c2c webhook SePay trùng txId -> bị chặn");
    const countC = await prisma.premiumOrder.count({ where: { purchasePaymentId: cC.pp.id } });
    ok(countC === 1 && (await bal()) === balBeforeC, "c2d không sinh đơn trùng, ví không đổi");

    /* (e) Sai số tiền ở cổng đã chọn */
    const oE = await newOrder();
    const cE: any = await chooseDiscordGateway(oE.code, "SEPAY", DC_ID);
    if (!cE.ok) throw new Error("không chọn được SEPAY cho ca (e)");
    const pdE = parsePurchaseData(cE.pp);
    const sE = await processSepayTransaction(
      { content: String(pdE.content || ""), amountVnd: Number(pdE.vndAmount) - 1000, txId: "TX-E-1", gateway: "TestBank", transferType: "in", surface: "discord" },
      await getSettings(),
    );
    ok((sE.body as any).skipped === "amount mismatch — manual review", "e1 QR ngân hàng sai số tiền -> chờ xử lý tay, không settle");
    const ppE = await prisma.purchasePayment.findUnique({ where: { id: cE.pp.id } });
    ok(ppE?.status === "PENDING" && String(parsePurchaseData(ppE).manualReview || "").length > 0, "e2 phiên giữ PENDING + cờ manualReview");
    const oEafter = await prisma.premiumOrder.findUnique({ where: { code: oE.code } });
    ok(oEafter?.status === "AWAITING_PAYMENT" && !!discordMetaOf(oEafter).payManualReview, "e3 đơn không giao + ghi payManualReview");

    const oE2 = await newOrder();
    const cE2: any = await chooseDiscordGateway(oE2.code, "BOLTCOIN", DC_ID);
    if (!cE2.ok) throw new Error("không chọn được BOLTCOIN cho ca (e2)");
    const balBeforeE2 = await bal();
    const rE2 = await settleDiscordBoltcoinEvent({ externalOrderId: cE2.pp.code, status: "CONFIRMED", paidAmount: (cE2.pp.amount as number) / 100 - 1, txHash: "tx_wrong_1" });
    ok(!rE2.ok && rE2.reason === "amount_mismatch", "e4 Crypto sai số tiền -> amount_mismatch");
    const oE2after = await prisma.premiumOrder.findUnique({ where: { code: oE2.code } });
    ok(oE2after?.status === "AWAITING_PAYMENT" && (await bal()) === balBeforeE2, "e5 đơn không giao, ví không cộng");

    /* (f) Tính khả dụng cổng (dùng cho nút chọn cổng của đơn bot) */
    const avail2 = await discordGatewaysAvailable();
    ok(avail2.sepay && avail2.boltcoin, "f1 hai cổng đều khả dụng khi cấu hình đủ");
    await setSetting("discord_boltcoin_enabled", "0");
    const availOff = await discordGatewaysAvailable();
    ok(availOff.sepay && !availOff.boltcoin, "f2 tắt Crypto -> chỉ còn QR ngân hàng khả dụng");
    await setSetting("discord_boltcoin_enabled", "1");

    console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  } finally {
    // Dọn fixture
    const shadow = await prisma.user.findUnique({ where: { username: `dc_${DC_ID}` } });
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
    await prisma.webhookReceipt.deleteMany({ where: { ref: { in: ["PUR:TX-C2-1", "TX-C2-1", "PUR:TX-E-1", "TX-E-1", "TX-DEP-S1"] } } }).catch(() => {});
    // AuditLog chờ đối soát của fixture (ref MISROUTE-<mã phiên>) —
    // xoá để lần chạy sau dedupe không thấy bản ghi cũ.
    await prisma.auditLog.deleteMany({ where: { action: "discord.pay.manual_review", detail: { contains: "ref=MISROUTE-" } } }).catch(() => {});
    await restore();
    mock.kill();
  }
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
