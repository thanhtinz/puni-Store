import "./test-bootstrap";
/**
 * Kiểm chứng SỐ LƯỢNG MUA TRÊN WEB (Tín lệnh 2026-12-02: nút −/+
 * số lượng áp cho MỌI loại sản phẩm; server tự tính tiền theo số
 * lượng ở tầng tạo đơn, không tin client):
 *  - PREMIUM (createPuniWebOrder — DB bot puni_store): qty=3 ->
 *    tổng = đơn giá × 3, OrderItem.quantity = 3, giữ đúng 3 món
 *    kho RESERVED; qty=0 / qty=11 bị chặn; kho thiếu -> OUT_OF_STOCK.
 *  - BOOST (createPuniBoostOrder — DB web): qty=3 -> boosts =
 *    14 × 3 = 42, priceVnd = giá gói × 3; không truyền quantity
 *    -> mặc định 1 gói; qty=0 / qty=11 bị chặn; tổng boost vượt
 *    trần 200 của Veyra -> bị chặn ở validate invite.
 *
 * CÁCH LY: DB test qua test-bootstrap (chặn production). DB bot
 * GIẢ LẬP trong chính DB test (PUNI_STORE_DATABASE_URL trỏ vào
 * DATABASE_URL test) với các bảng bot tối thiểu + Setting cổng
 * giả như suite test-puni-boost-web. Không gọi cổng/Veyra thật:
 * mọi đơn đều đi đường SEPAY (chỉ dựng QR nội bộ).
 */
