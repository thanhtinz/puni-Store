import "./test-bootstrap";
/* Test MÃ GIẢM GIÁ Mini App (Tín lệnh 2026-11-30 + phân loại đối
 * tượng 15:34): admin tạo mã (PUBLIC/PRIVATE/ROLE/USER) -> khách
 * xem "Mã giảm giá của tôi" (chỉ mã được dùng — PRIVATE không lộ,
 * ROLE chỉ hiện khi khớp role, USER chỉ hiện cho người được chỉ
 * định) -> áp/bỏ mã vào đơn chờ thanh toán (eligibility kiểm ở
 * server: sai đối tượng = từ chối như mã không tồn tại) -> webhook
 * SePay khớp số tiền PHẢI TRẢ (tổng - giảm).
 *
 * Phạm vi kiểm:
 *  1. Cổng: user coupons không phiên -> 401; admin coupons bằng
 *     phiên user thường -> 403; admin super tạo được 4 loại mã.
 *  2. Danh sách của tôi (lib, truyền role tường minh): A (không
 *     role) thấy PUBLIC + USER-của-A, KHÔNG thấy PRIVATE/ROLE;
 *     A kèm role đúng -> thấy ROLE; B chỉ thấy PUBLIC.
 *  3. Route danh sách của A: không có PRIVATE/ROLE; awaitingOrders
 *     chứa đơn chờ của A.
 *  4. Áp qua route: PUBLIC ok (giảm đúng, RESERVED, discountVnd
 *     ghi); áp mã 2 -> 400; bỏ mã -> RELEASED + 0đ; nhập tay
 *     PRIVATE -> dùng được; ROLE qua route (role Discord rỗng) ->
 *     400 "không tồn tại"; USER của A do B áp -> 400 "không tồn
 *     tại"; A áp mã USER của mình qua lib (role rỗng vẫn ok).
 *  5. Webhook SePay: đơn có giảm -> chuyển đúng số phải trả mới
 *     PAID; chuyển tổng gốc -> amount_mismatch; đơn không giảm
 *     chuyển thiếu -> amount_mismatch.
 *
 * Fixture: 2 user giả + đơn/mã tạo trực tiếp trong DB puni_store
 * + qua route/lib — XOÁ SẠCH sau (kể cả khi fail). Setting webhook
 * secret: đọc giá trị cũ, đặt giá trị test, khôi phục sau.
 * Chạy: npx tsx scripts/test-activity-coupon.ts
 * Cần env: DATABASE_URL (DB web), PUNI_STORE_DATABASE_URL,
 * APP_ENC_KEY, PUNI_STORE_ENC_KEY. Thiếu PUNI_STORE_DATABASE_URL
 * -> SKIP (exit 2).
 */
import { NextRequest } from "next/server";
import { signActivityToken } from "../src/lib/discord-activity";
import { getSettings } from "../src/lib/settings";
import { DASH_SUPER_ADMIN_ID } from "../src/lib/discord-dash";
import {
  getPuniPool, listPuniMyCoupons, applyPuniCouponToOrder,
  handlePuniSepayWebhook, encryptStockData, PAY_SETTING_KEYS,
} from "../src/lib/puni-store-db";
import { GET as userCouponsGET } from "../src/app/api/activity/user/coupons/route";
import { POST as userApplyPOST, DELETE as userRemoveDELETE } from "../src/app/api/activity/user/order/[code]/coupon/route";
import { GET as adminCouponsGET, POST as adminCouponsPOST } from "../src/app/api/activity/admin/puni-store/coupons/route";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const A = "990000000000000301";
const B = "990000000000000302";
const ROLE_ID = "111222333444555666";
const ORDER_A = "PUNI990301";
const ORDER_B = "PUNI990302";
const ORDER_C = "PUNI990303";

function req(url: string, token?: string): NextRequest {
  return new NextRequest(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
}
function reqPost(url: string, body: unknown, token?: string): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}
function reqDelete(url: string, token?: string): NextRequest {
  return new NextRequest(url, { method: "DELETE", headers: token ? { authorization: `Bearer ${token}` } : {} });
}
const ctx = (code: string) => ({ params: Promise.resolve({ code }) });

