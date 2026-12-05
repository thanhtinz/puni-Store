/**
 * TEST — CỔNG FAIL-CLOSED CHO ĐƠN TRANG TRÍ SUBSAVR (Tín bắt lỗi
 * 2026-12-05 12:28: nguồn SubSavr hết tiền mà hệ thống vẫn để
 * khách đặt + trả tiền đơn decor). Cổng ở src/lib/subsavr-gate.ts
 * dùng CHUNG bằng chứng số dư với cổng Boost (Setting
 * boost_stock_state, trường subsavrBalanceEurCents do
 * refreshBoostStock ghi). Suite này chứng minh:
 *
 *  G1 toán quy đổi: VNĐ cost -> EUR cents cần (cận trên an toàn).
 *  G2 bằng chứng tươi + số dư đủ -> đặt đơn decor được.
 *  G3 bằng chứng tươi + số dư 0 -> MỌI đường tạo đơn bị chặn
 *     (web mua lẻ, Discord/Mini App core, API Premium core) với
 *     lỗi out_of_stock, KHÔNG sinh đơn.
 *  G4 bằng chứng quá hạn (>TTL) -> cổng tự làm mới từ provider
 *     (mock SubSavr cổng 3997) rồi mới quyết: mock có tiền ->
 *     đặt được + state được ghi bằng chứng mới.
 *  G5 số dư nhỏ hơn giá vốn món -> chặn; đúng bằng giá -> qua;
 *     mua số lượng 2 với số dư chỉ đủ 1 -> chặn.
 *  G6 cờ hiển thị (listWebDecorProducts / getWebDecorProduct /
 *     getSubsavrAffordability) khớp cổng: số dư 0 -> món gắn
 *     outOfStock; số dư đủ -> không gắn.
 *
 * Cách chạy: qua scripts/run-ci-tests.sh hoặc tay với
 * DATABASE_URL trỏ DB TEST (bootstrap chặn production).
 */
import "./test-bootstrap";
import { spawn, type ChildProcess } from "node:child_process";
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import { encryptSecret } from "../src/lib/secret-box";
import { ssEurCostVnd } from "../src/lib/subsavr";
import {
  createDiscordOrder, createDiscordPendingOrder,
} from "../src/lib/discord-shop";
import { createPremiumOrder } from "../src/lib/orders";
import { buyWebDecorOrder, listWebDecorProducts, getWebDecorProduct } from "../src/lib/puni-decor-web";
import {
  subsavrNeededEurCents, getSubsavrAffordability,
} from "../src/lib/subsavr-gate";

