import "./test-bootstrap";
/* Test Khu ADMIN trong Mini App Discord (Phase A — 2026-11-28):
 *  1. Tầng quyền: route admin không phiên → 403; token phiên của ID
 *     NGOÀI allowlist → 403; admin phụ (allowlist) vào được; super
 *     (hard-code, không cần allowlist) vào được + isSuper=true;
 *     /api/activity/me kèm isAdmin/isSuper đúng theo allowlist.
 *  2. Validate thuần: parseDashAdmins rác → rỗng (super vẫn qua);
 *     slug hợp lệ/không hợp lệ; merge providerOverride KHÔNG mất
 *     khoá cũ ở cả dạng mảng lẫn object; nội dung giao trống → lỗi.
 *  3. Nghiệp vụ ghi: danh mục (trùng slug → lỗi), sản phẩm tay +
 *     gói (giá chuỗi đô → cent qua parseUsd), nhập kho AUTO_STOCK
 *     khử trùng, trang trí: chặn sửa ở khu Premium + override gộp
 *     khoá, toggle gói.
 *  4. Guard đơn: giao thiếu nội dung → lỗi; giao đúng → DELIVERED;
 *     đổi sang REFUNDED → lỗi (không có đường huỷ/hoàn ở đây); sang
 *     COMPLETED mà không có nội dung giao → lỗi.
 *  5. Audit: thao tác của admin phụ ghi AuditLog role ACTIVITY_ADMIN
 *     với actor discord:<id>.
 *  6. Phase B1 (khu Cấu hình — CHỈ super-admin): route config admin
 *     phụ/không phiên → 403, super → qua; lib kiểm lại isSuper;
 *     access add/remove (ID rác, thêm super, trùng, xoá super, tự
 *     xoá) + audit ACTIVITY_SUPER; bot config whitelist (khoá lạ →
 *     lỗi, không ghi settings; 1 ô sai → không ghi gì); resend board
 *     xoá hash GIỮ msgId; payments secret để trống = giữ nguyên,
 *     GET không lộ giá trị secret, Boltcoin Discord validate mạng/URL.
 *  7. Sửa tên + xoá danh mục shop (Tín lệnh 2026-11-28): đổi tên giữ
 *     nguyên slug; tên trống/quá dài/trùng tên → lỗi; xoá gỡ gắn sản
 *     phẩm (categoryId = null, không xoá sản phẩm/gói); bộ sưu tập
 *     từ nguồn chặn cả sửa tên lẫn xoá.
 *  12. Xoá + nhân bản sản phẩm/gói (Tín lệnh 2026-11-28): gói/sản
 *     phẩm đã có đơn → chặn xoá cứng; chưa đơn → xoá thật + audit;
 *     sản phẩm đồng bộ → xoá kiểu sync-detached (tắt bán + tắt gói
 *     + syncEnabled=false), gói nguồn chặn xoá/nhân bản; nhân bản
 *     tạo bản sao TẮT bán (sản phẩm kèm gói, slug -copy); route
 *     xoá không phiên → 403.
 *  18. Ảnh sản phẩm tải lên (Tín lệnh 2026-11-28): chữ ký file
 *     PNG/JPG/WebP + trần 1MB ở lib product-image; route upload
 *     không phiên → 403, file không phải ảnh/quá cỡ → 400, PNG →
 *     200 + URL /api/activity/pimg/<hex>; route phục vụ ảnh 200
 *     image/png, tên lạ → 404; saveActivityProduct với imageUrl
 *     tải lên → DB khớp cả imageUrl lẫn images JSON; link ngoài
 *     cũ vẫn lưu (tương thích ngược); imageUrl lạ → lỗi; null →
 *     xoá sạch ảnh.
 * Chạy: npx tsx scripts/test-activity-admin.ts (cần DB đã push). */
import { NextRequest } from "next/server";
import { existsSync, readFileSync } from "node:fs";
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import { DASH_SUPER_ADMIN_ID, parseDashAdmins, dashAccessFor } from "../src/lib/discord-dash";
import { signActivityToken, getBotDisplayName } from "../src/lib/discord-activity";
import { computeCartPayable } from "../src/lib/purchase";
import {
  addActivityAccessAdmin,
  changeActivityOrderStatus,
  deliverActivityOrder,
  getActivityPaymentsConfig,
  getActivityStats,
  collectionSourceLabel,
  importActivityStock,
  isCollectionCategorySlug,
  isOrphanApiProduct,
  isValidSlug,
  listActivityAccess,
  listActivityCategories,
  listActivityCollections,
  listActivityProducts,
  mergeProviderOverrideKeys,
  normalizeDashAdminId,
  planPaymentsWrites,
  productScopeWhere,
  providerOverrideKeys,
  removeActivityAccessAdmin,
  saveActivityCategory,
  saveActivityDecorOverride,
  saveActivityPaymentsConfig,
  saveActivityProduct,
  saveActivityVariant,
  deleteActivityCategory,
  deleteActivityProduct,
  deleteActivityVariant,
  duplicateActivityProduct,
  duplicateActivityVariant,
  saveActivityDiscordCode,
  toggleActivityDiscordCode,
  deleteActivityDiscordCode,
  listActivityDiscordCodes,
  listActivityDiscordCodeUsage,
  listActivityRankUsers,
  listActivityResellerHistory,
  upsertActivityReseller,
  removeActivityReseller,
  renameActivityCategory,
  getActivityProduct,
  toggleActivityCategory,
  toggleActivityProduct,
  toggleActivityVariant,
  validateDeliveryContent,
  type ActivityAdmin,
} from "../src/lib/activity-admin";
import { GET as cfgAccessGET } from "../src/app/api/activity/admin/config/access/route";
import { GET as cfgPayGET } from "../src/app/api/activity/admin/config/payments/route";
import { GET as adminMeGET } from "../src/app/api/activity/admin/me/route";
import { GET as statsGET } from "../src/app/api/activity/admin/stats/route";
import { GET as productsGET } from "../src/app/api/activity/admin/products/route";
import { GET as paymentsGET } from "../src/app/api/activity/admin/payments/route";
import { POST as deliverPOST } from "../src/app/api/activity/admin/order/deliver/route";
import { POST as prodDeletePOST } from "../src/app/api/activity/admin/product/delete/route";
import { POST as varDeletePOST } from "../src/app/api/activity/admin/variant/delete/route";
import { GET as meGET } from "../src/app/api/activity/me/route";
import {
  createActivityDecorOrder,
  createActivityOrder,
  discordAvatarUrl,
  listActivityDecorCatalog,
  listActivityDecorCollections,
  listActivityDecorSellable,
  listActivitySellableProducts,
  mapGuildMember,
  resolveActivityCustomer,
  searchActivityGuildMembers,
} from "../src/lib/activity-admin";
import { POST as orderCreatePOST } from "../src/app/api/activity/admin/order/create/route";
import { GET as decorCatalogGET } from "../src/app/api/activity/admin/decor-catalog/route";
import { GET as memberSearchGET } from "../src/app/api/activity/admin/members/search/route";
import {
  deleteActivitySticky,
  listActivityStickies,
  planStickySave,
  saveActivitySticky,
  toggleActivitySticky,
} from "../src/lib/activity-admin";
import { parseStickies, stickyIsActive } from "../src/lib/discord-sticky";
import { POST as stickySavePOST } from "../src/app/api/activity/admin/sticky/save/route";
import {
  createActivityGiveaway,
  endActivityGiveaway,
  listActivityGiveawayParticipants,
  listActivityGiveaways,
  rerollActivityGiveaway,
} from "../src/lib/activity-admin";
import { createGiveawayRecord, getGiveawayById, updateGiveaway } from "../src/lib/discord-giveaway";
import { POST as giveawayCreatePOST } from "../src/app/api/activity/admin/giveaway/create/route";
import {
  createActivityModRequest,
} from "../src/lib/activity-admin";
import {
  executeModRequest,
  planModRequest,
  runDueModRequests,
  type ModChannelHandle,
  type ModClientAdapter,
} from "../src/lib/discord-mod-requests";
import { POST as modRequestCreatePOST } from "../src/app/api/activity/admin/modrequest/create/route";
import { cancelActivityOrder } from "../src/lib/activity-admin";
import { claimOrderGateway } from "../src/lib/discord-pay-choice";
import { POST as orderCancelPOST } from "../src/app/api/activity/admin/order/cancel/route";
import {
  PRODUCT_IMAGE_MAX_BYTES,
  isProductImageUrl,
  readProductImage,
  saveProductImage,
  sniffProductImageType,
} from "../src/lib/product-image";
import { POST as productImageUploadPOST } from "../src/app/api/activity/admin/product/image/route";
import { POST as productsPOST } from "../src/app/api/activity/admin/products/route";
import { POST as variantPOST } from "../src/app/api/activity/admin/variant/route";
import { POST as stockPOST } from "../src/app/api/activity/admin/stock/route";
import { POST as puniProductPOST } from "../src/app/api/activity/admin/puni-store/product/route";
import { GET as overviewGET } from "../src/app/api/activity/admin/products-overview/route";
import { GET as productImageGET } from "../src/app/api/activity/pimg/[name]/route";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join as pathJoin } from "path";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const SUB_ID = "555666777888999000";
const OUTSIDER_ID = "999000111222333444";
const subAdmin: ActivityAdmin = { discordId: SUB_ID, username: "sub-admin", isSuper: false };
const superAdmin: ActivityAdmin = { discordId: DASH_SUPER_ADMIN_ID, username: "super", isSuper: true };

function req(path: string, token?: string, init: { method?: string; body?: string } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method: init.method,
    body: init.body,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
}

