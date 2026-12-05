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

  // ---- LOẠI TRƯỜNG (Tín lệnh 2026-12-05 12:15): defs có type
  // + options + placeholder; tương thích ngược defs cũ ----
  const oldDefs = cf.parseCustomFieldDefs(JSON.stringify([{ label: "Trường cũ", required: true }]));
  check("tương thích ngược: defs cũ -> type text, options rỗng",
    oldDefs.length === 1 && oldDefs[0].type === "text" && oldDefs[0].options.length === 0 && oldDefs[0].placeholder === "");

  let noOptErr = "";
  try {
    await lib.savePuniVariant({ productId: prod.id, name: "Gói lỗi", priceVnd: "1000", active: true, customFields: [{ label: "Chọn gói", required: true, type: "select", options: [] }] });
  } catch (e) { noOptErr = e instanceof Error ? e.message : String(e); }
  check("validate: trường chọn không có lựa chọn -> lỗi", /cần ít nhất 1 lựa chọn/.test(noOptErr), noOptErr);

  let badTypeErr = "";
  try {
    await lib.savePuniVariant({ productId: prod.id, name: "Gói lỗi 2", priceVnd: "1000", active: true, customFields: [{ label: "X", required: false, type: "file" }] });
  } catch (e) { badTypeErr = e instanceof Error ? e.message : String(e); }
  check("validate: loại trường lạ -> lỗi", /không hợp lệ/.test(badTypeErr), badTypeErr);

  const typed = await lib.savePuniVariant({
    productId: prod.id, name: "Gói có loại trường", priceVnd: "20000", active: true,
    customFields: [
      { label: "Email nâng cấp", required: true, type: "text", placeholder: "Nhập email tài khoản" },
      { label: "Loại tài khoản", required: true, type: "select", options: ["Cá nhân", "Gia đình"] },
      { label: "Số tháng cộng thêm", required: true, type: "number" },
      { label: "Dịch vụ kèm theo", required: false, type: "multiselect", options: ["Hulu", "Disney+", "HBO"] },
      { label: "Ghi chú dài", required: false, type: "textarea", placeholder: "Ghi chú thêm cho shop" },
    ],
  });
  for (let i = 0; i < 4; i++) {
    await pool.query(`INSERT INTO "StockItem" (id, "variantId", "dataEnc", status, "createdAt", "updatedAt") VALUES (gen_random_uuid()::text, $1, 'dummy', 'AVAILABLE', now(), now())`, [typed.id]);
  }
  const catalog2 = await lib.listPuniCatalog();
  const tRow = catalog2.variants.find((v) => v.id === typed.id);
  check("listPuniCatalog trả defs có type + options + placeholder",
    !!tRow && tRow.customFields.length === 5
    && tRow.customFields[0].type === "text" && tRow.customFields[0].placeholder === "Nhập email tài khoản"
    && tRow.customFields[1].type === "select" && tRow.customFields[1].options.join("|") === "Cá nhân|Gia đình"
    && tRow.customFields[2].type === "number"
    && tRow.customFields[3].type === "multiselect" && tRow.customFields[3].options.length === 3
    && tRow.customFields[4].type === "textarea");

  // Chọn SAI lựa chọn -> coi như chưa điền -> chặn MISSING_INFO
  let badChoiceErr = "";
  try {
    await lib.createPuniWebOrder({
      ...buyer, variantId: typed.id, quantity: 1,
      custom: { "Email nâng cấp": "a@b.c", "Loại tài khoản": "Doanh nghiệp", "Số tháng cộng thêm": "2" },
    });
  } catch (e) { badChoiceErr = e instanceof Error ? e.message : String(e); }
  check("chọn ngoài danh sách -> chặn tạo đơn (thiếu trường chọn)", /Thiếu thông tin bắt buộc: Loại tài khoản/.test(badChoiceErr), badChoiceErr);

  // Số không phải số -> chặn
  let badNumErr = "";
  try {
    await lib.createPuniWebOrder({
      ...buyer, variantId: typed.id, quantity: 1,
      custom: { "Email nâng cấp": "a@b.c", "Loại tài khoản": "Cá nhân", "Số tháng cộng thêm": "hai" },
    });
  } catch (e) { badNumErr = e instanceof Error ? e.message : String(e); }
  check("trường số nhập chữ -> chặn tạo đơn", /Thiếu thông tin bắt buộc: Số tháng cộng thêm/.test(badNumErr), badNumErr);

  // Đủ + chuẩn hoá: chọn gõ không dấu -> lưu đúng văn lựa chọn;
  // chọn nhiều có lẫn lựa chọn lạ -> chỉ giữ lựa chọn hợp lệ,
  // nối ", " theo thứ tự đã khai.
  const r3 = await lib.createPuniWebOrder({
    ...buyer, variantId: typed.id, quantity: 1,
    custom: {
      "Email nâng cấp": "a@b.c",
      "Loại tài khoản": "ca nhan",
      "Số tháng cộng thêm": "3",
      "Dịch vụ kèm theo": "HBO, Netflix, Hulu",
      "Ghi chú dài": "giao nhanh giúp em",
    },
  });
  const row3 = (await pool.query(`SELECT "customData", "infoCompletedAt" FROM "Order" WHERE code=$1`, [r3.orderCode])).rows[0];
  const data3 = cf.parseCustomData(row3.customData);
  check("chọn một: lưu đúng văn lựa chọn đã khai", data3["Loại tài khoản"] === "Cá nhân", data3["Loại tài khoản"]);
  check("chọn nhiều: chỉ giữ lựa chọn hợp lệ, đúng thứ tự khai", data3["Dịch vụ kèm theo"] === "Hulu, HBO", data3["Dịch vụ kèm theo"]);
  check("trường số + đoạn văn lưu nguyên", data3["Số tháng cộng thêm"] === "3" && data3["Ghi chú dài"] === "giao nhanh giúp em");
  check("đơn typed đủ trường: infoCompletedAt đã chốt", !!row3.infoCompletedAt);

  // sanitize thuần: chọn nhiều dạng mảng cũng nhận
  const sMulti = cf.sanitizeCustomData(tRow!.customFields, { "Dịch vụ kèm theo": ["Disney+", "Hulu"] });
  check("sanitize: chọn nhiều dạng mảng -> nối theo thứ tự khai", sMulti["Dịch vụ kèm theo"] === "Hulu, Disney+", sMulti["Dịch vụ kèm theo"]);

  console.log(`\ntest-order-custom-info: ${pass} PASS / ${fail} FAIL`);
  await pool.end();
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error("test-order-custom-info FAIL:", e); process.exit(1); });
