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
import * as assert from "assert";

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

  console.log("ALL PASS taodon");
}

main().catch((e) => {
  console.error("FAIL taodon", e);
  process.exit(1);
});