async function main() {
  // Dọn fixture actadm-* còn sót từ lần chạy trước (chạy lại được).
  await prisma.premiumOrder.deleteMany({ where: { code: { startsWith: "PREACTADM" } } });
  await prisma.premiumStock.deleteMany({ where: { variant: { product: { slug: { startsWith: "actadm-" } } } } });
  await prisma.premiumVariant.deleteMany({ where: { product: { slug: { startsWith: "actadm-" } } } });
  await prisma.premiumProduct.deleteMany({ where: { slug: { startsWith: "actadm-" } } });
  await prisma.premiumCategory.deleteMany({ where: { slug: { in: ["actadm-cat", "actadm-cat2", "actadm-del", "actadm-del-cat", "cc-actadm-col", "ss-actadm-col", "ss-actadm-col2"] } } });
  await prisma.provider.deleteMany({ where: { name: { in: ["ActAdm Source", "ActAdm Del Source"] } } });
  await prisma.user.deleteMany({ where: { username: "actadm_buyer" } });

  const origAdmins = (await getSettings()).discord_dash_admins;
  const origSecret = (await getSettings()).discord_dash_oauth_secret;
  await setSetting("discord_dash_oauth_secret", "test-secret-not-real");
  const km = `${process.env.APP_ENC_KEY || ""}|test-secret-not-real`;
  const subTok = signActivityToken({ id: SUB_ID, name: "sub-admin" }, km);
  const superTok = signActivityToken({ id: DASH_SUPER_ADMIN_ID, name: "super" }, km);
  const outsiderTok = signActivityToken({ id: OUTSIDER_ID, name: "outsider" }, km);

  /* 1. Validate thuần + allowlist rác */
  check("1a parse rác → rỗng", parseDashAdmins("khong phai json").length === 0 && parseDashAdmins(null).length === 0 && parseDashAdmins('{"a":1}').length === 0);
  check("1b super vẫn qua khi allowlist rác", dashAccessFor(parseDashAdmins("rac"), DASH_SUPER_ADMIN_ID).allowed === true);
  check("1c ngoài allowlist bị chặn", dashAccessFor(parseDashAdmins("[]"), OUTSIDER_ID).allowed === false);
  check("1d slug đúng", isValidSlug("capcut-pro") && isValidSlug("a1"));
  check("1e slug sai", !isValidSlug("CapCut") && !isValidSlug("-abc") && !isValidSlug("abc-") && !isValidSlug("a--b") && !isValidSlug("") && !isValidSlug("a b"));
  const mergedArr = mergeProviderOverrideKeys('["platform","region"]', ["name"]);
  check("1j merge mảng giữ khoá cũ", JSON.stringify(providerOverrideKeys(mergedArr)) === JSON.stringify(["platform", "region", "name"]), mergedArr);
  const mergedObj = mergeProviderOverrideKeys('{"platform":"Steam"}', ["description"]);
  const parsedObj = JSON.parse(mergedObj);
  check("1k merge object giữ khoá + giá trị cũ", parsedObj.platform === "Steam" && "description" in parsedObj, mergedObj);
  check("1l merge từ null", providerOverrideKeys(mergeProviderOverrideKeys(null, ["name"])).join() === "name");
  check("1m nội dung giao trống → lỗi", validateDeliveryContent("   ").ok === false);
  check("1n nội dung giao quá dài → lỗi", validateDeliveryContent("x".repeat(8001)).ok === false);
  check("1o nội dung giao đúng", validateDeliveryContent("  acc: a@b.c  ").ok === true);

  /* 2. Tầng quyền ở route (allowlist CHƯA có admin phụ) */
  await setSetting("discord_dash_admins", "[]");
  let res = await statsGET(req("/api/activity/admin/stats"));
  check("2a không phiên → 403", res.status === 403, res.status);
  res = await statsGET(req("/api/activity/admin/stats", outsiderTok));
  check("2b ngoài allowlist → 403", res.status === 403, res.status);
  res = await statsGET(req("/api/activity/admin/stats", subTok));
  check("2c chưa có trong allowlist → 403", res.status === 403, res.status);
  res = await statsGET(req("/api/activity/admin/stats", superTok));
  check("2d super (không cần allowlist) → 200", res.status === 200, res.status);

  await setSetting("discord_dash_admins", JSON.stringify([{ id: SUB_ID, addedBy: DASH_SUPER_ADMIN_ID, addedAt: new Date().toISOString(), lastLoginAt: null }]));
  res = await statsGET(req("/api/activity/admin/stats", subTok));
  check("2e admin phụ trong allowlist → 200", res.status === 200, res.status);
  res = await adminMeGET(req("/api/activity/admin/me", subTok));
  let body: any = await res.json();
  check("2f admin/me admin phụ", res.status === 200 && body.isAdmin === true && body.isSuper === false, body);
  res = await adminMeGET(req("/api/activity/admin/me", superTok));
  body = await res.json();
  check("2g admin/me super", res.status === 200 && body.isSuper === true, body);
  res = await meGET(req("/api/activity/me", subTok));
  body = await res.json();
  check("2h /me kèm isAdmin=true cho admin phụ", res.status === 200 && body.profile.isAdmin === true && body.profile.isSuper === false, body.profile);
  res = await meGET(req("/api/activity/me", outsiderTok));
  body = await res.json();
  check("2i /me isAdmin=false cho khách thường", res.status === 200 && body.profile.isAdmin === false, body.profile);
  res = await paymentsGET(req("/api/activity/admin/payments", subTok));
  body = await res.json();
  check("2j payments chỉ xem → 200 + mảng", res.status === 200 && Array.isArray(body.deposits?.rows) && Array.isArray(body.transactions), res.status);

  /* 3. Danh mục + sản phẩm tay + gói + kho */
  const cat = await saveActivityCategory(subAdmin, { name: "ActAdm Cat", slug: "actadm-cat", sort: 1, active: true });
  check("3a tạo danh mục", cat.ok === true, cat);
  const catDup = await saveActivityCategory(subAdmin, { name: "Trùng", slug: "actadm-cat" });
  check("3b trùng slug danh mục → lỗi", catDup.ok === false);
  const catBad = await saveActivityCategory(subAdmin, { name: "X", slug: "Slug Sai!" });
  check("3c slug danh mục sai → lỗi", catBad.ok === false);
  const catId = cat.ok ? cat.data.id : 0;

  const prod = await saveActivityProduct(subAdmin, {
    name: "ActAdm Manual", slug: "actadm-manual", categoryId: catId, fulfillment: "MANUAL", active: true,
  });
  check("3d tạo sản phẩm tay", prod.ok === true, prod);
  const prodId = prod.ok ? prod.data.id : 0;
  const prodDup = await saveActivityProduct(subAdmin, { name: "Trùng", slug: "actadm-manual", categoryId: catId, fulfillment: "MANUAL" });
  check("3e trùng slug sản phẩm → lỗi", prodDup.ok === false);

  const variant = await saveActivityVariant(subAdmin, { productId: prodId, name: "1 tháng", price: "12.340", cost: "5.000", warrantyDays: 30, active: true }); // GĐ3: chuỗi VNĐ có chấm nghìn
  check("3g tạo gói", variant.ok === true, variant);
  const variantId = variant.ok ? variant.data.id : 0;
  const vRow = await prisma.premiumVariant.findUnique({ where: { id: variantId } });
  check("3h giá chuỗi VNĐ → số nguyên (parseVnd)", vRow?.price === 12340 && vRow?.cost === 5000, vRow && { price: vRow.price, cost: vRow.cost });
  const variantBad = await saveActivityVariant(subAdmin, { productId: prodId, name: "Hỏng", price: "0" });
  check("3i giá 0 → lỗi", variantBad.ok === false);

  // Bỏ giá vốn khỏi bề mặt quản trị (Tín 2026-11-28): form không còn
  // gửi cost — sửa gói THIẾU cost phải GIỮ NGUYÊN cost đã lưu (dữ
  // liệu inert, không viết lại), tạo gói thiếu cost -> cost = 0.
  const variantNoCost = await saveActivityVariant(subAdmin, { id: variantId, productId: prodId, name: "1 tháng", price: "13.000", warrantyDays: 30, active: true });
  check("3i2 sửa gói không gửi cost → vẫn lưu được", variantNoCost.ok === true, variantNoCost);
  const vRowKeep = await prisma.premiumVariant.findUnique({ where: { id: variantId } });
  check("3i3 sửa thiếu cost → giữ nguyên cost cũ 5000", vRowKeep?.cost === 5000 && vRowKeep?.price === 13000, vRowKeep && { price: vRowKeep.price, cost: vRowKeep.cost });
  const variantFreshNoCost = await saveActivityVariant(subAdmin, { productId: prodId, name: "2 tháng", price: "20.000", active: true });
  const vFreshRow = variantFreshNoCost.ok ? await prisma.premiumVariant.findUnique({ where: { id: variantFreshNoCost.data.id } }) : null;
  check("3i4 tạo gói không gửi cost → cost = 0", variantFreshNoCost.ok === true && vFreshRow?.cost === 0, vFreshRow && { cost: vFreshRow.cost });

  // Luật giao hàng 2026-11-28: Premium chỉ GIAO TAY — tạo sản phẩm
  // tay kiểu AUTO_STOCK qua Mini App admin bị chặn; fixture kho
  // AUTO_STOCK (di sản) tạo thẳng bằng Prisma để kiểm import kho.
  const stockProdReject = await saveActivityProduct(subAdmin, { name: "ActAdm Stock", slug: "actadm-stock", categoryId: catId, fulfillment: "AUTO_STOCK", active: true });
  check("3j0 tạo sản phẩm tay AUTO_STOCK → lỗi (Premium chỉ giao tay)", stockProdReject.ok === false, stockProdReject);
  const stockProdRow = await prisma.premiumProduct.create({
    data: { name: "ActAdm Stock", slug: "actadm-stock", categoryId: catId, fulfillment: "AUTO_STOCK", providerId: null, active: true, color: "#3178fc" },
  });
  const stockProdId = stockProdRow.id;
  const stockVar = await saveActivityVariant(subAdmin, { productId: stockProdId, name: "Key", price: "3.50", active: true });
  const stockVarId = stockVar.ok ? stockVar.data.id : 0;
  const imp1 = await importActivityStock(subAdmin, stockVarId, "key-1\nkey-2\nkey-1\nkey-3");
  check("3j nhập kho khử trùng trong lô", imp1.ok && imp1.data.created === 3 && imp1.data.skipped === 1, imp1);
  const imp2 = await importActivityStock(subAdmin, stockVarId, "key-1\nkey-4");
  check("3k nhập kho khử trùng với kho cũ", imp2.ok && imp2.data.created === 1 && imp2.data.skipped === 1, imp2);
  const impManual = await importActivityStock(subAdmin, variantId, "key-x");
  check("3l nhập kho cho gói MANUAL → lỗi", impManual.ok === false);

  /* 3+. Rà quản lý sản phẩm & giá gói (Tín 2026-11-28): sửa sản phẩm,
   * sửa GIÁ gói, tắt/bật gói, tắt/bật sản phẩm; và kiểm chứng xoá
   * "trường tuỳ chỉnh": DTO không còn customFields + đơn Discord chạy
   * trơn không cần trường tuỳ chỉnh. */
  const prodEdit = await saveActivityProduct(subAdmin, { id: prodId, name: "ActAdm Manual Đã Sửa", slug: "actadm-manual", categoryId: catId, fulfillment: "MANUAL", active: true });
  check("3m sửa sản phẩm (giữ id)", prodEdit.ok === true, prodEdit);
  const prodAfterEdit = await prisma.premiumProduct.findUnique({ where: { id: prodId } });
  check("3m2 tên sản phẩm đã đổi trong DB", prodAfterEdit?.name === "ActAdm Manual Đã Sửa", prodAfterEdit?.name);
  const varEdit = await saveActivityVariant(subAdmin, { id: variantId, productId: prodId, name: "1 tháng", price: "20.000", warrantyDays: 45, active: true });
  check("3n sửa gói + đổi giá", varEdit.ok === true, varEdit);
  const vRow2 = await prisma.premiumVariant.findUnique({ where: { id: variantId } });
  check("3n2 giá gói mới trong DB = 20.000đ + bảo hành 45 ngày", vRow2?.price === 20000 && vRow2?.warrantyDays === 45, vRow2 && { price: vRow2.price, warrantyDays: vRow2.warrantyDays });
  const tgOff = await toggleActivityVariant(subAdmin, variantId, false);
  check("3o tắt gói", tgOff.ok === true && tgOff.data.active === false, tgOff);
  const tgOn = await toggleActivityVariant(subAdmin, variantId, true);
  check("3o2 bật lại gói", tgOn.ok === true && tgOn.data.active === true, tgOn);
  const tpOff = await toggleActivityProduct(subAdmin, prodId, false);
  check("3p tắt sản phẩm", tpOff.ok === true && tpOff.data.active === false, tpOff);
  const tpOn = await toggleActivityProduct(subAdmin, prodId, true);
  check("3p2 bật lại sản phẩm", tpOn.ok === true && tpOn.data.active === true, tpOn);
  const dto = await getActivityProduct(prodId);
  check("3q DTO sản phẩm KHÔNG còn customFields", !!dto && !("customFields" in (dto as any)) && (dto as any).variants.every((v: any) => !("customFields" in v)), dto && Object.keys(dto as any));
  const { createDiscordWalletOrder, getOrCreateDiscordUser } = await import("../src/lib/discord-shop");
  const walletUser = await getOrCreateDiscordUser("777001", "actadm-buyer");
  await prisma.user.update({ where: { id: walletUser.id }, data: { balance: 100000 } });
  const walletOrder = await createDiscordWalletOrder({ discordId: "777001", discordName: "actadm-buyer", variantId, qty: 1 });
  check("3r đơn Discord (ví) chạy trơn KHÔNG cần trường tuỳ chỉnh", !!walletOrder?.code && walletOrder.buyerInfo == null, walletOrder && { code: walletOrder.code, buyerInfo: walletOrder.buyerInfo });

  /* 4. Trang trí: override + chặn sửa chéo */
  const provider = await prisma.provider.create({
    data: { name: "ActAdm Source", apiUrl: "https://example.invalid/api", apiKey: "test", driver: "STANDARD" },
  });
  const decor = await prisma.premiumProduct.create({
    data: {
      categoryId: catId, name: "Decor Gốc", slug: "actadm-decor", fulfillment: "API",
      providerId: provider.id, providerProductId: "decor-1", providerOverride: '["platform"]', active: true,
    },
  });
  const decorVar = await prisma.premiumVariant.create({ data: { productId: decor.id, name: "Decor Gói", price: 999, active: true } });
  const crossEdit = await saveActivityProduct(subAdmin, { id: decor.id, name: "Lén sửa", slug: "actadm-decor", categoryId: catId, fulfillment: "MANUAL" });
  check("4a sản phẩm nguồn sửa ở khu Premium → lỗi", crossEdit.ok === false);
  const ovr = await saveActivityDecorOverride(subAdmin, decor.id, { name: "Decor Tên Mới", description: "Mô tả admin đặt" });
  check("4b override tên/mô tả", ovr.ok === true, ovr);
  const decorAfter = await prisma.premiumProduct.findUnique({ where: { id: decor.id } });
  check("4c override giữ khoá cũ + thêm khoá mới",
    decorAfter?.name === "Decor Tên Mới" && decorAfter?.description === "Mô tả admin đặt" &&
    JSON.stringify(providerOverrideKeys(decorAfter?.providerOverride)) === JSON.stringify(["platform", "name", "description"]),
    decorAfter?.providerOverride);
  const tg = await toggleActivityVariant(subAdmin, decorVar.id, false);
  check("4d tắt gói trang trí", tg.ok === true && tg.data.active === false, tg);

  res = await productsGET(req("/api/activity/admin/products?scope=decor", subTok));
  body = await res.json();
  check("4e list scope=decor chỉ SP có nguồn", res.status === 200 && body.rows.every((r: any) => r.providerId !== null) && body.rows.some((r: any) => r.id === decor.id), body.rows?.length);
  res = await productsGET(req("/api/activity/admin/products?scope=premium", subTok));
  body = await res.json();
  check("4f list scope=premium chỉ SP tay", res.status === 200 && body.rows.every((r: any) => r.providerId === null) && body.rows.some((r: any) => r.id === prodId), body.rows?.length);
  res = await productsGET(req("/api/activity/admin/products?scope=premium", outsiderTok));
  check("4g list products ngoài allowlist → 403", res.status === 403, res.status);

  /* 5. Đơn hàng: guard giao/đổi trạng thái */
  const buyer = await prisma.user.create({
    data: {
      username: "actadm_buyer", email: "actadm_buyer@example.invalid", passwordHash: "x",
      apiKey: `actadm-${Date.now()}`, depositCode: "ACTADMBUYER", balance: 0,
    },
  });
  const order1 = await prisma.premiumOrder.create({
    data: { code: "PREACTADM1", userId: buyer.id, variantId, quantity: 1, total: 1234, status: "PAID", source: "DISCORD", discordUserId: SUB_ID },
  });
  const deliverEmpty = await deliverActivityOrder(subAdmin, order1.id, "   ");
  check("5a giao thiếu nội dung → lỗi", deliverEmpty.ok === false, deliverEmpty);
  const deliverRouteEmpty = await deliverPOST(req("/api/activity/admin/order/deliver", subTok, {
    method: "POST", body: JSON.stringify({ orderId: order1.id, content: "" }),
  }));
  check("5b route giao thiếu nội dung → 400", deliverRouteEmpty.status === 400, deliverRouteEmpty.status);
  const deliverNoAuth = await deliverPOST(req("/api/activity/admin/order/deliver", undefined, {
    method: "POST", body: JSON.stringify({ orderId: order1.id, content: "x" }),
  }));
  check("5c route giao không phiên → 403", deliverNoAuth.status === 403, deliverNoAuth.status);
  const deliverOk = await deliverActivityOrder(subAdmin, order1.id, "tai-khoan: demo | pass: demo");
  check("5d giao đúng → DELIVERED", deliverOk.ok === true && deliverOk.data.status === "DELIVERED", deliverOk);
  const order1After = await prisma.premiumOrder.findUnique({ where: { id: order1.id } });
  check("5e DB đã giao + có nội dung", order1After?.status === "DELIVERED" && (order1After?.deliveryData || "").includes("demo"));

  const order2 = await prisma.premiumOrder.create({
    data: { code: "PREACTADM2", userId: buyer.id, variantId, quantity: 1, total: 1234, status: "PAID", source: "DISCORD" },
  });
  const toRefunded = await changeActivityOrderStatus(subAdmin, order2.id, "REFUNDED");
  check("5f đổi sang REFUNDED → lỗi (không có đường hoàn ở đây)", toRefunded.ok === false);
  const toCompletedNoContent = await changeActivityOrderStatus(subAdmin, order2.id, "COMPLETED");
  check("5g sang COMPLETED không nội dung giao → lỗi", toCompletedNoContent.ok === false);
  const toCompleted = await changeActivityOrderStatus(subAdmin, order2.id, "COMPLETED", { deliveryData: "đã nâng cấp xong" });
  check("5h sang COMPLETED kèm nội dung → ok", toCompleted.ok === true && toCompleted.data.status === "COMPLETED", toCompleted);
  const deliverStockOrder = await prisma.premiumOrder.create({
    data: { code: "PREACTADM3", userId: buyer.id, variantId: stockVarId, quantity: 1, total: 350, status: "PAID", source: "DISCORD" },
  });
  const deliverAuto = await deliverActivityOrder(subAdmin, deliverStockOrder.id, "giao tay ne");
  check("5i đơn AUTO_STOCK giao tay → lỗi", deliverAuto.ok === false, deliverAuto);

  /* 6. Thống kê + audit */
  const stats = await getActivityStats();
  check("6a stats có đủ trường", typeof stats.ordersToday === "number" && typeof stats.revenue7d === "number" && stats.premiumActive >= 2 && stats.decorActive >= 1, stats);
  const auditRow = await prisma.auditLog.findFirst({
    where: { actorName: `discord:${SUB_ID}`, action: "activity.order.deliver" },
    orderBy: { id: "desc" },
  });
  check("6b audit ghi role ACTIVITY_ADMIN", auditRow?.role === "ACTIVITY_ADMIN", auditRow?.role);

  /* 7. Phase B1 — khu Cấu hình chỉ super-admin */
  const B1_KEYS = [
    "discord_pay_enabled", "discord_pay_auth_type", "discord_pay_bank_name", "discord_pay_bank_account",
    "discord_pay_bank_holder", "discord_pay_bank_qr", "discord_pay_notify_channel", "discord_pay_secret",
    "discord_pay_api_token", "discord_boltcoin_enabled", "discord_boltcoin_api_key", "discord_boltcoin_webhook_secret",
    "discord_boltcoin_api_url", "discord_boltcoin_network", "discord_bot_enabled", "discord_activity_enabled",
    "discord_guild_id", "discord_ch_orders", "discord_ch_flash", "discord_price_channels",
    "discord_board_resend_pass", "discord_board_resend_cashback", "discord_pass_faq_hash", "discord_rank_hash",
  ];
  const b1Snapshot: Record<string, string> = {};
  {
    const s0 = await getSettings();
    for (const k of B1_KEYS) b1Snapshot[k] = s0[k] ?? "";
  }

  // 7a. Tầng super ở route: admin phụ / không phiên → 403, super → qua.
  res = await cfgAccessGET(req("/api/activity/admin/config/access", subTok));
  check("7a1 access GET admin phụ → 403", res.status === 403, res.status);
  res = await cfgAccessGET(req("/api/activity/admin/config/access"));
  check("7a2 access GET không phiên → 403", res.status === 403, res.status);
  res = await cfgAccessGET(req("/api/activity/admin/config/access", superTok));
  body = await res.json();
  check("7a3 access GET super → 200 + dòng super cố định", res.status === 200 && body.super?.discordId === DASH_SUPER_ADMIN_ID, body.super);
  res = await cfgPayGET(req("/api/activity/admin/config/payments", subTok));
  check("7a7 payments GET admin phụ → 403", res.status === 403, res.status);
  res = await cfgPayGET(req("/api/activity/admin/config/payments"));
  check("7a8 payments GET không phiên → 403", res.status === 403, res.status);

  // 7b. Validate + quy tắc access add/remove (mirror dash).
  check("7b1 ID rác → lỗi", normalizeDashAdminId("abc").ok === false && normalizeDashAdminId("123").ok === false);
  check("7b2 ID đúng → qua", normalizeDashAdminId("111222333444555666").ok === true);
  const NEW_ADMIN_ID = "111222333444555666";
  const addBySub = await addActivityAccessAdmin(subAdmin, NEW_ADMIN_ID);
  check("7b3 lib: admin phụ thêm → lỗi (kiểm isSuper trong lib)", addBySub.ok === false);
  const addGarbage = await addActivityAccessAdmin(superAdmin, "khong-phai-so");
  check("7b4 thêm ID rác → lỗi", addGarbage.ok === false);
  const addSuper = await addActivityAccessAdmin(superAdmin, DASH_SUPER_ADMIN_ID);
  check("7b5 thêm super → lỗi", addSuper.ok === false);
  const addOk = await addActivityAccessAdmin(superAdmin, NEW_ADMIN_ID);
  check("7b6 super thêm admin mới → ok", addOk.ok === true, addOk);
  const addDup = await addActivityAccessAdmin(superAdmin, NEW_ADMIN_ID);
  check("7b7 thêm trùng → lỗi", addDup.ok === false);
  const accessList = await listActivityAccess();
  check("7b8 danh sách có admin mới + super riêng", accessList.admins.some((a) => a.discordId === NEW_ADMIN_ID) && accessList.super.discordId === DASH_SUPER_ADMIN_ID, accessList.admins.length);
  const rmSuper = await removeActivityAccessAdmin(superAdmin, DASH_SUPER_ADMIN_ID);
  check("7b9 xoá super → lỗi", rmSuper.ok === false);
  const selfActor: ActivityAdmin = { discordId: NEW_ADMIN_ID, username: "self", isSuper: true };
  const rmSelf = await removeActivityAccessAdmin(selfActor, NEW_ADMIN_ID);
  check("7b10 tự xoá mình → lỗi", rmSelf.ok === false);
  const rmMissing = await removeActivityAccessAdmin(superAdmin, "222333444555666777");
  check("7b11 xoá ID không có → lỗi", rmMissing.ok === false);
  const rmOk = await removeActivityAccessAdmin(superAdmin, NEW_ADMIN_ID);
  check("7b12 xoá admin phụ → ok", rmOk.ok === true, rmOk);
  const auditSuper = await prisma.auditLog.findFirst({
    where: { actorName: `discord:${DASH_SUPER_ADMIN_ID}`, action: "activity.config.access.add" },
    orderBy: { id: "desc" },
  });
  check("7b13 audit access ghi role ACTIVITY_SUPER", auditSuper?.role === "ACTIVITY_SUPER", auditSuper?.role);

  // 7c. (ĐÃ GỠ ở Phase H: vận hành bot không còn cấu hình trong Mini App —
  // route/lib config/bot đã xoá như đợt ops; cấu hình bot ở web.)

  // 7d. Cổng thanh toán: secret để trống = giữ nguyên, GET không lộ secret.
  check("7d1 plan payments: khoá lạ → lỗi", planPaymentsWrites({ boltcoin_api_key: "x" }).ok === false);
  check("7d2 plan payments: mạng lạ → lỗi", planPaymentsWrites({ discord_boltcoin_network: "DOGE" }).ok === false);
  check("7d3 plan payments: URL rác → lỗi", planPaymentsWrites({ discord_boltcoin_api_url: "khong phai url" }).ok === false);
  check("7d4 plan payments: secret trống → không có trong writes", (() => { const p = planPaymentsWrites({ discord_pay_secret: "", discord_pay_bank_name: "VCB" }); return p.ok && !p.writes.some(([k]) => k === "discord_pay_secret"); })());
  const payBySub = await saveActivityPaymentsConfig(subAdmin, { discord_pay_bank_name: "VCB" });
  check("7d5 lib: admin phụ lưu cổng → lỗi", payBySub.ok === false);
  const paySave1 = await saveActivityPaymentsConfig(superAdmin, { discord_pay_secret: "sepay-secret-b1", discord_pay_bank_name: "VCB" });
  check("7d6 super lưu secret SePay (lib dùng chung web) → ok + báo secretsUpdated", paySave1.ok === true && paySave1.ok && paySave1.data.secretsUpdated.includes("discord_pay_secret"), paySave1);
  check("7d7 secret đã lưu (đọc qua getSettings đã giải mã)", (await getSettings()).discord_pay_secret === "sepay-secret-b1");
  res = await cfgPayGET(req("/api/activity/admin/config/payments", superTok));
  const payGetText = await res.text();
  check("7d8 payments GET super → 200, secretSet=true, KHÔNG lộ giá trị secret", res.status === 200 && payGetText.includes('"secretSet":true') && !payGetText.includes("sepay-secret-b1"), res.status);
  const paySave2 = await saveActivityPaymentsConfig(superAdmin, { discord_pay_bank_name: "TCB", discord_pay_secret: "" });
  check("7d9 lưu secret trống → giữ nguyên secret cũ", paySave2.ok === true && (await getSettings()).discord_pay_secret === "sepay-secret-b1", paySave2);
  const paySave3 = await saveActivityPaymentsConfig(superAdmin, { discord_boltcoin_network: "BSC", discord_boltcoin_api_key: "bp-key-b1", discord_boltcoin_enabled: true });
  check("7d10 lưu Boltcoin Discord (lib) → ok", paySave3.ok === true, paySave3);
  const payCfg = await getActivityPaymentsConfig();
  check("7d11 Boltcoin Discord: network BSC + apiKeySet + URL hiệu lực = mặc định", payCfg.boltcoin.network === "BSC" && payCfg.boltcoin.apiKeySet === true && payCfg.boltcoin.effectiveApiUrl === payCfg.boltcoin.defaultApiUrl && payCfg.boltcoin.enabled === true, payCfg.boltcoin);
  const payBadNet = await saveActivityPaymentsConfig(superAdmin, { discord_boltcoin_network: "DOGE" });
  check("7d12 lib payments mạng lạ → lỗi (fail-closed)", payBadNet.ok === false, payBadNet);

  /* 7d13+. Chọn NHIỀU mạng Boltcoin (Tín lệnh 2026-11-28): khoá danh
   * sách discord_boltcoin_networks + đồng bộ khoá đơn; intent dùng
   * mạng ĐẦU danh sách (API mỗi đơn chỉ nhận 1 mạng — kiểm ở
   * test-gateway-test qua getDiscordBoltcoinConfig). */
  const networksSnap = (await getSettings()).discord_boltcoin_networks ?? "";
  const planList = planPaymentsWrites({ discord_boltcoin_networks: ["TRON", "BSC", "TRON"] });
  check("7d13 plan payments: danh sách mạng (mảng) → writes danh sách khử trùng + khoá đơn = phần tử đầu",
    planList.ok === true && planList.ok && planList.writes.some(([k, v]) => k === "discord_boltcoin_networks" && v === "TRON,BSC") && planList.writes.some(([k, v]) => k === "discord_boltcoin_network" && v === "TRON"), planList);
  const planListStr = planPaymentsWrites({ discord_boltcoin_networks: "bsc, solana" });
  check("7d14 plan payments: danh sách mạng (chuỗi phẩy) → chuẩn hoá hoa + giữ thứ tự",
    planListStr.ok === true && planListStr.ok && planListStr.writes.some(([k, v]) => k === "discord_boltcoin_networks" && v === "BSC,SOLANA"), planListStr);
  check("7d15 plan payments: danh sách có mạng lạ → lỗi", planPaymentsWrites({ discord_boltcoin_networks: ["TRON", "DOGE"] }).ok === false);
  check("7d16 plan payments: danh sách rỗng (bỏ chọn hết) → lỗi rõ ràng", planPaymentsWrites({ discord_boltcoin_networks: [] }).ok === false);
  const planSingleSync = planPaymentsWrites({ discord_boltcoin_network: "BASE" });
  check("7d17 plan payments: khoá đơn cũ → đồng bộ danh sách 1 phần tử",
    planSingleSync.ok === true && planSingleSync.ok && planSingleSync.writes.some(([k, v]) => k === "discord_boltcoin_networks" && v === "BASE"), planSingleSync);
  const paySaveList = await saveActivityPaymentsConfig(superAdmin, { discord_boltcoin_networks: ["BSC", "TRON"] });
  const payCfgList = await getActivityPaymentsConfig();
  check("7d18 lưu danh sách [BSC, TRON] → GET: enabledNetworks khớp + network (mặc định) = BSC",
    paySaveList.ok === true && JSON.stringify(payCfgList.boltcoin.enabledNetworks) === '["BSC","TRON"]' && payCfgList.boltcoin.network === "BSC", payCfgList.boltcoin);
  await setSetting("discord_boltcoin_networks", networksSnap);

  /* 7d19+. Tiền tố MÃ NẠP riêng của cổng Discord (Tín lệnh 2026-11-28
   * "Sepay thiếu mã nạp"): khoá discord_pay_prefix vào whitelist —
   * chuẩn hoá hoa, ký tự lạ → lỗi fail-closed, trống = ghi "" (dùng
   * tiền tố chung); GET trả prefix riêng + tiền tố hiệu lực. */
  const prefixSnap = (await getSettings()).discord_pay_prefix ?? "";
  const planPrefix = planPaymentsWrites({ discord_pay_prefix: " puni " });
  check("7d19 plan payments: tiền tố mã nạp → chuẩn hoá hoa + trim trong writes",
    planPrefix.ok === true && planPrefix.ok && planPrefix.writes.some(([k, v]) => k === "discord_pay_prefix" && v === "PUNI"), planPrefix);
  check("7d20 plan payments: tiền tố có dấu/khoảng trắng/quá dài → lỗi",
    planPaymentsWrites({ discord_pay_prefix: "MÃ NẠP" }).ok === false
    && planPaymentsWrites({ discord_pay_prefix: "TOOLONGPREFIX1" }).ok === false
    && planPaymentsWrites({ discord_pay_prefix: "AB CD" }).ok === false);
  check("7d21 plan payments: tiền tố trống → ghi '' (dùng tiền tố chung, không lỗi)",
    (() => { const p = planPaymentsWrites({ discord_pay_prefix: "" }); return p.ok === true && p.ok && p.writes.some(([k, v]) => k === "discord_pay_prefix" && v === ""); })());
  const paySavePrefix = await saveActivityPaymentsConfig(superAdmin, { discord_pay_prefix: "PUNI" });
  const payCfgPrefix = await getActivityPaymentsConfig();
  check("7d22 lưu tiền tố PUNI → GET: prefix = PUNI + effectivePrefix = PUNI",
    paySavePrefix.ok === true && payCfgPrefix.sepay.prefix === "PUNI" && payCfgPrefix.sepay.effectivePrefix === "PUNI", payCfgPrefix.sepay);
  await setSetting("discord_pay_prefix", prefixSnap);

  // Khôi phục toàn bộ settings đã đụng ở section 7.
  for (const k of B1_KEYS) await setSetting(k, b1Snapshot[k]);

  /* 8. Scope khu Premium — sản phẩm MỒ CÔI của nguồn đã gỡ (Việc 4):
   * providerId NULL + fulfillment API (FK SET NULL khi record nguồn
   * bị xoá) KHÔNG được lọt vào tab Premium/Thống kê — trên production
   * có 995 sản phẩm như vậy từ FZR/Eris, định nghĩa scope cũ (chỉ
   * providerId NULL) đã quét hết vào, trông như dữ liệu hardcode. */
  check("8a isOrphanApiProduct: API + không nguồn = mồ côi", isOrphanApiProduct({ providerId: null, fulfillment: "API" }) === true);
  check("8b isOrphanApiProduct: MANUAL + không nguồn = tay (không mồ côi)", isOrphanApiProduct({ providerId: null, fulfillment: "MANUAL" }) === false);
  check("8c isOrphanApiProduct: API + có nguồn = trang trí (không mồ côi)", isOrphanApiProduct({ providerId: 4, fulfillment: "API" }) === false);
  check("8d productScopeWhere premium có cả 2 điều kiện", JSON.stringify(productScopeWhere("premium")) === JSON.stringify({ providerId: null, fulfillment: { in: ["MANUAL", "AUTO_STOCK"] } }), productScopeWhere("premium"));
  const statsBeforeOrphan = await getActivityStats();
  const orphan = await prisma.premiumProduct.create({
    data: { categoryId: catId, name: "ActAdm Orphan", slug: "actadm-orphan", fulfillment: "API", providerId: null, active: true },
  });
  const statsAfterOrphan = await getActivityStats();
  const listPremium = await listActivityProducts({ scope: "premium", q: "ActAdm", page: 1, pageSize: 50 });
  check("8e list premium: có SP tay, KHÔNG có mồ côi, KHÔNG có SP nguồn",
    listPremium.rows.some((r) => r.id === prodId) && !listPremium.rows.some((r) => r.id === orphan.id) && !listPremium.rows.some((r) => r.id === decor.id),
    listPremium.rows.map((r) => r.id));
  const listDecor = await listActivityProducts({ scope: "decor", q: "Decor", page: 1, pageSize: 50 });
  check("8f list decor: chỉ SP nguồn (không tay, không mồ côi)",
    listDecor.rows.some((r) => r.id === decor.id) && !listDecor.rows.some((r) => r.id === orphan.id) && !listDecor.rows.some((r) => r.id === prodId),
    listDecor.rows.map((r) => r.id));
  check("8g stats premiumActive không đổi khi thêm mồ côi đang active", statsAfterOrphan.premiumActive === statsBeforeOrphan.premiumActive && statsAfterOrphan.decorActive === statsBeforeOrphan.decorActive, { before: statsBeforeOrphan, after: statsAfterOrphan });
  const orphanEdit = await saveActivityProduct(subAdmin, { id: orphan.id, name: "Lén sửa mồ côi", slug: "actadm-orphan", categoryId: catId, fulfillment: "MANUAL" });
  check("8h sửa sản phẩm mồ côi ở khu Premium → lỗi", orphanEdit.ok === false, orphanEdit);
  const orphanVariant = await saveActivityVariant(subAdmin, { productId: orphan.id, name: "Gói mồ côi", price: "1.00" });
  check("8i tạo gói cho sản phẩm mồ côi → lỗi", orphanVariant.ok === false, orphanVariant);
  await prisma.premiumProduct.delete({ where: { id: orphan.id } });

  /* 9. DANH MỤC SHOP vs BỘ SƯU TẬP TỪ NGUỒN (Tín bắt lỗi 2026-11-28:
   * Mini App admin trộn 2 khái niệm). Bộ sưu tập = dòng PremiumCategory
   * do đồng bộ nguồn tạo (slug cc-/ss-): chỉ xem + lọc ở khu Trang
   * trí, KHÔNG sửa/tắt/gán sản phẩm tay vào. Danh mục shop = phần
   * còn lại, quản ở khu Premium như Admin Shop. */
  check("9a isCollectionCategorySlug: cc-/ss- = bộ sưu tập, slug thường = danh mục shop",
    isCollectionCategorySlug("cc-avatar-decoration") === true && isCollectionCategorySlug("ss-profile-effects") === true
    && isCollectionCategorySlug("lam-viec") === false && isCollectionCategorySlug(null) === false && isCollectionCategorySlug("") === false);
  check("9b collectionSourceLabel theo tiền tố", collectionSourceLabel("cc-x") === "SubSavr" && collectionSourceLabel("ss-x") === "SubSavr");
  const colCc = await prisma.premiumCategory.create({ data: { name: "ActAdm Collection", slug: "cc-actadm-col", sort: 3, active: true } });
  const colSs = await prisma.premiumCategory.create({ data: { name: "ActAdm SS Collection", slug: "ss-actadm-col", sort: 4, active: true } });
  const decorCol = await prisma.premiumProduct.create({
    data: {
      categoryId: colCc.id, name: "ActAdm Decor Col", slug: "actadm-decor-col", fulfillment: "API",
      providerId: provider.id, providerProductId: "actadm-col-1", active: true,
    },
  });
  const shopCats = await listActivityCategories();
  check("9c listActivityCategories: có danh mục shop, KHÔNG có bộ sưu tập cc-/ss-",
    shopCats.some((c) => c.id === catId) && !shopCats.some((c) => c.id === colCc.id) && !shopCats.some((c) => c.id === colSs.id),
    shopCats.map((c) => c.slug));
  const cols = await listActivityCollections();
  const colCcRow = cols.find((c) => c.id === colCc.id);
  const colSsRow = cols.find((c) => c.id === colSs.id);
  check("9d listActivityCollections: chỉ liệt kê bộ sưu tập ss- (SubSavr); bộ cc- của nguồn nguồn decor đời đầu đã gỡ KHÔNG còn liệt kê",
    !colCcRow && !!colSsRow && colSsRow.source === "SubSavr"
    && colSsRow.productCount === 0 && colSsRow.activeProductCount === 0,
    cols.filter((c) => c.id === colCc.id || c.id === colSs.id));
  const colEdit = await saveActivityCategory(subAdmin, { id: colCc.id, name: "Đổi tên bộ sưu tập", slug: "cc-actadm-col" });
  check("9e sửa bộ sưu tập qua mục Danh mục → lỗi", colEdit.ok === false, colEdit);
  const colCreate = await saveActivityCategory(subAdmin, { name: "Danh mục trá hình", slug: "cc-actadm-new" });
  check("9f tạo danh mục shop với slug vùng bộ sưu tập (cc-) → lỗi", colCreate.ok === false, colCreate);
  const colToggle = await toggleActivityCategory(subAdmin, colCc.id, false);
  check("9g bật/tắt bộ sưu tập qua mục Danh mục → lỗi", colToggle.ok === false, colToggle);
  const wrongCat = await saveActivityProduct(subAdmin, { name: "ActAdm WrongCat", slug: "actadm-wrongcat", categoryId: colCc.id, fulfillment: "MANUAL" });
  check("9h gán sản phẩm Premium tay vào bộ sưu tập → lỗi", wrongCat.ok === false, wrongCat);
  const decorByCol = await listActivityProducts({ scope: "decor", collectionId: colCc.id, page: 1, pageSize: 50 });
  check("9i lọc Trang trí theo bộ sưu tập: chỉ sản phẩm của bộ đó + nhãn collection đúng",
    decorByCol.rows.length === 1 && decorByCol.rows[0].id === decorCol.id
    && decorByCol.rows[0].collectionId === colCc.id && decorByCol.rows[0].collectionName === "ActAdm Collection",
    decorByCol.rows.map((r) => r.id));
  const decorAll = await listActivityProducts({ scope: "decor", q: "Decor", page: 1, pageSize: 50 });
  check("9j Trang trí không lọc: thấy cả SP trong bộ sưu tập lẫn SP ngoài (danh mục shop)",
    decorAll.rows.some((r) => r.id === decorCol.id) && decorAll.rows.some((r) => r.id === decor.id), decorAll.rows.map((r) => r.id));
  const colOverride = await saveActivityDecorOverride(subAdmin, decorCol.id, { name: "ActAdm Decor Col (đổi tên)" });
  const decorColAfter = await prisma.premiumProduct.findUnique({ where: { id: decorCol.id }, select: { categoryId: true } });
  check("9k sửa override SP Trang trí KHÔNG đổi bộ sưu tập của nó",
    colOverride.ok === true && decorColAfter?.categoryId === colCc.id, { colOverride, decorColAfter });
  const shopRename = await saveActivityCategory(subAdmin, { id: catId, name: "ActAdm Cat", slug: "actadm-cat", sort: 1, active: true });
  const decorColAfter2 = await prisma.premiumProduct.findUnique({ where: { id: decorCol.id }, select: { categoryId: true } });
  const colsAfter = await listActivityCollections();
  check("9l sửa danh mục shop KHÔNG đụng bộ sưu tập (SP giữ nguyên bộ, bộ cc- vẫn ngoài danh sách liệt kê)",
    shopRename.ok === true && decorColAfter2?.categoryId === colCc.id
    && !colsAfter.some((c) => c.id === colCc.id),
    { shopRename, decorColAfter2 });
  await prisma.premiumProduct.delete({ where: { id: decorCol.id } });
  await prisma.premiumCategory.deleteMany({ where: { id: { in: [colCc.id, colSs.id] } } });

  /* 10. SỬA TÊN + XOÁ DANH MỤC SHOP (Tín lệnh 2026-11-28: "tất cả
   * phải quản lý đc" — panel cũ chỉ có thêm mới + bật/tắt). Đổi tên
   * GIỮ NGUYÊN slug; xoá thì sản phẩm thành chưa phân loại
   * (categoryId = null), KHÔNG xoá sản phẩm/gói; bộ sưu tập từ
   * nguồn vẫn bị chặn cả sửa tên lẫn xoá. */
  const cat2 = await saveActivityCategory(subAdmin, { name: "ActAdm Cat Hai", slug: "actadm-cat2", sort: 2, active: true });
  check("10a tạo danh mục shop thứ hai (fixture cho ca trùng tên)", cat2.ok === true, cat2);
  const cat2Id = cat2.ok ? cat2.data.id : 0;
  const renamed = await renameActivityCategory(subAdmin, catId, "ActAdm Cat Đổi Tên");
  const catAfterRename = await prisma.premiumCategory.findUnique({ where: { id: catId } });
  check("10b sửa tên danh mục: đổi được + slug GIỮ NGUYÊN",
    renamed.ok === true && catAfterRename?.name === "ActAdm Cat Đổi Tên" && catAfterRename?.slug === "actadm-cat",
    { renamed, catAfterRename });
  const renameEmpty = await renameActivityCategory(subAdmin, catId, "   ");
  check("10c sửa tên rỗng → lỗi", renameEmpty.ok === false, renameEmpty);
  const renameLong = await renameActivityCategory(subAdmin, catId, "x".repeat(101));
  check("10d sửa tên quá dài (>100 ký tự) → lỗi", renameLong.ok === false, renameLong);
  const renameDup = await renameActivityCategory(subAdmin, catId, "ActAdm Cat Hai");
  check("10e sửa tên trùng danh mục shop khác → lỗi", renameDup.ok === false, renameDup);
  const renameDupCase = await renameActivityCategory(subAdmin, catId, "actadm cat hai");
  check("10f sửa tên trùng (chỉ khác hoa/thường) → lỗi", renameDupCase.ok === false, renameDupCase);
  const renameSelf = await renameActivityCategory(subAdmin, catId, "ActAdm Cat Đổi Tên");
  check("10g sửa tên = tên hiện tại của chính nó → vẫn qua (không tự chặn)", renameSelf.ok === true, renameSelf);
  const renameMissing = await renameActivityCategory(subAdmin, 99999999, "Không tồn tại");
  check("10h sửa tên danh mục không tồn tại → lỗi", renameMissing.ok === false, renameMissing);
  const colSs2 = await prisma.premiumCategory.create({ data: { name: "ActAdm SS Collection 2", slug: "ss-actadm-col2", sort: 5, active: true } });
  const renameCol = await renameActivityCategory(subAdmin, colSs2.id, "Đổi tên bộ sưu tập");
  check("10i sửa tên BỘ SƯU TẬP → lỗi", renameCol.ok === false, renameCol);
  const deleteCol = await deleteActivityCategory(subAdmin, colSs2.id);
  check("10j xoá BỘ SƯU TẬP → lỗi", deleteCol.ok === false, deleteCol);
  await prisma.premiumCategory.delete({ where: { id: colSs2.id } });
  const delCat = await prisma.premiumCategory.create({ data: { name: "ActAdm Del", slug: "actadm-del", sort: 9, active: true } });
  const delProd = await prisma.premiumProduct.create({
    data: { categoryId: delCat.id, name: "ActAdm Del Prod", slug: "actadm-del-prod", fulfillment: "MANUAL", active: true },
  });
  const delVar = await prisma.premiumVariant.create({ data: { productId: delProd.id, name: "Gói Del", price: 100, active: true } });
  const deleted = await deleteActivityCategory(subAdmin, delCat.id);
  const delProdAfter = await prisma.premiumProduct.findUnique({ where: { id: delProd.id }, include: { variants: true } });
  const delCatAfter = await prisma.premiumCategory.findUnique({ where: { id: delCat.id } });
  check("10k xoá danh mục có 1 SP: detached=1, SP còn nguyên + categoryId=null + gói còn nguyên, dòng danh mục mất",
    deleted.ok === true && deleted.data.detached === 1
    && delProdAfter !== null && delProdAfter.categoryId === null && delProdAfter.variants.some((v) => v.id === delVar.id)
    && delCatAfter === null,
    { deleted, delProdAfter, delCatAfter });
  const listedAfterDel = await listActivityProducts({ scope: "premium", q: "ActAdm Del Prod", page: 1, pageSize: 50 });
  const detachedRow = listedAfterDel.rows.find((r) => r.id === delProd.id);
  check("10l SP bị gỡ gắn vẫn hiện ở khu Premium với categoryId/categoryName = null",
    !!detachedRow && detachedRow.categoryId === null && detachedRow.categoryName === null, detachedRow);
  const deleteEmpty = await deleteActivityCategory(subAdmin, cat2Id);
  check("10m xoá danh mục 0 SP: detached=0, xoá được", deleteEmpty.ok === true && deleteEmpty.data.detached === 0, deleteEmpty);
  const deleteMissing = await deleteActivityCategory(subAdmin, 99999999);
  check("10n xoá danh mục không tồn tại → lỗi", deleteMissing.ok === false, deleteMissing);
  await prisma.premiumVariant.delete({ where: { id: delVar.id } });
  await prisma.premiumProduct.delete({ where: { id: delProd.id } });


  /* 11. Phase H — Mã giảm giá trên lõi dùng chung (channel-promo
   * qua computeCartPayable) + dữ liệu các tab + tên bot động.
   * Flash Sale ĐÃ GỠ 2026-11-29 (thay bằng Stock Sale): 11a/11b
   * nay là test HỒI QUY — một dòng FlashSale đang chạy trong DB
   * cũng KHÔNG còn được áp vào giá ở bất kỳ kênh nào. */
  const hSettings0 = await getSettings();
  await setSetting("module_flashsale", "1");
  await setSetting("module_promo", "1");
  const H_DISCORD = "777000111222333";
  const hUser = await prisma.user.create({
    data: {
      username: `dc_${H_DISCORD}`, email: "phaseh@example.invalid", passwordHash: "x",
      apiKey: `phaseh-${Date.now()}`, depositCode: "PHASEH", balance: 0,
    },
  });
  const hProd = await prisma.premiumProduct.create({
    data: { categoryId: catId, name: "PhaseH SP", slug: `phaseh-sp-${Date.now()}`, fulfillment: "MANUAL", active: true },
  });
  const hVar = await prisma.premiumVariant.create({ data: { productId: hProd.id, name: "PhaseH Gói", price: 10000, active: true } });
  const hProd2 = await prisma.premiumProduct.create({
    data: { categoryId: catId, name: "PhaseH SP2", slug: `phaseh-sp2-${Date.now()}`, fulfillment: "MANUAL", active: true },
  });
  const hVar2 = await prisma.premiumVariant.create({ data: { productId: hProd2.id, name: "PhaseH Gói 2", price: 10000, active: true } });
  const hLine = (variantId: number) => [{ variantId, qty: 1, custom: {} }];
  const H_PAST = "2026-01-01T00:00";
  const H_FUTURE = "2027-01-01T00:00";

  // 11a/11b. Flash Sale KHÔI PHỤC (Tín lệnh 2026-12-04 — bản cũ của
  // block này là hồi quy GỠ flash 2026-11-29, nay đảo lại): chèn
  // thẳng một đợt flash 20% đang chạy (toàn cục) + một đợt 50% theo
  // sản phẩm vào DB — giá qua computeCartPayable phải GIẢM ở cả
  // Discord lẫn Web; hai đợt chồng nhau thì chỉ % cao nhất áp.
  const fsRowAll = await prisma.flashSale.create({
    data: { name: "PhaseH Legacy 20", percent: 20, scope: "PREMIUM", active: true, startsAt: new Date(Date.now() - 3600e3), endsAt: new Date(Date.now() + 3600e3) },
  });
  const payNoFlash = await computeCartPayable(hLine(hVar.id), "", hUser.id, "DISCORD");
  check("11b1 flash 20% trong DB áp giá Discord (8000)", payNoFlash.total === 8000, payNoFlash.total);
  const payNoFlashWeb = await computeCartPayable(hLine(hVar.id), "", hUser.id, "WEB");
  check("11b2 flash 20% trong DB áp giá Web (8000)", payNoFlashWeb.total === 8000, payNoFlashWeb.total);
  const fsRowScoped = await prisma.flashSale.create({
    data: { name: "PhaseH Legacy 50 SP2", percent: 50, scope: "PREMIUM", active: true, productIds: JSON.stringify([hProd2.id]), startsAt: new Date(Date.now() - 3600e3), endsAt: new Date(Date.now() + 3600e3) },
  });
  const payNoFlashScoped = await computeCartPayable(hLine(hVar2.id), "", hUser.id, "DISCORD");
  check("11b3 flash theo sản phẩm áp 50% (5000)", payNoFlashScoped.total === 5000, payNoFlashScoped.total);
  await prisma.flashSale.deleteMany({ where: { id: { in: [fsRowAll.id, fsRowScoped.id] } } });

  // 11c. Mã giảm giá của shop: tạo ở Mini App → đơn Discord áp
  // được; kênh WEB bị chặn; kho mã của kênh khác không lộ ở đây.
  const pcCreate = await saveActivityDiscordCode(subAdmin, { code: "phaseh10", type: "PERCENT", value: 10 });
  check("11c1 tạo mã → ok + tự viết hoa", pcCreate.ok === true && pcCreate.ok && pcCreate.data.code === "PHASEH10", pcCreate);
  const pcBad = await saveActivityDiscordCode(subAdmin, { code: "PHASEHBAD", type: "PERCENT", value: 0 });
  check("11c2 tạo mã % = 0 → lỗi fail-closed", pcBad.ok === false, pcBad);
  const pcDup = await saveActivityDiscordCode(subAdmin, { code: "PHASEH10", type: "PERCENT", value: 5 });
  check("11c3 tạo trùng mã → lỗi", pcDup.ok === false, pcDup);
  const dcList = await listActivityDiscordCodes();
  check("11c4 danh sách có mã vừa tạo", dcList.codes.some((c) => c.code === "PHASEH10"));
  const payPromo = await computeCartPayable(hLine(hVar.id), "PHASEH10", hUser.id, "DISCORD");
  check("11c5 mã -10% áp ở kênh Discord: 10000 → 9000", payPromo.total === 9000, payPromo.total);
  let webBlocked = false;
  try { await computeCartPayable(hLine(hVar.id), "PHASEH10", hUser.id, "WEB"); } catch { webBlocked = true; }
  check("11c6 mã của shop áp ở kênh WEB → bị chặn (throw)", webBlocked === true);
  await prisma.discountCode.create({
    data: { code: "WEBONLYH", type: "PERCENT", value: 50, channel: "WEB", scope: "ALL", active: true },
  });
  const dcList2 = await listActivityDiscordCodes();
  check("11c7 mã kênh khác KHÔNG xuất hiện trong danh sách của shop", !dcList2.codes.some((c) => c.code === "WEBONLYH"));
  const pcForeign = await saveActivityDiscordCode(subAdmin, { originalCode: "WEBONLYH", code: "WEBONLYH", type: "PERCENT", value: 5 });
  check("11c8 sửa mã kênh khác qua bề mặt này → lỗi", pcForeign.ok === false, pcForeign);
  const hOrder = await prisma.premiumOrder.create({
    data: {
      code: `PREH${Date.now().toString().slice(-10)}`, userId: hUser.id, variantId: hVar.id, quantity: 1,
      total: 9000, status: "DELIVERED", source: "DISCORD", discordUserId: H_DISCORD,
      promoCode: "PHASEH10", promoDiscount: 1000,
    },
  });
  const usage = await listActivityDiscordCodeUsage(10);
  check("11c9 lịch sử dùng mã: có đơn Discord vừa tạo", usage.rows.some((r) => r.orderCode === hOrder.code && r.promoCode === "PHASEH10"), usage.rows.length);
  const pcOff = await toggleActivityDiscordCode(subAdmin, { code: "PHASEH10", kind: "disable" });
  check("11c10 tắt mã → ok", pcOff.ok === true, pcOff);
  let offBlocked = false;
  try { await computeCartPayable(hLine(hVar.id), "PHASEH10", hUser.id, "DISCORD"); } catch { offBlocked = true; }
  check("11c11 mã đã tắt → đơn Discord cũng không áp được", offBlocked === true);
  const pcDel = await deleteActivityDiscordCode(subAdmin, { code: "PHASEH10" });
  check("11c12 xoá mã → ok + hết trong danh sách", pcDel.ok === true && !(await listActivityDiscordCodes()).codes.some((c) => c.code === "PHASEH10"), pcDel);
  await prisma.discountCode.delete({ where: { code: "WEBONLYH" } });

  // 11d. Tab Danh sách Cấp bậc: khách + tổng chi tiêu từ đơn đã giao.
  const rankUsers = await listActivityRankUsers(50);
  const hRankRow = rankUsers.rows.find((u) => u.discordId === H_DISCORD);
  check("11d1 danh sách rank: có khách PhaseH + chi tiêu 9000", !!hRankRow && hRankRow.spendVnd === 9000, hRankRow);

  // 11e. Tab Lịch sử Reseller: đọc từ AuditLog.
  const rsGrant = await upsertActivityReseller(subAdmin, { discordId: "888999000111222", percent: 15 });
  check("11e1 cấp reseller (làm dữ liệu lịch sử) → ok", rsGrant.ok === true, rsGrant);
  const rsHist = await listActivityResellerHistory(50);
  check("11e2 lịch sử reseller có action create của lần cấp trên", rsHist.rows.some((r) => r.action === "activity.reseller.create"), rsHist.rows.length);
  if (rsGrant.ok) await removeActivityReseller(superAdmin, { id: rsGrant.data.id });
  await prisma.user.deleteMany({ where: { username: "dc_888999000111222" } });

  // 11g. Tên shop trong admin = tên bot (động) + fallback.
  const origBotStatus = hSettings0.discord_bot_status_json;
  await setSetting("discord_bot_status_json", JSON.stringify({ online: true, botTag: "TestBot#1234" }));
  check("11g1 botName từ botTag (bỏ #xxxx)", (await getBotDisplayName()) === "TestBot");
  await setSetting("discord_bot_status_json", "");
  check("11g2 chưa có dữ liệu bot → fallback Puni", (await getBotDisplayName()) === "Puni");
  await setSetting("discord_bot_status_json", origBotStatus ?? "");

  // Dọn fixture Phase H + khôi phục module gates.
  await prisma.premiumOrder.delete({ where: { id: hOrder.id } });
  await prisma.premiumVariant.deleteMany({ where: { productId: { in: [hProd.id, hProd2.id] } } });
  await prisma.premiumProduct.deleteMany({ where: { id: { in: [hProd.id, hProd2.id] } } });
  await prisma.user.delete({ where: { id: hUser.id } });
  await setSetting("module_flashsale", hSettings0.module_flashsale ?? "");
  await setSetting("module_promo", hSettings0.module_promo ?? "");

  /* 12. XOÁ + NHÂN BẢN sản phẩm/gói (Tín lệnh 2026-11-28: "Sao ko
   * thấy xoá sản phẩm, gói vậy" + "Phải đầy đủ chứ"): gói/sản phẩm
   * đã có đơn → chặn xoá cứng; chưa đơn → xoá thật + audit; sản
   * phẩm ĐỒNG BỘ → xoá = tắt bán + tắt gói + syncEnabled=false
   * (mode sync-detached), gói nguồn chặn xoá/nhân bản; nhân bản
   * tạo bản sao TẮT bán. Fixture riêng actadm-del*, tự dọn cuối
   * section để chạy lại được. */
  { // Block riêng: tên biến fixture (delCat/delProd/delVar) đã dùng ở section 10.
  const delCat = await saveActivityCategory(subAdmin, { name: "ActAdm Del Cat", slug: "actadm-del-cat", sort: 9, active: true });
  const delCatId = delCat.ok ? delCat.data.id : 0;
  const delProd = await saveActivityProduct(subAdmin, { name: "ActAdm Del 1", slug: "actadm-del1", categoryId: delCatId, fulfillment: "MANUAL", active: true });
  check("12a tạo sản phẩm xoá-test", delProd.ok === true, delProd);
  const delProdId = delProd.ok ? delProd.data.id : 0;
  const delVar = await saveActivityVariant(subAdmin, { productId: delProdId, name: "Gói gốc", price: "10.00", active: true });
  const delVarId = delVar.ok ? delVar.data.id : 0;
  check("12a2 tạo gói xoá-test", delVar.ok === true, delVar);

  const dupVar = await duplicateActivityVariant(subAdmin, delVarId);
  check("12b nhân bản gói → ok", dupVar.ok === true, dupVar);
  const dupVarRow = dupVar.ok ? await prisma.premiumVariant.findUnique({ where: { id: dupVar.data.id } }) : null;
  check("12b2 bản sao gói TẮT bán + tên (bản sao)", !!dupVarRow && dupVarRow.active === false && dupVarRow.name.includes("(bản sao)"), dupVarRow && { active: dupVarRow.active, name: dupVarRow.name });
  const delDupVar = await deleteActivityVariant(subAdmin, dupVar.ok ? dupVar.data.id : 0);
  check("12c xoá gói chưa có đơn → ok", delDupVar.ok === true, delDupVar);
  const dupVarGone = dupVar.ok ? await prisma.premiumVariant.findUnique({ where: { id: dupVar.data.id } }) : null;
  check("12c2 gói bản sao đã biến mất khỏi DB", dupVarGone === null);

  const { getOrCreateDiscordUser: gocUser2 } = await import("../src/lib/discord-shop");
  const delBuyer = await gocUser2("777002", "actadm-del-buyer");
  const delOrder = await prisma.premiumOrder.create({
    data: { code: "PREACTADM9", userId: delBuyer.id, variantId: delVarId, total: 1000, status: "PAID", source: "DISCORD", discordUserId: "777002" },
  });
  const delVarBlocked = await deleteActivityVariant(subAdmin, delVarId);
  check("12d gói ĐÃ CÓ ĐƠN → chặn xoá", delVarBlocked.ok === false && String((delVarBlocked as any).error || "").includes("đã có đơn"), delVarBlocked);
  const delProdBlocked = await deleteActivityProduct(subAdmin, delProdId);
  check("12e sản phẩm ĐÃ CÓ ĐƠN → chặn xoá cứng", delProdBlocked.ok === false && String((delProdBlocked as any).error || "").includes("đã có đơn"), delProdBlocked);
  const delProdAlive = await prisma.premiumProduct.findUnique({ where: { id: delProdId } });
  check("12e2 sản phẩm bị chặn vẫn còn nguyên + đang bán", !!delProdAlive && delProdAlive.active === true, delProdAlive && { active: delProdAlive.active });

  const delProd2 = await saveActivityProduct(subAdmin, { name: "ActAdm Del 2", slug: "actadm-del2", categoryId: delCatId, fulfillment: "MANUAL", active: true });
  const delProd2Id = delProd2.ok ? delProd2.data.id : 0;
  const delVar2 = await saveActivityVariant(subAdmin, { productId: delProd2Id, name: "Gói 2", price: "5.00", active: true });
  check("12f0 tạo sản phẩm 2 + gói", delProd2.ok === true && delVar2.ok === true, { delProd2, delVar2 });
  const dupProd = await duplicateActivityProduct(subAdmin, delProd2Id);
  check("12f nhân bản sản phẩm → ok, slug -copy", dupProd.ok === true && dupProd.data.slug === "actadm-del2-copy", dupProd);
  const dupProdRow = dupProd.ok ? await prisma.premiumProduct.findUnique({ where: { id: dupProd.data.id }, include: { variants: true } }) : null;
  check("12f2 bản sao TẮT bán + chép đủ 1 gói", !!dupProdRow && dupProdRow.active === false && dupProdRow.variants.length === 1, dupProdRow && { active: dupProdRow.active, variants: dupProdRow.variants.length });
  const delHard = await deleteActivityProduct(subAdmin, delProd2Id);
  check("12g xoá cứng sản phẩm chưa đơn → mode hard", delHard.ok === true && delHard.data.mode === "hard" && delHard.data.variantCount === 1, delHard);
  const delProd2Gone = await prisma.premiumProduct.findUnique({ where: { id: delProd2Id } });
  const delVar2Gone = delVar2.ok ? await prisma.premiumVariant.findUnique({ where: { id: delVar2.data.id } }) : null;
  check("12g2 sản phẩm + gói đã biến mất khỏi DB", delProd2Gone === null && delVar2Gone === null);

  const delProvider = await prisma.provider.create({ data: { name: "ActAdm Del Source", apiUrl: "https://example.invalid/api", apiKey: "test", driver: "SUBSAVR" } });
  const syncProd = await prisma.premiumProduct.create({
    data: { categoryId: delCatId, name: "ActAdm Sync", slug: "actadm-sync", fulfillment: "API", providerId: delProvider.id, providerProductId: "sync-1", active: true, syncEnabled: true },
  });
  const syncVar = await prisma.premiumVariant.create({ data: { productId: syncProd.id, name: "Gói nguồn", price: 500, active: true } });
  const syncVarDel = await deleteActivityVariant(subAdmin, syncVar.id);
  check("12h gói NGUỒN → chặn xoá (sync sẽ tạo/bật lại)", syncVarDel.ok === false, syncVarDel);
  const syncVarDup = await duplicateActivityVariant(subAdmin, syncVar.id);
  check("12h2 gói NGUỒN → chặn nhân bản", syncVarDup.ok === false, syncVarDup);
  const syncProdDup = await duplicateActivityProduct(subAdmin, syncProd.id);
  check("12h3 sản phẩm NGUỒN → chặn nhân bản", syncProdDup.ok === false, syncProdDup);
  const syncDel = await deleteActivityProduct(subAdmin, syncProd.id);
  check("12i xoá sản phẩm ĐỒNG BỘ → mode sync-detached", syncDel.ok === true && syncDel.data.mode === "sync-detached", syncDel);
  const syncAfter = await prisma.premiumProduct.findUnique({ where: { id: syncProd.id }, include: { variants: true } });
  check("12i2 DB: tắt bán + syncEnabled=false + mọi gói tắt, dòng vẫn còn", !!syncAfter && syncAfter.active === false && syncAfter.syncEnabled === false && syncAfter.variants.every((v) => v.active === false), syncAfter && { active: syncAfter.active, syncEnabled: syncAfter.syncEnabled, vars: syncAfter.variants.map((v) => v.active) });

  res = await prodDeletePOST(req("/api/activity/admin/product/delete", undefined, { method: "POST", body: JSON.stringify({ id: delProdId }) }));
  check("12j route xoá sản phẩm không phiên → 403", res.status === 403, res.status);
  res = await varDeletePOST(req("/api/activity/admin/variant/delete", undefined, { method: "POST", body: JSON.stringify({ id: delVarId }) }));
  check("12j2 route xoá gói không phiên → 403", res.status === 403, res.status);

  const delAudits = await prisma.auditLog.findMany({ where: { actorName: `discord:${SUB_ID}`, action: { in: ["activity.product.delete", "activity.variant.delete", "activity.product.duplicate"] } } });
  check("12k audit xoá/nhân bản đã ghi (≥3 dòng)", delAudits.length >= 3, delAudits.map((a) => a.action));

  // Dọn fixture section 12.
  await prisma.premiumOrder.delete({ where: { id: delOrder.id } });
  await prisma.premiumVariant.deleteMany({ where: { productId: { in: [delProdId, syncProd.id, ...(dupProd.ok ? [dupProd.data.id] : [])] } } });
  await prisma.premiumProduct.deleteMany({ where: { id: { in: [delProdId, syncProd.id, ...(dupProd.ok ? [dupProd.data.id] : [])] } } });
  await prisma.premiumCategory.deleteMany({ where: { id: delCatId } });
  await prisma.provider.delete({ where: { id: delProvider.id } });
  await prisma.user.delete({ where: { id: delBuyer.id } });
  }

  /* 12z. SẢN PHẨM CHỈ XEM Ở ADMIN THƯỜNG (Tín chốt lại
   * 2026-12-01 19:13): mọi API GHI sản phẩm bị chặn 403 ở tầng
   * server KỂ CẢ có phiên admin thường (cấu hình chỉ còn ở dash
   * chủ shop /tinklh); GET products-overview mở cho admin và
   * trả đủ 3 họ Premium · Boost · Decor. */
  {
    res = await productsPOST(req("/api/activity/admin/products", subTok, { method: "POST", body: JSON.stringify({ name: "Blocked", slug: "blocked" }) }));
    body = await res.json();
    check("12z1 POST tạo/sửa sản phẩm có phiên admin → 403 product_config_owner_only", res.status === 403 && body.error === "product_config_owner_only", { status: res.status, body });
    res = await prodDeletePOST(req("/api/activity/admin/product/delete", subTok, { method: "POST", body: JSON.stringify({ id: 1 }) }));
    check("12z2 POST xoá sản phẩm có phiên admin → 403", res.status === 403, res.status);
    res = await variantPOST(req("/api/activity/admin/variant", subTok, { method: "POST", body: JSON.stringify({ productId: 1, name: "Gói chặn" }) }));
    check("12z3 POST tạo/sửa gói có phiên admin → 403", res.status === 403, res.status);
    res = await stockPOST(req("/api/activity/admin/stock", subTok, { method: "POST", body: JSON.stringify({ variantId: 1, bulk: "x" }) }));
    check("12z4 POST nhập kho có phiên admin → 403", res.status === 403, res.status);
    res = await puniProductPOST(req("/api/activity/admin/puni-store/product", subTok, { method: "POST", body: JSON.stringify({ name: "Blocked" }) }));
    check("12z5 POST sản phẩm bot có phiên admin → 403", res.status === 403, res.status);
    res = await overviewGET(req("/api/activity/admin/products-overview", subTok));
    body = await res.json();
    check("12z6 GET products-overview có phiên admin → 200 + đủ 3 họ", res.status === 200 && body.ok === true && !!body.premium && Array.isArray(body.boost) && !!body.decor && Array.isArray(body.decor.collections), { status: res.status, keys: body ? Object.keys(body) : [] });
    res = await overviewGET(req("/api/activity/admin/products-overview"));
    check("12z7 GET products-overview không phiên → 403", res.status === 403, res.status);
  }

  /* 13. TẠO ĐƠN + CHỌN KHÁCH (Tín lệnh 2026-11-28 16:56): tìm
   * khách trong TOÀN BỘ thành viên guild qua Discord REST (fetcher
   * giả lập) + nhập ID trực tiếp; tạo đơn qua đúng lõi bot →
   * AWAITING_PAYMENT + cờ needsPayChoice cho poller bot. */
  {
    const CUST_A = "111222333444555666";
    const CUST_B = "222333444555666777";
    // 13a/13b: hàm thuần map member + avatar
    const hit = mapGuildMember({ user: { id: CUST_A, username: "khacha", global_name: "Khách A Global", avatar: "abc123" }, nick: "Khách A Nick" });
    check("13a map member: nick ưu tiên + avatar CDN", !!hit && hit.displayName === "Khách A Nick" && hit.username === "khacha" && hit.avatarUrl === `https://cdn.discordapp.com/avatars/${CUST_A}/abc123.png?size=64`, hit);
    const hit2 = mapGuildMember({ user: { id: CUST_A, username: "khacha", global_name: "Khách A Global" }, nick: null });
    check("13b map member: fallback global_name + avatar mặc định", !!hit2 && hit2.displayName === "Khách A Global" && hit2.avatarUrl === discordAvatarUrl(CUST_A, null) && hit2.avatarUrl.includes("cdn.discordapp.com/embed/avatars/"), hit2);
    check("13b2 map member rác → null", mapGuildMember(null) === null && mapGuildMember({}) === null && mapGuildMember({ user: {} }) === null);

    const origToken = (await getSettings()).discord_bot_token;
    const origGuild = (await getSettings()).discord_guild_id;
    // 13c: chưa cấu hình token/guild → fail-closed, fetcher KHÔNG được gọi
    await setSetting("discord_bot_token", "");
    await setSetting("discord_guild_id", "");
    let fetchCalled = false;
    const noCfg = await searchActivityGuildMembers("khach", async () => { fetchCalled = true; throw new Error("không được gọi"); });
    check("13c tìm member chưa cấu hình → lỗi + không gọi Discord", noCfg.ok === false && fetchCalled === false, noCfg);
    const shortQ = await searchActivityGuildMembers("a", async () => { throw new Error("không được gọi"); });
    check("13d tìm member query < 2 ký tự → lỗi", shortQ.ok === false);

    // 13e: fetcher giả — URL đúng endpoint, lọc bot, map đúng
    await setSetting("discord_bot_token", "fake-token-test");
    await setSetting("discord_guild_id", "1505404647924564091");
    let seenUrl = "";
    let seenAuth = "";
    const fakeSearch = async (url: string, init: any) => {
      seenUrl = url; seenAuth = String(init?.headers?.Authorization || "");
      return {
        ok: true, status: 200,
        json: async () => ([
          { user: { id: CUST_A, username: "khacha", global_name: "Khách A", avatar: null }, nick: null },
          { user: { id: "333444555666777888", username: "botx", bot: true }, nick: null },
        ]),
      };
    };
    const found = await searchActivityGuildMembers("khach", fakeSearch as any);
    check("13e tìm member: endpoint members/search + auth Bot", seenUrl.includes("/guilds/1505404647924564091/members/search?query=khach&limit=20") && seenAuth === "Bot fake-token-test", { seenUrl, seenAuth });
    check("13e2 tìm member: lọc bot, còn đúng 1 người", found.ok === true && found.data.rows.length === 1 && found.data.rows[0].discordId === CUST_A, found);

    // 13f: resolve theo ID — REST có member → tạo user bóng, inGuild=true
    const fakeMember = async () => ({
      ok: true, status: 200,
      json: async () => ({ user: { id: CUST_A, username: "khacha", global_name: "Khách A", avatar: "zz9" }, nick: "Anh A" }),
    });
    const resolved = await resolveActivityCustomer(CUST_A, fakeMember as any);
    check("13f resolve ID: tạo user bóng + tên từ guild", resolved.ok === true && resolved.data.customer.inGuild === true && resolved.data.customer.displayName === "Anh A" && resolved.data.customer.userId > 0, resolved);
    const shadow = await prisma.user.findUnique({ where: { username: `dc_${CUST_A}` } });
    check("13f2 user bóng dc_<id> đã tồn tại", !!shadow && shadow!.id === (resolved.ok ? resolved.data.customer.userId : -1));

    // 13g: resolve khi REST 404 (không trong guild) → vẫn chọn được theo ID
    const fake404 = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const resolvedB = await resolveActivityCustomer(CUST_B, fake404 as any);
    check("13g resolve ID ngoài guild: vẫn chọn được, inGuild=false", resolvedB.ok === true && resolvedB.data.customer.inGuild === false && resolvedB.data.customer.userId > 0, resolvedB);
    const badId = await resolveActivityCustomer("abc");
    check("13g2 resolve ID rác → lỗi", badId.ok === false);

    // 13h: danh sách bán cho form — có sản phẩm đang bán của fixture, gói giá > 0
    const sellable = await listActivitySellableProducts();
    const sellProd = sellable.rows.find((p) => p.id === prodId);
    check("13h sellable: sản phẩm đang bán + gói của fixture có mặt", !!sellProd && sellProd.variants.some((v) => v.id === variantId), sellable.rows.map((r) => r.id));

    // 13i: tạo đơn qua lõi — trạng thái/nguồn/meta/audit/tổng
    const varRow = await prisma.premiumVariant.findUnique({ where: { id: variantId }, select: { price: true } });
    const created = await createActivityOrder(subAdmin, { discordId: CUST_A, discordName: "Anh A", variantId, qty: 2 });
    check("13i tạo đơn OK", created.ok === true, created);
    const newOrder = created.ok ? await prisma.premiumOrder.findUnique({ where: { code: created.data.code } }) : null;
    check("13i2 đơn AWAITING_PAYMENT + nguồn DISCORD + khách đúng", !!newOrder && newOrder.status === "AWAITING_PAYMENT" && newOrder.source === "DISCORD" && newOrder.discordUserId === CUST_A && newOrder.userId === shadow!.id, newOrder && { status: newOrder.status, source: newOrder.source });
    check("13i3 tổng = giá gói × số lượng (không flash/mã/pass cho khách mới)", !!newOrder && newOrder.total === (varRow?.price || 0) * 2, newOrder && newOrder.total);
    const metaNew = JSON.parse(newOrder?.discordMeta || "{}");
    check("13i4 meta viaBot + viaMiniApp + needsPayChoice", metaNew.viaBot === true && metaNew.viaMiniApp === true && metaNew.needsPayChoice === true, metaNew);
    const auditCreate = await prisma.auditLog.findFirst({ where: { action: "activity.order.create", targetId: String(newOrder?.id ?? -1) }, orderBy: { id: "desc" } });
    check("13i5 audit activity.order.create đã ghi", !!auditCreate && (auditCreate.detail || "").includes(created.ok ? created.data.code : "???"), auditCreate?.action);

    // 13j: validate fail-closed — không sinh đơn
    const beforeCount = await prisma.premiumOrder.count();
    const badQty = await createActivityOrder(subAdmin, { discordId: CUST_A, variantId, qty: 0 });
    const badVar = await createActivityOrder(subAdmin, { discordId: CUST_A, variantId: 99999999, qty: 1 });
    const badCust = await createActivityOrder(subAdmin, { discordId: "khong-phai-so", variantId, qty: 1 });
    const afterCount = await prisma.premiumOrder.count();
    check("13j tạo đơn sai (qty 0 / gói không có / ID rác) → lỗi, không sinh đơn", badQty.ok === false && badVar.ok === false && badCust.ok === false && afterCount === beforeCount, { badQty, badVar, badCust });

    // 13k: route không phiên → 403
    res = await orderCreatePOST(req("/api/activity/admin/order/create", undefined, { method: "POST", body: JSON.stringify({ discordId: CUST_A, variantId, qty: 1 }) }));
    check("13k route tạo đơn không phiên → 403", res.status === 403, res.status);
    res = await memberSearchGET(req("/api/activity/admin/members/search?q=khach"));
    check("13k2 route tìm member không phiên → 403", res.status === 403, res.status);

    // 13l: gói ↔ sản phẩm ở form tạo đơn ADMIN (Tín lệnh
    // 2026-11-30 20:36 — đồng nhất form staff): server kiểm gói
    // thuộc đúng sản phẩm đã chọn; UI khoá ô gói trước khi chọn SP.
    const otherProd = await prisma.premiumProduct.create({
      data: { name: "ActAdm SP Khác", slug: `actadm-other-${Date.now()}`, fulfillment: "MANUAL", active: true },
    });
    const mismatch = await createActivityOrder(subAdmin, { discordId: CUST_A, discordName: "Anh A", variantId, productId: otherProd.id, qty: 1 });
    check("13l gói của SP này + productId SP khác → từ chối 'không thuộc'", mismatch.ok === false && /không thuộc/.test(mismatch.error || ""), mismatch);
    const matched = await createActivityOrder(subAdmin, { discordId: CUST_A, discordName: "Anh A", variantId, productId: prodId, qty: 1 });
    check("13l2 productId khớp gói → tạo đơn OK", matched.ok === true, matched);
    await prisma.premiumProduct.delete({ where: { id: otherProd.id } });
    const adminUi = readFileSync(new URL("../src/app/miniapp/activity-admin.tsx", import.meta.url), "utf8");
    const formStart = adminUi.indexOf("function CreateOrderForm");
    const formEnd = adminUi.indexOf("function OrderDetailView", formStart);
    const formSrc = adminUi.slice(formStart, formEnd > formStart ? formEnd : formStart + 16000);
    check("13l3 UI form admin: hàng gói KHOÁ tới khi chọn SP (bố cục hàng chọn 2026-12-04 — thay ô select bằng hàng gói, vẫn chỉ hiện gói sau khi có sản phẩm)",
      formSrc.includes("gói thuộc sản phẩm đó mới chọn được") && formSrc.includes("{product ? ("), formSrc.length);
    check("13l4 UI form admin: submit gửi productId + KHÔNG tự chọn gói đầu tiên",
      formSrc.includes("productId: product.id") && !formSrc.includes("variants?.[0]?.id"));

    /* 13m. KHU TRANG TRÍ + TẠO ĐƠN DECOR (Tín lệnh 2026-11-30
     * 22:33): bộ sưu tập MỚI NHẤT trước + ảnh bìa/SP; tạo đơn loại
     * decor fail-closed theo bộ sưu tập. */
    const origSubsavr = (await getSettings()).subsavr_enabled;
    await setSetting("subsavr_enabled", "1");
    const decorProvider13 = await prisma.provider.create({ data: { name: "ActAdm Decor13m", apiUrl: "https://example.invalid/api", apiKey: "test", driver: "SUBSAVR" } });
    const colOld13 = await prisma.premiumCategory.create({ data: { name: "ActAdm Col Old", slug: `cc-actadm-old-${Date.now()}`, bannerUrl: "https://cdn.discordapp.com/banner-old.png" } });
    const colNew13 = await prisma.premiumCategory.create({ data: { name: "ActAdm Col New", slug: `ss-actadm-new-${Date.now()}`, bannerUrl: "https://cdn.discordapp.com/banner-new.png" } });
    const colOther13 = await prisma.premiumCategory.create({ data: { name: "ActAdm Col Other", slug: `ss-actadm-other-${Date.now()}`, bannerUrl: null } });
    const colShop13 = await prisma.premiumCategory.create({ data: { name: "ActAdm Shop Cat", slug: `actadm-shopcat-${Date.now()}` } });
    const mkDecor13 = async (name: string, slug: string, categoryId: number, price: number) => {
      const p = await prisma.premiumProduct.create({ data: { categoryId, name, slug, fulfillment: "API", providerId: decorProvider13.id, providerProductId: slug, imageUrl: "https://cdn.discordapp.com/item.png", active: true } });
      const v = await prisma.premiumVariant.create({ data: { productId: p.id, name: `${name} Gói`, price, active: true, providerId: decorProvider13.id, providerGroup: "subsavr", providerItemId: slug } });
      return { p, v };
    };
    const decorOld13 = await mkDecor13("ActAdm Decor Old", `actadm-decor-old-${Date.now()}`, colOld13.id, 50000);
    const decorNew13 = await mkDecor13("ActAdm Decor New", `actadm-decor-new-${Date.now()}`, colNew13.id, 70000);
    const decorOther13 = await mkDecor13("ActAdm Decor Other", `actadm-decor-other-${Date.now()}`, colOther13.id, 60000);

    const colOff13 = await prisma.premiumCategory.create({ data: { name: "ActAdm Col Off", slug: `ss-actadm-off-${Date.now()}`, bannerUrl: null, active: false } });
    const decorOff13 = await mkDecor13("ActAdm Decor Off", `actadm-decor-off-${Date.now()}`, colOff13.id, 30000);

    const dcols = await listActivityDecorCollections();
    const iOld13 = dcols.findIndex((c) => c.id === colOld13.id);
    const iNew13 = dcols.findIndex((c) => c.id === colNew13.id);
    const iOther13 = dcols.findIndex((c) => c.id === colOther13.id);
    check("13m bộ sưu tập decor: bộ cc- MỞ LẠI (đính chính 2026-12-01) + bộ có SP MỚI NHẤT đứng trước",
      iOld13 >= 0 && iNew13 >= 0 && iOther13 >= 0 && iOther13 < iNew13 && iNew13 < iOld13, { iOld13, iNew13, iOther13 });
    check("13m17 bộ sưu tập decor: bộ TẮT THỦ CÔNG (active=false) KHÔNG hiện (cơ chế tắt bộ 'Custom' của nguồn)",
      !dcols.some((c) => c.id === colOff13.id), dcols.map((c) => c.id));
    check("13m2 bộ sưu tập decor: kèm ẢNH BÌA + số sản phẩm",
      dcols[iNew13]?.bannerUrl === "https://cdn.discordapp.com/banner-new.png" && dcols[iNew13]?.productCount === 1 && dcols[iNew13]?.activeProductCount === 1,
      dcols[iNew13] && { banner: dcols[iNew13].bannerUrl, count: dcols[iNew13].productCount });
    const dcat13 = await listActivityDecorCatalog();
    const catNew13 = dcat13.collections.find((c) => c.id === colNew13.id);
    check("13m3 catalog decor: SP kèm ẢNH + giá từ gói đang bán",
      !!catNew13 && catNew13.products.length === 1 && catNew13.products[0].imageUrl === "https://cdn.discordapp.com/item.png" && catNew13.products[0].minPrice === 70000, catNew13);
    const dcatQ13 = await listActivityDecorCatalog("ActAdm Decor New");
    check("13m4 catalog decor: q lọc theo tên SP, bộ không khớp bị loại",
      dcatQ13.collections.some((c) => c.id === colNew13.id) && !dcatQ13.collections.some((c) => c.id === colOld13.id), dcatQ13.collections.map((c) => c.id));
    const dsell13 = await listActivityDecorSellable();
    const sellNew13 = dsell13.products.find((p) => p.id === decorNew13.p.id);
    check("13m5 decor sellable: SP đang bán + gói giá > 0 + gắn đúng bộ",
      !!sellNew13 && sellNew13.collectionId === colNew13.id && sellNew13.variants.some((v) => v.id === decorNew13.v.id), sellNew13);
    const sellOld13 = dsell13.products.find((p) => p.id === decorOld13.p.id);
    check("13m5b decor sellable: SP thuộc bộ cc- MỞ LẠI có mặt trong form tạo đơn",
      !!sellOld13 && sellOld13.collectionId === colOld13.id && dsell13.collections.some((c) => c.id === colOld13.id), sellOld13);
    check("13m18 decor sellable: SP thuộc bộ TẮT THỦ CÔNG không vào form tạo đơn",
      !dsell13.products.some((p) => p.id === decorOff13.p.id) && !dsell13.collections.some((c) => c.id === colOff13.id), dsell13.collections.map((c) => c.id));
    const dOrder13 = await createActivityOrder(subAdmin, { orderKind: "decor", discordId: CUST_A, discordName: "Anh A", collectionId: colNew13.id, productId: decorNew13.p.id, variantId: decorNew13.v.id, qty: 2 });
    check("13m6 tạo đơn decor qua createActivityOrder(orderKind=decor) OK", dOrder13.ok === true, dOrder13);
    const dOrderRow13 = dOrder13.ok ? await prisma.premiumOrder.findUnique({ where: { code: dOrder13.data.code } }) : null;
    check("13m7 đơn decor AWAITING_PAYMENT + tổng = giá × SL", !!dOrderRow13 && dOrderRow13.status === "AWAITING_PAYMENT" && dOrderRow13.total === 140000, dOrderRow13 && { status: dOrderRow13.status, total: dOrderRow13.total });
    const wrongCol13 = await createActivityOrder(subAdmin, { orderKind: "decor", discordId: CUST_A, collectionId: colOld13.id, productId: decorNew13.p.id, variantId: decorNew13.v.id, qty: 1 });
    check("13m8 bộ cc- mở lại: SP của bộ khác qua bộ cc- → từ chối 'không thuộc bộ sưu tập'", wrongCol13.ok === false && /không thuộc bộ sưu tập/.test(wrongCol13.error || ""), wrongCol13);
    const ccOrder13 = await createActivityOrder(subAdmin, { orderKind: "decor", discordId: CUST_A, discordName: "Anh A", collectionId: colOld13.id, productId: decorOld13.p.id, variantId: decorOld13.v.id, qty: 1 });
    check("13m8c tạo đơn decor với bộ cc- MỞ LẠI + SP của chính bộ đó → OK", ccOrder13.ok === true, ccOrder13);
    const offCol13 = await createActivityDecorOrder(subAdmin, { discordId: CUST_A, collectionId: colOff13.id, productId: decorOff13.p.id, variantId: decorOff13.v.id, qty: 1 });
    check("13m19 bộ TẮT THỦ CÔNG → từ chối 'Bộ sưu tập không hợp lệ' khi tạo đơn decor", offCol13.ok === false && /Bộ sưu tập không hợp lệ/.test(offCol13.error || ""), offCol13);
    const crossCol13 = await createActivityOrder(subAdmin, { orderKind: "decor", discordId: CUST_A, collectionId: colOther13.id, productId: decorNew13.p.id, variantId: decorNew13.v.id, qty: 1 });
    check("13m8b SP thuộc bộ ss- khác → từ chối 'không thuộc bộ sưu tập'", crossCol13.ok === false && /không thuộc bộ sưu tập/.test(crossCol13.error || ""), crossCol13);
    const notDecor13 = await createActivityOrder(subAdmin, { orderKind: "decor", discordId: CUST_A, collectionId: colNew13.id, productId: prodId, variantId, qty: 1 });
    check("13m9 SP thường qua loại decor → từ chối 'không phải sản phẩm Trang trí'", notDecor13.ok === false && /không phải sản phẩm Trang trí/.test(notDecor13.error || ""), notDecor13);
    const wrongVar13 = await createActivityDecorOrder(subAdmin, { discordId: CUST_A, collectionId: colNew13.id, productId: decorNew13.p.id, variantId: decorOld13.v.id, qty: 1 });
    check("13m10 gói của SP khác → từ chối 'không thuộc sản phẩm'", wrongVar13.ok === false && /không thuộc sản phẩm/.test(wrongVar13.error || ""), wrongVar13);
    const badCol13 = await createActivityDecorOrder(subAdmin, { discordId: CUST_A, collectionId: colShop13.id, productId: decorNew13.p.id, variantId: decorNew13.v.id, qty: 1 });
    check("13m11 danh mục shop làm bộ sưu tập → từ chối 'Bộ sưu tập không hợp lệ'", badCol13.ok === false && /Bộ sưu tập không hợp lệ/.test(badCol13.error || ""), badCol13);
    res = await decorCatalogGET(req("/api/activity/admin/decor-catalog", undefined));
    check("13m12 route decor-catalog không phiên → 403", res.status === 403, res.status);
    check("13m13 nút + route ĐỒNG BỘ decor ĐÃ GỠ khỏi Mini App admin (Tín lệnh 2026-12-01)",
      !existsSync(new URL("../src/app/api/activity/admin/config/subsavr/sync/route.ts", import.meta.url))
      && !adminUi.includes("Đồng bộ ngay") && !adminUi.includes("DecorSyncBlock") && !adminUi.includes("config/subsavr/sync"));
    check("13m14 UI admin: khu decor còn dữ liệu decor-catalog + ảnh bìa",
      adminUi.includes("decor-catalog") && adminUi.includes("bannerUrl"));
    check("13m15 UI admin: form tạo đơn có loại Trang trí (segmented 2026-12-04) + khoá SP theo bộ",
      formSrc.includes('label: "Trang trí"') && formSrc.includes("sản phẩm thuộc bộ đó mới chọn được") && formSrc.includes('orderKind: "decor"'));
    check("13m16 UI admin: khu decor bỏ nhãn 'từ nguồn' ở SP/bộ sưu tập",
      !adminUi.includes("Bộ sưu tập (từ nguồn)") && !adminUi.includes(" · Nguồn: "));

    // Dọn fixture 13m: xoá ĐƠN decor trước (đơn giữ FK tới gói),
    // rồi mới xoá gói/sản phẩm/bộ sưu tập/provider.
    if (dOrder13.ok) await prisma.premiumOrder.deleteMany({ where: { code: dOrder13.data.code } });
    if (ccOrder13.ok) await prisma.premiumOrder.deleteMany({ where: { code: ccOrder13.data.code } });
    await prisma.premiumVariant.deleteMany({ where: { productId: { in: [decorOld13.p.id, decorNew13.p.id, decorOther13.p.id, decorOff13.p.id] } } });
    await prisma.premiumProduct.deleteMany({ where: { id: { in: [decorOld13.p.id, decorNew13.p.id, decorOther13.p.id, decorOff13.p.id] } } });
    await prisma.premiumCategory.deleteMany({ where: { id: { in: [colOld13.id, colNew13.id, colOther13.id, colShop13.id, colOff13.id] } } });
    await prisma.provider.delete({ where: { id: decorProvider13.id } });
    await setSetting("subsavr_enabled", origSubsavr ?? "");

    // Dọn fixture section 13 + khôi phục settings
    await prisma.premiumOrder.deleteMany({ where: { discordUserId: { in: [CUST_A, CUST_B] } } });
    await prisma.user.deleteMany({ where: { username: { in: [`dc_${CUST_A}`, `dc_${CUST_B}`] } } });
    await setSetting("discord_bot_token", origToken ?? "");
    await setSetting("discord_guild_id", origGuild ?? "");
  }

  /* 14. STICKY (Tín lệnh 2026-11-28 16:56): CRUD qua Mini App ghi
   * vào ĐÚNG setting discord_stickies dùng chung với bot +
   * dashboard; cờ off mới để tắt tạm (bot tôn trọng ở
   * handleStickyMessage). */
  {
    const CH = "999888777666555444";
    const origStickies = (await getSettings()).discord_stickies;
    // 14a: validate thuần
    check("14a plan: kênh rác → lỗi", planStickySave({ channelId: "abc", kind: "message", content: "x" }).ok === false);
    check("14a2 plan: message trống → lỗi", planStickySave({ channelId: CH, kind: "message", content: "  " }).ok === false);
    const planMsg = planStickySave({ channelId: CH, kind: "message", content: "  Xin chào kênh  " });
    check("14a3 plan: message OK + trim", planMsg.ok === true && planMsg.content === "Xin chào kênh", planMsg);
    check("14a4 plan: embed thiếu tiêu đề → lỗi", planStickySave({ channelId: CH, kind: "embed", embedTitle: "", embedDescription: "nội dung" }).ok === false);
    check("14a5 plan: màu sai → lỗi", planStickySave({ channelId: CH, kind: "embed", embedTitle: "T", embedDescription: "D", embedColor: "xanh" }).ok === false);
    check("14a6 plan: ảnh không https → lỗi", planStickySave({ channelId: CH, kind: "embed", embedTitle: "T", embedDescription: "D", embedImage: "http://a.b/c.png" }).ok === false);
    const planEmb = planStickySave({ channelId: CH, kind: "embed", embedTitle: "T", embedDescription: "D", embedColor: "#3866cc" });
    check("14a7 plan: embed OK, màu → số", planEmb.ok === true && planEmb.embed?.color === 0x3866cc, planEmb);

    // 14b: lưu message → setting dùng chung có entry đúng định dạng bot
    const saved1 = await saveActivitySticky(subAdmin, { channelId: CH, kind: "message", content: "Sticky test" });
    check("14b lưu sticky message OK", saved1.ok === true && saved1.data.created === true, saved1);
    let map = parseStickies((await getSettings()).discord_stickies);
    check("14b2 setting discord_stickies: entry message + msgId rỗng", !!map[CH] && map[CH].kind === "message" && map[CH].content === "Sticky test" && map[CH].msgId === "", map[CH]);

    // 14c: sửa sang embed — giữ lại content cũ + msgId như dashboard
    const saved2 = await saveActivitySticky(subAdmin, { channelId: CH, kind: "embed", embedTitle: "Embed T", embedDescription: "Embed D", embedColor: "#ff0000" });
    check("14c sửa sang embed OK (không phải tạo mới)", saved2.ok === true && saved2.data.created === false, saved2);
    map = parseStickies((await getSettings()).discord_stickies);
    check("14c2 embed lưu + content cũ được giữ", !!map[CH] && map[CH].kind === "embed" && map[CH].embed?.title === "Embed T" && map[CH].content === "Sticky test", map[CH]);
    const lst = await listActivityStickies();
    const row = lst.rows.find((r) => r.channelId === CH);
    check("14c3 list: thấy sticky + tóm tắt = tiêu đề embed", !!row && row.summary === "Embed T" && row.off === false, row);

    // 14d: tắt tạm — cờ off trong setting, stickyIsActive=false; bật lại xoá cờ
    const tOff = await toggleActivitySticky(subAdmin, CH, true);
    map = parseStickies((await getSettings()).discord_stickies);
    check("14d tắt tạm: off=true, bot sẽ bỏ qua", tOff.ok === true && map[CH]?.off === true && stickyIsActive(map[CH]) === false, map[CH]);
    const tOn = await toggleActivitySticky(subAdmin, CH, false);
    map = parseStickies((await getSettings()).discord_stickies);
    check("14d2 bật lại: cờ off biến mất", tOn.ok === true && map[CH]?.off === undefined && stickyIsActive(map[CH]) === true, map[CH]);
    const tBad = await toggleActivitySticky(subAdmin, "123456789012345678", true);
    check("14d3 toggle kênh không có sticky → lỗi", tBad.ok === false);

    // 14e: xoá + audit + route 403
    const del1 = await deleteActivitySticky(subAdmin, CH);
    map = parseStickies((await getSettings()).discord_stickies);
    check("14e xoá sticky OK, entry biến mất", del1.ok === true && !map[CH], del1);
    check("14e2 xoá lại → lỗi", (await deleteActivitySticky(subAdmin, CH)).ok === false);
    const auditSticky = await prisma.auditLog.findFirst({ where: { action: "activity.sticky.save", targetId: CH }, orderBy: { id: "desc" } });
    check("14e3 audit activity.sticky.save đã ghi", !!auditSticky, auditSticky?.action);
    res = await stickySavePOST(req("/api/activity/admin/sticky/save", undefined, { method: "POST", body: JSON.stringify({ channelId: CH, kind: "message", content: "x" }) }));
    check("14e4 route lưu sticky không phiên → 403", res.status === 403, res.status);

    await setSetting("discord_stickies", origStickies ?? "");
  }

  /* 15. GIVEAWAY (Tín lệnh 2026-11-28 16:56): tạo qua Mini App
   * ghi vào ĐÚNG hàng đợi discord_giveaway_requests của dashboard
   * (bot đăng), kết thúc sớm rút endsAt cho poller rút thăm, quay
   * lại ghi vào discord_giveaway_rerolls. */
  {
    const GUILD = "1505404647924564091";
    const GCH = "888777666555444333";
    const s0 = await getSettings();
    const origReq = s0.discord_giveaway_requests;
    const origReroll = s0.discord_giveaway_rerolls;
    await setSetting("discord_guild_id", GUILD);
    await setSetting("discord_bot_token", "fake-token-test");
    await setSetting("discord_giveaway_requests", "[]");
    await setSetting("discord_giveaway_rerolls", "[]");

    // 15a: tạo hợp lệ → đúng 1 yêu cầu trong hàng đợi, host = admin
    const created = await createActivityGiveaway(subAdmin, { prize: "GA Mini App", channelId: GCH, duration: "2h", winnerCount: 2 });
    check("15a tạo giveaway OK", created.ok === true, created);
    const queue1 = JSON.parse((await getSettings()).discord_giveaway_requests || "[]");
    check("15a2 hàng đợi có 1 yêu cầu, host = admin tạo, durationMs đúng", queue1.length === 1 && queue1[0].prize === "GA Mini App" && queue1[0].hostId === subAdmin.discordId && queue1[0].durationMs === 2 * 3600_000 && queue1[0].winnerCount === 2, queue1);
    const lst0 = await listActivityGiveaways();
    check("15a3 list: pending hiện yêu cầu đang chờ bot đăng", lst0.pending.length === 1 && lst0.pending[0].prize === "GA Mini App", lst0.pending);

    // 15a4: sponsor/requirement tuỳ chọn đi vào hàng đợi nguyên vẹn
    const created2 = await createActivityGiveaway(subAdmin, { prize: "GA Tài trợ", channelId: GCH, duration: "1h", winnerCount: 1, requirement: "Có role VIP", sponsor: "Puni Store" });
    const queue1b = JSON.parse((await getSettings()).discord_giveaway_requests || "[]");
    check("15a4 hàng đợi mang requirement + sponsor", created2.ok === true && queue1b.length === 2 && queue1b[1].requirement === "Có role VIP" && queue1b[1].sponsor === "Puni Store", queue1b);

    // 15b: validate fail-closed — hàng đợi không đổi
    const badDur = await createActivityGiveaway(subAdmin, { prize: "X", channelId: GCH, duration: "abc" });
    const badCh = await createActivityGiveaway(subAdmin, { prize: "X", channelId: "12", duration: "2h" });
    const badPrize = await createActivityGiveaway(subAdmin, { prize: " ", channelId: GCH, duration: "2h" });
    const queue2 = JSON.parse((await getSettings()).discord_giveaway_requests || "[]");
    check("15b tạo sai (duration/kênh/giải trống) → lỗi, hàng đợi nguyên", badDur.ok === false && badCh.ok === false && badPrize.ok === false && queue2.length === 2, { badDur, badCh });

    // 15c: mô phỏng bot đăng → bản ghi RUNNING; kết thúc sớm rút endsAt
    const rec = await createGiveawayRecord({
      guildId: GUILD, channelId: GCH, messageId: "777666555", prize: "GA Mini App",
      winnerCount: 2, hostId: subAdmin.discordId, hostName: subAdmin.username, endsAt: new Date(Date.now() + 3600_000),
    });
    check("15c bản ghi RUNNING như bot tạo", rec.status === "RUNNING", rec.status);
    const ended = await endActivityGiveaway(subAdmin, rec.id);
    const after = await getGiveawayById(rec.id);
    check("15c2 kết thúc sớm: endsAt rút về hiện tại (poller sẽ rút thăm)", ended.ok === true && !!after && after.endsAt.getTime() <= Date.now() + 2000, { ended, endsAt: after?.endsAt });
    const auditEnd = await prisma.auditLog.findFirst({ where: { action: "activity.giveaway.end", targetId: String(rec.id) }, orderBy: { id: "desc" } });
    check("15c3 audit activity.giveaway.end đã ghi", !!auditEnd, auditEnd?.action);

    // 15d: mô phỏng poller kết luận → ENDED; kết thúc nữa → lỗi; reroll ghi hàng đợi
    await updateGiveaway(rec.id, {});
    await prisma.discordGiveaway.update({ where: { id: rec.id }, data: { status: "ENDED", winners: JSON.stringify(["555444333222111000"]) } });
    check("15d kết thúc giveaway đã ENDED → lỗi", (await endActivityGiveaway(subAdmin, rec.id)).ok === false);
    const rr = await rerollActivityGiveaway(subAdmin, { id: rec.id, count: 1 });
    const rrQueue = JSON.parse((await getSettings()).discord_giveaway_rerolls || "[]");
    check("15d2 reroll: hàng đợi có yêu cầu đúng giveaway + count", rr.ok === true && rrQueue.length === 1 && rrQueue[0].giveawayId === rec.id && rrQueue[0].count === 1, { rr, rrQueue });
    const lst1 = await listActivityGiveaways();
    const hist = lst1.ended.find((g) => g.id === rec.id);
    check("15d3 lịch sử: giveaway ENDED + người thắng", !!hist && hist.winners.length === 1 && hist.winners[0] === "555444333222111000", hist);

    // 15e: reroll giveaway đang chạy → lỗi
    const rec2 = await createGiveawayRecord({
      guildId: GUILD, channelId: GCH, messageId: "777666556", prize: "GA đang chạy",
      winnerCount: 1, hostId: subAdmin.discordId, endsAt: new Date(Date.now() + 3600_000),
    });
    check("15e reroll giveaway RUNNING → lỗi", (await rerollActivityGiveaway(subAdmin, { id: rec2.id, count: 1 })).ok === false);

    // 15f: người tham gia qua REST giả — lọc bot
    const fakeReactions = async (url: string) => ({
      ok: true, status: 200,
      json: async () => ([
        { id: "555444333222111000", username: "nguoithang", global_name: "Người Thắng", avatar: null },
        { id: "999000111222333444", username: "botthamgia", bot: true },
      ]),
    });
    const parts = await listActivityGiveawayParticipants(rec.id, fakeReactions as any);
    check("15f participants: 1 người thật (bot bị lọc)", parts.ok === true && parts.data.rows.length === 1 && parts.data.rows[0].username === "nguoithang", parts);

    // 15g: route không phiên → 403
    res = await giveawayCreatePOST(req("/api/activity/admin/giveaway/create", undefined, { method: "POST", body: JSON.stringify({ prize: "X", channelId: GCH, duration: "2h" }) }));
    check("15g route tạo giveaway không phiên → 403", res.status === 403, res.status);

    await prisma.discordGiveaway.deleteMany({ where: { guildId: GUILD } });
    await setSetting("discord_giveaway_requests", origReq ?? "[]");
    await setSetting("discord_giveaway_rerolls", origReroll ?? "[]");
    await setSetting("discord_guild_id", s0.discord_guild_id ?? "");
    await setSetting("discord_bot_token", s0.discord_bot_token ?? "");
  }

  /* 16. DỌN KÊNH CLEAN/NUKE (Tín lệnh 2026-11-28 16:56): Mini App
   * ghi yêu cầu vào bảng DiscordModRequest, handler phía bot xử
   * lý bằng client giả — KHÔNG chạy thật lên kênh thật. Thiếu xác
   * nhận thì không có yêu cầu nào được tạo. */
  {
    const MCH = "777888999000111222";
    const MCH_NEW = "555000111222333444";
    const s0 = await getSettings();
    // 16a: plan thuần — xác nhận là bắt buộc, fail-closed
    check("16a plan thiếu confirm → lỗi", planModRequest({ kind: "clean", channelId: MCH, amount: 10 }).ok === false);
    check("16a2 plan clean amount 0 → lỗi", planModRequest({ kind: "clean", channelId: MCH, amount: 0, confirm: true }).ok === false);
    check("16a3 plan clean amount 101 → lỗi (như /clear tối đa 100)", planModRequest({ kind: "clean", channelId: MCH, amount: 101, confirm: true }).ok === false);
    const planClean = planModRequest({ kind: "clean", channelId: MCH, amount: 50, confirm: true });
    check("16a4 plan clean 50 OK", planClean.ok === true && planClean.kind === "CLEAN" && planClean.amount === 50, planClean);
    const planNuke = planModRequest({ kind: "nuke", channelId: MCH, confirm: true });
    check("16a5 plan nuke OK, amount null", planNuke.ok === true && planNuke.kind === "NUKE" && planNuke.amount === null, planNuke);
    check("16a6 plan kind lạ → lỗi", planModRequest({ kind: "purge", channelId: MCH, confirm: true }).ok === false);

    // 16b: qua wrapper Mini App — thiếu confirm KHÔNG sinh bản ghi
    const countBefore = await prisma.discordModRequest.count();
    const noConfirm = await createActivityModRequest(subAdmin, { kind: "clean", channelId: MCH, amount: 10 });
    check("16b tạo yêu cầu thiếu confirm → lỗi + không có bản ghi", noConfirm.ok === false && (await prisma.discordModRequest.count()) === countBefore, noConfirm);
    const createdClean = await createActivityModRequest(subAdmin, { kind: "clean", channelId: MCH, amount: 50, confirm: true });
    check("16b2 tạo yêu cầu clean có confirm OK", createdClean.ok === true, createdClean);
    const cleanRow = createdClean.ok ? await prisma.discordModRequest.findUnique({ where: { id: createdClean.data.id } }) : null;
    check("16b3 bản ghi PENDING + nguồn MINIAPP + người tạo đúng", !!cleanRow && cleanRow.status === "PENDING" && cleanRow.source === "MINIAPP" && cleanRow.requestedBy === subAdmin.discordId, cleanRow && { status: cleanRow.status, source: cleanRow.source });
    const auditMod = await prisma.auditLog.findFirst({ where: { action: "activity.modrequest.create", targetId: MCH }, orderBy: { id: "desc" } });
    check("16b4 audit activity.modrequest.create đã ghi", !!auditMod, auditMod?.action);

    // Client Discord GIẢ: kênh MCH tồn tại; bulkDelete trả 42;
    // clone trả kênh MCH_NEW; ghi lại lời gọi để đối chiếu.
    const calls: string[] = [];
    const mkHandle = (id: string, name: string): ModChannelHandle => ({
      id, name,
      bulkDelete: async (n: number) => { calls.push(`bulkDelete:${id}:${n}`); return 42; },
      cloneForNuke: async (reason: string) => { calls.push(`clone:${id}:${reason}`); return mkHandle(MCH_NEW, name); },
      sendNotice: async (text: string) => { calls.push(`notice:${id}:${text.slice(0, 20)}`); },
      deleteChannel: async (reason: string) => { calls.push(`delete:${id}:${reason}`); },
    });
    const mockAdapter: ModClientAdapter = {
      fetchTextChannel: async (channelId: string) => (channelId === MCH ? mkHandle(MCH, "kenh-test") : null),
    };

    // 16c: bot nhặt yêu cầu clean → DONE + kết quả có số tin đã xoá
    const ranClean = await runDueModRequests(mockAdapter, {});
    const cleanAfter = createdClean.ok ? await prisma.discordModRequest.findUnique({ where: { id: createdClean.data.id } }) : null;
    check("16c bot chạy clean: DONE + bulkDelete(50) + kết quả 42 tin", ranClean >= 1 && !!cleanAfter && cleanAfter.status === "DONE" && (cleanAfter.result || "").includes("42") && calls.includes(`bulkDelete:${MCH}:50`) && !!cleanAfter.doneAt, { ranClean, cleanAfter, calls });

    // 16d: NUKE — clone, trỏ lại cấu hình (kênh đơn + bảng giá),
    // bỏ sticky kênh cũ, xoá kênh cũ, ghi newChannelId
    await setSetting("discord_ch_orders", MCH);
    await setSetting("discord_price_channels", JSON.stringify({ premium: { channelId: MCH, msgId: "m1", hash: "h1" } }));
    await setSetting("discord_stickies", JSON.stringify({ [MCH]: { kind: "message", content: "st", msgId: "sm1" } }));
    const createdNuke = await createActivityModRequest(subAdmin, { kind: "nuke", channelId: MCH, confirm: true });
    check("16d tạo yêu cầu nuke OK", createdNuke.ok === true, createdNuke);
    await runDueModRequests(mockAdapter, {});
    const nukeAfter = createdNuke.ok ? await prisma.discordModRequest.findUnique({ where: { id: createdNuke.data.id } }) : null;
    const sAfter = await getSettings();
    const priceAfter = JSON.parse(sAfter.discord_price_channels || "{}");
    const stickiesAfter = JSON.parse(sAfter.discord_stickies || "{}");
    check("16d2 nuke DONE + newChannelId = kênh clone", !!nukeAfter && nukeAfter.status === "DONE" && nukeAfter.newChannelId === MCH_NEW, nukeAfter && { status: nukeAfter.status, newChannelId: nukeAfter.newChannelId });
    check("16d3 cấu hình trỏ sang kênh mới: ch_orders (bảng giá đã gỡ ở b3006d4 — repoint không còn đụng discord_price_channels)", sAfter.discord_ch_orders === MCH_NEW, { ch: sAfter.discord_ch_orders, priceAfter });
    check("16d4 sticky kênh cũ bị bỏ + clone/notice/delete đúng thứ tự", !stickiesAfter[MCH] && calls.some((c) => c.startsWith(`clone:${MCH}:`)) && calls.some((c) => c.startsWith(`notice:${MCH_NEW}:`)) && calls.some((c) => c.startsWith(`delete:${MCH}:`)), { stickiesAfter, calls });

    // 16e: kênh không tồn tại → FAILED có thông điệp, không crash
    const createdBad = await createActivityModRequest(subAdmin, { kind: "clean", channelId: "111000111000111000", amount: 5, confirm: true });
    await runDueModRequests(mockAdapter, {});
    const badAfter = createdBad.ok ? await prisma.discordModRequest.findUnique({ where: { id: createdBad.data.id } }) : null;
    check("16e kênh không thấy: FAILED + có lý do", !!badAfter && badAfter.status === "FAILED" && (badAfter.result || "").includes("Không tìm thấy kênh"), badAfter && { status: badAfter.status, result: badAfter.result });

    // 16f: executeModRequest trực tiếp với adapter rỗng → ném lỗi rõ
    let execErr = "";
    try {
      await executeModRequest({ kind: "CLEAN", channelId: "111000111000111000", amount: 5, requestedByName: "T", requestedBy: "1" }, { fetchTextChannel: async () => null });
    } catch (e: any) { execErr = String(e?.message || e); }
    check("16f execute kênh lạ → lỗi 'Không tìm thấy kênh'", execErr.includes("Không tìm thấy kênh"), execErr);

    // 16g: route không phiên → 403
    res = await modRequestCreatePOST(req("/api/activity/admin/modrequest/create", undefined, { method: "POST", body: JSON.stringify({ kind: "clean", channelId: MCH, amount: 5, confirm: true }) }));
    check("16g route dọn kênh không phiên → 403", res.status === 403, res.status);

    await prisma.discordModRequest.deleteMany({});
    await setSetting("discord_ch_orders", s0.discord_ch_orders ?? "");
    await setSetting("discord_price_channels", s0.discord_price_channels ?? "");
    await setSetting("discord_stickies", s0.discord_stickies ?? "");
  }

  /* 17. HUỶ ĐƠN (Tín lệnh 2026-11-28 16:58): chưa trả tiền → huỷ
   * + vô hiệu phiên thanh toán (claim cổng sau huỷ bị chặn); đã
   * nhận tiền → huỷ + ghi dấu đối soát hoàn THỦ CÔNG, tiền không
   * tự hoàn/không cộng ví; đã giao → không huỷ được. */
  {
    const CUST_C = "333222111000999888";
    // 17a: đơn chờ thanh toán + phiên PENDING + đã claim cổng
    const c1 = await createActivityOrder(subAdmin, { discordId: CUST_C, variantId, qty: 1 });
    check("17a tạo đơn chờ thanh toán OK", c1.ok === true, c1);
    const o1 = c1.ok ? await prisma.premiumOrder.findUnique({ where: { code: c1.data.code } }) : null;
    const shadowC = await prisma.user.findUnique({ where: { username: `dc_${CUST_C}` } });
    const pp1 = await prisma.purchasePayment.create({
      data: {
        code: "MUATEST17A", userId: shadowC!.id, method: "SEPAY", amount: 52000,
        status: "PENDING", providerData: "{}", snapshot: "{}", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    await prisma.premiumOrder.update({ where: { id: o1!.id }, data: { purchasePaymentId: pp1.id } });
    const claimBefore = await claimOrderGateway(o1!.id, "SEPAY", pp1.code, new Date(Date.now() + 15 * 60_000));
    check("17a2 trước huỷ: claim cổng OK (đơn còn chờ)", claimBefore.ok === true, claimBefore);
    const cancel1 = await cancelActivityOrder(subAdmin, c1.ok ? c1.data.code : "", "khách đổi ý");
    check("17a3 huỷ đơn chưa trả tiền OK + phiên bị huỷ theo", cancel1.ok === true && cancel1.data.wasPaid === false && cancel1.data.sessionCanceled === true, cancel1);
    const o1After = await prisma.premiumOrder.findUnique({ where: { id: o1!.id } });
    const pp1After = await prisma.purchasePayment.findUnique({ where: { id: pp1.id } });
    check("17a4 đơn CANCELED + phiên CANCELED", o1After?.status === "CANCELED" && pp1After?.status === "CANCELED", { o: o1After?.status, pp: pp1After?.status });
    const meta1 = JSON.parse(o1After?.discordMeta || "{}");
    check("17a5 khoá chọn cổng đã gỡ khỏi meta", !("payChoice" in meta1), meta1);
    const claimAfter = await claimOrderGateway(o1!.id, "SEPAY", pp1.code, new Date(Date.now() + 15 * 60_000));
    check("17a6 sau huỷ: claim cổng bị chặn not_waiting (tiền vào sau → đối soát, không tự giao)", claimAfter.ok === false && claimAfter.reason === "not_waiting", claimAfter);
    const auditCancel = await prisma.auditLog.findFirst({ where: { action: "activity.order.cancel", targetId: String(o1!.id) }, orderBy: { id: "desc" } });
    check("17a7 audit activity.order.cancel đã ghi", !!auditCancel, auditCancel?.action);

    // 17b: đơn ĐÃ nhận tiền (PAID) — huỷ được nhưng không tự hoàn
    const c2 = await createActivityOrder(subAdmin, { discordId: CUST_C, variantId, qty: 1 });
    const o2 = c2.ok ? await prisma.premiumOrder.findUnique({ where: { code: c2.data.code } }) : null;
    await prisma.premiumOrder.update({ where: { id: o2!.id }, data: { status: "PAID" } });
    const balBefore = (await prisma.user.findUnique({ where: { id: shadowC!.id }, select: { balance: true } }))?.balance;
    const cancel2 = await cancelActivityOrder(subAdmin, c2.ok ? c2.data.code : "", "hết hàng");
    check("17b huỷ đơn PAID OK, wasPaid=true", cancel2.ok === true && cancel2.data.wasPaid === true, cancel2);
    const o2After = await prisma.premiumOrder.findUnique({ where: { id: o2!.id } });
    const meta2 = JSON.parse(o2After?.discordMeta || "{}");
    check("17b2 đơn CANCELED + ghi dấu đối soát hoàn thủ công", o2After?.status === "CANCELED" && typeof meta2.payManualReview === "string" && meta2.payManualReview.includes("KHÔNG tự hoàn"), { status: o2After?.status, meta2 });
    const inReview = await prisma.premiumOrder.findFirst({ where: { id: o2!.id, discordMeta: { contains: "payManualReview" } }, select: { id: true } });
    check("17b3 đơn lọt vào truy vấn Chờ đối soát (meta payManualReview)", !!inReview, inReview);
    const balAfter = (await prisma.user.findUnique({ where: { id: shadowC!.id }, select: { balance: true } }))?.balance;
    check("17b4 ví khách KHÔNG đổi (không tự hoàn, không cộng ví)", balBefore === balAfter, { balBefore, balAfter });

    // 17c: trạng thái không huỷ được
    check("17c huỷ lại đơn đã CANCELED → lỗi", (await cancelActivityOrder(subAdmin, c2.ok ? c2.data.code : "")).ok === false);
    const c3 = await createActivityOrder(subAdmin, { discordId: CUST_C, variantId, qty: 1 });
    const o3 = c3.ok ? await prisma.premiumOrder.findUnique({ where: { code: c3.data.code } }) : null;
    await prisma.premiumOrder.update({ where: { id: o3!.id }, data: { status: "DELIVERED" } });
    const cancelDelivered = await cancelActivityOrder(subAdmin, c3.ok ? c3.data.code : "");
    const o3After = await prisma.premiumOrder.findUnique({ where: { id: o3!.id } });
    check("17c2 đơn DELIVERED không huỷ được, trạng thái nguyên", cancelDelivered.ok === false && o3After?.status === "DELIVERED", { cancelDelivered, status: o3After?.status });

    // 17d: route không phiên → 403
    res = await orderCancelPOST(req("/api/activity/admin/order/cancel", undefined, { method: "POST", body: JSON.stringify({ code: c1.ok ? c1.data.code : "" }) }));
    check("17d route huỷ đơn không phiên → 403", res.status === 403, res.status);

    await prisma.purchasePayment.deleteMany({ where: { id: pp1.id } });
    await prisma.premiumOrder.deleteMany({ where: { discordUserId: CUST_C } });
    await prisma.user.deleteMany({ where: { username: `dc_${CUST_C}` } });
  }

  /* 18. Ảnh sản phẩm TẢI LÊN (Tín lệnh 2026-11-28 17:53): form bỏ
   * dán link — route upload qua cổng admin, kiểm chữ ký file +
   * dung lượng ở lib; lưu sản phẩm với ảnh tải lên → imageUrl +
   * images JSON khớp; link ngoài cũ vẫn giữ (tương thích ngược);
   * giá trị lạ bị chặn; xoá ảnh bằng imageUrl null. */
  {
    const imgDir = mkdtempSync(pathJoin(tmpdir(), "actadm-img-"));
    const prevImgDir = process.env.PRODUCT_IMAGE_DIR;
    process.env.PRODUCT_IMAGE_DIR = imgDir;
    try {
      const pngBytes = new Uint8Array(Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        "base64",
      ));
      const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
      const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
      const textBytes = new TextEncoder().encode("day khong phai anh");

      check("18a nhận diện chữ ký PNG/JPG/WebP", sniffProductImageType(pngBytes) === "png" && sniffProductImageType(jpgBytes) === "jpg" && sniffProductImageType(webpBytes) === "webp");
      check("18b file chữ ký sai → null", sniffProductImageType(textBytes) === null && sniffProductImageType(new Uint8Array([0x89, 0x50, 0x00])) === null);

      const notImg = await saveProductImage(textBytes);
      check("18c lưu file không phải ảnh → bị chặn", notImg.ok === false, notImg);
      const tooBig = new Uint8Array(PRODUCT_IMAGE_MAX_BYTES + 1);
      tooBig.set(pngBytes.slice(0, 8), 0);
      const bigRes = await saveProductImage(tooBig);
      check("18d lưu ảnh quá 1MB → bị chặn", bigRes.ok === false, bigRes);
      const saved = await saveProductImage(pngBytes);
      check("18e lưu PNG hợp lệ → URL đúng định dạng", saved.ok === true && isProductImageUrl(saved.ok ? saved.url : ""), saved);
      const savedUrl = saved.ok ? saved.url : "";
      const readBack = await readProductImage(savedUrl.split("/").pop() || "");
      check("18f đọc lại file đã lưu → bytes + image/png", !!readBack && readBack.contentType === "image/png" && readBack.bytes.length === pngBytes.length);
      check("18g tên file lạ/traversal → null", (await readProductImage("../secret.png")) === null && (await readProductImage("abc.png")) === null && (await readProductImage("0".repeat(32) + ".png")) === null);

      const fdOf = (bytes: Uint8Array, name: string, type = "image/png") => {
        const fd = new FormData();
        fd.append("file", new File([Buffer.from(bytes)], name, { type }));
        return fd;
      };
      const upReq = (fd: FormData, token?: string) => new NextRequest("http://localhost/api/activity/admin/product/image", {
        method: "POST", body: fd, headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      res = await productImageUploadPOST(upReq(fdOf(pngBytes, "a.png")));
      check("18h route upload không phiên → 403", res.status === 403, res.status);
      // Route upload ảnh sản phẩm ĐÃ ĐÓNG ở bề mặt admin thường
      // (Tín chốt 2026-12-01 19:13 — sản phẩm chỉ xem ở đây):
      // có phiên admin vẫn 403 TRƯỚC mọi validate file.
      res = await productImageUploadPOST(upReq(fdOf(textBytes, "a.png"), subTok));
      check("18i route upload có phiên admin → 403 (đã đóng bề mặt ghi)", res.status === 403, res.status);
      res = await productImageUploadPOST(upReq(fdOf(tooBig, "big.png"), subTok));
      check("18j route upload quá dung lượng có phiên → 403 (đã đóng bề mặt ghi)", res.status === 403, res.status);
      res = await productImageUploadPOST(upReq(fdOf(pngBytes, "a.png"), subTok));
      body = await res.json();
      check("18k route upload PNG có phiên → 403 product_config_owner_only", res.status === 403 && body.error === "product_config_owner_only", { status: res.status, body });
      // URL ảnh cho các check phục vụ ảnh bên dưới: lấy từ lần
      // lưu THẲNG qua lib ở 18e (lib giữ nguyên — chỉ route ghi
      // qua bề mặt admin thường bị đóng).
      const upUrl: string = savedUrl;

      res = await productImageGET(new NextRequest(`http://localhost${upUrl}`), { params: Promise.resolve({ name: upUrl.split("/").pop() || "" }) });
      check("18l route phục vụ ảnh → 200 image/png", res.status === 200 && (res.headers.get("content-type") || "").includes("image/png"), res.status);
      res = await productImageGET(new NextRequest("http://localhost/api/activity/pimg/deadbeef.png"), { params: Promise.resolve({ name: "deadbeef.png" }) });
      check("18m route phục vụ tên lạ → 404", res.status === 404, res.status);

      const imgProd = await saveActivityProduct(subAdmin, { name: "ActAdm Img", slug: "actadm-img", categoryId: catId, fulfillment: "MANUAL", active: true, imageUrl: upUrl });
      check("18n tạo sản phẩm với ảnh tải lên", imgProd.ok === true, imgProd);
      const imgProdId = imgProd.ok ? imgProd.data.id : 0;
      const row1 = await prisma.premiumProduct.findUnique({ where: { id: imgProdId }, select: { imageUrl: true, images: true } });
      check("18o DB: imageUrl + images JSON khớp ảnh tải lên", row1?.imageUrl === upUrl && row1?.images === JSON.stringify([upUrl]), row1);

      const extEdit = await saveActivityProduct(subAdmin, { id: imgProdId, name: "ActAdm Img", slug: "actadm-img", categoryId: catId, fulfillment: "MANUAL", active: true, imageUrl: "https://example.com/anh-cu.jpg" });
      const row2 = await prisma.premiumProduct.findUnique({ where: { id: imgProdId }, select: { imageUrl: true } });
      check("18p link ảnh ngoài cũ vẫn lưu được (tương thích ngược)", extEdit.ok === true && row2?.imageUrl === "https://example.com/anh-cu.jpg", row2);

      const badEdit = await saveActivityProduct(subAdmin, { id: imgProdId, name: "ActAdm Img", slug: "actadm-img", categoryId: catId, fulfillment: "MANUAL", active: true, imageUrl: "javascript:alert(1)" });
      check("18q imageUrl lạ (không http/không nội bộ) → lỗi", badEdit.ok === false, badEdit);

      const clearEdit = await saveActivityProduct(subAdmin, { id: imgProdId, name: "ActAdm Img", slug: "actadm-img", categoryId: catId, fulfillment: "MANUAL", active: true, imageUrl: null });
      const row3 = await prisma.premiumProduct.findUnique({ where: { id: imgProdId }, select: { imageUrl: true, images: true } });
      check("18r xoá ảnh: imageUrl null → DB sạch cả hai trường", clearEdit.ok === true && row3?.imageUrl === null && row3?.images === null, row3);

      await prisma.premiumProduct.deleteMany({ where: { id: imgProdId } });
    } finally {
      if (prevImgDir === undefined) delete process.env.PRODUCT_IMAGE_DIR; else process.env.PRODUCT_IMAGE_DIR = prevImgDir;
      rmSync(imgDir, { recursive: true, force: true });
    }
  }

  /* Dọn fixture + khôi phục settings */
  await prisma.premiumOrder.deleteMany({ where: { id: { in: [order1.id, order2.id, deliverStockOrder.id, walletOrder.id] } } });
  await prisma.premiumStock.deleteMany({ where: { variantId: stockVarId } });
  await prisma.premiumVariant.deleteMany({ where: { productId: { in: [prodId, stockProdId, decor.id] } } });
  await prisma.premiumProduct.deleteMany({ where: { id: { in: [prodId, stockProdId, decor.id] } } });
  await prisma.premiumCategory.deleteMany({ where: { id: catId } });
  await prisma.provider.delete({ where: { id: provider.id } });
  await prisma.user.delete({ where: { id: buyer.id } });
  await prisma.user.delete({ where: { id: walletUser.id } });
  if (origAdmins !== undefined) await setSetting("discord_dash_admins", origAdmins ?? "");
  await setSetting("discord_dash_oauth_secret", origSecret ?? "");

  console.log(`\n== test-activity-admin: ${pass} PASS, ${fail} FAIL ==`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error("test-activity-admin CRASH", e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
