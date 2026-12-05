import "./test-bootstrap";
/**
 * Test đợt VÍ + TỒN KHO (2026-11-20, mẫu bot đối thủ Tín gửi).
 *  (Phần Telegram đã gỡ cùng bot Telegram 2026-11-20.)
 *  - Discord: tạo đơn vượt kho bị chặn; trả ví dc_ cho đơn chờ -> trừ + giao.
 *  - Helper kho: isStock chỉ đúng với AUTO_STOCK.
 * Chạy: DATABASE_URL=... npx tsx scripts/test-wallet-stock.ts
 */
import { prisma } from "../src/lib/db";
import { createDiscordOrder, payDiscordOrderWithWallet, getOrCreateDiscordUser } from "../src/lib/discord-shop";
import { stockInfoForProduct, stockTotalsForProducts } from "../src/lib/discord-catalog";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
};

async function main() {
  const cat = await prisma.premiumCategory.findFirst();
  if (!cat) throw new Error("seed thiếu category");
  const suffix = Date.now().toString(36);
  const stockProduct = await prisma.premiumProduct.create({
    data: { categoryId: cat.id, name: `TEST Stock ${suffix}`, slug: `test-stock-${suffix}`, fulfillment: "AUTO_STOCK", active: true },
  });
  const stockVariant = await prisma.premiumVariant.create({
    data: { productId: stockProduct.id, name: "Tài khoản 30 ngày", price: 500, active: true },
  });
  for (let i = 1; i <= 4; i++) {
    await prisma.premiumStock.create({ data: { variantId: stockVariant.id, payload: `acc${i}@test.local | pass${i}` } });
  }
  const manualProduct = await prisma.premiumProduct.create({
    data: { categoryId: cat.id, name: `TEST Manual ${suffix}`, slug: `test-manual-${suffix}`, fulfillment: "MANUAL", active: true },
  });
  const manualVariant = await prisma.premiumVariant.create({
    data: { productId: manualProduct.id, name: "Gói tay", price: 300, active: true },
  });

  // --- Helper kho ---
  const info = await stockInfoForProduct(stockProduct.id);
  ok("stockInfo: AUTO_STOCK isStock=true, count=4", info.isStock && info.counts.get(stockVariant.id) === 4, JSON.stringify([...info.counts]));
  const infoM = await stockInfoForProduct(manualProduct.id);
  ok("stockInfo: MANUAL isStock=false", !infoM.isStock && infoM.counts.size === 0);
  const totals = await stockTotalsForProducts([stockProduct.id, manualProduct.id]);
  ok("stockTotals: stock=4, manual vắng mặt", totals.get(stockProduct.id) === 4 && !totals.has(manualProduct.id));

  // --- Discord: tạo đơn vượt kho bị chặn ở máy chủ ---
  const dcId = `8${Math.floor(Math.random() * 1e8)}`;
  let dcErr = "";
  try { await createDiscordOrder({ discordId: dcId, discordName: "Test DC", variantId: stockVariant.id, qty: 5, method: "SEPAY" }); }
  catch (e: any) { dcErr = String(e?.message || e); }
  ok("DC: tạo đơn vượt kho (5 > 4) bị chặn", dcErr.includes("chỉ còn 4"), dcErr);

  // --- Discord: trả ví cho đơn đang chờ ---
  const dcUser = await getOrCreateDiscordUser(dcId, "Test DC");
  await prisma.user.update({ where: { id: dcUser.id }, data: { balance: 5000 } });
  // Tạo đơn chờ bằng cách chèn thẳng (bỏ qua cổng SePay chưa cấu hình ở local)
  const tmp = await prisma.premiumOrder.create({
    data: { code: "TMP", userId: dcUser.id, variantId: stockVariant.id, quantity: 1, total: 500, status: "AWAITING_PAYMENT", source: "DISCORD", discordUserId: dcId, discordName: "Test DC" },
  });
  const dcOrder = await prisma.premiumOrder.update({ where: { id: tmp.id }, data: { code: `PRE${tmp.id}` } });
  const paid = await payDiscordOrderWithWallet(dcOrder.code, dcId);
  ok("DC ví: đơn DELIVERED sau trả ví", paid.status === "DELIVERED", paid.status);
  const dcAfter = await prisma.user.findUnique({ where: { id: dcUser.id }, select: { balance: true } });
  ok("DC ví: trừ đúng 500 (5000 -> 4500)", dcAfter?.balance === 4500, String(dcAfter?.balance));
  let dcIns = "";
  const tmp2 = await prisma.premiumOrder.create({
    data: { code: "TMP", userId: dcUser.id, variantId: manualVariant.id, quantity: 1, total: 99999, status: "AWAITING_PAYMENT", source: "DISCORD", discordUserId: dcId, discordName: "Test DC" },
  });
  const dcOrder2 = await prisma.premiumOrder.update({ where: { id: tmp2.id }, data: { code: `PRE${tmp2.id}` } });
  try { await payDiscordOrderWithWallet(dcOrder2.code, dcId); } catch (e: any) { dcIns = String(e?.message || e); }
  ok("DC ví: thiếu tiền -> INSUFFICIENT, đơn giữ nguyên chờ", dcIns === "INSUFFICIENT", dcIns);
  const dcOrder2After = await prisma.premiumOrder.findUnique({ where: { id: dcOrder2.id }, select: { status: true } });
  ok("DC ví: đơn thiếu tiền vẫn AWAITING_PAYMENT", dcOrder2After?.status === "AWAITING_PAYMENT", dcOrder2After?.status);

  console.log(`\n== ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
