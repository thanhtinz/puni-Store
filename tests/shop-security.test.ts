import * as assert from "node:assert/strict";
import { canLookUpForeignOrder, normalizeOrderCode, orderStatusViewer, parseShopStaffRoleIds, shopStaffAllowed, shopStaffRolesKey, taodonStaffAllowed } from "../src/lib/shop-security";
import { formatOrderStatusView } from "../src/lib/shop-order-view";

const base = {
  guildId: "guild-1",
  isAdminPerm: false,
  isManageGuildPerm: false,
  memberRoleIds: [] as string[],
  staffRoleIds: ["staff", "manager"] as string[],
};

assert.equal(shopStaffAllowed({ ...base, isAdminPerm: true }), true);
assert.equal(shopStaffAllowed({ ...base, isManageGuildPerm: true }), true);
assert.equal(shopStaffAllowed({ ...base, memberRoleIds: ["customer", "manager"] }), true);
assert.equal(shopStaffAllowed({ ...base, memberRoleIds: ["customer"] }), false);
assert.equal(shopStaffAllowed({ ...base, staffRoleIds: null, memberRoleIds: ["staff"] }), false);
assert.equal(shopStaffAllowed({ ...base, guildId: null, isAdminPerm: true }), false);
assert.equal(shopStaffAllowed({ ...base, guildId: "", isManageGuildPerm: true }), false);
assert.equal(taodonStaffAllowed({ ...base, guildId: null, isAdminPerm: true }), false);
assert.equal(taodonStaffAllowed({ ...base, guildId: undefined, isManageGuildPerm: true }), false);
assert.equal(taodonStaffAllowed({ ...base, guildId: "guild-1", memberRoleIds: ["staff"] }), true);
assert.equal(canLookUpForeignOrder(false, false), false);
assert.equal(canLookUpForeignOrder(true, false), true);
assert.equal(canLookUpForeignOrder(true, true), false);
assert.equal(normalizeOrderCode(" puni100013 "), "PUNI100013");
assert.equal(normalizeOrderCode("PUNI-100013"), "PUNI-100013");
assert.equal(normalizeOrderCode("bad code"), null);
assert.equal(normalizeOrderCode("x".repeat(41)), null);
assert.equal(orderStatusViewer({ requesterId: "owner", ownerId: "owner", isStaff: false }), "owner");
assert.equal(orderStatusViewer({ requesterId: "staff", ownerId: "owner", isStaff: true }), "staff");
assert.equal(orderStatusViewer({ requesterId: "other", ownerId: "owner", isStaff: false }), null);
assert.deepEqual(parseShopStaffRoleIds('["11111","22222","11111"]'), ["11111", "22222"]);
assert.deepEqual(parseShopStaffRoleIds("[]"), []);
assert.equal(parseShopStaffRoleIds("not-json"), null);
assert.equal(parseShopStaffRoleIds('["<@&11111>"]'), null);
assert.equal(shopStaffRolesKey("guild-1"), "shop_staff_roles:guild-1");
const orderFixture = {
  code: "PUNI100013",
  status: "DELIVERED",
  totalVnd: 12220n,
  items: [{ productName: "Premium", variantName: "1 tháng", quantity: 1 }],
  deliveryData: "SENSITIVE_FIXTURE_MUST_NOT_APPEAR",
};
const view = formatOrderStatusView(orderFixture);
assert.match(view, /DELIVERED/);
assert.match(view, /Premium/);
assert.doesNotMatch(view, /SENSITIVE_FIXTURE/);

console.log("PASS shop-security: server context, configured staff roles and foreign-order lookup are fail-closed");
