// Test STOCK SALE (đợt 5) — phần thuần chạy không cần DB, phần
// engine chạy THẬT trên Postgres local (DB puni_test, cổng 5433).
// Chạy: npm run test:stock.
// Chứng minh:
//  (thuần) weekStartFor đúng biên thứ Hai/Chủ nhật giờ VN;
//    effectiveStockStatus suy ra đúng; resolveWinningRole theo
//    priority; pickFailMessage có câu chữ; số PUNISALE đúng dạng;
//    board V2 mang tên sản phẩm + marker + hash ổn định;
//    stockMyQuotaText đúng các nhánh.
//  (engine) đua 12 pick tranh 5 stock -> đúng 5 đơn, kho về 0;
//    replay idempotency không trừ kho 2 lần; trần role = 1 (C-3)
//    thắng weeklyLimit 2 -> MAX_PER_USER; weeklyLimit 1 ->
//    WEEKLY_LIMIT; ban TIMED/PERMANENT -> BANNED; cổng role ->
//    ROLE_DENIED; huỷ đơn hoàn slot + lượt + kho (idempotent);
//    cửa sổ NOT_STARTED/PAUSED/ENDED; job ticket PENDING kèm đơn.
import * as assert from "assert";

process.env.DATABASE_URL =
  "postgresql://postgres@127.0.0.1:5433/puni_test?connection_limit=20&pool_timeout=30";
process.env.APP_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

