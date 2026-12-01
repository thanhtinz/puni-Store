// Test /taodon — công cụ STAFF tạo đơn HỘ khách (Tín chốt lại
// 2026-11-30: "Lệnh tạo đơn là của admin mà" + "Mua hàng là tạo
// ticket"). Chạy: npm run test:taodon
// Chứng minh:
//  (1) Cổng staff THUẦN (taodonStaffAllowed): quyền Administrator
//      hoặc ManageGuild -> qua; role Nhân viên/Quản lý trong cấu
//      hình ticket -> qua; người thường -> CHẶN; guild chưa cấu
//      hình ticket + không quyền -> CHẶN.
//  (2) Định nghĩa lệnh: tên taodon, ẩn với người thường
//      (default_member_permissions "0" như bot cũ + /admin), có đủ
//      option customer (USER, bắt buộc) / product (autocomplete,
//      bắt buộc) / quantity — đúng bộ tham số bot cũ B4.
//  (3) Bước chọn GÓI (Tín bổ sung 2026-11-30 20:00 "Lệnh taodon
//      cũng thiếu chọn gói"): customId menu mang productId; menu
//      chỉ gồm gói của sản phẩm đã chọn; resolve gói thứ 2 ra đúng
//      gói thứ 2, gói của sản phẩm khác bị loại. Luồng THẬT qua
//      handleShopInteraction + DB test: lệnh -> menu -> chọn gói
//      thứ 2 -> đơn mang đúng gói đó; gói sai sản phẩm -> từ chối
//      fail-closed, không tạo đơn (DB test không có -> SKIP).
import * as assert from "assert";

// DB test local (puni_test:5433) cho mục LUỒNG MENU ở cuối file —
// đặt TRƯỚC mọi import src/lib để requirePrisma dùng đúng DB test
// (loadDotEnv không ghi đè biến đã có). Máy không có DB test
// (vd VPS) -> mục đó tự SKIP, các mục thuần vẫn chạy.
process.env.DATABASE_URL = "postgresql://postgres@127.0.0.1:5433/puni_test";
process.env.APP_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

