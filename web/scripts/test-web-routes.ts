import "./test-bootstrap";
/* Test ROUTE WEB THẬT của bề mặt bot Puni Store (Tín lệnh
 * 2026-12-01: /user /staff /admin vào được bằng cả web lẫn Mini
 * App; web + bot CHUNG dữ liệu; web mua trực tiếp, thanh toán
 * trực tiếp từng đơn — KHÔNG ví/số dư):
 *  A. Token phiên: dấu cửa via="web" ký/kiểm đúng; token Mini App
 *     (không via) -> via undefined; sửa token -> null.
 *  B. createWebActivitySession: phiên mang tgt bề mặt + via web;
 *     getActivitySessionFromToken đọc lại đúng.
 *  C. Middleware: host web /user /staff /admin -> rewrite /w/*;
 *     /tinklh -> /d; /nhan-su -> /d/staff; /bot -> /d/bot (dash
 *     cũ nguyên vẹn); /admin/* vẫn redirect về /; host chính
 *     /w/* -> 404.
 *  D. /api/web-auth/login: chưa phiên -> 302 sang Discord kèm
 *     cookie state của luồng web; đã có phiên web đúng bề mặt ->
 *     về thẳng trang; surface sai -> về /.
 *  E. Nhánh web trong callback OAuth dash (fetch Discord giả):
 *     surface user -> cấp cookie phiên (tgt=user, via=web);
 *     staff không role -> ?denied=1, KHÔNG cookie; admin là
 *     super-admin -> cookie tgt=admin; KHÔNG cookie web -> rơi
 *     xuống luồng dash như cũ.
 *  F. Cổng shop cửa web: phiên Mini App gọi catalog/buy ->
 *     403 web_door_required; không phiên -> 401.
 *  G. (Chỉ khi có PUNI_TEST_STORE_URL — DB puni_store SCRATCH)
 *     createPuniWebOrder: tạo đơn thật trong DB bot (mã PUNI từ
 *     seq, giữ kho RESERVED, snapshot OrderItem, tạo khách),
 *     hết kho -> OUT_OF_STOCK, mã giảm sai -> đơn bị huỷ + nhả
 *     kho, mã đúng -> discountVnd khớp, pay-info chỉ chủ đơn.
 * Chạy: npx tsx scripts/test-web-routes.ts (DB test web; mục G
 * cần thêm env PUNI_TEST_STORE_URL trỏ DB scratch của bot). */
import { NextRequest } from "next/server";
import {
  signActivityToken, verifyActivityToken, createWebActivitySession, getActivitySessionFromToken,
  ACTIVITY_COOKIE,
} from "../src/lib/discord-activity";
import { getSettings, setSetting } from "../src/lib/settings";
import { DASH_SUPER_ADMIN_ID } from "../src/lib/discord-dash";
import { middleware } from "../src/middleware";
import { GET as webLogin } from "../src/app/api/web-auth/login/route";
import { GET as oauthCallback } from "../src/app/d/auth/discord/callback/route";
import { GET as shopCatalog } from "../src/app/api/activity/user/shop/catalog/route";
import { POST as shopBuy } from "../src/app/api/activity/user/shop/buy/route";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const USER_ID = "990000000000000101";
const STAFFLESS_ID = "990000000000000102";

function reqWith(url: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(url, { headers });
}
function setCookies(res: Response): string {
  const anyRes = res as unknown as { headers: { getSetCookie?: () => string[] } };
  const list = anyRes.headers.getSetCookie?.() || [];
  return list.join("\n");
}
function decodePayload(token: string): Record<string, unknown> {
  const part = token.split(".")[0];
  return JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
}

