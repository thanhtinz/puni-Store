import "./test-bootstrap";
/**
 * Kiểm chứng TRƯỜNG TUỲ CHỈNH CỦA GÓI phía WEB (Tín lệnh
 * 2026-12-03 19:37 + 19:38):
 *  - Admin lưu định nghĩa trường qua savePuniVariant (validate
 *    chặt: trùng nhãn -> lỗi); listPuniCatalog trả defs đã parse.
 *  - Đặt đơn trên web (createPuniWebOrder) kèm dữ liệu form:
 *    đủ trường bắt buộc -> đơn mang customData + infoCompletedAt
 *    (bot KHÔNG ping hỏi lại); thiếu trường bắt buộc -> chặn
 *    tạo đơn MISSING_INFO; nhãn lạ bị lọc bỏ.
 *  - Gói không có trường -> đơn như cũ (customData null).
 *  - getPuniOrder (chi tiết đơn admin/staff): customInfo liệt kê
 *    từng trường + giá trị; đơn PAID chưa có dữ liệu (đơn qua
 *    Discord) -> awaiting = true (cờ "đang chờ khách gửi thông
 *    tin"); đủ dữ liệu -> awaiting = false.
 *
 * Chạy trên DB TEST (runner scripts/run-ci-tests.sh hoặc local:
 *   DATABASE_URL=<smmv2_test> TEST_PUNI_STORE_DATABASE_URL=<puni_test> npx tsx scripts/test-order-custom-info.ts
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
  const lib = await import("../src/lib/puni-store-db");
  const cf = await import("../src/lib/custom-fields");

  // ---- Dọn + gieo dữ liệu ----
  await pool.query(`DELETE FROM "OrderItem"`);
  await pool.query(`DELETE FROM "Order"`);
  await pool.query(`DELETE FROM "StockItem"`);
  await pool.query(`DELETE FROM "Variant"`);
  await pool.query(`DELETE FROM "Product"`);
  await pool.query(`DELETE FROM "Category"`);
  await pool.query(`DELETE FROM "DiscordUser"`);
  await pool.query(`DELETE FROM "Setting" WHERE key LIKE 'pay_%'`);
  const setSetting = (k: string, v: string) => pool.query(`INSERT INTO "Setting" (key, value, "isSecret", "createdAt", "updatedAt") VALUES ($1,$2,false,now(),now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [k, v]);
  await setSetting("pay_enabled", "1");
  await setSetting("pay_bank_code", "TCB");
  await setSetting("pay_bank_account", "123456789");
  await setSetting("pay_session_minutes", "15");

  const cat = await lib.savePuniCategory({ name: "Test Cat", slug: "test-cat", sortOrder: 0, active: true });
  const prod = await lib.savePuniProduct({ name: "SP Test Trường", slug: "sp-test-truong", categoryId: cat.id, active: true });
  const variant = await lib.savePuniVariant({
    productId: prod.id, name: "Gói có trường", priceVnd: "50000", active: true,
    customFields: [
      { label: "Email nâng cấp", required: true },
      { label: "Tên tài khoản", required: true },
      { label: "Ghi chú", required: false },
    ],
  });
  const plain = await lib.savePuniVariant({ productId: prod.id, name: "Gói thường", priceVnd: "10000", active: true });
  for (let i = 0; i < 3; i++) {
    await pool.query(`INSERT INTO "StockItem" (id, "variantId", "dataEnc", status, "createdAt", "updatedAt") VALUES (gen_random_uuid()::text, $1, 'dummy', 'AVAILABLE', now(), now())`, [variant.id]);
    await pool.query(`INSERT INTO "StockItem" (id, "variantId", "dataEnc", status, "createdAt", "updatedAt") VALUES (gen_random_uuid()::text, $1, 'dummy', 'AVAILABLE', now(), now())`, [plain.id]);
  }

  // ---- Định nghĩa trường: validate + đọc lại ----
  let dupErr = "";
  try {
    await lib.savePuniVariant({ id: variant.id, name: "Gói có trường", priceVnd: "50000", active: true, customFields: [{ label: "A" }, { label: "a" }] });
  } catch (e) { dupErr = e instanceof Error ? e.message : String(e); }
  check("savePuniVariant chặn trùng nhãn trường", /Trùng tên trường/.test(dupErr), dupErr);
  const catalog = await lib.listPuniCatalog();
  const vRow = catalog.variants.find((v) => v.id === variant.id);
  check("listPuniCatalog trả defs đã parse", !!vRow && vRow.customFields.length === 3 && vRow.customFields[0].label === "Email nâng cấp" && vRow.customFields[0].required === true);

  const buyer = { discordId: "222333444555666777", username: "khach_web", memberRoleIds: [] as string[] };

  // ---- Tạo đơn web: thiếu trường bắt buộc -> chặn ----
  let missingErr = "";
  try {
    await lib.createPuniWebOrder({ ...buyer, variantId: variant.id, quantity: 1, custom: { "Email nâng cấp": "a@b.c" } });
  } catch (e) { missingErr = e instanceof Error ? e.message : String(e); }
  check("thiếu trường bắt buộc -> chặn tạo đơn", /Thiếu thông tin bắt buộc: Tên tài khoản/.test(missingErr), missingErr);

  // ---- Tạo đơn web: đủ trường + nhãn lạ bị lọc ----
  const r1 = await lib.createPuniWebOrder({
    ...buyer, variantId: variant.id, quantity: 1,
    custom: { "Email nâng cấp": "a@b.c", "Tên tài khoản": "acc123", "Trường lạ": "xxx" },
  });
  const row1 = (await pool.query(`SELECT "customData", "infoCompletedAt" FROM "Order" WHERE code=$1`, [r1.orderCode])).rows[0];
  const data1 = cf.parseCustomData(row1.customData);
  check("đơn đủ trường: customData lưu đúng", data1["Email nâng cấp"] === "a@b.c" && data1["Tên tài khoản"] === "acc123");
  check("nhãn lạ bị lọc bỏ", !("Trường lạ" in data1));
  check("đơn đủ trường: infoCompletedAt đã chốt (bot không hỏi lại)", !!row1.infoCompletedAt);

  // ---- Gói không trường: đơn như cũ ----
  const r2 = await lib.createPuniWebOrder({ ...buyer, variantId: plain.id, quantity: 1 });
  const row2 = (await pool.query(`SELECT "customData", "infoCompletedAt" FROM "Order" WHERE code=$1`, [r2.orderCode])).rows[0];
  check("gói không trường: customData null", row2.customData === null && row2.infoCompletedAt === null);

  // ---- Chi tiết đơn: customInfo + cờ chờ ----
  const d1 = await lib.getPuniOrder(r1.orderCode, false);
  check("chi tiết đơn đủ dữ liệu: awaiting=false", !!d1?.customInfo && d1.customInfo.awaiting === false);
  check("chi tiết đơn: từng trường kèm giá trị", !!d1?.customInfo && d1.customInfo.fields.length === 3 && d1.customInfo.fields[0].value === "a@b.c");

  // Đơn PAID qua Discord (chưa có dữ liệu) — chèn thẳng như bot tạo.
  const sim = await pool.query(
    `INSERT INTO "Order" (id, code, "userId", status, "totalVnd", "discountVnd", "paidAt", "createdAt", "updatedAt")
     VALUES (gen_random_uuid()::text, 'PUNI990001', $1, 'PAID', 50000, 0, now(), now(), now()) RETURNING id`,
    [buyer.discordId],
  );
  await pool.query(
    `INSERT INTO "OrderItem" (id, "orderId", "variantId", "productName", "variantName", "priceVnd", quantity) VALUES (gen_random_uuid()::text, $1, $2, 'SP Test Trường', 'Gói có trường', 50000, 1)`,
    [sim.rows[0].id, variant.id],
  );
  const d2 = await lib.getPuniOrder("PUNI990001", false);
  check("đơn Discord chưa có dữ liệu: awaiting=true", !!d2?.customInfo && d2.customInfo.awaiting === true);
  check("đơn Discord: trường hiện 'chưa có' (value rỗng)", !!d2?.customInfo && d2.customInfo.fields.every((f) => f.value === ""));
  await pool.query(`UPDATE "Order" SET "customData"=$1, "infoCompletedAt"=now() WHERE code='PUNI990001'`, [JSON.stringify({ "Email nâng cấp": "a@b.c", "Tên tài khoản": "acc123" })]);
  const d3 = await lib.getPuniOrder("PUNI990001", false);
  check("sau khi bot thu đủ: awaiting=false", !!d3?.customInfo && d3.customInfo.awaiting === false);

  console.log(`\ntest-order-custom-info: ${pass} PASS / ${fail} FAIL`);
  await pool.end();
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error("test-order-custom-info FAIL:", e); process.exit(1); });