let pass = 0, fail = 0;
function ok(cond: boolean, name: string, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const SFX = Math.random().toString(36).slice(2, 8);
const EUR = 177; // EUR cents của món ss-bloodweb trong mock
const COST = ssEurCostVnd(EUR); // 49_920 VNĐ
const NEED = subsavrNeededEurCents(COST);

async function seedEvidence(balanceEurCents: number | null, ageMs: number) {
  const now = Date.now();
  const state = {
    v: 1, refreshedAt: now - ageMs,
    veyra: { state: "out", reason: "balance", balanceEurCents: 0, checkedAt: now - ageMs },
    subsavr: { state: "out", reason: "balance", balanceEurCents: 0, checkedAt: now - ageMs, availableBoosts1m: 0, availableBoosts3m: 0, unitPrice1mEurCents: 25, unitPrice3mEurCents: 39 },
    subsavrConfigured: true, veyraConfigured: false,
    subsavrBalanceEurCents: balanceEurCents, subsavrBalanceAt: now - ageMs,
  };
  await setSetting("boost_stock_state", JSON.stringify(state));
}

async function main() {
  /* Mock SubSavr (balance khởi điểm 100_000 EUR cents). */
  const proc: ChildProcess = spawn("node", ["scripts/mock-subsavr.mjs"], { stdio: "ignore" });
  const mockReady = async () => {
    for (let i = 0; i < 40; i++) {
      try { const r = await fetch("http://127.0.0.1:3997/__state"); if (r.ok) return true; } catch { /* chưa lên */ }
      await new Promise((r) => setTimeout(r, 250));
    }
    return false;
  };
  ok(await mockReady(), "mock SubSavr lên ở cổng 3997");

  const savedSettings = await getSettings();
  const savedState = savedSettings.boost_stock_state;
  let providerId = 0, categoryId = 0, productId = 0, variantId = 0, userId = 0;
  const discordId = `dcgate${SFX}`;
  try {
    const provider = await prisma.provider.create({
      data: {
        name: `DG SubSavr ${SFX}`, driver: "SUBSAVR",
        apiUrl: "http://127.0.0.1:3997/api/reseller/v1",
        apiKey: encryptSecret("ss_test_mock"), markupPercent: 0, active: true,
      },
    });
    providerId = provider.id;
    const cat = await prisma.premiumCategory.create({
      data: { name: `DG Col ${SFX}`, slug: `ss-dg-${SFX}`, active: true },
    });
    categoryId = cat.id;
    const product = await prisma.premiumProduct.create({
      data: {
        name: `DG Bloodweb ${SFX}`, slug: `dg-bloodweb-${SFX}`,
        categoryId: cat.id, providerId: provider.id, active: true,
        fulfillment: "API",
      },
    });
    productId = product.id;
    const variant = await prisma.premiumVariant.create({
      data: {
        productId: product.id, name: "Vĩnh viễn", price: COST + 5000, cost: COST,
        active: true,
        providerGroup: "subsavr", providerItemId: "ss-bloodweb",
      },
    });
    variantId = variant.id;
    const user = await prisma.user.create({
      data: {
        username: `dg_${SFX}`, email: `dg_${SFX}@example.test`, passwordHash: "x",
        balance: 10_000_000,
        apiKey: `dgkey${SFX}${Math.random().toString(36).slice(2, 10)}`,
        depositCode: `DG${SFX.toUpperCase()}`.slice(0, 8),
      },
    });
    userId = user.id;
    await setSetting("subsavr_enabled", "1");
    /* PayMeGate giả-lập để đường web có 1 cổng sẵn sàng (như
     * suite coupon-boost-decor). */
    await setSetting("paymegate_enabled", "1");
    await setSetting("paymegate_api_key", encryptSecret("pmg_test_key"));
    await setSetting("paymegate_signing_secret", encryptSecret("pmg_test_secret"));
    await setSetting("paymegate_mode", "crypto");

    /* ---------- G1: toán quy đổi ---------- */
    ok(NEED >= EUR && NEED <= EUR + 2, `G1 needed(${COST})=${NEED} EUR cents bao phủ giá gốc ${EUR}`, NEED);
    ok(subsavrNeededEurCents(0) === 0, "G1b cost 0 -> cần 0");

    const countOrders = () => prisma.premiumOrder.count({ where: { variantId } });

    /* ---------- G2: bằng chứng tươi + đủ tiền -> đặt được ---------- */
    await seedEvidence(100_000, 0);
    const before2 = await countOrders();
    const r2 = await buyWebDecorOrder({ discordId, username: "DG Tester", variantId, qty: 1 });
    ok(!!r2.code && (await countOrders()) === before2 + 1, "G2 số dư đủ -> tạo đơn decor được", r2);

    /* ---------- G3: số dư 0 -> chặn MỌI đường ---------- */
    await seedEvidence(0, 0);
    const before3 = await countOrders();
    let eWeb: any = null;
    try { await buyWebDecorOrder({ discordId, username: "DG Tester", variantId, qty: 1 }); } catch (e) { eWeb = e; }
    ok(!!eWeb && /tạm hết hàng/i.test(String(eWeb?.message || "")) && (await countOrders()) === before3,
      "G3a web mua lẻ bị chặn khi số dư 0", eWeb?.message);

    let eDiscord: any = null;
    try {
      await createDiscordPendingOrder({
        discordId, discordName: "DG Tester", variantId, qty: 1,
        idemKey: `dg-${SFX}-g3`,
      });
    } catch (e) { eDiscord = e; }
    ok(eDiscord?.code === "out_of_stock" && (await countOrders()) === before3,
      "G3b đường Discord/Mini App bị chặn, giữ code out_of_stock", eDiscord);

    let eApi: any = null;
    try {
      const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      await createPremiumOrder({ user: u, variantId, quantity: 1 });
    } catch (e) { eApi = e; }
    ok(!!eApi && /tạm hết hàng/i.test(String(eApi?.message || "")) && (await countOrders()) === before3,
      "G3c đường API createPremiumOrder bị chặn khi số dư 0", eApi?.message);

    /* ---------- G6 (phần hiển thị, khi cổng đóng) ---------- */
    const listClosed = await listWebDecorProducts(categoryId);
    const itemClosed = listClosed?.products.find((p) => p.id === productId);
    ok(!!itemClosed && itemClosed.outOfStock === true && itemClosed.variants[0]?.outOfStock === true,
      "G6a danh sách bộ gắn outOfStock khi cổng đóng", itemClosed);
    const detailClosed = await getWebDecorProduct(productId);
    ok(!!detailClosed && detailClosed.product.outOfStock === true && detailClosed.product.variants[0]?.outOfStock === true, "G6b chi tiết món gắn outOfStock khi cổng đóng", detailClosed?.product);
    const affClosed = await getSubsavrAffordability([COST]);
    ok(affClosed[0] === false, "G6c getSubsavrAffordability=false khi số dư 0");

    /* ---------- G5: biên số dư ---------- */
    await seedEvidence(NEED - 1, 0);
    let e5: any = null;
    try { await buyWebDecorOrder({ discordId, username: "DG Tester", variantId, qty: 1 }); } catch (e) { e5 = e; }
    ok(!!e5, "G5a số dư thiếu 1 cent so với giá vốn -> chặn", e5?.message);
    await seedEvidence(NEED, 0);
    const r5 = await buyWebDecorOrder({ discordId, username: "DG Tester", variantId, qty: 1 });
    ok(!!r5.code, "G5b số dư đúng bằng giá vốn -> đặt được");
    let e5c: any = null;
    try { await buyWebDecorOrder({ discordId, username: "DG Tester", variantId, qty: 2 }); } catch (e) { e5c = e; }
    ok(!!e5c, "G5c số dư đủ 1 món nhưng mua 2 -> chặn", e5c?.message);

    /* ---------- G4: bằng chứng quá hạn -> tự làm mới từ mock ---------- */
    await seedEvidence(0, 31 * 60_000); // cũ 31 phút + số dư ghi 0 (sai lệch thực tế mock)
    const r4 = await buyWebDecorOrder({ discordId, username: "DG Tester", variantId, qty: 1 });
    ok(!!r4.code, "G4a bằng chứng quá hạn -> cổng refresh từ mock (có tiền) -> đặt được", r4);
    const st = await getSettings();
    let parsed: any = null;
    try { parsed = JSON.parse(st.boost_stock_state || "null"); } catch { parsed = null; }
    ok(!!parsed && Number(parsed.subsavrBalanceEurCents) >= NEED && Date.now() - Number(parsed.subsavrBalanceAt || 0) < 60_000,
      "G4b refresh đã ghi bằng chứng số dư mới vào boost_stock_state", parsed?.subsavrBalanceEurCents);

    /* ---------- G6 (hiển thị khi cổng mở) ---------- */
    const listOpen = await listWebDecorProducts(categoryId);
    const itemOpen = listOpen?.products.find((p) => p.id === productId);
    ok(!!itemOpen && itemOpen.outOfStock === false, "G6d danh sách bộ hết gắn outOfStock khi số dư hồi", itemOpen);
    const affOpen = await getSubsavrAffordability([COST]);
    ok(affOpen[0] === true, "G6e getSubsavrAffordability=true khi số dư đủ");

    /* createDiscordOrder (đường có cổng thanh toán) cũng qua cổng
     * khi đóng — kiểm thêm 1 lần ở trạng thái đóng. */
    await seedEvidence(0, 0);
    let eFull: any = null;
    try {
      await createDiscordOrder({
        discordId, discordName: "DG Tester", variantId, qty: 1,
        method: "SEPAY",
      });
    } catch (e) { eFull = e; }
    ok(eFull?.code === "out_of_stock", "G3d createDiscordOrder bị chặn out_of_stock khi cổng đóng", eFull);
  } finally {
    await prisma.premiumOrder.deleteMany({ where: { variantId } }).catch(() => {});
    if (variantId) await prisma.premiumVariant.delete({ where: { id: variantId } }).catch(() => {});
    if (productId) await prisma.premiumProduct.delete({ where: { id: productId } }).catch(() => {});
    if (categoryId) await prisma.premiumCategory.delete({ where: { id: categoryId } }).catch(() => {});
    if (providerId) await prisma.provider.delete({ where: { id: providerId } }).catch(() => {});
    if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { username: `dc_${discordId}` } }).catch(() => {});
    await setSetting("boost_stock_state", savedState ?? "").catch(() => {});
    await setSetting("subsavr_enabled", savedSettings.subsavr_enabled ?? "").catch(() => {});
    await setSetting("paymegate_enabled", savedSettings.paymegate_enabled ?? "").catch(() => {});
    await setSetting("paymegate_api_key", savedSettings.paymegate_api_key ?? "").catch(() => {});
    await setSetting("paymegate_signing_secret", savedSettings.paymegate_signing_secret ?? "").catch(() => {});
    await setSetting("paymegate_mode", savedSettings.paymegate_mode ?? "").catch(() => {});
    proc.kill();
    await prisma.$disconnect();
  }
  console.log(`\nDECOR-GATE: ${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error("SUITE ERROR", e); process.exit(1); });