import { Pool } from "pg";

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  if (!/test|127\.0\.0\.1:5433|localhost:5433/.test(dbUrl)) {
    console.error("⛔ DATABASE_URL không phải DB test — dừng.");
    process.exit(1);
  }
  process.env.PUNI_STORE_DATABASE_URL = dbUrl;

  const { prisma } = await import("../src/lib/db");
  const puniDb = await import("../src/lib/puni-store-db");
  const boost = await import("../src/lib/puni-boost");

  const pool = new Pool({ connectionString: dbUrl });

  /* ---- Setting cổng giả (như suite boost) ---- */
  await pool.query(`CREATE TABLE IF NOT EXISTS "Setting" (key text PRIMARY KEY, value text)`);
  const settings: Record<string, string> = {
    pay_enabled: "1",
    pay_provider: "sepay",
    pay_bank_code: "TCB",
    pay_bank_account: "190399999999",
    pay_bank_holder: "PUNI TEST SHOP",
    pay_session_minutes: "30",
    pay_webhook_secret: "test-sepay-secret-qty",
    pay_boltcoin_webhook_secret: "test-boltcoin-secret-qty",
  };
  for (const [k, v] of Object.entries(settings)) {
    await pool.query(`INSERT INTO "Setting" (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [k, v]);
  }

  /* ---- Bảng bot tối thiểu cho createPuniWebOrder ---- */
  await pool.query(`DROP TABLE IF EXISTS "OrderItem", "StockItem", "Order", "Variant", "Product", "DiscordUser" CASCADE`);
  await pool.query(`CREATE TABLE "DiscordUser" (id text PRIMARY KEY, username text, "globalName" text, "createdAt" timestamptz DEFAULT now(), "updatedAt" timestamptz DEFAULT now())`);
  await pool.query(`CREATE TABLE "Product" (id text PRIMARY KEY, name text, active boolean DEFAULT true)`);
  await pool.query(`CREATE TABLE "Variant" (id text PRIMARY KEY, "productId" text, name text, "priceVnd" bigint, active boolean DEFAULT true, "customFields" text)`);
  await pool.query(`CREATE TABLE "Order" (id text PRIMARY KEY, seq serial, code text, "userId" text, status text, "totalVnd" bigint, "discountVnd" bigint DEFAULT 0, "expiresAt" timestamptz, "payMethod" text, "payMeta" text, "customData" text, "infoRequestedAt" timestamptz, "infoChannelId" text, "infoCompletedAt" timestamptz, "createdAt" timestamptz DEFAULT now(), "updatedAt" timestamptz DEFAULT now())`);
  await pool.query(`CREATE TABLE "StockItem" (id text PRIMARY KEY, "variantId" text, status text, "orderId" text, "createdAt" timestamptz DEFAULT now(), "updatedAt" timestamptz DEFAULT now())`);
  await pool.query(`CREATE TABLE "OrderItem" (id text PRIMARY KEY, "orderId" text, "variantId" text, "productName" text, "variantName" text, "priceVnd" bigint, quantity int)`);

  const USER = "999000111222444";
  await pool.query(`INSERT INTO "Product" (id, name, active) VALUES ('prod-qty', 'CapCut Pro (test qty)', true)`);
  await pool.query(`INSERT INTO "Variant" (id, "productId", name, "priceVnd", active) VALUES ('var-qty', 'prod-qty', '1 tháng', 50000, true)`);
  for (let i = 1; i <= 5; i++) {
    await pool.query(`INSERT INTO "StockItem" (id, "variantId", status, "createdAt") VALUES ($1, 'var-qty', 'AVAILABLE', now() + ($2 || ' seconds')::interval)`, [`stock-qty-${i}`, String(i)]);
  }

  /* ================= PREMIUM ================= */
  const o1 = await puniDb.createPuniWebOrder({
    discordId: USER, username: "khach_qty", variantId: "var-qty", quantity: 3,
    memberRoleIds: [], payMethod: "SEPAY",
  });
  check("Premium qty=3: tổng = 50.000 × 3", o1.totalVnd === "150000" && o1.payableVnd === "150000", o1.totalVnd);
  check("Premium qty=3: result.quantity = 3", o1.quantity === 3);
  const item1 = await pool.query(`SELECT quantity FROM "OrderItem" WHERE "orderId" IN (SELECT id FROM "Order" WHERE code = $1)`, [o1.orderCode]);
  check("Premium qty=3: OrderItem.quantity = 3", Number(item1.rows[0]?.quantity) === 3);
  const res1 = await pool.query(`SELECT COUNT(*)::int AS n FROM "StockItem" WHERE status = 'RESERVED'`);
  check("Premium qty=3: giữ đúng 3 kho RESERVED", res1.rows[0].n === 3, `reserved=${res1.rows[0].n}`);

  const badQty0 = await puniDb.createPuniWebOrder({
    discordId: USER, username: "khach_qty", variantId: "var-qty", quantity: 0, memberRoleIds: [], payMethod: "SEPAY",
  }).catch((e) => e);
  check("Premium qty=0 bị chặn", badQty0 instanceof Error && /1 đến 10/.test(badQty0.message));
  const badQty11 = await puniDb.createPuniWebOrder({
    discordId: USER, username: "khach_qty", variantId: "var-qty", quantity: 11, memberRoleIds: [], payMethod: "SEPAY",
  }).catch((e) => e);
  check("Premium qty=11 bị chặn", badQty11 instanceof Error && /1 đến 10/.test(badQty11.message));
  const oos = await puniDb.createPuniWebOrder({
    discordId: USER, username: "khach_qty", variantId: "var-qty", quantity: 4, memberRoleIds: [], payMethod: "SEPAY",
  }).catch((e) => e);
  check("Premium qty=4 khi kho còn 2 -> OUT_OF_STOCK", oos instanceof Error && (oos as { code?: string }).code === "OUT_OF_STOCK");
  const resAfter = await pool.query(`SELECT COUNT(*)::int AS n FROM "StockItem" WHERE status = 'RESERVED'`);
  check("Premium: đơn lỗi không giữ thêm kho", resAfter.rows[0].n === 3);

  /* ================= BOOST ================= */
  await prisma.puniBoostOrder.deleteMany({});
  await prisma.puniBoostPackage.deleteMany({});
  const pkg = await boost.savePuniBoostPackage({ name: "14 Boost · 1 tháng", boosts: 14, months: 1, priceVnd: 150000, sort: 1 });

  const b1 = await boost.createPuniBoostOrder({
    discordId: USER, username: "khach_qty", packageId: pkg.id,
    invite: "discord.gg/testserver", quantity: 3, payMethod: "SEPAY",
  });
  check("Boost qty=3: boosts = 14 × 3 = 42", b1.boosts === 42, `boosts=${b1.boosts}`);
  check("Boost qty=3: tổng = 150.000 × 3", b1.totalVnd === "450000" && b1.payableVnd === "450000", b1.totalVnd);
  check("Boost qty=3: result.quantity = 3", b1.quantity === 3);
  const brow1 = await prisma.puniBoostOrder.findUnique({ where: { code: b1.orderCode } });
  check("Boost qty=3: DB lưu boosts=42 + priceVnd=450000", brow1?.boosts === 42 && brow1.priceVnd === 450000);
  check("Boost qty=3: QR SePay theo tổng 450.000", !!b1.sepay?.qrUrl && b1.sepay.qrUrl.includes("450000"));

  const bDef = await boost.createPuniBoostOrder({
    discordId: USER, username: "khach_qty", packageId: pkg.id,
    invite: "discord.gg/testserver", payMethod: "SEPAY",
  });
  check("Boost không truyền quantity -> 1 gói (14 boost, 150.000)", bDef.boosts === 14 && bDef.totalVnd === "150000" && bDef.quantity === 1);

  const bBad0 = await boost.createPuniBoostOrder({
    discordId: USER, username: "khach_qty", packageId: pkg.id,
    invite: "discord.gg/testserver", quantity: 0, payMethod: "SEPAY",
  }).catch((e) => e);
  check("Boost qty=0 bị chặn", bBad0 instanceof boost.PuniBoostError && /1 đến 10/.test(bBad0.message));
  const bBad11 = await boost.createPuniBoostOrder({
    discordId: USER, username: "khach_qty", packageId: pkg.id,
    invite: "discord.gg/testserver", quantity: 11, payMethod: "SEPAY",
  }).catch((e) => e);
  check("Boost qty=11 bị chặn", bBad11 instanceof boost.PuniBoostError && /1 đến 10/.test(bBad11.message));

  const pkg24 = await boost.savePuniBoostPackage({ name: "24 Boost · 1 tháng", boosts: 24, months: 1, priceVnd: 200000, sort: 2 });
  const bOver = await boost.createPuniBoostOrder({
    discordId: USER, username: "khach_qty", packageId: pkg24.id,
    invite: "discord.gg/testserver", quantity: 10, payMethod: "SEPAY",
  }).catch((e) => e);
  check("Boost 24 × 10 = 240 > trần 200 -> bị chặn", bOver instanceof boost.PuniBoostError);

  /* ---- Dọn dẹp ---- */
  await prisma.puniBoostOrder.deleteMany({});
  await prisma.puniBoostPackage.deleteMany({});
  await pool.query(`DROP TABLE IF EXISTS "OrderItem", "StockItem", "Order", "Variant", "Product", "DiscordUser" CASCADE`);
  await pool.end();
  await prisma.$disconnect();

  console.log(`\n== test-puni-qty-web: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error("SUITE CRASH:", e);
  process.exit(1);
});