async function main(): Promise<void> {
  const { taodonStaffAllowed, buildShopCommands } = await import("../src/lib/shop-commands");
  const { parseTicketConfig } = await import("../src/lib/ticket-core");

  const STAFF_ROLES = ["1505406310311657624", "1505406211636592780"]; // Nhân viên + Quản lý (cấu hình ticket thật)
  const base = { isAdminPerm: false, isManageGuildPerm: false, memberRoleIds: [] as string[], staffRoleIds: STAFF_ROLES };

  assert.strictEqual(taodonStaffAllowed({ ...base, isAdminPerm: true }), true);
  assert.strictEqual(taodonStaffAllowed({ ...base, isManageGuildPerm: true }), true);
  assert.strictEqual(taodonStaffAllowed({ ...base, memberRoleIds: ["1505406310311657624"] }), true);
  assert.strictEqual(taodonStaffAllowed({ ...base, memberRoleIds: ["999", "1505406211636592780"] }), true);
  assert.strictEqual(taodonStaffAllowed({ ...base, memberRoleIds: ["999"] }), false);
  assert.strictEqual(taodonStaffAllowed({ ...base, memberRoleIds: [] }), false);
  // Chưa cấu hình ticket (staffRoleIds null) -> chỉ quyền máy chủ mới qua.
  assert.strictEqual(taodonStaffAllowed({ ...base, staffRoleIds: null, memberRoleIds: ["1505406310311657624"] }), false);
  assert.strictEqual(taodonStaffAllowed({ ...base, staffRoleIds: null, isManageGuildPerm: true }), true);
  assert.strictEqual(taodonStaffAllowed({ ...base, staffRoleIds: [] }), false);
  console.log("PASS taodon: cổng staff — quyền admin/manage-guild hoặc role Nhân viên/Quản lý mới qua, người thường bị chặn");

  // staffRoleIds lấy từ đúng cấu hình ticket của guild (parseTicketConfig).
  const cfg = parseTicketConfig(
    JSON.stringify({
      panelChannelId: "1505410533938172054",
      parentCategoryId: "1576508013295042621",
      staffRoleIds: STAFF_ROLES,
      pingRoleId: STAFF_ROLES[0],
    }),
    "1505404647924564091",
  );
  assert.ok(cfg);
  assert.strictEqual(taodonStaffAllowed({ ...base, staffRoleIds: cfg.staffRoleIds, memberRoleIds: [STAFF_ROLES[1]] }), true);
  console.log("PASS taodon: staffRoleIds đọc từ cấu hình ticket của guild");

  // --- Định nghĩa lệnh ---
  const cmds = buildShopCommands().map((c) => c.toJSON());
  const taodon = cmds.find((c) => c.name === "taodon") as any;
  assert.ok(taodon, "phải có lệnh taodon");
  assert.strictEqual(taodon.default_member_permissions, "0", "taodon phải ẩn với người thường (default_member_permissions 0)");
  const opts = Object.fromEntries((taodon.options || []).map((o: any) => [o.name, o]));
  assert.strictEqual(opts.customer?.type, 6, "option customer phải là USER (type 6) như bot cũ");
  assert.strictEqual(opts.customer?.required, true);
  assert.strictEqual(opts.product?.type, 3, "option product là STRING autocomplete");
  assert.strictEqual(opts.product?.required, true);
  assert.strictEqual(opts.product?.autocomplete, true);
  assert.strictEqual(opts.quantity?.type, 4, "option quantity là INTEGER");
  assert.strictEqual(opts.quantity?.required, false);
  const huydon = cmds.find((c) => c.name === "huydon") as any;
  assert.ok(huydon, "huydon vẫn còn cho khách huỷ đơn của mình");
  assert.ok(!huydon.default_member_permissions, "huydon KHÔNG ẩn — khách vẫn dùng được");
  console.log("PASS taodon: định nghĩa lệnh đúng bộ tham số bot cũ (customer/product/quantity), ẩn với người thường; huydon giữ nguyên cho khách");

  // --- Bước chọn GÓI: helper thuần (Tín bổ sung 2026-11-30 20:00) ---
  const sc = await import("../src/lib/shop-commands");
  // customId mang đủ ngữ cảnh bước 1 (kèm productId) và parse lại đúng.
  const cid = sc.buildTaodonMenuCustomId({ buyerId: "111", quantity: 2, couponCode: "SALE10", productId: "prodA" });
  assert.deepStrictEqual(sc.parseTaodonMenuCustomId(cid), { buyerId: "111", quantity: 2, couponCode: "SALE10", productId: "prodA" });
  const cidNoCoupon = sc.buildTaodonMenuCustomId({ buyerId: "111", quantity: 1, couponCode: "", productId: "prodA" });
  assert.deepStrictEqual(sc.parseTaodonMenuCustomId(cidNoCoupon), { buyerId: "111", quantity: 1, couponCode: "", productId: "prodA" });
  // Menu cũ 4 đoạn (chưa có productId) vẫn parse được -> productId null.
  assert.deepStrictEqual(sc.parseTaodonMenuCustomId("tdv:111:3:"), { buyerId: "111", quantity: 3, couponCode: "", productId: null });
  assert.strictEqual(sc.parseTaodonMenuCustomId("tdv:"), null);
  assert.strictEqual(sc.parseTaodonMenuCustomId("xyz:1:2"), null);
  console.log("PASS taodon: customId menu gói mang productId + parse 2 chiều (kể cả menu cũ)");

  // Menu dựng từ sản phẩm: chỉ gói của ĐÚNG sản phẩm đó, đúng thứ tự.
  const prodA: any = {
    id: "prodA", name: "Sản phẩm A", description: null, categoryName: null,
    variants: [
      { id: "varA1", name: "Gói A1", priceVnd: 50_000n, available: 3 },
      { id: "varA2", name: "Gói A2", priceVnd: 80_000n, available: 2 },
    ],
  };
  const rowJson: any = sc.buildTaodonVariantMenuRow(prodA, cid).toJSON();
  const menuJson = rowJson.components[0];
  assert.strictEqual(menuJson.custom_id, cid);
  assert.deepStrictEqual(menuJson.options.map((o: any) => o.value), ["varA1", "varA2"]);
  console.log("PASS taodon: menu gói liệt kê đúng các gói của sản phẩm đã chọn");

  // Resolve gói: chọn gói THỨ 2 -> đúng gói thứ 2 (không rơi về gói đầu);
  // gói của sản phẩm khác -> null (handler từ chối, không tạo đơn).
  assert.strictEqual(sc.resolveTaodonVariant(prodA, "varA2")?.id, "varA2");
  assert.strictEqual(sc.resolveTaodonVariant(prodA, "varA1")?.id, "varA1");
  assert.strictEqual(sc.resolveTaodonVariant(prodA, "varB1"), null);
  console.log("PASS taodon: resolve gói — gói thứ 2 ra đúng gói thứ 2, gói lạ bị loại");

  // --- Luồng menu THẬT qua handleShopInteraction + DB test (SKIP khi không có DB test) ---
  await menuFlowDbTests();

  console.log("ALL PASS taodon");
}

