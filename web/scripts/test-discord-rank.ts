import "./test-bootstrap";
/**
 * Test RANK CHI TIÊU DISCORD (lệnh Tín 2026-11-19; chỉnh 2026-11-20:
 * rank CHỈ là danh hiệu + role, KHÔNG giảm giá — giảm giá do Pass):
 * parse bậc rank, cộng chi tiêu chỉ từ đơn DISCORD đã thanh toán,
 * mốc rank đúng biên, tạo đơn của khách có rank vẫn trả NGUYÊN giá
 * (chỉ mã giảm giá mới trừ tiền), BXH + vị trí, và cách ly: đơn web
 * không tính chi tiêu.
 * Chạy: npx tsx scripts/test-discord-rank.ts (không cần server web).
 */
import { prisma } from "../src/lib/db";
import { setSetting } from "../src/lib/settings";
import { computeCartPayable } from "../src/lib/purchase";
import { createDiscordOrder, applyDiscordPromo, getOrCreateDiscordUser, discordMetaOf } from "../src/lib/discord-shop";
import {
  parseDiscordRankTiers, rankTierForSpend, getDiscordSpendVnd, getDiscordRankInfo,
  getDiscordLeaderboard, getDiscordRankPosition,
} from "../src/lib/discord-rank";

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

const SETTING_KEYS = ["direct_sepay_enabled", "sepay_enabled", "sepay_secret", "sepay_usd_vnd_rate", "fx_manual_usd", "usd_rate", "discord_rank_tiers",
  "discord_pay_enabled", "discord_pay_secret", "discord_pay_usd_vnd_rate", "discord_pay_bank_name", "discord_pay_bank_account", "discord_pay_bank_holder"];
const U1 = "222333444555666777";
const U2 = "333444555666777888";
const TIERS = [
  { name: "Vàng", minSpendVnd: 50000, roleId: "123456789012345678" },
  { name: "Bạc", minSpendVnd: 10000, roleId: "" },
];