async function main(): Promise<void> {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();
  const sale = await import("../src/lib/stock-sale");
  const board = await import("../src/lib/stock-board");
  const { encryptSecret } = await import("../src/lib/secret-box");
  const { PAY_KEYS } = await import("../src/lib/pay-config");

  /* ---------- Phần thuần ---------- */

  // weekStartFor: thứ Hai 01:00 VN -> đầu tuần = thứ Hai 00:00 VN.
  const ws1 = sale.weekStartFor(new Date("2026-11-29T18:00:00Z"), "Asia/Ho_Chi_Minh");
  assert.strictEqual(ws1.toISOString(), "2026-11-29T17:00:00.000Z", "đầu tuần khi đang thứ Hai VN");
  // Chủ nhật 12:00 VN -> đầu tuần là thứ Hai tuần trước.
  const ws2 = sale.weekStartFor(new Date("2026-11-29T05:00:00Z"), "Asia/Ho_Chi_Minh");
  assert.strictEqual(ws2.toISOString(), "2026-11-22T17:00:00.000Z", "đầu tuần khi đang Chủ nhật VN");
  console.log("PASS (thuần) weekStartFor biên thứ Hai/Chủ nhật giờ VN");

  const baseCampaign = {
    status: "ACTIVE",
    startsAt: new Date("2026-11-01T00:00:00Z"),
    endsAt: new Date("2026-12-31T00:00:00Z"),
    availableStock: 3,
  };
  const midNow = new Date("2026-11-30T00:00:00Z");
  assert.strictEqual(sale.effectiveStockStatus({ ...baseCampaign, status: "DRAFT" }, midNow), "DRAFT");
  assert.strictEqual(sale.effectiveStockStatus(baseCampaign, new Date("2026-10-01T00:00:00Z")), "SCHEDULED");
  assert.strictEqual(sale.effectiveStockStatus(baseCampaign, new Date("2027-01-15T00:00:00Z")), "EXPIRED");
  assert.strictEqual(sale.effectiveStockStatus({ ...baseCampaign, availableStock: 0 }, midNow), "SOLD_OUT");
  assert.strictEqual(sale.effectiveStockStatus(baseCampaign, midNow), "ACTIVE");
  console.log("PASS (thuần) effectiveStockStatus");

  const quotas = [
    { id: "q-low", campaignId: null, roleId: "r-low", roleName: "Low", weeklyLimit: 5, maxPerUser: 5, priority: 1 },
    { id: "q-high", campaignId: null, roleId: "r-high", roleName: "High", weeklyLimit: 2, maxPerUser: 1, priority: 10 },
  ];
  assert.strictEqual(sale.resolveWinningRole(quotas, ["r-low", "r-high"])?.roleId, "r-high");
  assert.strictEqual(sale.resolveWinningRole(quotas, ["r-none"]), null);
  assert.strictEqual(sale.resolveWinningRole(quotas, []), null);
  console.log("PASS (thuần) resolveWinningRole theo priority");

  assert.match(sale.pickFailMessage("SOLD_OUT"), /hết/i);
  assert.match(sale.pickFailMessage("MAX_PER_USER"), /trần pick/i);
  assert.strictEqual(sale.makeStockOrderNumber(7, new Date("2026-05-01T00:00:00Z")), "PUNISALE-2026-000007");
  assert.strictEqual(sale.makeStockOrderNumber(123456, new Date("2027-01-01T00:00:00Z")), "PUNISALE-2027-123456");
  console.log("PASS (thuần) pickFailMessage + makeStockOrderNumber");

  const boardCampaign = {
    id: "cmp-test",
    name: "Sale cuối tháng",
    description: null,
    productName: "CapCut Pro",
    variantName: "1 tháng",
    originalPriceVnd: 100_000n,
    discountPriceVnd: 50_000n,
    totalStock: 10,
    availableStock: 4,
    maxPerUser: null,
    startsAt: new Date("2026-11-01T00:00:00Z"),
    endsAt: new Date("2026-12-31T00:00:00Z"),
    status: "ACTIVE",
  };
  const data = board.buildStockBoardData(boardCampaign, quotas, false);
  assert.strictEqual(data.status, "ACTIVE");
  assert.strictEqual(data.buttons[0].label, "CapCut Pro", "nút pick mang tên sản phẩm");
  assert.strictEqual(data.buttons[0].disabled, false);
  assert.strictEqual(data.buttons[1].label, "Lượt của tôi");
  const p1 = board.buildStockBoardPayload(boardCampaign, quotas, false);
  const p2 = board.buildStockBoardPayload(boardCampaign, quotas, false);
  assert.strictEqual(p1.hash, p2.hash, "hash board ổn định");
  assert.strictEqual(p1.hash.length, 32);
  const payloadJson = JSON.stringify(p1.payload);
  assert.ok(payloadJson.includes("stock:pick:cmp-test"), "payload có marker pick");
  assert.ok(payloadJson.includes("CapCut Pro"), "nút pick mang tên sản phẩm");
  assert.ok(
    board.messageHasStockMarker({ content: "", embeds: [], components: p1.payload.components as unknown[] }, "cmp-test"),
    "marker đọc lại được từ payload",
  );
  console.log("PASS (thuần) board Stock V2: tên sản phẩm + marker + hash");

  const quotaViewBase = {
    campaign: { ...boardCampaign, guildId: "g1", variantId: "v1", timezone: "Asia/Ho_Chi_Minh", boardChannelId: null, createdBy: "t", createdAt: new Date(), updatedAt: new Date(), description: null },
    status: "ACTIVE",
    ban: null,
    roleDenied: false,
    appliedRole: null,
    weekStart: ws1,
    nextWeekStart: new Date(ws1.getTime() + 7 * 86400_000),
    weekly: { limit: null, used: 0, remaining: null },
    cap: { limit: null, used: 0, remaining: null },
  } as unknown as Parameters<typeof sale.stockMyQuotaText>[0];
  const t1 = sale.stockMyQuotaText(quotaViewBase);
  assert.strictEqual(t1.title, "Lượt pick stock tuần này");
  assert.ok(t1.lines.some((l) => l.includes("không giới hạn")), "không rule -> không giới hạn");
  const t2 = sale.stockMyQuotaText({
    ...quotaViewBase,
    ban: { kind: "PERMANENT", expiresAt: null, reason: null, scope: "GLOBAL" },
  } as Parameters<typeof sale.stockMyQuotaText>[0]);
  assert.ok(t2.lines[0].includes("cấm pick"), "nhánh ban hiện câu cấm");
  console.log("PASS (thuần) stockMyQuotaText các nhánh");

  /* ---------- Phần engine (Postgres thật) ---------- */

  await db.stockTicketJob.deleteMany();
  await db.stockOrder.deleteMany();
  await db.stockPickLog.deleteMany();
  await db.stockInventoryLog.deleteMany();
  await db.stockPickBan.deleteMany();
  await db.stockUserQuota.deleteMany();
  await db.stockRoleQuota.deleteMany();
  await db.stockCampaign.deleteMany();
  await db.stockOrderCounter.deleteMany();
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
  await db.stockItem.deleteMany();
  await db.variant.deleteMany();
  await db.product.deleteMany();
  await db.category.deleteMany();
  await db.discordUser.deleteMany();
  await db.setting.deleteMany();

  const payRows: [string, string][] = [
    [PAY_KEYS.enabled, "1"],
    [PAY_KEYS.provider, "SePay"],
    [PAY_KEYS.bankCode, "MB"],
    [PAY_KEYS.bankAccount, "0123456789"],
    [PAY_KEYS.bankHolder, "PUNI STORE"],
    [PAY_KEYS.sessionMinutes, "15"],
  ];
  for (const [key, value] of payRows) {
    await db.setting.create({ data: { key, value } });
  }

  const cat = await db.category.create({ data: { name: "CapCut", slug: "capcut" } });
  const product = await db.product.create({
    data: { name: "CapCut Pro", slug: "capcut-pro", categoryId: cat.id, description: "Tài khoản CapCut Pro" },
  });
  const variant = await db.variant.create({
    data: { productId: product.id, name: "1 tháng", priceVnd: 50_000n },
  });
  for (let i = 1; i <= 10; i++) {
    await db.stockItem.create({ data: { variantId: variant.id, dataEnc: encryptSecret(`KEY-${i}`) } });
    await new Promise((r) => setTimeout(r, 2));
  }

  const GUILD = "1505404647924564091";
  const VIP = "role-vip";
  const now = new Date();
  const mkCampaign = async (over: Record<string, unknown> = {}) =>
    db.stockCampaign.create({
      data: {
        name: "Campaign test",
        guildId: GUILD,
        variantId: variant.id,
        productName: product.name,
        variantName: variant.name,
        originalPriceVnd: 100_000n,
        discountPriceVnd: 50_000n,
        totalStock: 5,
        availableStock: 5,
        startsAt: new Date(now.getTime() - 3600_000),
        endsAt: new Date(now.getTime() + 7 * 86400_000),
        status: "ACTIVE",
        createdBy: "test",
        ...over,
      },
    });

  const campaign = await mkCampaign();
  // Rule role CHUNG: VIP weeklyLimit 2 — trần role vẫn phải là 1 (C-3).
  await db.stockRoleQuota.create({
    data: { campaignId: null, roleId: VIP, roleName: "VIP", weeklyLimit: 2, maxPerUser: 1, priority: 10 },
  });

  const pick = (campaignId: string, discordId: string, roles: string[] = [], qty = 1, key?: string) =>
    sale.allocateStockPick(db, {
      campaignId,
      discordId,
      discordName: `user-${discordId}`,
      memberRoleIds: roles,
      qty,
      idempotencyKey: key ?? `test-${campaignId}-${discordId}-${Math.random()}`,
    });

  // (1) Đua 12 pick tranh 5 stock.
  const racers = Array.from({ length: 12 }, (_, i) => `racer-${i + 1}`);
  const results = await Promise.all(racers.map((u) => pick(campaign.id, u)));
  const winners = results.filter((r) => r.ok);
  assert.strictEqual(winners.length, 5, `đúng 5 pick thắng, thực tế ${winners.length}`);
  const afterRace = await db.stockCampaign.findUnique({ where: { id: campaign.id } });
  assert.strictEqual(afterRace?.availableStock, 0, "kho campaign về 0");
  assert.strictEqual(await db.order.count({ where: { stockOrder: { campaignId: campaign.id } } }), 5, "đúng 5 đơn");
  assert.strictEqual(await db.stockTicketJob.count({ where: { status: "PENDING" } }), 5, "5 job ticket PENDING");
  const numbers = new Set(winners.map((w) => (w.ok ? w.stockOrderNumber : "")));
  assert.strictEqual(numbers.size, 5, "số PUNISALE không trùng");
  for (const n of numbers) assert.match(n, /^PUNISALE-\d{4}-\d{6}$/);
  assert.strictEqual(
    await db.stockItem.count({ where: { variantId: variant.id, status: "RESERVED" } }),
    5,
    "5 StockItem RESERVED cho 5 đơn stock",
  );
  console.log("PASS (1) đua pick nguyên tử: 5/12 thắng, kho 0, job ticket đủ");

  // Người thứ 13 (chưa có lượt nào) -> SOLD_OUT.
  const late = await pick(campaign.id, "racer-late");
  assert.strictEqual(late.ok, false);
  if (!late.ok) assert.strictEqual(late.reason, "SOLD_OUT");
  console.log("PASS (1b) hết stock -> SOLD_OUT");

  // (2) Replay idempotency: cùng key -> cùng đơn, không trừ thêm.
  const w0 = winners[0];
  assert.ok(w0.ok);
  if (w0.ok) {
    const logRow = await db.stockPickLog.findUnique({ where: { id: w0.pickLogId } });
    assert.ok(logRow?.idempotencyKey);
    const replay2 = await sale.allocateStockPick(db, {
      campaignId: campaign.id,
      discordId: logRow.discordId,
      memberRoleIds: [],
      qty: 1,
      idempotencyKey: logRow.idempotencyKey!,
    });
    assert.strictEqual(replay2.ok, true);
    if (replay2.ok) {
      assert.strictEqual(replay2.orderCode, w0.orderCode, "replay trả đúng đơn gốc");
      assert.strictEqual(replay2.replayed, true);
    }
    const c = await db.stockCampaign.findUnique({ where: { id: campaign.id } });
    assert.strictEqual(c?.availableStock, 0, "replay không trừ kho lần 2");
  }
  console.log("PASS (2) replay idempotency không trừ kho 2 lần");

  // (3) Trần role = 1 (C-3): VIP weeklyLimit 2 vẫn chỉ pick được 1.
  const campaign2 = await mkCampaign({ name: "Campaign 2", totalStock: 10, availableStock: 10 });
  const vip1 = await pick(campaign2.id, "vip-user", [VIP]);
  assert.strictEqual(vip1.ok, true, "VIP pick lần 1 OK");
  const vip2 = await pick(campaign2.id, "vip-user", [VIP]);
  assert.strictEqual(vip2.ok, false);
  if (!vip2.ok) assert.strictEqual(vip2.reason, "MAX_PER_USER", "trần role 1 chặn dù weekly còn");
  console.log("PASS (3) trần role = 1 (C-3) -> MAX_PER_USER");

  // (4) weeklyLimit 1 -> WEEKLY_LIMIT (kiểm tuần chạy trước trần).
  // Rule role là rule CHUNG (campaignId NULL) như engine bản cũ —
  // không có rule riêng theo campaign.
  const LOW = "role-low";
  await db.stockRoleQuota.create({
    data: { campaignId: null, roleId: LOW, roleName: "Low", weeklyLimit: 1, maxPerUser: 1, priority: 1 },
  });
  const campaign3 = await mkCampaign({ name: "Campaign 3", totalStock: 10, availableStock: 10 });
  const low1 = await pick(campaign3.id, "low-user", [LOW]);
  assert.strictEqual(low1.ok, true);
  const low2 = await pick(campaign3.id, "low-user", [LOW]);
  assert.strictEqual(low2.ok, false);
  if (!low2.ok) assert.strictEqual(low2.reason, "WEEKLY_LIMIT");
  console.log("PASS (4) weeklyLimit -> WEEKLY_LIMIT");

  // (5) Ban: TIMED kèm lý do + PERMANENT toàn cục.
  await db.stockPickBan.create({
    data: {
      discordId: "banned-timed",
      campaignId: campaign2.id,
      kind: "TIMED",
      expiresAt: new Date(now.getTime() + 3600_000),
      reason: "Spam pick",
      showReason: true,
      bannedBy: "test",
    },
  });
  const b1 = await pick(campaign2.id, "banned-timed");
  assert.strictEqual(b1.ok, false);
  if (!b1.ok) {
    assert.strictEqual(b1.reason, "BANNED");
    assert.strictEqual(b1.ban?.reason, "Spam pick", "showReason=true thì khách thấy lý do");
  }
  await db.stockPickBan.create({
    data: { discordId: "banned-perm", campaignId: null, kind: "PERMANENT", showReason: false, bannedBy: "test" },
  });
  const b2 = await pick(campaign2.id, "banned-perm");
  assert.strictEqual(b2.ok, false);
  if (!b2.ok) {
    assert.strictEqual(b2.reason, "BANNED");
    assert.strictEqual(b2.ban?.reason, null, "showReason=false thì giấu lý do");
    assert.strictEqual(b2.ban?.scope, "GLOBAL");
  }
  console.log("PASS (5) ban TIMED/PERMANENT + showReason");

  // (6) Cổng role: bật restrict -> không role bị chặn, có role qua.
  // (Đổi setting trực tiếp qua DB nên phải xoá cache Setting 30s
  // trong process test — production nạp setting trước khi bot chạy.)
  const settings = await import("../src/lib/settings");
  await db.setting.create({ data: { key: sale.STOCK_ROLE_RESTRICT_KEY, value: "1" } });
  settings.clearSettingsCache();
  const denied = await pick(campaign2.id, "no-role-user");
  assert.strictEqual(denied.ok, false);
  if (!denied.ok) assert.strictEqual(denied.reason, "ROLE_DENIED");
  const allowed = await pick(campaign2.id, "vip-user-2", [VIP]);
  assert.strictEqual(allowed.ok, true, "có role trong rule vẫn pick được khi restrict bật");
  await db.setting.update({ where: { key: sale.STOCK_ROLE_RESTRICT_KEY }, data: { value: "0" } });
  settings.clearSettingsCache();
  console.log("PASS (6) cổng role -> ROLE_DENIED");

  // (7) Huỷ đơn hoàn slot + lượt + kho, gọi lại không hoàn 2 lần.
  const before = await db.stockCampaign.findUnique({ where: { id: campaign2.id } });
  const vipOrderId = vip1.ok ? vip1.orderId : "";
  assert.ok(vipOrderId);
  const canceled = await sale.cancelOrderAndReleaseStock(db, vipOrderId);
  assert.strictEqual(canceled, true);
  const orderAfter = await db.order.findUnique({ where: { id: vipOrderId } });
  assert.strictEqual(orderAfter?.status, "CANCELED");
  const after = await db.stockCampaign.findUnique({ where: { id: campaign2.id } });
  assert.strictEqual(after!.availableStock, before!.availableStock + 1, "slot được hoàn +1");
  const log = await db.stockPickLog.findFirst({ where: { orderId: vipOrderId } });
  assert.strictEqual(log?.status, "RELEASED");
  const view = await sale.getStockQuotaView(db, { campaignId: campaign2.id, discordId: "vip-user", memberRoleIds: [VIP] });
  assert.strictEqual(view?.cap.used, 0, "lượt được hoàn — cap used về 0");
  const again = await sale.releaseStockForOrder(db, vipOrderId);
  assert.strictEqual(again.released, false, "release lần 2 là no-op");
  const after2 = await db.stockCampaign.findUnique({ where: { id: campaign2.id } });
  assert.strictEqual(after2!.availableStock, after!.availableStock, "không hoàn 2 lần");
  // Sau khi hoàn, VIP pick lại được.
  const vipAgain = await pick(campaign2.id, "vip-user", [VIP]);
  assert.strictEqual(vipAgain.ok, true, "hoàn lượt xong pick lại được");
  console.log("PASS (7) huỷ đơn hoàn slot + lượt + kho, idempotent");

  // (8) Cửa sổ thời gian + trạng thái.
  const future = await mkCampaign({
    name: "Chưa mở",
    startsAt: new Date(now.getTime() + 3600_000),
    endsAt: new Date(now.getTime() + 2 * 3600_000),
  });
  const ns = await pick(future.id, "someone");
  assert.strictEqual(ns.ok, false);
  if (!ns.ok) assert.strictEqual(ns.reason, "NOT_STARTED");
  const paused = await mkCampaign({ name: "Tạm dừng", status: "PAUSED" });
  const pz = await pick(paused.id, "someone");
  assert.strictEqual(pz.ok, false);
  if (!pz.ok) assert.strictEqual(pz.reason, "PAUSED");
  const ended = await mkCampaign({
    name: "Đã hết hạn",
    startsAt: new Date(now.getTime() - 2 * 3600_000),
    endsAt: new Date(now.getTime() - 3600_000),
  });
  const en = await pick(ended.id, "someone");
  assert.strictEqual(en.ok, false);
  if (!en.ok) assert.strictEqual(en.reason, "ENDED");
  console.log("PASS (8) cửa sổ NOT_STARTED / PAUSED / ENDED");

  await db.$disconnect();
  console.log("STOCK TESTS: ALL PASS");
}

main().catch((e) => {
  console.error("STOCK TESTS FAILED:", e);
  process.exit(1);
});