async function main() {
  // Cố định OAuth secret trong DB test NGAY TỪ ĐẦU: mọi token ký
  // trong suite (kể cả qua createWebActivitySession) phải khớp
  // khoá vật liệu suy từ settings hiện hành ở các guard.
  await setSetting("discord_dash_oauth_secret", "test-secret-web-routes");
  const settings = await getSettings();
  const keyMaterial = `${process.env.APP_ENC_KEY || ""}|${settings.discord_dash_oauth_secret || ""}`;

  /* A. Dấu cửa via trong token */
  const webTok = signActivityToken({ id: USER_ID, name: "Web Tester", tgt: "user", via: "web" }, keyMaterial);
  const vWeb = verifyActivityToken(webTok, keyMaterial);
  check("A1 token web: via=web + tgt=user", vWeb?.via === "web" && vWeb?.tgt === "user" && vWeb?.id === USER_ID, vWeb);
  const appTok = signActivityToken({ id: USER_ID, name: "App Tester", tgt: "user" }, keyMaterial);
  check("A2 token Mini App: via undefined", verifyActivityToken(appTok, keyMaterial)?.via === undefined);
  check("A3 token sửa -> null", verifyActivityToken(webTok.slice(0, -2) + "xx", keyMaterial) === null);

  /* B. Cấp phiên cửa web */
  const minted = await createWebActivitySession(USER_ID, "Web Tester", "staff");
  const vMint = verifyActivityToken(minted.token, keyMaterial);
  check("B1 phiên web: tgt=staff + via=web", vMint?.tgt === "staff" && vMint?.via === "web", vMint);
  check("B2 profile intent = staff", minted.profile.intent === "staff", minted.profile);
  const fromToken = await getActivitySessionFromToken(minted.token);
  check("B3 đọc lại từ token thô", fromToken?.discordId === USER_ID && fromToken?.target === "staff" && fromToken?.via === "web", fromToken);
  check("B4 token rác -> null", (await getActivitySessionFromToken("khong-phai-token")) === null);

  /* C. Middleware */
  const mw = async (path: string, host = "store.puni.bot") => middleware(reqWith(`https://${host}${path}`, { host }));
  const rewriteOf = (res: Response) => res.headers.get("x-middleware-rewrite") || "";
  // C1–C4 kiểm trên host HIỆN HÀNH punistore.com (trên host cũ
  // store.puni.bot các cửa web 301 sang host mới — xem C5b).
  check("C1 /user -> /w/user", rewriteOf(await mw("/user", "punistore.com")).endsWith("/w/user"), rewriteOf(await mw("/user", "punistore.com")));
  check("C2 /staff -> /w/staff", rewriteOf(await mw("/staff", "punistore.com")).endsWith("/w/staff"));
  check("C3 /admin -> /w/admin (không redirect)", rewriteOf(await mw("/admin", "punistore.com")).endsWith("/w/admin") && (await mw("/admin", "punistore.com")).status === 200);
  check("C4 /tinklh -> /d", rewriteOf(await mw("/tinklh", "punistore.com")).endsWith("/d"));
  // Từ lượt URL lồng 2026-12-01 20:11 + luật 4 gốc 20:14: trên
  // host MỚI /nhan-su + /bot 307 về /tinklh/<...>; trên host cũ
  // chúng 301 sang host mới giữ nguyên path (rồi mới lồng tiếp).
  check("C5 /nhan-su (host mới) -> 307 /tinklh/nhansu", (await mw("/nhan-su", "punistore.com")).status === 307 && ((await mw("/nhan-su", "punistore.com")).headers.get("location") || "").endsWith("/tinklh/nhansu"));
  check("C5b /nhan-su (host cũ) -> 301 sang host mới", (await mw("/nhan-su")).status === 301 && ((await mw("/nhan-su")).headers.get("location") || "") === "https://punistore.com/nhan-su");
  check("C6 /bot (host mới) -> 307 /tinklh/bot", (await mw("/bot", "punistore.com")).status === 307 && ((await mw("/bot", "punistore.com")).headers.get("location") || "").endsWith("/tinklh/bot"));
  const admSub = await mw("/admin/san-pham", "punistore.com");
  check("C7 /admin/* vẫn redirect về /", admSub.status === 307 && (admSub.headers.get("location") || "").endsWith("punistore.com/"), admSub.headers.get("location"));
  check("C8 host chính /w/user -> 404", (await mw("/w/user", "bntshop.com")).status === 404);
  check("C9 /miniapp không rewrite", rewriteOf(await mw("/miniapp")) === "");

  /* D. Route bắt đầu đăng nhập web */
  const loginUser = await webLogin(reqWith("https://store.puni.bot/api/web-auth/login?surface=user"));
  const locLogin = loginUser.headers.get("location") || "";
  check("D1 chưa phiên -> 302 Discord", loginUser.status === 307 || loginUser.status === 302, loginUser.status);
  check("D2 đích là Discord authorize", locLogin.startsWith("https://discord.com/oauth2/authorize"), locLogin);
  check("D3 cookie state luồng web mang surface", setCookies(loginUser).includes("pweb_oauth_state=") && /(%3Auser|:user)/.test(setCookies(loginUser)), setCookies(loginUser));
  const sess = await createWebActivitySession(USER_ID, "Web Tester", "user");
  const loginAgain = await webLogin(reqWith("https://store.puni.bot/api/web-auth/login?surface=user", {
    cookie: `${ACTIVITY_COOKIE}=${sess.token}`,
  }));
  check("D4 đã có phiên web -> về thẳng /user", (loginAgain.headers.get("location") || "").endsWith("/user"), loginAgain.headers.get("location"));
  const loginBad = await webLogin(reqWith("https://store.puni.bot/api/web-auth/login?surface=xyz"));
  check("D5 surface sai -> về /", (loginBad.headers.get("location") || "").endsWith("punistore.com/"), loginBad.headers.get("location"));

  /* E. Nhánh web trong callback OAuth (fetch giả) */
  const realFetch = globalThis.fetch;
  let mockIdentityId = USER_ID;
  globalThis.fetch = (async (input: unknown) => {
    const u = String(input);
    if (u.includes("/api/oauth2/token")) {
      return new Response(JSON.stringify({ access_token: "mock-access" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.includes("/api/users/@me")) {
      return new Response(JSON.stringify({ id: mockIdentityId, username: "mockuser", global_name: "Mock User" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  try {
    const cbUser = await oauthCallback(reqWith(
      "https://store.puni.bot/auth/discord/callback?code=abc&state=st1",
      { cookie: "pweb_oauth_state=st1:user" },
    ));
    check("E1 callback user -> về /user", (cbUser.headers.get("location") || "").endsWith("/user"), cbUser.headers.get("location"));
    const cookieLine = setCookies(cbUser).split("\n").find((l) => l.startsWith(`${ACTIVITY_COOKIE}=`)) || "";
    const issued = cookieLine.slice(ACTIVITY_COOKIE.length + 1).split(";")[0];
    check("E2 cookie phiên được cấp", issued.length > 10, cookieLine.slice(0, 60));
    const payload = issued ? decodePayload(issued) : {};
    check("E3 token mang via=web + tgt=user + đúng id", payload.via === "web" && payload.tgt === "user" && payload.id === USER_ID, payload);

    mockIdentityId = STAFFLESS_ID;
    const cbStaff = await oauthCallback(reqWith(
      "https://store.puni.bot/auth/discord/callback?code=abc&state=st2",
      { cookie: "pweb_oauth_state=st2:staff" },
    ));
    check("E4 staff không role -> ?denied=1", (cbStaff.headers.get("location") || "").includes("/staff?denied=1"), cbStaff.headers.get("location"));
    check("E5 denied KHÔNG cấp cookie phiên", !setCookies(cbStaff).includes(`${ACTIVITY_COOKIE}=`));

    mockIdentityId = DASH_SUPER_ADMIN_ID;
    const cbAdmin = await oauthCallback(reqWith(
      "https://store.puni.bot/auth/discord/callback?code=abc&state=st3",
      { cookie: "pweb_oauth_state=st3:admin" },
    ));
    const adminCookie = setCookies(cbAdmin).split("\n").find((l) => l.startsWith(`${ACTIVITY_COOKIE}=`)) || "";
    const adminToken = adminCookie.slice(ACTIVITY_COOKIE.length + 1).split(";")[0];
    check("E6 super-admin -> /admin + tgt=admin", (cbAdmin.headers.get("location") || "").endsWith("/admin") && adminToken.length > 10 && decodePayload(adminToken).tgt === "admin");

    const cbDash = await oauthCallback(reqWith("https://store.puni.bot/auth/discord/callback?code=abc&state=whatever"));
    check("E7 không cookie web -> luồng dash (về /login?err)", (cbDash.headers.get("location") || "").includes("/login?err="), cbDash.headers.get("location"));
  } finally {
    globalThis.fetch = realFetch;
  }

  /* F. Cổng shop: chỉ cửa web */
  const appSess = await createWebActivitySession(USER_ID, "Web Tester", "user");
  void appSess;
  const appDoorToken = signActivityToken({ id: USER_ID, name: "App", tgt: "user" }, keyMaterial);
  const catApp = await shopCatalog(reqWith("https://store.puni.bot/api/activity/user/shop/catalog", {
    authorization: `Bearer ${appDoorToken}`,
  }));
  check("F1 phiên Mini App gọi catalog -> 403 web_door_required", catApp.status === 403 && (await catApp.json()).error === "web_door_required", catApp.status);
  const catAnon = await shopCatalog(reqWith("https://store.puni.bot/api/activity/user/shop/catalog"));
  check("F2 không phiên -> 401", catAnon.status === 401, catAnon.status);
  const buyApp = await shopBuy(reqWith("https://store.puni.bot/api/activity/user/shop/buy", {
    authorization: `Bearer ${appDoorToken}`,
    "content-type": "application/json",
  }));
  check("F3 phiên Mini App gọi buy -> 403", buyApp.status === 403, buyApp.status);

  /* G. Lõi tạo đơn web trên DB bot SCRATCH (tuỳ chọn) */
  const scratch = process.env.PUNI_TEST_STORE_URL || "";
  if (!scratch) {
    console.log("SKIP G (chưa đặt PUNI_TEST_STORE_URL)");
  } else {
    process.env.PUNI_STORE_DATABASE_URL = scratch;
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: scratch });
    const cuid = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    try {
      await pool.query(`DELETE FROM "OrderItem" WHERE "orderId" IN (SELECT id FROM "Order" WHERE "userId" IN ($1, $2))`, [USER_ID, STAFFLESS_ID]).catch(() => {});
      await pool.query(`DELETE FROM "CouponRedemption" WHERE "userId" IN ($1, $2)`, [USER_ID, STAFFLESS_ID]).catch(() => {});
      await pool.query(`DELETE FROM "Order" WHERE "userId" IN ($1, $2)`, [USER_ID, STAFFLESS_ID]).catch(() => {});
      await pool.query(`DELETE FROM "StockItem" WHERE "variantId" IN (SELECT id FROM "Variant" WHERE "productId" IN (SELECT id FROM "Product" WHERE slug LIKE 'webtest-%'))`).catch(() => {});
      await pool.query(`DELETE FROM "Variant" WHERE "productId" IN (SELECT id FROM "Product" WHERE slug LIKE 'webtest-%')`).catch(() => {});
      await pool.query(`DELETE FROM "Product" WHERE slug LIKE 'webtest-%'`).catch(() => {});
      await pool.query(`DELETE FROM "Coupon" WHERE code = 'WEBTEST10K'`).catch(() => {});
      await pool.query(`DELETE FROM "DiscordUser" WHERE id IN ($1, $2)`, [USER_ID, STAFFLESS_ID]).catch(() => {});
      const setRow = async (k: string, v: string) => {
        await pool.query(`INSERT INTO "Setting" (key, value, "createdAt", "updatedAt") VALUES ($1, $2, now(), now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`, [k, v]);
      };
      await setRow("pay_enabled", "1");
      await setRow("pay_bank_code", "VCB");
      await setRow("pay_bank_account", "0123456789");
      await setRow("pay_bank_holder", "TEST SHOP");
      await setRow("pay_session_minutes", "15");
      const catId = cuid(), prodId = cuid(), varId = cuid();
      await pool.query(`INSERT INTO "Category" (id, name, slug, "sortOrder", active, "createdAt", "updatedAt") VALUES ($1, 'WebTest', 'webtest-cat', 0, true, now(), now()) ON CONFLICT (id) DO NOTHING`, [catId]).catch(() => {});
      await pool.query(`INSERT INTO "Product" (id, "categoryId", name, slug, active, "createdAt", "updatedAt") VALUES ($1, NULL, 'Gói WebTest', 'webtest-prod', true, now(), now())`, [prodId]);
      await pool.query(`INSERT INTO "Variant" (id, "productId", name, "priceVnd", active, "createdAt", "updatedAt") VALUES ($1, $2, '1 tháng', 50000, true, now(), now())`, [varId, prodId]);
      for (let i = 0; i < 3; i++) {
        await pool.query(`INSERT INTO "StockItem" (id, "variantId", "dataEnc", status, "createdAt", "updatedAt") VALUES ($1, $2, 'enc-test', 'AVAILABLE', now(), now())`, [cuid(), varId]);
      }
      await pool.query(`INSERT INTO "Coupon" (id, code, kind, value, "minOrderVnd", active, audience, "createdAt", "updatedAt") VALUES ($1, 'WEBTEST10K', 'FIXED', 10000, 0, true, 'PUBLIC', now(), now())`, [cuid()]);

      const { createPuniWebOrder, getPuniWebPayInfo } = await import("../src/lib/puni-store-db");
      const r1 = await createPuniWebOrder({
        discordId: USER_ID, username: "Web Tester", variantId: varId, quantity: 2, memberRoleIds: [], payMethod: "SEPAY",
      });
      check("G1 mã đơn PUNI từ seq", /^PUNI\d{6,}$/.test(r1.orderCode), r1.orderCode);
      check("G2 tổng = giá x số lượng", r1.totalVnd === "100000" && r1.payableVnd === "100000", r1);
      check("G3 SePay: nội dung = mã đơn + có QR", r1.sepay?.content === r1.orderCode && !!r1.sepay?.qrUrl, r1.sepay);
      const reserved = await pool.query(`SELECT COUNT(*)::int AS n FROM "StockItem" WHERE "variantId" = $1 AND status = 'RESERVED'`, [varId]);
      check("G4 kho RESERVED = 2", reserved.rows[0].n === 2, reserved.rows[0]);
      const du = await pool.query(`SELECT id FROM "DiscordUser" WHERE id = $1`, [USER_ID]);
      check("G5 khách được tạo trong DB bot", du.rowCount === 1);

      let oos = "";
      try {
        await createPuniWebOrder({ discordId: USER_ID, username: "Web Tester", variantId: varId, quantity: 2, memberRoleIds: [], payMethod: "SEPAY" });
      } catch (e) { oos = String((e as Error).message); }
      check("G6 mua quá kho còn -> lỗi hết kho", /Kho chỉ còn 1/.test(oos), oos);

      const r2 = await createPuniWebOrder({
        discordId: USER_ID, username: "Web Tester", variantId: varId, quantity: 1,
        couponCode: "WEBTEST10K", memberRoleIds: [], payMethod: "SEPAY",
      });
      check("G7 mã đúng -> giảm 10000, phải trả 40000", r2.discountVnd === "10000" && r2.payableVnd === "40000", r2);

      const var2 = cuid();
      await pool.query(`INSERT INTO "Variant" (id, "productId", name, "priceVnd", active, "createdAt", "updatedAt") VALUES ($1, $2, '2 tháng', 90000, true, now(), now())`, [var2, prodId]);
      await pool.query(`INSERT INTO "StockItem" (id, "variantId", "dataEnc", status, "createdAt", "updatedAt") VALUES ($1, $2, 'enc-test', 'AVAILABLE', now(), now())`, [cuid(), var2]);
      let badCouponErr = "";
      try {
        await createPuniWebOrder({
          discordId: USER_ID, username: "Web Tester", variantId: var2, quantity: 1,
          couponCode: "KHONGTONTAI", memberRoleIds: [], payMethod: "SEPAY",
        });
      } catch (e) { badCouponErr = String((e as Error).message); }
      check("G8 mã sai -> lỗi rõ", badCouponErr.length > 0, badCouponErr);
      const leftOpen = await pool.query(`SELECT COUNT(*)::int AS n FROM "Order" WHERE "userId" = $1 AND status = 'AWAITING_PAYMENT' AND id IN (SELECT "orderId" FROM "OrderItem" WHERE "variantId" = $2)`, [USER_ID, var2]);
      const stockBack = await pool.query(`SELECT COUNT(*)::int AS n FROM "StockItem" WHERE "variantId" = $1 AND status = 'AVAILABLE'`, [var2]);
      check("G9 mã sai -> đơn bị huỷ + kho nhả lại", leftOpen.rows[0].n === 0 && stockBack.rows[0].n === 1, { leftOpen: leftOpen.rows[0], stockBack: stockBack.rows[0] });

      const info = await getPuniWebPayInfo(USER_ID, r1.orderCode);
      check("G10 pay-info của chủ đơn", info?.orderCode === r1.orderCode && info?.sepay?.content === r1.orderCode, info);
      check("G11 pay-info của người lạ -> null", (await getPuniWebPayInfo(STAFFLESS_ID, r1.orderCode)) === null);

      const webSess = await createWebActivitySession(USER_ID, "Web Tester", "user");
      const buyRes = await shopBuy(new NextRequest("https://store.puni.bot/api/activity/user/shop/buy", {
        method: "POST",
        headers: { authorization: `Bearer ${webSess.token}`, "content-type": "application/json" },
        body: JSON.stringify({ variantId: var2, quantity: 1, payMethod: "SEPAY" }),
      }));
      const buyJson = await buyRes.json().catch(() => null);
      check("G12 route buy bằng phiên web -> 200 + mã đơn", buyRes.status === 200 && /^PUNI\d{6,}$/.test(buyJson?.order?.orderCode || ""), { status: buyRes.status, buyJson });
    } finally {
      await pool.end().catch(() => {});
    }
  }

  console.log(`\n== test-web-routes: ${pass} PASS / ${fail} FAIL ==`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => {
  console.error("SUITE ERROR", e);
  process.exit(1);
});