async function main() {
  if (!process.env.PUNI_STORE_DATABASE_URL) {
    console.log("SKIP: thiếu PUNI_STORE_DATABASE_URL — không kiểm được mã giảm giá.");
    process.exit(2);
  }
  const pool = getPuniPool();
  const s = await getSettings();
  const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
  const tokenA = signActivityToken({ id: A, name: "fixture_coupon_a" }, keyMat);
  const tokenB = signActivityToken({ id: B, name: "fixture_coupon_b" }, keyMat);
  const tokenAdmin = signActivityToken({ id: DASH_SUPER_ADMIN_ID, name: "super" }, keyMat);

  const couponCodes = ["GIAM10WEB", "BIMATWEB", "MAVIPWEB", "RIENGAWEB"];
  let oldSecret: string | null = null;
  let secretTouched = false;

  const cleanup = async () => {
    await pool.query(`DELETE FROM "CouponRedemption" WHERE "orderId" IN (SELECT id FROM "Order" WHERE code = ANY($1))`, [[ORDER_A, ORDER_B, ORDER_C]]);
    await pool.query(`DELETE FROM "OrderItem" WHERE "orderId" IN (SELECT id FROM "Order" WHERE code = ANY($1))`, [[ORDER_A, ORDER_B, ORDER_C]]);
    await pool.query(`DELETE FROM "Order" WHERE code = ANY($1)`, [[ORDER_A, ORDER_B, ORDER_C]]);
    await pool.query(`DELETE FROM "CouponUser" WHERE "couponId" IN (SELECT id FROM "Coupon" WHERE code = ANY($1))`, [couponCodes]);
    await pool.query(`DELETE FROM "Coupon" WHERE code = ANY($1)`, [couponCodes]);
    await pool.query(`DELETE FROM "DiscordUser" WHERE id = ANY($1)`, [[A, B]]);
    if (secretTouched) {
      if (oldSecret === null) {
        await pool.query(`DELETE FROM "Setting" WHERE key = $1`, [PAY_SETTING_KEYS.webhookSecret]);
      } else {
        await pool.query(`UPDATE "Setting" SET value = $1 WHERE key = $2`, [oldSecret, PAY_SETTING_KEYS.webhookSecret]);
      }
    }
  };

  try {
    await cleanup();

    // Fixture user + đơn chờ thanh toán 50.000đ
    for (const [id, name] of [[A, "fixture_coupon_a"], [B, "fixture_coupon_b"]] as const) {
      await pool.query(
        `INSERT INTO "DiscordUser" (id, username, "createdAt", "updatedAt") VALUES ($1, $2, now(), now())`,
        [id, name],
      );
    }
    const mkOrder = async (code: string, userId: string) => {
      const r = await pool.query(
        `INSERT INTO "Order" (id, code, "userId", status, "totalVnd", "discountVnd", "payMethod", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, 'AWAITING_PAYMENT', 50000, 0, 'SEPAY', now(), now()) RETURNING id`,
        [`ord-${code}`, code, userId],
      );
      await pool.query(
        `INSERT INTO "OrderItem" (id, "orderId", "productName", "variantName", "priceVnd", quantity)
         VALUES ($1, $2, 'CapCut Pro', '1 tháng', 50000, 1)`,
        [`item-${code}`, r.rows[0].id],
      );
    };
    await mkOrder(ORDER_A, A);
    await mkOrder(ORDER_B, B);
    await mkOrder(ORDER_C, A);

    // ---- 1. Cổng ----
    const noSession = await userCouponsGET(req("http://x/api/activity/user/coupons"));
    check("user coupons không phiên -> 401", noSession.status === 401, noSession.status);
    const userAsAdmin = await adminCouponsGET(req("http://x/api/activity/admin/puni-store/coupons", tokenA));
    check("admin coupons bằng phiên user -> 403", userAsAdmin.status === 403, userAsAdmin.status);

    const mkViaAdmin = async (body: Record<string, unknown>) => {
      const res = await adminCouponsPOST(reqPost("http://x/api/activity/admin/puni-store/coupons", body, tokenAdmin));
      const j = await res.json();
      return { status: res.status, j };
    };
    const c1 = await mkViaAdmin({ code: "GIAM10WEB", kind: "PERCENT", value: "10", audience: "PUBLIC" });
    check("admin tạo mã PUBLIC", c1.status === 200 && c1.j.ok === true, c1);
    const c2 = await mkViaAdmin({ code: "BIMATWEB", kind: "FIXED", value: "7000", audience: "PRIVATE" });
    check("admin tạo mã PRIVATE", c2.status === 200 && c2.j.ok === true, c2);
    const c3 = await mkViaAdmin({ code: "MAVIPWEB", kind: "PERCENT", value: "30", audience: "ROLE", roleId: ROLE_ID });
    check("admin tạo mã ROLE", c3.status === 200 && c3.j.ok === true, c3);
    const c4 = await mkViaAdmin({ code: "RIENGAWEB", kind: "FIXED", value: "9000", audience: "USER", userIds: [A] });
    check("admin tạo mã USER chỉ định A", c4.status === 200 && c4.j.ok === true, c4);
    const dup = await mkViaAdmin({ code: "GIAM10WEB", kind: "PERCENT", value: "5", audience: "PUBLIC" });
    check("tạo trùng mã -> 400", dup.status === 400, dup.status);
    const badRole = await mkViaAdmin({ code: "ROLETHIEU", kind: "PERCENT", value: "5", audience: "ROLE" });
    check("mã ROLE thiếu roleId -> 400", badRole.status === 400, badRole.status);

    // ---- 2. Danh sách của tôi (lib) ----
    const mineA = await listPuniMyCoupons(A, []);
    const codesA = mineA.map((c) => c.code);
    check("A thấy PUBLIC", codesA.includes("GIAM10WEB"), codesA);
    check("A thấy USER của mình", codesA.includes("RIENGAWEB"), codesA);
    check("A KHÔNG thấy PRIVATE", !codesA.includes("BIMATWEB"), codesA);
    check("A không role -> KHÔNG thấy ROLE", !codesA.includes("MAVIPWEB"), codesA);
    const mineAWithRole = await listPuniMyCoupons(A, [ROLE_ID]);
    check("A có role -> thấy ROLE", mineAWithRole.map((c) => c.code).includes("MAVIPWEB"));
    const mineB = await listPuniMyCoupons(B, []);
    const codesB = mineB.map((c) => c.code);
    check("B chỉ thấy PUBLIC (không USER của A, không PRIVATE/ROLE)",
      codesB.includes("GIAM10WEB") && !codesB.includes("RIENGAWEB") && !codesB.includes("BIMATWEB") && !codesB.includes("MAVIPWEB"), codesB);

    // ---- 3. Route danh sách ----
    const listRes = await userCouponsGET(req("http://x/api/activity/user/coupons", tokenA));
    const listJson = await listRes.json();
    check("route coupons của A -> 200", listRes.status === 200, listRes.status);
    const routeCodes = (listJson.coupons || []).map((c: { code: string }) => c.code);
    check("route: A thấy PUBLIC + USER, không PRIVATE/ROLE",
      routeCodes.includes("GIAM10WEB") && routeCodes.includes("RIENGAWEB") && !routeCodes.includes("BIMATWEB") && !routeCodes.includes("MAVIPWEB"), routeCodes);
    check("route: awaitingOrders chứa đơn chờ của A",
      Array.isArray(listJson.awaitingOrders) && listJson.awaitingOrders.includes(ORDER_A), listJson.awaitingOrders);

    // ---- 4. Áp/bỏ mã qua route + lib ----
    const apply = async (code: string, orderCode: string, token: string) => {
      const res = await userApplyPOST(reqPost(`http://x/api/activity/user/order/${orderCode}/coupon`, { code }, token), ctx(orderCode));
      return { status: res.status, j: await res.json() };
    };
    const a1 = await apply("GIAM10WEB", ORDER_A, tokenA);
    check("A áp PUBLIC vào đơn của mình", a1.status === 200 && a1.j.discountVnd === "5000" && a1.j.payableVnd === "45000", a1);
    const dbOrder = await pool.query(`SELECT "discountVnd"::text AS d FROM "Order" WHERE code = $1`, [ORDER_A]);
    check("DB: discountVnd = 5000", dbOrder.rows[0].d === "5000", dbOrder.rows[0]);
    const dbRed = await pool.query(
      `SELECT r.status FROM "CouponRedemption" r JOIN "Order" o ON o.id = r."orderId" WHERE o.code = $1`, [ORDER_A]);
    check("DB: redemption RESERVED", dbRed.rows[0]?.status === "RESERVED", dbRed.rows[0]);
    const a2 = await apply("BIMATWEB", ORDER_A, tokenA);
    check("áp mã thứ 2 vào cùng đơn -> 400", a2.status === 400, a2);
    const rmRes = await userRemoveDELETE(reqDelete(`http://x/api/activity/user/order/${ORDER_A}/coupon`, tokenA), ctx(ORDER_A));
    check("bỏ mã -> 200", rmRes.status === 200, rmRes.status);
    const dbOrder2 = await pool.query(`SELECT "discountVnd"::text AS d FROM "Order" WHERE code = $1`, [ORDER_A]);
    check("DB: bỏ mã -> discountVnd = 0", dbOrder2.rows[0].d === "0", dbOrder2.rows[0]);
    const a3 = await apply("bimatweb", ORDER_A, tokenA);
    check("nhập tay PRIVATE (chữ thường) -> dùng được", a3.status === 200 && a3.j.discountVnd === "7000", a3);
    await userRemoveDELETE(reqDelete(`http://x/api/activity/user/order/${ORDER_A}/coupon`, tokenA), ctx(ORDER_A));
    const a4 = await apply("MAVIPWEB", ORDER_A, tokenA);
    check("ROLE qua route (không có role) -> 400 như không tồn tại",
      a4.status === 400 && String(a4.j.error || "").includes("không tồn tại"), a4);
    const a5 = await apply("RIENGAWEB", ORDER_B, tokenB);
    check("B áp mã USER của A -> 400 như không tồn tại",
      a5.status === 400 && String(a5.j.error || "").includes("không tồn tại"), a5);
    const a6 = await applyPuniCouponToOrder(A, ORDER_C, "RIENGAWEB", []);
    check("A áp mã USER của mình (lib) -> giảm 9.000đ", a6.discountVnd === "9000" && a6.payableVnd === "41000", a6);
    const a7 = await applyPuniCouponToOrder(A, ORDER_A, "MAVIPWEB", [ROLE_ID]);
    check("A áp mã ROLE khi có role (lib) -> giảm 30% = 15.000đ", a7.discountVnd === "15000", a7);
    const cross = await apply("GIAM10WEB", ORDER_A, tokenB);
    check("B áp mã vào đơn của A -> 404 (không lộ đơn người khác)", cross.status === 404, cross.status);

    // ---- 5. Webhook SePay khớp số phải trả ----
    const oldRow = await pool.query(`SELECT value FROM "Setting" WHERE key = $1`, [PAY_SETTING_KEYS.webhookSecret]);
    oldSecret = oldRow.rowCount ? String(oldRow.rows[0].value) : null;
    const enc = encryptStockData("coupon-test-secret");
    if (oldRow.rowCount) {
      await pool.query(`UPDATE "Setting" SET value = $1 WHERE key = $2`, [enc, PAY_SETTING_KEYS.webhookSecret]);
    } else {
      await pool.query(`INSERT INTO "Setting" (key, value, "updatedAt") VALUES ($1, $2, NOW())`, [PAY_SETTING_KEYS.webhookSecret, enc]);
    }
    secretTouched = true;
    // ORDER_A đang có giảm 15.000 (MAVIPWEB) -> phải trả 35.000
    const whOk = await handlePuniSepayWebhook("Apikey coupon-test-secret", {
      content: `Thanh toan ${ORDER_A}`, transferAmount: 35000, referenceCode: "TEST-OK-1",
    });
    check("webhook: chuyển đúng số phải trả (đã giảm) -> PAID", whOk.payload.paid === true, whOk.payload);
    const whWrong = await handlePuniSepayWebhook("Apikey coupon-test-secret", {
      content: `Thanh toan ${ORDER_C}`, transferAmount: 50000, referenceCode: "TEST-WRONG-1",
    });
    check("webhook: đơn có giảm mà chuyển tổng gốc -> amount_mismatch",
      whWrong.payload.error === "amount_mismatch", whWrong.payload);
    const whOk2 = await handlePuniSepayWebhook("Apikey coupon-test-secret", {
      content: `Thanh toan ${ORDER_C}`, transferAmount: 41000, referenceCode: "TEST-OK-2",
    });
    check("webhook: đơn C chuyển đúng 41.000 (đã giảm) -> PAID", whOk2.payload.paid === true, whOk2.payload);
  } finally {
    await cleanup().catch(() => {});
    await pool.end().catch(() => {});
  }

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
