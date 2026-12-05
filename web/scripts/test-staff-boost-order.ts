import "./test-bootstrap";
/**
 * Kiểm chứng TAB TẠO ĐƠN BOOST cho staff/admin (Tín lệnh
 * 2026-12-03 19:31) ở tầng lõi dùng chung (lib/activity-admin):
 *  - listActivityBoostSellable trả bảng gói + cờ hết hàng.
 *  - createActivityOrder(orderKind="boost") tạo đơn BST thật qua
 *    ĐÚNG máy tạo đơn boost của web (createPuniBoostOrder): mã
 *    BST<100000+id>, tổng = giá gói, trạng thái AWAITING_PAYMENT,
 *    đơn hiện trong listPuniBoostOrders của khách.
 *  - Actor staff (isSuper=false) tạo được như admin.
 *  - Ca âm: invite sai định dạng -> lỗi; packageId không tồn
 *    tại -> lỗi; Discord ID sai -> lỗi.
 *
 * Chạy trên DB TEST (runner scripts/run-ci-tests.sh hoặc local:
 *   DATABASE_URL=<smmv2_test> TEST_PUNI_STORE_DATABASE_URL=<puni_test> npx tsx scripts/test-staff-boost-order.ts
 * Script TỰ CHẶN nếu đích puni không phải DB test.
 */
const puniTestUrl = process.env.TEST_PUNI_STORE_DATABASE_URL || "postgresql://postgres@127.0.0.1:5433/puni_test";
if (!/test/.test(new URL(puniTestUrl).pathname)) {
  console.error("⛔ TEST_PUNI_STORE_DATABASE_URL phải trỏ vào DB test (tên chứa 'test').");
  process.exit(1);
}
process.env.PUNI_STORE_DATABASE_URL = puniTestUrl;
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = "postgresql://postgres@127.0.0.1:5433/smmv2_test";
process.env.PUNI_STORE_ENC_KEY = process.env.PUNI_STORE_ENC_KEY || "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

export {};

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};

async function main(): Promise<void> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: process.env.PUNI_STORE_DATABASE_URL });
  const setSetting = (k: string, v: string) => pool.query(`INSERT INTO "Setting" (key, value, "isSecret", "createdAt", "updatedAt") VALUES ($1,$2,false,now(),now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [k, v]);
  await setSetting("pay_enabled", "1");
  await setSetting("pay_bank_code", "TCB");
  await setSetting("pay_bank_account", "123456789");
  await setSetting("pay_session_minutes", "15");

  const { prisma } = await import("../src/lib/db");
  await prisma.puniBoostOrder.deleteMany();
  await prisma.puniBoostPackage.deleteMany();
  const pkg = await prisma.puniBoostPackage.create({
    data: { name: "24 boost · 1 tháng", boosts: 24, months: 1, priceVnd: 180000, active: true, sort: 1 },
  });

  const lib = await import("../src/lib/activity-admin");
  const admin = { discordId: "847746890808164383", username: "admin_test", isSuper: true };
  const staff = { discordId: "732162704529293413", username: "staff_test", isSuper: false };
  const customerId = "555666777888999000";

  // ---- Catalog bán cho form ----
  const sell = await lib.listActivityBoostSellable();
  check("listActivityBoostSellable có gói fixture", sell.packages.some((p) => p.id === pkg.id && p.priceVnd === 180000 && typeof p.outOfStock === "boolean"));

  // ---- Admin tạo đơn qua createActivityOrder ----
  const r1 = await lib.createActivityOrder(admin, {
    orderKind: "boost", discordId: customerId, discordName: "khach_boost",
    packageId: pkg.id, invite: "https://discord.gg/testinvite",
  });
  check("admin tạo đơn boost ok", r1.ok, r1.ok ? "" : r1.error);
  if (r1.ok) {
    check("mã đơn dạng BST", /^BST\d+$/.test(r1.data.code), r1.data.code);
    check("tổng = giá gói", r1.data.total === 180000, String(r1.data.total));
    check("trạng thái chờ thanh toán", r1.data.status === "AWAITING_PAYMENT", r1.data.status);
  }

  // ---- Staff tạo đơn qua createActivityBoostOrder ----
  const r2 = await lib.createActivityBoostOrder(staff, {
    discordId: customerId, discordName: "khach_boost",
    packageId: pkg.id, invite: "discord.gg/testinvite2",
  });
  check("staff tạo đơn boost ok", r2.ok, r2.ok ? "" : r2.error);

  // ---- Đơn hiện trong danh sách đơn boost của khách ----
  const { listPuniBoostOrders } = await import("../src/lib/puni-boost");
  const mine = await listPuniBoostOrders(customerId);
  check("đơn hiện trong listPuniBoostOrders của khách", mine.length === 2 && mine.every((o) => o.status === "AWAITING_PAYMENT"), `${mine.length} đơn`);

  // ---- Ca âm ----
  const badInvite = await lib.createActivityBoostOrder(admin, { discordId: customerId, packageId: pkg.id, invite: "không phải link" });
  check("invite sai -> lỗi", !badInvite.ok, badInvite.ok ? "" : badInvite.error);
  const badPkg = await lib.createActivityBoostOrder(admin, { discordId: customerId, packageId: 99999999, invite: "https://discord.gg/testinvite" });
  check("packageId không tồn tại -> lỗi", !badPkg.ok, badPkg.ok ? "" : badPkg.error);
  const badUser = await lib.createActivityBoostOrder(admin, { discordId: "abc", packageId: pkg.id, invite: "https://discord.gg/testinvite" });
  check("Discord ID sai -> lỗi", !badUser.ok, badUser.ok ? "" : badUser.error);
  const mineAfter = await listPuniBoostOrders(customerId);
  check("ca âm không tạo thêm đơn", mineAfter.length === 2, `${mineAfter.length} đơn`);

  console.log(`\ntest-staff-boost-order: ${pass} PASS / ${fail} FAIL`);
  await pool.end();
  await prisma.$disconnect();
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error("test-staff-boost-order FAIL:", e); process.exit(1); });