/** Luồng /taodon end-to-end bằng interaction giả + DB test local:
 *  lệnh -> reply chứa menu tdv: (customId mang productId, options =
 *  gói của sản phẩm) -> chọn gói THỨ 2 -> đơn tạo ra mang ĐÚNG gói
 *  thứ 2; chọn gói của sản phẩm KHÁC -> bị từ chối, không có đơn.
 *  DB test không với tới được (vd chạy trên VPS) -> SKIP rõ ràng. */
async function menuFlowDbTests(): Promise<void> {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();
  let reachable = false;
  try {
    await Promise.race([
      db.$queryRaw`SELECT 1`,
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 5000)),
    ]);
    reachable = true;
  } catch { reachable = false; }
  if (!reachable) {
    console.log("SKIP taodon: không với tới DB test local (puni_test:5433) — bỏ qua luồng menu DB");
    await db.$disconnect().catch(() => {});
    return;
  }
  const sc = await import("../src/lib/shop-commands");
  const { encryptSecret } = await import("../src/lib/secret-box");
  const { PAY_KEYS } = await import("../src/lib/pay-config");

  const BUYER = "990000000000000401";
  const GUILD = "1505404647924564091";
  const seededPayKeys: string[] = [];
  let catId = "", prodAId = "", prodBId = "", varA1 = "", varA2 = "", varB1 = "";
  try {
    // Cổng thanh toán test (như purchase.test.ts) — createPendingOrder fail-closed khi cổng chưa sẵn sàng.
    const payRows: [string, string][] = [
      [PAY_KEYS.enabled, "1"], [PAY_KEYS.provider, "SePay"], [PAY_KEYS.bankCode, "MB"],
      [PAY_KEYS.bankAccount, "0123456789"], [PAY_KEYS.bankHolder, "PUNI STORE"], [PAY_KEYS.sessionMinutes, "15"],
    ];
    for (const [key, value] of payRows) {
      seededPayKeys.push(key);
      await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
    const cat = await db.category.create({ data: { name: "Fixture Menu", slug: `fixture-menu-${Date.now()}` } });
    catId = cat.id;
    const prodA = await db.product.create({ data: { name: "Sản phẩm Menu A", slug: `fixture-menu-a-${Date.now()}`, categoryId: cat.id } });
    prodAId = prodA.id;
    const vA1 = await db.variant.create({ data: { productId: prodA.id, name: "Gói A1", priceVnd: 50_000n } });
    varA1 = vA1.id;
    const vA2 = await db.variant.create({ data: { productId: prodA.id, name: "Gói A2", priceVnd: 80_000n } });
    varA2 = vA2.id;
    const prodB = await db.product.create({ data: { name: "Sản phẩm Menu B", slug: `fixture-menu-b-${Date.now()}`, categoryId: cat.id } });
    prodBId = prodB.id;
    const vB1 = await db.variant.create({ data: { productId: prodB.id, name: "Gói B1", priceVnd: 60_000n } });
    varB1 = vB1.id;
    for (const [vid, keys] of [[varA1, ["FK-A1"]], [varA2, ["FK-A2a", "FK-A2b"]], [varB1, ["FK-B1"]]] as const) {
      for (const k of keys) await db.stockItem.create({ data: { variantId: vid, dataEnc: encryptSecret(k) } });
    }

    const staffPerms = { has: () => true };
    // Bước 1: lệnh /taodon -> reply PHẢI chứa menu chọn gói của sản phẩm A.
    let cmdReply: any = null;
    const cmdInteraction: any = {
      isAutocomplete: () => false,
      isChatInputCommand: () => true,
      isStringSelectMenu: () => false,
      isButton: () => false,
      commandName: "taodon",
      guildId: GUILD,
      guild: null,
      member: { roles: [] },
      memberPermissions: staffPerms,
      user: { id: "990000000000000402", tag: "staff#0001" },
      options: {
        getUser: () => ({ id: BUYER, bot: false, username: "khach_menu", globalName: "Khách Menu" }),
        getString: (name: string) => (name === "product" ? prodAId : null),
        getInteger: () => 1,
      },
      reply: async (payload: any) => { cmdReply = payload; },
    };
    const handledCmd = await sc.handleShopInteraction(cmdInteraction);
    assert.strictEqual(handledCmd, true);
    assert.ok(cmdReply?.components?.length === 1, "reply bước 1 phải có đúng 1 hàng component (menu gói)");
    const menu = cmdReply.components[0].toJSON().components[0];
    const parsed = sc.parseTaodonMenuCustomId(menu.custom_id);
    assert.strictEqual(parsed?.productId, prodAId, "customId menu phải mang productId của sản phẩm đã chọn");
    assert.strictEqual(parsed?.buyerId, BUYER);
    assert.deepStrictEqual(menu.options.map((o: any) => o.value), [varA1, varA2], "menu chỉ gồm gói của sản phẩm A");
    console.log("PASS taodon (DB): /taodon -> menu chọn gói tdv: của đúng sản phẩm, customId mang productId");

    const fakeBuyer = {
      id: BUYER, bot: false, username: "khach_menu", globalName: "Khách Menu",
      createDM: async () => ({ send: async () => ({}) }),
    };
    const mkMenuInteraction = (customId: string, values: string[], sink: { edit?: any }) => ({
      isAutocomplete: () => false,
      isChatInputCommand: () => false,
      isStringSelectMenu: () => true,
      isButton: () => false,
      customId,
      values,
      guildId: GUILD,
      guild: null,
      member: { roles: [] },
      memberPermissions: staffPerms,
      user: { id: "990000000000000402", tag: "staff#0001" },
      client: { users: { fetch: async () => fakeBuyer } },
      update: async () => ({}),
      editReply: async (payload: any) => { sink.edit = payload; },
      reply: async () => ({}),
    });

    // Bước 2a: chọn gói THỨ 2 (A2) -> đơn mang đúng A2.
    const sink1: { edit?: any } = {};
    await sc.handleShopInteraction(mkMenuInteraction(menu.custom_id, [varA2], sink1) as any);
    const order = await db.order.findFirst({ where: { userId: BUYER }, include: { items: true }, orderBy: { createdAt: "desc" } });
    assert.ok(order, "chọn gói xong phải có đơn cho khách");
    assert.strictEqual(order!.status, "AWAITING_PAYMENT");
    assert.strictEqual(order!.items[0]?.variantName, "Gói A2", "đơn phải mang gói THỨ 2 đã chọn, không phải gói đầu");
    assert.strictEqual(order!.totalVnd, 80_000n, "tổng tiền theo giá gói A2");
    assert.ok(String(sink1.edit?.content || "").includes("Gói A2"), "tin xác nhận cho staff nêu đúng gói A2");
    console.log("PASS taodon (DB): chọn gói thứ 2 -> đơn AWAITING_PAYMENT mang đúng gói thứ 2 + giá của nó");

    // Bước 2b: gói của sản phẩm B trong menu của A -> TỪ CHỐI, không thêm đơn.
    const before = await db.order.count({ where: { userId: BUYER } });
    const sink2: { edit?: any } = {};
    await sc.handleShopInteraction(mkMenuInteraction(menu.custom_id, [varB1], sink2) as any);
    const after = await db.order.count({ where: { userId: BUYER } });
    assert.strictEqual(after, before, "gói sai sản phẩm không được tạo thêm đơn");
    assert.ok(String(sink2.edit?.content || "").includes("không thuộc sản phẩm"), "tin từ chối nêu rõ gói không thuộc sản phẩm");
    console.log("PASS taodon (DB): gói của sản phẩm khác -> từ chối fail-closed, không tạo đơn");
  } finally {
    // Dọn fixture (kể cả khi assert fail).
    await db.orderItem.deleteMany({ where: { order: { userId: BUYER } } }).catch(() => {});
    await db.order.deleteMany({ where: { userId: BUYER } }).catch(() => {});
    await db.stockItem.deleteMany({ where: { variantId: { in: [varA1, varA2, varB1].filter(Boolean) } } }).catch(() => {});
    await db.variant.deleteMany({ where: { id: { in: [varA1, varA2, varB1].filter(Boolean) } } }).catch(() => {});
    await db.product.deleteMany({ where: { id: { in: [prodAId, prodBId].filter(Boolean) } } }).catch(() => {});
    if (catId) await db.category.deleteMany({ where: { id: catId } }).catch(() => {});
    await db.discordUser.deleteMany({ where: { id: BUYER } }).catch(() => {});
    if (seededPayKeys.length) await db.setting.deleteMany({ where: { key: { in: seededPayKeys } } }).catch(() => {});
    await db.$disconnect().catch(() => {});
  }
}

main().catch((e) => {
  console.error("FAIL taodon", e);
  process.exit(1);
});