async function main() {
  const snap = await prisma.setting.findMany({ where: { key: { in: SETTING_KEYS } } });
  const restore = async () => {
    await prisma.setting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
    for (const r of snap) await prisma.setting.create({ data: r });
  };
  let bank: any = null, code: any = null;
  const userIds: number[] = [];
  try {
    /* 1) Parse bậc rank */
    ok(parseDiscordRankTiers("khong phai json").length === 0, "1a JSON hỏng -> rỗng (rank tắt)");
    ok(parseDiscordRankTiers("").length === 0 && parseDiscordRankTiers(null).length === 0, "1b trống -> rỗng");
    const parsed = parseDiscordRankTiers(JSON.stringify(TIERS));
    ok(parsed.length === 2 && parsed[0].name === "Bạc" && parsed[1].name === "Vàng", "1c tự sắp xếp tăng dần theo mốc");
    const dirty = parseDiscordRankTiers(JSON.stringify([
      { name: "X", minSpendVnd: 0, roleId: "" },
      { name: "Y", minSpendVnd: 100, roleId: "abc" },
      { name: "", minSpendVnd: 100, roleId: "" },
      { name: "Z", minSpendVnd: -5, roleId: "" },
    ]));
    // Hành vi hiện hành (chốt 2026-11-30 khi seed bậc Đồng 0đ): mốc 0
    // TƯỜNG MINH được GIỮ (bậc nền cho khách mới) — chỉ loại mốc âm /
    // thiếu tên; roleId sai định dạng -> trống. Bản cũ kỳ vọng loại
    // mốc 0 nên FAIL sau khi parser được nới.
    ok(dirty.length === 2 && dirty[0].name === "X" && dirty[0].minSpendVnd === 0 && dirty[1].name === "Y" && dirty[1].roleId === "", "1d giữ bậc mốc 0 tường minh, loại mốc âm/thiếu tên, role sai -> trống");
    ok(rankTierForSpend(dirty, 0)?.name === "X" && rankTierForSpend(dirty, 99)?.name === "X" && rankTierForSpend(dirty, 100)?.name === "Y", "1d2 bậc mốc 0 áp cho chi tiêu 0");
    ok(rankTierForSpend(parsed, 9999) === null && rankTierForSpend(parsed, 10000)?.name === "Bạc" && rankTierForSpend(parsed, 50000)?.name === "Vàng", "1e chọn bậc đúng biên mốc");

    /* Chuẩn bị môi trường đơn Discord */
    await setSetting("direct_sepay_enabled", "1");
    await setSetting("sepay_enabled", "1");
    await setSetting("sepay_secret", "test-secret");
    await setSetting("fx_manual_usd", "25000");
    // Đơn Discord đi qua cổng riêng của Discord (tách cổng 2026-11-20).
    await setSetting("discord_pay_enabled", "1");
    await setSetting("discord_pay_secret", "test-secret");
    await setSetting("fx_manual_usd", "25000");
    await setSetting("discord_pay_bank_name", "TestBank");
    await setSetting("discord_pay_bank_account", "0123456789");
    await setSetting("discord_pay_bank_holder", "TEST HOLDER");
    await setSetting("discord_rank_tiers", JSON.stringify(TIERS));
    bank = await prisma.bankAccount.create({ data: { bankName: "TestBank", accountNumber: "0123456789", holder: "TEST HOLDER", active: true } as any });
    code = await prisma.discountCode.create({ data: { code: "RANKTEST10", channel: "DISCORD", type: "PERCENT", value: 10, scope: "ALL", active: true, minOrder: 0, maxDiscount: 0, usageLimit: 0, usedCount: 0 } as any });
    const manualVariant = await prisma.premiumVariant.findFirst({ where: { active: true, product: { fulfillment: "MANUAL", active: true } }, orderBy: { id: "asc" } });
    if (!manualVariant) throw new Error("thiếu fixture MANUAL");
    const u1 = await getOrCreateDiscordUser(U1, "rank-test-1");
    const u2 = await getOrCreateDiscordUser(U2, "rank-test-2");
    userIds.push(u1.id, u2.id);
    const mkOrder = (userId: number, discordId: string, name: string, total: number, status: string, source = "DISCORD") =>
      prisma.premiumOrder.create({
        data: {
          code: `RT${Math.random().toString(36).slice(2, 9).toUpperCase()}`, userId, variantId: manualVariant.id,
          quantity: 1, total, status: status as any, source, discordUserId: discordId, discordName: name,
        },
      });

    /* 2) Chi tiêu chỉ tính đơn DISCORD đã thanh toán */
    ok((await getDiscordSpendVnd(U1)) === 0, "2a khách mới: chi tiêu 0");
    await mkOrder(u1.id, U1, "rank-test-1", 6000, "DELIVERED");
    await mkOrder(u1.id, U1, "rank-test-1", 4000, "PAID");
    await mkOrder(u1.id, U1, "rank-test-1", 999999, "AWAITING_PAYMENT");
    await mkOrder(u1.id, U1, "rank-test-1", 888888, "REFUNDED");
    await mkOrder(u1.id, U1, "rank-test-1", 777777, "DELIVERED", "WEB");
    ok((await getDiscordSpendVnd(U1)) === 10000, "2b chi tiêu = 10000 (bỏ chưa trả/hoàn/đơn web)");
    const info1 = await getDiscordRankInfo(U1);
    ok(info1.tier?.name === "Bạc" && info1.nextTier?.name === "Vàng", "2c đạt Bạc đúng biên, bậc tiếp theo là Vàng");

    /* 3) Tạo đơn Discord: khách ĐÃ có rank Bạc vẫn trả NGUYÊN giá
     * (luật 2026-11-20: rank không giảm giá, giảm giá do Pass) */
    const lines = [{ variantId: manualVariant.id, qty: 1, custom: {} }];
    const base = (await computeCartPayable(lines, "", u1.id)).total;
    ok(base > 0, "3a tính được giá gốc của gói");
    const b1 = await createDiscordOrder({ discordId: U1, discordName: "rank-test-1", variantId: manualVariant.id, qty: 1, method: "SEPAY" });
    ok(b1.order.total === base, `3b có rank Bạc vẫn trả nguyên giá (${base})`);
    const meta1 = discordMetaOf(b1.order) as Record<string, unknown>;
    ok(!("rankDiscount" in meta1) && !("rankName" in meta1), "3c meta không còn ghi giảm giá rank");

    /* 4) Áp mã 10%: chỉ mã giảm tiền, không có tầng rank nào khác */
    const p1 = await applyDiscordPromo(b1.order.code, "RANKTEST10", U1);
    ok(p1.order.total === base - p1.discount, "4a tổng = gốc - mã (không trừ thêm rank)");
    ok(p1.order.promoDiscount === p1.discount, "4b promoDiscount ghi đúng phần mã");
    ok(!("rankDiscount" in (p1 as unknown as Record<string, unknown>)), "4c kết quả phát hành lại phiên không còn rankDiscount");

    /* 5) Khách chưa có rank: giá nguyên vẹn như khách có rank */
    const u3id = "444555666777888999";
    const u3 = await getOrCreateDiscordUser(u3id, "rank-test-3");
    userIds.push(u3.id);
    const b3 = await createDiscordOrder({ discordId: u3id, discordName: "rank-test-3", variantId: manualVariant.id, qty: 1, method: "SEPAY" });
    const base3 = (await computeCartPayable(lines, "", u3.id)).total;
    ok(b3.order.total === base3, "5 khách chưa đạt rank: giá nguyên vẹn");

    /* 6) BXH + vị trí */
    await mkOrder(u2.id, U2, "rank-test-2", 60000, "COMPLETED");
    const board = await getDiscordLeaderboard(10);
    const i1 = board.findIndex((r) => r.discordId === U1);
    const i2 = board.findIndex((r) => r.discordId === U2);
    ok(i2 >= 0 && i1 >= 0 && i2 < i1, "6a BXH xếp chi tiêu cao trước");
    ok(board[i2].tier?.name === "Vàng" && board[i2].spendVnd === 60000, "6b dòng BXH kèm rank Vàng + chi tiêu đúng");
    ok((await getDiscordRankPosition(U2)) === 1 && (await getDiscordRankPosition(U1)) === 2, "6c vị trí BXH đúng");
  } finally {
    await prisma.purchasePayment.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
    await prisma.premiumOrder.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    if (code) await prisma.discountCode.delete({ where: { id: code.id } }).catch(() => {});
    if (bank) await prisma.bankAccount.delete({ where: { id: bank.id } }).catch(() => {});
    await restore();
    await prisma.$disconnect();
  }
  console.log(fail === 0 ? `ALL PASS (${pass})` : `FAILED: ${fail} fail / ${pass} pass`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
