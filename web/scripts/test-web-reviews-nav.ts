import "./test-bootstrap";
/**
 * Kiểm chứng LƯỢT WEB 2026-12-01 20:04–20:14 (Tín lệnh nối tiếp):
 *  1. Cấu hình website + SEO ở /tinklh/cauhinhweb (trang + actions
 *     ghi đúng khoá Settings; trang chủ công khai đọc cấu hình).
 *  2. Đánh giá Discord -> web: Feedback theo đơn trong DB bot lọc
 *     ĐÚNG theo sản phẩm (lib + route), pool chung cho Decor,
 *     scope boost luôn rỗng (không bịa). Dữ liệu fixture dựng
 *     ngay trong DB TEST (bảng bot tối thiểu), không đụng
 *     production.
 *  3. Cửa web /user: bỏ nút "Quay lại hồ sơ" (prop hideBack), bỏ
 *     màn "Menu mở rộng" (mục đưa vào burger: Bài viết và hướng
 *     dẫn + Câu hỏi thường gặp), "Đánh giá nhân viên" bị chặn ở
 *     CẢ API (403 miniapp_only cho phiên via="web").
 *  4. Tái cấu trúc /tinklh: Nguồn cung cấp gộp (Veyra + gói boost
 *     + SubSavr markup), xoá tool /boost, Sản phẩm & Giá chỉ còn
 *     Premium + bật/tắt bộ Decor, gộp Admin phụ vào Nhân sự.
 *  5. URL lồng /tinklh/<slug> + luật 4 gốc: middleware redirect
 *     URL cũ -> URL lồng, rewrite slug -> route /d nội bộ (gọi
 *     thẳng middleware() như test-web-routes).
 *  6. Admin Mini App dàn phẳng (4 mục Bot Puni Store thành mục
 *     Menu trực tiếp) + cửa web staff/admin dùng burger chrome.
 *
 * Chạy qua runner chính thức: bash scripts/run-ci-tests.sh
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { Pool } from "pg";

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const has = (rel: string) => existsSync(fileURLToPath(new URL(rel, import.meta.url)));

const MARK = "FIXTURE_REVIEW_20261201";
const PA = "prod_rev_a", PB = "prod_rev_b";
const U1 = "991122334455667701";

async function main() {
  /* ---------- A. Kiểm nguồn UI/cấu trúc ---------- */
  {
    const user = read("../src/app/miniapp/activity-user.tsx");
    check("A1 user: StaffRatingView nhận hideBack + nút quay lại có điều kiện", user.includes("hideBack") && user.includes("Quay lại hồ sơ"));
    check("A2 user: Menu mở rộng chỉ hiện khi KHÔNG phải cửa web (webDoor)", user.includes("webDoor") && user.includes("{!webDoor && ("));
    check("A3 user: màn staffrate bị ép về main ở cửa web", user.includes('"staffrate"') && user.includes("webChrome"));
    const sup = read("../src/app/miniapp/support-user.tsx");
    check("A4 support: FaqView/SupportView/NotificationsView đều nhận hideBack", (sup.match(/hideBack/g) || []).length >= 6);
    const chrome = read("../src/app/w/web-user-chrome.tsx");
    check("A5 burger web: có mục Bài viết và hướng dẫn + Câu hỏi thường gặp riêng", chrome.includes('key: "support"') && chrome.includes('key: "faq"'));
    check("A6 burger web: KHÔNG có mục Đánh giá nhân viên (không key staffrate, không nhãn NAV)", !chrome.includes("staffrate") && !chrome.includes('vi: "Đánh giá nhân viên"'));
    const sr = read("../src/app/api/activity/user/staff-ratings/route.ts");
    check("A7 API staff-ratings: chặn cửa web bằng 403 miniapp_only", sr.includes("miniapp_only") && sr.includes('via === "web"'));
  }
  {
    const adm = read("../src/app/miniapp/activity-admin.tsx");
    check("A8 admin: Menu có 4 mục dàn phẳng (recruit/aisupport/staffratings/supportcontent)",
      adm.includes('key: "recruit"') && adm.includes('key: "aisupport"') && adm.includes('key: "staffratings"') && adm.includes('key: "supportcontent"'));
    check("A9 admin: không còn trang gộp punistore + file puni-store-admin đã xoá",
      !adm.includes('"punistore"') && !has("../src/app/miniapp/puni-store-admin.tsx"));
    check("A10 admin: webChrome ẩn footer/MenuSheet", adm.includes("webChrome") && adm.includes("!webChrome &&"));
    const staff = read("../src/app/miniapp/activity-staff.tsx");
    check("A11 staff: webChrome ẩn footer menu cố định", staff.includes("webChrome") && staff.includes("!webChrome &&"));
    const app = read("../src/app/miniapp/activity-app.tsx");
    check("A12 app: cửa web staff/admin bọc WebPanelChrome", (app.match(/WebPanelChrome/g) || []).length >= 3);
  }
  {
    const layout = read("../src/app/d/(dash)/layout.tsx");
    check("A13 dash NAV: đủ URL lồng mới, không còn /boost /access /san-pham phẳng",
      layout.includes("/tinklh/sanpham") && layout.includes("/tinklh/nhansu") && layout.includes("/tinklh/nguoncungcap") && layout.includes("/tinklh/cauhinhweb")
      && !layout.includes('href: "/boost"') && !layout.includes('href: "/access"') && !layout.includes('href: "/san-pham"'));
    const provActions = read("../src/app/d/(dash)/providers/actions.ts");
    check("A14 Nguồn cung cấp: có action Veyra key + gói boost + SubSavr markup, PAGE lồng",
      provActions.includes("saveVeyraKeyAction") && provActions.includes("saveBoostPackageAction") && provActions.includes("markupByType")
      && provActions.includes('const PAGE = "/tinklh/nguoncungcap"'));
    const spActions = read("../src/app/d/(dash)/san-pham/actions.ts");
    check("A15 Sản phẩm & Giá: không còn action boost/markup, PAGE lồng",
      !spActions.includes("saveBoostPackageAction") && !spActions.includes("saveDecorMarkupAction") && spActions.includes('const PAGE = "/tinklh/sanpham"'));
    check("A16 tool /boost đã xoá hẳn (thư mục không còn)", !has("../src/app/d/(dash)/boost/page.tsx"));
    const staffPage = read("../src/app/d/(dash)/staff/page.tsx");
    check("A17 trang gộp Nhân sự & Admin phụ: có mục Admin phụ + form thêm/xoá",
      staffPage.includes("Nhân sự & Admin phụ") && staffPage.includes("addDashAdminAction") && staffPage.includes("removeDashAdminAction"));
    const accessPage = read("../src/app/d/(dash)/access/page.tsx");
    check("A18 trang Admin phụ cũ chỉ còn redirect về trang gộp", accessPage.includes('redirect("/tinklh/nhansu")'));
    const siteActions = read("../src/app/d/(dash)/cauhinhweb/actions.ts");
    check("A19 Cấu hình website + SEO: ghi đủ khoá (site_name/seo/og/index) + audit",
      ["site_name", "site_tagline", "discord_invite_url", "footer_text", "seo_default_title", "meta_description", "og_image_url", "meta_keywords", "seo_indexing"]
        .every((k) => siteActions.includes(`"${k}"`)) && siteActions.includes("dash.site_config.save"));
    const pub = read("../src/app/pub/page.tsx");
    check("A20 trang chủ công khai đọc cấu hình web (site_name + discord_invite_url + footer_text)",
      pub.includes("discord_invite_url") && pub.includes("site_name") && pub.includes("footer_text"));
    const shop = read("../src/app/miniapp/web-shop-v10.tsx");
    check("A21 shop web: ReviewsBlock gắn ở panel catalog/boost + trang danh sách decor",
      shop.includes("ReviewsBlock") && shop.includes('scope="product"') && shop.includes('scope="boost"') && shop.includes('scope="general"'));
  }

  /* ---------- B. Middleware: URL lồng + luật 4 gốc ---------- */
  {
    const { middleware } = await import("../src/middleware");
    const reqWith = (url: string, host: string) => new NextRequest(url, { headers: { host } });
    const mw = async (path: string) => middleware(reqWith(`https://punistore.com${path}`, "punistore.com"));
    const loc = (res: Response) => res.headers.get("location") || "";
    const rw = (res: Response) => decodeURIComponent(res.headers.get("x-middleware-rewrite") || "");
    check("B1 /nhan-su -> 307 /tinklh/nhansu", (await mw("/nhan-su")).status === 307 && loc(await mw("/nhan-su")).endsWith("/tinklh/nhansu"));
    check("B2 /access -> 307 /tinklh/nhansu", loc(await mw("/access")).endsWith("/tinklh/nhansu"));
    check("B3 /san-pham -> 307 /tinklh/sanpham (hết Not Found)", loc(await mw("/san-pham")).endsWith("/tinklh/sanpham"));
    check("B4 /providers -> 307 /tinklh/nguoncungcap", loc(await mw("/providers")).endsWith("/tinklh/nguoncungcap"));
    check("B5 /puni-gateway -> 307 /tinklh/congthanhtoan", loc(await mw("/puni-gateway")).endsWith("/tinklh/congthanhtoan"));
    check("B6 /boost (tool đã bỏ) -> 307 /tinklh/nguoncungcap", loc(await mw("/boost")).endsWith("/tinklh/nguoncungcap"));
    // B7/B8 CẬP NHẬT theo tái cấu trúc web (Tín lệnh 2026-12-03):
    // /orders là trang Đơn hàng của KHÁCH ở đường dẫn gốc (rewrite
    // trong suốt /w/user/orders), KHÔNG còn redirect về /tinklh;
    // /bot vẫn là trang dash -> 307 /tinklh/bot như cũ.
    check("B7 /orders rewrite /w/user/orders (trang khách ở gốc) + /bot -> 307 /tinklh/bot", rw(await mw("/orders")).endsWith("/w/user/orders") && loc(await mw("/bot")).endsWith("/tinklh/bot"));
    check("B8 /orders/<mã> KHÔNG bị kéo về /tinklh nữa", !loc(await mw("/orders/PUNI100001")).includes("/tinklh"));
    check("B9 /tinklh/nhansu rewrite nội bộ /d/staff", rw(await mw("/tinklh/nhansu")).endsWith("/d/staff"));
    check("B10 /tinklh/sanpham rewrite /d/san-pham", rw(await mw("/tinklh/sanpham")).endsWith("/d/san-pham"));
    check("B11 /tinklh/nguoncungcap rewrite /d/providers", rw(await mw("/tinklh/nguoncungcap")).endsWith("/d/providers"));
    check("B12 /tinklh/cauhinhweb rewrite /d/cauhinhweb", rw(await mw("/tinklh/cauhinhweb")).endsWith("/d/cauhinhweb"));
    check("B13 /tinklh/congthanhtoan rewrite /d/puni-gateway", rw(await mw("/tinklh/congthanhtoan")).endsWith("/d/puni-gateway"));
    // B14 CẬP NHẬT (tái cấu trúc 2026-12-03): /user cũ -> 301 về
    // trang gốc /profile; /tinklh vẫn rewrite /d.
    check("B14 /tinklh rewrite /d, /user cũ -> 301 /profile", rw(await mw("/tinklh")).endsWith("/d") && loc(await mw("/user")).endsWith("/profile"));
    check("B15 redirect giữ query (?msg=)", loc(await mw("/san-pham?msg=ok")).includes("msg=ok"));
  }

  /* ---------- C. Dữ liệu Feedback: lọc đúng sản phẩm ---------- */
  process.env.PUNI_STORE_DATABASE_URL = process.env.DATABASE_URL;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(`DROP TABLE IF EXISTS "Feedback","OrderItem","Order","Variant","Product","DiscordUser" CASCADE`);
  await pool.query(`
    CREATE TABLE "DiscordUser" (id text PRIMARY KEY, username text NOT NULL, "globalName" text, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now());
    CREATE TABLE "Product" (id text PRIMARY KEY, name text NOT NULL);
    CREATE TABLE "Variant" (id text PRIMARY KEY, "productId" text, name text NOT NULL);
    CREATE TABLE "Order" (id text PRIMARY KEY, "userId" text NOT NULL, code text, status text, "totalVnd" bigint DEFAULT 0, "createdAt" timestamptz NOT NULL DEFAULT now());
    CREATE TABLE "OrderItem" (id text PRIMARY KEY, "orderId" text NOT NULL, "variantId" text);
    CREATE TABLE "Feedback" (id text PRIMARY KEY, "orderId" text NOT NULL, "userId" text NOT NULL, content text NOT NULL, "channelId" text, "messageId" text, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now());
  `);
  // Từng lệnh riêng: gộp nhiều lệnh CÓ tham số vào một query sẽ bị
  // Postgres từ chối ("cannot insert multiple commands into a
  // prepared statement").
  await pool.query(`INSERT INTO "DiscordUser" (id, username, "globalName") VALUES ($1,'khach_a','Khách A')`, [U1]);
  await pool.query(`INSERT INTO "Product" (id, name) VALUES ($1,'Sản phẩm A'),($2,'Sản phẩm B')`, [PA, PB]);
  await pool.query(`INSERT INTO "Variant" (id, "productId", name) VALUES ('var_a',$1,'Gói A 1 tháng'),('var_b',$2,'Gói B 1 tháng')`, [PA, PB]);
  await pool.query(`INSERT INTO "Order" (id, "userId", code, status) VALUES ('ord_a',$1,'PUNI100001','COMPLETED'),('ord_b',$1,'PUNI100002','COMPLETED')`, [U1]);
  await pool.query(`INSERT INTO "OrderItem" (id, "orderId", "variantId") VALUES ('oi_a','ord_a','var_a'),('oi_b','ord_b','var_b')`);
  await pool.query(
    `INSERT INTO "Feedback" (id, "orderId", "userId", content) VALUES
       ('fb_a','ord_a',$1,'Sản phẩm A dùng rất ổn ${MARK}'),
       ('fb_b','ord_b',$1,'B cũng được ${MARK}')`,
    [U1],
  );
  try {
    const db = await import("../src/lib/puni-store-db");
    const fa = await db.listPuniProductFeedback(PA, 20);
    check("C1 feedback sản phẩm A: đúng 1 lượt, đúng nội dung A", fa.total === 1 && fa.items.length === 1 && fa.items[0].content.includes("Sản phẩm A"), `total=${fa.total}`);
    check("C2 feedback sản phẩm A: tên khách = globalName, kèm tên sản phẩm/gói", fa.items[0]?.customerName === "Khách A" && fa.items[0]?.productName === "Sản phẩm A" && fa.items[0]?.variantName === "Gói A 1 tháng");
    const fb = await db.listPuniProductFeedback(PB, 20);
    check("C3 feedback sản phẩm B: chỉ có feedback B, không lẫn A", fb.total === 1 && fb.items[0].content.includes("B cũng được") && !fb.items.some((i) => i.content.includes("Sản phẩm A")));
    const gen = await db.listPuniRecentFeedback(20);
    check("C4 pool chung (decor): đủ 2 feedback", gen.total === 2 && gen.items.length === 2, `total=${gen.total}`);

    /* ---------- D. Route reviews + chặn staff-ratings ở cửa web ---------- */
    const { getSettings } = await import("../src/lib/settings");
    const { signActivityToken } = await import("../src/lib/discord-activity");
    const s = await getSettings();
    const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
    const webTok = signActivityToken({ id: U1, name: "khach_a", tgt: "user", via: "web" }, keyMat);
    const appTok = signActivityToken({ id: U1, name: "khach_a", tgt: "user" }, keyMat);
    const authReq = (url: string, tok: string) => new NextRequest(url, { headers: { authorization: `Bearer ${tok}` } });

    const reviews = await import("../src/app/api/activity/user/shop/reviews/route");
    const rA = await reviews.GET(authReq(`https://punistore.com/api/activity/user/shop/reviews?scope=product&productId=${PA}`, webTok));
    const jA = await rA.json();
    check("D1 route reviews scope=product A: 200 + đúng feedback A", rA.status === 200 && jA.total === 1 && jA.items[0].content.includes("Sản phẩm A"), `status=${rA.status}`);
    const rBoost = await reviews.GET(authReq("https://punistore.com/api/activity/user/shop/reviews?scope=boost", webTok));
    const jBoost = await rBoost.json();
    check("D2 route reviews scope=boost: luôn rỗng (không bịa)", rBoost.status === 200 && jBoost.total === 0 && jBoost.items.length === 0);
    const rGen = await reviews.GET(authReq("https://punistore.com/api/activity/user/shop/reviews?scope=general", webTok));
    const jGen = await rGen.json();
    check("D3 route reviews scope=general: đủ pool chung", rGen.status === 200 && jGen.total === 2);
    const rApp = await reviews.GET(authReq(`https://punistore.com/api/activity/user/shop/reviews?scope=product&productId=${PA}`, appTok));
    check("D4 route reviews: phiên Mini App (không via=web) bị chặn ở guard shop web", rApp.status === 403);

    const srRoute = await import("../src/app/api/activity/user/staff-ratings/route");
    const srWeb = await srRoute.GET(authReq("https://punistore.com/api/activity/user/staff-ratings", webTok));
    const srWebJ = await srWeb.json().catch(() => ({}));
    check("D5 staff-ratings GET cửa web: 403 miniapp_only", srWeb.status === 403 && srWebJ.error === "miniapp_only", `status=${srWeb.status}`);
    const srApp = await srRoute.GET(authReq("https://punistore.com/api/activity/user/staff-ratings", appTok));
    const srAppJ = await srApp.json().catch(() => ({}));
    check("D6 staff-ratings GET cửa Mini App: KHÔNG bị miniapp_only", !(srApp.status === 403 && srAppJ.error === "miniapp_only"), `status=${srApp.status}`);
  } finally {
    await pool.query(`DROP TABLE IF EXISTS "Feedback","OrderItem","Order","Variant","Product","DiscordUser" CASCADE`);
    await pool.end();
  }

  /* ── §E. Lượt ĐĂNG NHẬP WEB (2026-12-01 20:28 + 20:34) ── */
  const { signActivityToken: signE, ACTIVITY_COOKIE } = await import("../src/lib/discord-activity");
  const { getSettings: getSettingsE } = await import("../src/lib/settings");
  const { middleware: middlewareE } = await import("../src/middleware");
  const sE = await getSettingsE();
  const keyMat = `${process.env.APP_ENC_KEY || ""}|${sE.discord_dash_oauth_secret || ""}`;
  const signActivityToken = signE;
  const webTok = signE({ id: "777000111222333", name: "khach_a", tgt: "user", via: "web" }, keyMat);
  const popupSrc = read("../src/app/w/login-popup.tsx");
  check("E1 popup đăng nhập: 2 nút Google + Discord + dòng chính sách/điều khoản", popupSrc.includes("/api/web-auth/google/login") && popupSrc.includes("/api/web-auth/login?surface=") && popupSrc.includes("/dieu-khoan") && popupSrc.includes("/chinh-sach-bao-mat"));
  const shellSrc = read("../src/app/w/_shell.tsx");
  check("E2 vỏ web: chưa phiên -> WebLoginGate (popup); sai đích -> /api/web-auth/enter", shellSrc.includes("WebLoginGate") && shellSrc.includes("/api/web-auth/enter?surface="));
  const enterSrc = read("../src/app/api/web-auth/enter/route.ts");
  check("E3 enter: kiểm vai TƯƠI webSurfaceGate + phiên Google chỉ vào được user", enterSrc.includes("webSurfaceGate") && enterSrc.includes('provider === "google"'));
  const bridgeSrc = read("../src/app/api/web-auth/dash-bridge/route.ts");
  check("E4 dash-bridge: dashOwnerGate + cấp DASH_COOKIE, loại phiên Google", bridgeSrc.includes("dashOwnerGate") && bridgeSrc.includes("DASH_COOKIE") && bridgeSrc.includes('provider === "google"'));
  const dashLoginSrc = read("../src/app/d/login/page.tsx");
  check("E5 trang login dash: có phiên web đủ quyền -> rẽ qua dash-bridge", dashLoginSrc.includes("/api/web-auth/dash-bridge") && dashLoginSrc.includes("getActivitySessionFromToken"));
  const gLoginSrc = read("../src/app/api/web-auth/google/login/route.ts");
  const gCbSrc = read("../src/app/api/web-auth/google/callback/route.ts");
  check("E6 Google: login kiểm getSocialConfig (chưa cấu hình -> google_pending); callback resolveSocialUser + phiên pid=google", gLoginSrc.includes("getSocialConfig") && gLoginSrc.includes("google_pending") && gCbSrc.includes("resolveSocialUser") && gCbSrc.includes('"google"'));
  const pubClientSrc = read("../src/app/pub/client.tsx");
  check("E7 header landing: có viewer -> chip tên (không nút Đăng nhập); chưa phiên -> nút mở popup; có Đăng xuất", pubClientSrc.includes("data.viewer") && pubClientSrc.includes("LoginPopup") && pubClientSrc.includes("/api/web-auth/logout"));

  const { verifyActivityToken } = await import("../src/lib/discord-activity");
  const gTok = signActivityToken({ id: "g42", name: "Khách Google", tgt: "user", via: "web", pid: "google" }, keyMat);
  const gVer = verifyActivityToken(gTok, keyMat);
  check("E8 token Google (id g<userId> + pid) xác minh được, pid=google", !!gVer && gVer.pid === "google" && gVer.id === "g42");
  const badTok = signActivityToken({ id: "g42", name: "Giả", tgt: "user", via: "web" }, keyMat);
  check("E9 token id g* nhưng THIẾU pid=google -> bị từ chối", verifyActivityToken(badTok, keyMat) === null);

  const { GET: enterGET } = await import("../src/app/api/web-auth/enter/route");
  const enterReq = (surface: string, tok?: string) => new NextRequest(`https://punistore.com/api/web-auth/enter?surface=${surface}`, tok ? { headers: { cookie: `${ACTIVITY_COOKIE}=${tok}` } } : undefined);
  const loc = (r: Response) => r.headers.get("location") || "";
  const eUser = await enterGET(enterReq("user", webTok));
  check("E10 enter: phiên web (đích staff) vào user -> cấp lại cookie đích user + về /user", (eUser.status === 307 || eUser.status === 200) && loc(eUser).endsWith("/user") && (eUser.headers.get("set-cookie") || "").includes(ACTIVITY_COOKIE), `status=${eUser.status} loc=${loc(eUser)}`);
  const eAdmin = await enterGET(enterReq("admin", webTok));
  check("E11 enter: tài khoản thường vào admin -> bị chặn ?denied=1", loc(eAdmin).includes("/admin?denied=1"), loc(eAdmin));
  const eGoogleStaff = await enterGET(enterReq("staff", gTok));
  check("E12 enter: phiên Google vào staff -> bị chặn ?denied=1 (khu gắn Discord)", loc(eGoogleStaff).includes("/staff?denied=1"), loc(eGoogleStaff));
  const eGoogleUser = await enterGET(enterReq("user", gTok));
  // E13 CẬP NHẬT (tái cấu trúc 2026-12-03): đích vào của khách
  // là trang gốc /profile, không còn tiền tố /user.
  check("E13 enter: phiên Google vào user -> qua (mua hàng mức khách)", loc(eGoogleUser).endsWith("/profile"), loc(eGoogleUser));
  const eAnon = await enterGET(enterReq("staff"));
  check("E14 enter: không phiên -> về luồng đăng nhập của bề mặt", loc(eAnon).includes("/api/web-auth/login?surface=staff"), loc(eAnon));

  const { setSetting } = await import("../src/lib/settings");
  const savedDashEnabled = sE.discord_dash_enabled;
  try {
    await setSetting("discord_dash_enabled", "1");
    const { GET: bridgeGET } = await import("../src/app/api/web-auth/dash-bridge/route");
    const superTok = signActivityToken({ id: "847746890808164383", name: "Chủ shop", tgt: "user", via: "web" }, keyMat);
    const bSuper = await bridgeGET(new NextRequest("https://punistore.com/api/web-auth/dash-bridge", { headers: { cookie: `${ACTIVITY_COOKIE}=${superTok}` } }));
    check("E15 dash-bridge: phiên web của CHỦ SHOP -> cấp ddash_session + về /tinklh", loc(bSuper).endsWith("/tinklh") && (bSuper.headers.get("set-cookie") || "").includes("ddash_session"), `status=${bSuper.status} loc=${loc(bSuper)}`);
    const bNorm = await bridgeGET(new NextRequest("https://punistore.com/api/web-auth/dash-bridge", { headers: { cookie: `${ACTIVITY_COOKIE}=${webTok}` } }));
    check("E16 dash-bridge: tài khoản thường -> bị chặn về /login?err", loc(bNorm).includes("/login?err="), loc(bNorm));
    const bGoogle = await bridgeGET(new NextRequest("https://punistore.com/api/web-auth/dash-bridge", { headers: { cookie: `${ACTIVITY_COOKIE}=${gTok}` } }));
    check("E17 dash-bridge: phiên Google -> bị chặn", loc(bGoogle).includes("/login?err="), loc(bGoogle));
  } finally {
    await setSetting("discord_dash_enabled", savedDashEnabled);
  }

  /* ── §F. Email hỗ trợ chính thức (2026-12-01 20:49) ── */
  const settingsSrc = read("../src/lib/settings.ts");
  check("F1 Setting support_email mặc định support@punistore.com", settingsSrc.includes('support_email: "support@punistore.com"'));
  const siteCfgPage = read("../src/app/d/(dash)/cauhinhweb/page.tsx");
  const siteCfgActions = read("../src/app/d/(dash)/cauhinhweb/actions.ts");
  check("F2 Cấu hình website: có trường support_email + action lưu nó", siteCfgPage.includes('name="support_email"') && siteCfgActions.includes('"support_email"'));
  const pubClientF = read("../src/app/pub/client.tsx");
  // Dòng hỗ trợ cuối lưới shop dời vào web-shop-v10.tsx (lượt
  // 2026-12-03, thêm lựa chọn tham gia server Discord): mailto
  // nay dựng từ catalog.supportEmail trong file đó; client.tsx
  // vẫn truyền data.supportEmail xuống.
  const shopV10F = read("../src/app/miniapp/web-shop-v10.tsx");
  check("F3 footer trang chủ: hiện email hỗ trợ dạng mailto từ data.supportEmail", pubClientF.includes("data.supportEmail") && shopV10F.includes("mailto:${catalog.supportEmail}"));
  const supportRouteSrc = read("../src/app/api/activity/user/support/route.ts");
  const supportUserSrc = read("../src/app/miniapp/support-user.tsx");
  check("F4 bề mặt Hỗ trợ/FAQ: API trả supportEmail + view hiện SupportEmailLine", supportRouteSrc.includes("supportEmail") && supportUserSrc.includes("SupportEmailLine") && supportUserSrc.includes("support@") === false);
  check("F5 giá trị Setting trên DB test đọc ra đúng mặc định/chủ shop đặt", typeof sE.support_email === "string" && sE.support_email.includes("@"));

  const mwPol = async (p: string) => middlewareE(new NextRequest(`https://punistore.com${p}`, { headers: { host: "punistore.com" } }));
  check("E18 middleware: /dieu-khoan + /chinh-sach-bao-mat -> trang /pub tương ứng", ((await mwPol("/dieu-khoan")).headers.get("x-middleware-rewrite") || "").endsWith("/pub/dieu-khoan") && ((await mwPol("/chinh-sach-bao-mat")).headers.get("x-middleware-rewrite") || "").endsWith("/pub/chinh-sach-bao-mat"));

  console.log(`\n== test-web-reviews-nav: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
