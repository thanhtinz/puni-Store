import "./test-bootstrap";
/* Test Mini App NGƯỜI DÙNG (lệnh /user — Tín lệnh 2026-11-30):
 * mặt khách của Mini App phải KHOÁ dữ liệu theo đúng Discord ID
 * của phiên Activity — user A không đọc được đơn của user B.
 *
 * Phạm vi kiểm:
 *  1. Không phiên / phiên giả -> 401 ở cả 4 route user.
 *  2. Bridge: prepareUserLaunch cho user THƯỜNG (ngoài allowlist
 *     admin) vẫn ok + intent ghi đúng "user"; prepareAdminLaunch
 *     cho cùng user đó = not_admin (đối chứng: /user không
 *     allowlist, /admin có); discordId rác -> bad_request.
 *  3. Profile: thống kê chỉ tính đơn của chính chủ (đơn chờ thanh
 *     toán không tính vào chi tiêu; chi tiêu chỉ từ đơn đã chốt).
 *  4. Danh sách đơn: chỉ đơn của chính chủ.
 *  5. Chi tiết đơn: chủ đơn xem được NỘI DUNG ĐÃ GIAO đã giải mã
 *     của chính mình; mở mã đơn của NGƯỜI KHÁC -> 404 và nội dung
 *     giao của họ KHÔNG xuất hiện trong phản hồi (cả 2 chiều).
 *  6. BXH: hạng/tổng chi tiêu của chính chủ đúng; dòng BXH không
 *     kèm mã đơn / nội dung giao của bất kỳ ai.
 *  7. Rank chi tiêu (hàm thuần computePuniRank — cơ chế bot cũ):
 *     bậc theo mốc cấu hình, tiến độ = chi tiêu/mốc kế (ca
 *     2.480.000/3.000.000 = 82,7% như thẻ cũ), ca chưa có rank,
 *     ca rank cao nhất, ca chưa cấu hình.
 *  8. Profile route trả đủ khối discord (avatar CDN, banner
 *     string|null) + rank đúng dạng.
 *  9. Đơn hàng TÌM KIẾM + LỌC + PHÂN TRANG phía server: tìm mã
 *     đơn của người khác = 0 kết quả, tìm theo tên sản phẩm chỉ
 *     ra đơn của chính chủ, ký tự % được thoát, lọc theo nhóm
 *     trạng thái đúng, phân trang phủ đủ đơn.
 * 11. Giveaway (giai đoạn 2): route list/join không phiên -> 401;
 *     danh sách đang chạy + lịch sử khoá theo chính chủ (lịch sử
 *     A/B không lẫn, cờ trúng đúng); join ghi GiveawayJoin cho
 *     ĐÚNG chủ phiên (body gắn userId người khác vẫn chỉ join
 *     cho mình), join lại idempotent, bị ban -> chặn, đợt hết
 *     hạn -> chặn. Chưa có bảng GiveawayJoin (phía bot đang
 *     dựng) -> join phải fail-closed not_ready.
 * 12. Tiền tiết kiệm (giai đoạn 2): getPuniSelfSavings đúng dạng;
 *     hạ tầng bot chưa có -> 0đ + lịch sử rỗng; có rồi -> số dư +
 *     lần cộng gần nhất của CHÍNH chủ, không lộ của người khác.
 *     Thống kê profile KHÔNG còn paidOrderCount (mục 3).
 * 13. Icon role THẬT (Tín lệnh 2026-11-30): URL CDN role-icons
 *     đúng format; buildGuildRoles trả ĐỦ mọi role của member
 *     (ca 5 role — UI tự cắt 3 + chip "+2"), kèm icon ảnh/emoji
 *     từng role, bỏ @everyone, sắp cao -> thấp; rank trả
 *     tierRoleId/nextTierRoleId + route profile gắn tierIcon/
 *     nextTierIcon = icon của role gắn với bậc (bậc chưa gắn
 *     role / role không icon -> null sạch).
 * 14. DECO avatar đang đeo (Tín lệnh 2026-11-30): hàm thuần
 *     discordAvatarDecorationUrl dựng URL CDN
 *     avatar-decoration-presets đúng format từ asset của
 *     avatar_decoration_data (mock response Discord); không có
 *     deco -> null; route profile trả discord.avatarDecorationUrl
 *     khớp 1-1 dữ liệu Discord THẬT (bot + user thật của Tín).
 * 15. KIỂU TÊN HIỂN THỊ (Tín lệnh 2026-11-30): hàm thuần
 *     parseDisplayNameStyles chuẩn hoá display_name_styles thô
 *     (font_id/effect_id/colors thập phân -> hex) — ca thật của
 *     Tín (font 3, effect 7 Prism, 5 màu) phải ra đúng bộ hex;
 *     rác/thiếu -> null hoặc mặc định an toàn; route profile trả
 *     discord.displayNameStyle; đối chiếu live identity của Tín
 *     với GET /users/{id} trực tiếp.
 * 16. HIỆU ỨNG HỒ SƠ (Tín lệnh 2026-11-30): hàm thuần trích
 *     effectId từ body profile (mọi hình dạng đã biết), tra
 *     config trong catalog + chuẩn hoá render (lớp xếp theo
 *     zIndex), đọc/ghi cache Setting theo Discord ID; route
 *     profile trả profileEffect từ cache (chưa có cache -> null
 *     sạch). Đường bắt tại OAuth callback chỉ kiểm qua log khi
 *     user authorize thật — ở đây kiểm tầng lưu/đọc + hàm thuần.
 * 17. TAB CON GIVEAWAY (Tín lệnh 2026-11-30): mục Giveaway trong
 *     /user tách 2 tab con "Đang diễn ra" (đợt đang chạy + nút
 *     Tham gia) và "Lịch sử" (lịch sử của chính chủ + huy hiệu
 *     ĐÃ TRÚNG), mặc định mở "Đang diễn ra" — kiểm ở tầng nguồn
 *     UI (activity-user.tsx): khai báo đủ 2 tab, state mặc định
 *     "running", khối đang chạy + nút Tham gia nằm trong nhánh
 *     running, khối lịch sử nằm trong nhánh history.
 * 18. BXH BỤC VINH DANH (mockup Tín duyệt 2026-11-30): route
 *     leaderboard chỉ còn TOP 10 (thứ tự giảm dần đúng, người
 *     thứ 11+ không lọt top nhưng self vẫn đúng hạng), mỗi dòng
 *     kèm discordId + avatar CDN + key avatarDecorationUrl +
 *     tierIcon, bậc ánh xạ đúng theo mốc bộ bậc seed production
 *     (900.000 -> Bạc, 500.000 -> Bạc, 400.000 -> Đồng), cờ
 *     isSelf đúng người mang phiên. Ca biên <3 khách / 0 khách
 *     kiểm ở tầng nguồn UI (BoardDisplay: lưới 3 cột giữ hạng 1
 *     ở giữa, cột 2/3 chỉ render khi có dòng, nhánh trống khi
 *     top rỗng) — DB kiểm chứng là DB chung nên không tạo được
 *     trạng thái <3 người qua route. Fixture riêng 10 khách
 *     C..L (đơn COMPLETED giảm dần 900.000 -> 120.000) tạo và
 *     xoá sạch ngay trong mục.
 * 19. TICKET BẢO HÀNH THEO ĐƠN (Tín lệnh 2026-11-30 18:43):
 *     UI có WarrantyBlock chỉ hiện ở đơn đã giao; route warranty
 *     không phiên -> 401; GET đơn đã giao chưa mở -> none; POST
 *     -> opening + đúng 1 job PENDING (bấm lại không trùng);
 *     POST đơn của người khác -> 404; POST đơn chưa giao -> 400;
 *     GET đơn chưa giao -> unavailable; giả lập bot mở xong
 *     (ticket OPEN + job DONE) -> open + link kênh đúng, bấm lại
 *     không job mới; đóng ticket bảo hành + có ticket mở khác
 *     -> blocked kèm kênh đó, POST không ghi job mới. Bảng
 *     WarrantyTicketJob chưa có -> bỏ qua ca route (NOTE).
 *
 * Fixture: 2 DiscordUser giả + 3 đơn trong DB puni_store (1 đơn
 * DELIVERED của A có deliveryData mã hoá bằng encryptStockData,
 * 1 đơn AWAITING_PAYMENT của A, 1 đơn COMPLETED của B) — tạo
 * trước, XOÁ SẠCH sau (kể cả khi fail). Mã đơn fixture PUNI990001
 * ..990003: test tự kiểm tra chưa có đơn thật trùng mã mới chạy.
 *
 * Chạy: npx tsx scripts/test-activity-user.ts
 * Cần env: DATABASE_URL (DB web — settings + intent),
 * PUNI_STORE_DATABASE_URL + PUNI_STORE_ENC_KEY (DB bot),
 * APP_ENC_KEY (khoá phiên). Thiếu PUNI_STORE_* -> SKIP (exit 2).
 */
import { NextRequest } from "next/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readLaunchIntent, signActivityToken } from "../src/lib/discord-activity";
import { prepareAdminLaunch, prepareUserLaunch } from "../src/lib/bot-bridge";
import { getSettings } from "../src/lib/settings";
import { encryptStockData, getPuniGiveawayHistory, getPuniPool, getPuniRunningGiveaways, getPuniSelfSavings, joinPuniGiveaway } from "../src/lib/puni-store-db";
import { computePuniRank } from "../src/lib/puni-rank";
import { parseDiscordRankTiers } from "../src/lib/discord-rank";
import { PUNI_GUILD_ID, buildGuildRoles, discordAvatarDecorationUrl, discordColorHex, discordRoleColorHex, discordRoleIconUrl, getPuniDiscordIdentity, parseDisplayNameStyles, puniRoleVisual } from "../src/lib/puni-discord-user";
import { buildProfileEffectRender, extractProfileEffectId, findProfileEffectConfig, getStoredPuniProfileEffectRender, parseStoredProfileEffect, profileEffectSettingKey } from "../src/lib/puni-profile-effect";
import { setSetting } from "../src/lib/settings";
import type { PuniGuildRoleEntry } from "../src/lib/puni-discord-user";
import { prisma } from "../src/lib/db";
import { GET as profileGET } from "../src/app/api/activity/user/profile/route";
import { GET as ordersGET } from "../src/app/api/activity/user/orders/route";
import { GET as orderGET } from "../src/app/api/activity/user/order/[code]/route";
import { GET as boardGET } from "../src/app/api/activity/user/leaderboard/route";
import { GET as giveawaysGET } from "../src/app/api/activity/user/giveaways/route";
import { POST as joinPOST } from "../src/app/api/activity/user/giveaways/join/route";
import { GET as warrantyGET, POST as warrantyPOST } from "../src/app/api/activity/user/order/[code]/warranty/route";
import { POST as cancelPOST } from "../src/app/api/activity/user/order/[code]/cancel/route";
import { puniOrderProgress, puniOrderStatusIsLive } from "../src/lib/puni-order-progress";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const A = "990000000000000101";
const B = "990000000000000102";
const CODE_A_PAID = "PUNI990001";
const CODE_A_WAIT = "PUNI990002";
const CODE_B_PAID = "PUNI990003";
const SECRET_A = "FIXTURE-DELIVERY-A-123";
const SECRET_B = "FIXTURE-DELIVERY-B-456";

function rid(): string {
  return `ct${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`.slice(0, 25);
}

function req(url: string, token?: string): NextRequest {
  return new NextRequest(url, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

function reqPost(url: string, body: unknown, token?: string): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

async function main() {
  if (!process.env.PUNI_STORE_DATABASE_URL || !process.env.PUNI_STORE_ENC_KEY) {
    console.log("SKIP: thiếu PUNI_STORE_DATABASE_URL / PUNI_STORE_ENC_KEY — không kiểm được mặt user.");
    process.exit(2);
  }
  const pool = getPuniPool();

  // ---------- 17. Tab con Giveaway trong /user (kiểm nguồn UI) ----------
  {
    const uiSrc = readFileSync(fileURLToPath(new URL("../src/app/miniapp/activity-user.tsx", import.meta.url)), "utf8");
    check("giveaway tab con: khai báo đủ 'Đang diễn ra' + 'Lịch sử'",
      uiSrc.includes('{ key: "running", label: "Đang diễn ra" }') && uiSrc.includes('{ key: "history", label: "Lịch sử" }'));
    check("giveaway tab con: mặc định mở tab 'Đang diễn ra'",
      uiSrc.includes('useState<GiveawaySubTab>("running")'));
    const gaView = uiSrc.slice(uiSrc.indexOf("function GiveawayView"));
    const iRun = gaView.indexOf('gaTab === "running"');
    const iJoin = gaView.indexOf(': "Tham gia ngay"');
    const iHist = gaView.indexOf('gaTab === "history"');
    const iHistTitle = gaView.indexOf("Lịch sử của bạn");
    const iWon = gaView.indexOf("ĐÃ TRÚNG");
    check("giveaway tab con: nút Tham gia nằm trong nhánh đang chạy",
      iRun >= 0 && iJoin > iRun && (iHist < 0 || iJoin < iHist), { iRun, iJoin, iHist });
    check("giveaway tab con: khối lịch sử + huy hiệu ĐÃ TRÚNG nằm trong nhánh lịch sử",
      iHist >= 0 && iHistTitle > iHist && iWon > iHistTitle, { iHist, iHistTitle, iWon });
  }

  // ---------- 20. ĐỢT A: progress + live + panel + tự huỷ (kiểm nguồn UI + hàm thuần) ----------
  {
    const uiSrc = readFileSync(fileURLToPath(new URL("../src/app/miniapp/activity-user.tsx", import.meta.url)), "utf8");
    const lin = (st: string) => puniOrderProgress(st);
    check("đợt A progress: AWAITING_PAYMENT -> tuyến tính, bước Chờ thanh toán hiện tại",
      lin("AWAITING_PAYMENT").kind === "linear" && (lin("AWAITING_PAYMENT") as any).currentIndex === 1 && (lin("AWAITING_PAYMENT") as any).steps[0].state === "done" && (lin("AWAITING_PAYMENT") as any).steps[2].state === "upcoming");
    check("đợt A progress: PENDING -> cùng bước chờ thanh toán như AWAITING_PAYMENT",
      (lin("PENDING") as any).currentIndex === 1);
    check("đợt A progress: PAID -> bước Đã thanh toán hiện tại, Đang giao chưa tới",
      (lin("PAID") as any).currentIndex === 2 && (lin("PAID") as any).steps[3].state === "upcoming");
    check("đợt A progress: DELIVERED -> bước Đang giao hiện tại",
      (lin("DELIVERED") as any).currentIndex === 3 && (lin("DELIVERED") as any).steps[2].state === "done");
    check("đợt A progress: COMPLETED -> cả 5 bước done",
      lin("COMPLETED").kind === "linear" && (lin("COMPLETED") as any).steps.every((s: any) => s.state === "done"));
    check("đợt A progress: CANCELED -> nhánh kết thúc riêng, KHÔNG tuyến tính",
      lin("CANCELED").kind === "terminal" && (lin("CANCELED") as any).tone === "canceled");
    check("đợt A progress: REFUNDED -> nhánh kết thúc riêng hoàn tiền",
      lin("REFUNDED").kind === "terminal" && (lin("REFUNDED") as any).tone === "refunded");
    check("đợt A progress: trạng thái lạ -> terminal unknown (không đoán bước)",
      lin("XYZ").kind === "terminal" && (lin("XYZ") as any).tone === "unknown");
    check("đợt A live: trạng thái sống PENDING/AWAITING/PAID/DELIVERED, kết thúc thì dừng",
      puniOrderStatusIsLive("AWAITING_PAYMENT") && puniOrderStatusIsLive("DELIVERED") && !puniOrderStatusIsLive("COMPLETED") && !puniOrderStatusIsLive("CANCELED") && !puniOrderStatusIsLive("REFUNDED"));
    check("đợt A UI: có OrderProgressBar dùng trong chi tiết đơn + nhãn đủ 5 bước ở lib",
      uiSrc.includes("export function OrderProgressBar") && uiSrc.includes("<OrderProgressBar status={o.status} />")
      && readFileSync(fileURLToPath(new URL("../src/lib/puni-order-progress.ts", import.meta.url)), "utf8").includes("Hoàn tất"));
    check("đợt A UI: panel gom thao tác 'Thao tác với đơn này' + khối huỷ tự phục vụ nối route /cancel",
      uiSrc.includes("Thao tác với đơn này") && uiSrc.includes("function CancelOrderBlock") && uiSrc.includes("/cancel") && uiSrc.includes("Thanh toán"));
    check("đợt A UI: panel nối WarrantyBlock + FeedbackBlock hiện có (không đường thứ hai)",
      uiSrc.includes("{delivered && <WarrantyBlock") && uiSrc.includes("{delivered && <FeedbackBlock"));
    const detailSrc = uiSrc.slice(uiSrc.indexOf("function OrderDetail"), uiSrc.indexOf("function CancelOrderBlock"));
    const listSrc = uiSrc.slice(uiSrc.indexOf("function OrdersView"), uiSrc.indexOf("function OrderDetail"));
    check("đợt A live: chi tiết + danh sách polling 20s, có visibilitychange/focus và cleanup",
      detailSrc.includes("setInterval(tick, 20000)") && detailSrc.includes("visibilitychange") && detailSrc.includes("clearInterval")
      && listSrc.includes("setInterval(tick, 20000)") && listSrc.includes("visibilitychange") && listSrc.includes("clearInterval"));
  }

  // Chống đụng đơn thật: mã fixture phải đang trống.
  const clash = await pool.query(`SELECT code FROM "Order" WHERE code = ANY($1)`, [[CODE_A_PAID, CODE_A_WAIT, CODE_B_PAID]]);
  if (clash.rowCount) {
    console.log("SKIP: mã đơn fixture đã tồn tại trong DB:", clash.rows.map((r: any) => r.code).join(","));
    process.exit(2);
  }

  const s = await getSettings();
  const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
  const tokenA = signActivityToken({ id: A, name: "fixture_user_a" }, keyMat);
  const tokenB = signActivityToken({ id: B, name: "fixture_user_b" }, keyMat);
  const tokenTampered = tokenA.slice(0, -2) + (tokenA.endsWith("AA") ? "BB" : "AA");

  const orderIds: string[] = [];
  try {
    // ---------- Fixture ----------
    for (const [id, username, globalName] of [[A, "fixture_user_a", "Fixture A"], [B, "fixture_user_b", "Fixture B"]] as const) {
      await pool.query(
        `INSERT INTO "DiscordUser" (id, username, "globalName", "createdAt", "updatedAt") VALUES ($1,$2,$3,now(),now())
         ON CONFLICT (id) DO UPDATE SET username=EXCLUDED.username, "globalName"=EXCLUDED."globalName", "updatedAt"=now()`,
        [id, username, globalName],
      );
    }
    const mkOrder = async (code: string, userId: string, status: string, total: number, paid: boolean, payMethod: string | null, delivery: string | null) => {
      const oid = rid();
      orderIds.push(oid);
      await pool.query(
        `INSERT INTO "Order" (id, code, "userId", status, "totalVnd", "paidAt", "payMethod", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,${paid ? "now()" : "NULL"},$6,now(),now())`,
        [oid, code, userId, status, total, payMethod],
      );
      await pool.query(
        `INSERT INTO "OrderItem" (id, "orderId", "productName", "variantName", "priceVnd", quantity, "deliveryData")
         VALUES ($1,$2,'Fixture Product','Gói fixture',$3,1,$4)`,
        [rid(), oid, total, delivery ? encryptStockData(delivery) : null],
      );
    };
    await mkOrder(CODE_A_PAID, A, "DELIVERED", 50000, true, "SEPAY", SECRET_A);
    await mkOrder(CODE_A_WAIT, A, "AWAITING_PAYMENT", 30000, false, null, null);
    await mkOrder(CODE_B_PAID, B, "COMPLETED", 99000, true, "BOLTCOIN", SECRET_B);

    // ---------- 1. Không phiên / phiên giả = 401 ----------
    const base = "http://local.test";
    for (const [name, make] of [
      ["profile", () => profileGET(req(`${base}/api/activity/user/profile`))],
      ["orders", () => ordersGET(req(`${base}/api/activity/user/orders`))],
      ["order", () => orderGET(req(`${base}/api/activity/user/order/${CODE_A_PAID}`), { params: Promise.resolve({ code: CODE_A_PAID }) })],
      ["leaderboard", () => boardGET(req(`${base}/api/activity/user/leaderboard`))],
      ["giveaways", () => giveawaysGET(req(`${base}/api/activity/user/giveaways`))],
    ] as const) {
      const r = await make();
      check(`không phiên -> 401 (${name})`, r.status === 401, r.status);
    }
    const rBad = await profileGET(req(`${base}/api/activity/user/profile`, tokenTampered));
    check("phiên bị sửa -> 401", rBad.status === 401, rBad.status);

    // ---------- 2. Bridge /user không allowlist ----------
    const ul = await prepareUserLaunch(A);
    check("prepareUserLaunch(user thường) = ok", ul.ok === true, ul);
    check("intent ghi đúng 'user'", (await readLaunchIntent(A)) === "user");
    const al = await prepareAdminLaunch(A);
    check("prepareAdminLaunch(user thường) = not_admin (đối chứng)", !al.ok && al.reason === "not_admin", al);
    const bad = await prepareUserLaunch("khong-phai-so");
    check("prepareUserLaunch(id rác) = bad_request", !bad.ok && bad.reason === "bad_request", bad);

    // ---------- 3. Profile của A ----------
    const rp = await profileGET(req(`${base}/api/activity/user/profile`, tokenA));
    const jp: any = await rp.json();
    check("profile A -> 200", rp.status === 200 && jp.ok === true, rp.status);
    check("profile A: orderCount = 2 (cả đơn chờ)", jp.profile?.orderCount === 2, jp.profile);
    check("profile A: KHÔNG còn paidOrderCount ở bề mặt API (Tín lệnh 2026-11-30: thống kê chỉ còn tổng đơn + tổng chi tiêu)", jp.profile != null && !("paidOrderCount" in jp.profile), jp.profile);
    check("profile A: spentVnd = 50000 (đơn chờ không tính)", jp.profile?.spentVnd === "50000", jp.profile);
    check("profile A: memberSince có", !!jp.profile?.memberSince, jp.profile);

    // ---------- 4. Danh sách đơn của A ----------
    const ro = await ordersGET(req(`${base}/api/activity/user/orders`, tokenA));
    const jo: any = await ro.json();
    const codesA: string[] = (jo.orders || []).map((o: any) => o.code);
    check("orders A: đúng 2 đơn của A", codesA.length === 2 && codesA.includes(CODE_A_PAID) && codesA.includes(CODE_A_WAIT), codesA);
    check("orders A: không có đơn của B", !codesA.includes(CODE_B_PAID), codesA);

    // ---------- 5. Chi tiết đơn + khoá chủ đơn ----------
    const rd = await orderGET(req(`${base}/api/activity/user/order/${CODE_A_PAID}`, tokenA), { params: Promise.resolve({ code: CODE_A_PAID }) });
    const jd: any = await rd.json();
    check("A xem đơn của mình -> 200", rd.status === 200 && jd.ok === true, rd.status);
    check("A thấy nội dung đã giao của mình (đã giải mã)", jd.items?.[0]?.deliveryData === SECRET_A, jd.items?.[0]);
    check("chi tiết A: payMethod SEPAY + có paidAt", jd.order?.payMethod === "SEPAY" && !!jd.order?.paidAt, jd.order);

    const rx = await orderGET(req(`${base}/api/activity/user/order/${CODE_B_PAID}`, tokenA), { params: Promise.resolve({ code: CODE_B_PAID }) });
    const jxText = await rx.text();
    check("A mở đơn của B -> 404", rx.status === 404, rx.status);
    check("phản hồi 404 không chứa nội dung giao của B", !jxText.includes(SECRET_B), jxText.slice(0, 120));

    const ry = await orderGET(req(`${base}/api/activity/user/order/${CODE_A_PAID}`, tokenB), { params: Promise.resolve({ code: CODE_A_PAID }) });
    check("B mở đơn của A -> 404", ry.status === 404, ry.status);

    const rb = await orderGET(req(`${base}/api/activity/user/order/${CODE_B_PAID}`, tokenB), { params: Promise.resolve({ code: CODE_B_PAID }) });
    const jb: any = await rb.json();
    check("B thấy nội dung đã giao của mình", jb.items?.[0]?.deliveryData === SECRET_B, jb.items?.[0]);

    const rm = await orderGET(req(`${base}/api/activity/user/order/MA-RAC`, tokenA), { params: Promise.resolve({ code: "MA-RAC" }) });
    check("mã sai định dạng -> 404", rm.status === 404, rm.status);

    // ---------- 6. BXH ----------
    const rboard = await boardGET(req(`${base}/api/activity/user/leaderboard`, tokenA));
    const jboard: any = await rboard.json();
    check("BXH A -> 200", rboard.status === 200 && jboard.ok === true, rboard.status);
    check("BXH: self của A spentVnd = 50000, paidOrderCount = 1", jboard.self?.spentVnd === "50000" && jboard.self?.paidOrderCount === 1, jboard.self);
    const rowB = (jboard.top || []).find((r: any) => r.username === "fixture_user_b");
    check("BXH: có dòng của B với spentVnd = 99000", rowB?.spentVnd === "99000", rowB);
    check("BXH: hạng B cao hơn hạng A", !!rowB && !!jboard.self && rowB.rank < jboard.self.rank, { rowB, self: jboard.self });
    const boardRaw = JSON.stringify(jboard);
    check("BXH: không kèm mã đơn / nội dung giao của ai", !boardRaw.includes("PUNI9900") && !boardRaw.includes("FIXTURE-DELIVERY"), boardRaw.slice(0, 160));

    // ---------- 7. Rank chi tiêu (hàm thuần, cơ chế bot cũ) ----------
    const TIERS = JSON.stringify([
      { name: "Đồng", minSpendVnd: 100000, roleId: "" },
      { name: "Bạc", minSpendVnd: 500000, roleId: "" },
      { name: "Vàng", minSpendVnd: 3000000, roleId: "" },
    ]);
    const rk1 = computePuniRank(TIERS, 2480000);
    check("rank: 2.480.000 -> Bạc, kế Vàng, còn 520.000", rk1.tierName === "Bạc" && rk1.nextTierName === "Vàng" && rk1.remainVnd === 520000, rk1);
    check("rank: tiến độ = chi tiêu/mốc kế (82,7% như thẻ cũ)", Math.abs(rk1.progressPct - 2480000 / 3000000) < 0.001, rk1.progressPct);
    const rk2 = computePuniRank(TIERS, 50000);
    check("rank: 50.000 -> chưa có rank, kế Đồng, còn 50.000, tiến độ 50%", rk2.tierName === null && rk2.nextTierName === "Đồng" && rk2.remainVnd === 50000 && Math.abs(rk2.progressPct - 0.5) < 0.001, rk2);
    const rk3 = computePuniRank(TIERS, 3500000);
    check("rank: 3.500.000 -> Vàng, cao nhất, tiến độ đầy", rk3.tierName === "Vàng" && rk3.nextTierName === null && rk3.maxRank === true && rk3.progressPct === 1, rk3);
    check("rank: chưa cấu hình bậc -> tắt", computePuniRank("[]", 999999).enabled === false && computePuniRank("{hỏng", 1).enabled === false);
    // Bộ bậc SEED production (Tín lệnh 2026-11-30): bậc nền 0đ
    // phải sống qua parser — trước đây parser loại mọi mốc <= 0
    // nên "Đồng 0đ" bị nuốt và thẻ rank không bao giờ hiện.
    const SEED_TIERS = JSON.stringify([
      { name: "Đồng", minSpendVnd: 0, roleId: "" },
      { name: "Bạc", minSpendVnd: 500000, roleId: "" },
      { name: "Vàng", minSpendVnd: 2000000, roleId: "" },
      { name: "Kim Cương", minSpendVnd: 10000000, roleId: "" },
    ]);
    check("rank seed: parser giữ đủ 4 bậc, Đồng 0đ đứng đầu", parseDiscordRankTiers(SEED_TIERS).length === 4 && parseDiscordRankTiers(SEED_TIERS)[0].name === "Đồng", parseDiscordRankTiers(SEED_TIERS));
    const rk0 = computePuniRank(SEED_TIERS, 0);
    check("rank seed: chi tiêu 0 -> Đồng, kế Bạc, còn 500.000, tiến độ 0%", rk0.tierName === "Đồng" && rk0.nextTierName === "Bạc" && rk0.remainVnd === 500000 && rk0.progressPct === 0, rk0);
    const rkSeed = computePuniRank(SEED_TIERS, 50000);
    check("rank seed: 50.000 -> Đồng, tiến độ 10% tới Bạc", rkSeed.tierName === "Đồng" && Math.abs(rkSeed.progressPct - 0.1) < 0.001, rkSeed);

    // ---------- 8. Profile route: đủ khối discord/rank/stock ----------
    const rp2 = await profileGET(req(`${base}/api/activity/user/profile`, tokenA));
    const jp2: any = await rp2.json();
    check("profile: có avatarUrl CDN Discord", typeof jp2.discord?.avatarUrl === "string" && jp2.discord.avatarUrl.startsWith("https://cdn.discordapp.com/"), jp2.discord);
    check("profile: bannerUrl là string hoặc null (không bịa ảnh)", jp2.discord?.bannerUrl === null || typeof jp2.discord?.bannerUrl === "string", jp2.discord);
    check("profile: có khối rank đúng dạng", typeof jp2.rank?.enabled === "boolean", { rank: jp2.rank });
    check("profile: có khối savings đúng dạng (số dư chuỗi + recent mảng)", typeof jp2.savings?.balanceVnd === "string" && Array.isArray(jp2.savings?.recent), jp2.savings);
    // Rank theo bộ bậc SEED trên production (seed-rank-tiers.ts):
    // A chi 50.000 -> Đồng, thanh tiến trình phải có mặt trong
    // response (đây là ca Tín hỏi "thanh tiến trình lên rank đâu").
    check("profile: rank BẬT theo bộ bậc seed production", jp2.rank?.enabled === true, jp2.rank);
    check("profile A (chi 50.000): rank Đồng, kế Bạc, còn 450.000, tiến độ 10%", jp2.rank?.tierName === "Đồng" && jp2.rank?.nextTierName === "Bạc" && jp2.rank?.remainVnd === 450000 && Math.abs((jp2.rank?.progressPct ?? -1) - 0.1) < 0.001, jp2.rank);
    check("profile A: roles = mảng rỗng (user giả không ở trong guild)", Array.isArray(jp2.discord?.roles) && jp2.discord.roles.length === 0, jp2.discord?.roles);

    // ---------- 8b. Chip role: member THẬT (bot) đang có role ----------
    const BOT_ID = "1505026090534568027";
    const tokenBot = signActivityToken({ id: BOT_ID, name: "puni_bot_fixture" }, keyMat);
    const rpb = await profileGET(req(`${base}/api/activity/user/profile`, tokenBot));
    const jpb: any = await rpb.json();
    check("profile bot -> 200", rpb.status === 200 && jpb.ok === true, rpb.status);
    const botRoles: any[] = jpb.discord?.roles || [];
    check("roles: member có role -> mảng khác rỗng", botRoles.length > 0, botRoles);
    check("roles: mỗi role có tên + màu hex hợp lệ", botRoles.every((r) => typeof r.name === "string" && r.name.length > 0 && /^#[0-9a-f]{6}$/i.test(r.color || "")), botRoles);
    // Đối chiếu 1-1 với Discord API thật (tên + màu + thứ tự vị trí).
    const botToken = (s.discord_bot_token || "").trim();
    const gid = (s.discord_guild_id || "").trim() || PUNI_GUILD_ID;
    const apiBase = process.env.DISCORD_API_BASE || "https://discord.com/api/v10";
    const [rr, mr] = await Promise.all([
      fetch(`${apiBase}/guilds/${gid}/roles`, { headers: { Authorization: `Bot ${botToken}` } }).then((x) => x.json()).catch(() => null),
      fetch(`${apiBase}/guilds/${gid}/members/${BOT_ID}`, { headers: { Authorization: `Bot ${botToken}` } }).then((x) => x.json()).catch(() => null),
    ]);
    const roleById = new Map<string, any>((Array.isArray(rr) ? rr : []).map((r: any) => [String(r.id), r]));
    const expectedRoles = (((mr as any)?.roles || []) as string[])
      .filter((id) => id !== gid && roleById.has(id))
      .map((id) => roleById.get(id))
      .sort((a: any, b: any) => (b.position || 0) - (a.position || 0))
      .map((r: any) => ({
        name: String(r.name || ""),
        color: discordRoleColorHex(r.color),
        iconUrl: discordRoleIconUrl(String(r.id), typeof r.icon === "string" && r.icon ? r.icon : null),
        emoji: typeof r.unicode_emoji === "string" && r.unicode_emoji ? r.unicode_emoji : null,
      }));
    check("roles: khớp 1-1 với Discord API (tên + màu + icon + thứ tự)", JSON.stringify(botRoles.map((r: any) => ({ name: r.name, color: r.color, iconUrl: r.iconUrl ?? null, emoji: r.emoji ?? null }))) === JSON.stringify(expectedRoles), { got: botRoles, expected: expectedRoles });

    // ---------- 8c. Icon role + icon rank (hàm thuần + live) ----------
    check("icon role: URL CDN role-icons đúng format",
      discordRoleIconUrl("1573311270055321710", "9ef40ea9f92090a3f4e522c5911bda8b") === "https://cdn.discordapp.com/role-icons/1573311270055321710/9ef40ea9f92090a3f4e522c5911bda8b.png?size=64");
    check("icon role: không hash -> null", discordRoleIconUrl("1573311270055321710", null) === null && discordRoleIconUrl("1573311270055321710", "") === null);
    // Member có 5 role: payload phải đủ 5 (UI cắt 3 chip + "+2").
    const FGID = "990000000000000555";
    const fakeMap = new Map<string, PuniGuildRoleEntry>([
      [FGID, { name: "@everyone", color: "#99AAB5", position: 0, icon: null, emoji: null }],
      ["100000000000000001", { name: "Icon Role", color: "#FF0000", position: 5, icon: "abcdef0123456789abcdef0123456789", emoji: null }],
      ["100000000000000002", { name: "Emoji Role", color: "#00FF00", position: 4, icon: null, emoji: "🔥" }],
      ["100000000000000003", { name: "Plain 3", color: "#0000FF", position: 3, icon: null, emoji: null }],
      ["100000000000000004", { name: "Plain 4", color: "#111111", position: 2, icon: null, emoji: null }],
      ["100000000000000005", { name: "Plain 5", color: "#222222", position: 1, icon: null, emoji: null }],
    ]);
    const five = buildGuildRoles([FGID, "100000000000000005", "100000000000000001", "100000000000000003", "100000000000000002", "100000000000000004"], FGID, fakeMap);
    check("roles: member 5 role -> payload đủ 5 (UI cắt 3 + chip +2), bỏ @everyone", five.length === 5 && five.every((r) => r.id !== FGID), five);
    check("roles: sắp cao -> thấp + role có icon -> URL CDN đúng, role emoji -> emoji, role thường -> null",
      five[0].name === "Icon Role" && five[0].iconUrl === "https://cdn.discordapp.com/role-icons/100000000000000001/abcdef0123456789abcdef0123456789.png?size=64" &&
      five[1].name === "Emoji Role" && five[1].emoji === "🔥" && five[1].iconUrl === null &&
      five[2].iconUrl === null && five[2].emoji === null, five);
    check("visual role: icon -> {iconUrl}, emoji -> {emoji}, không icon/emoji -> null, role lạ -> null",
      puniRoleVisual("100000000000000001", fakeMap.get("100000000000000001"))?.iconUrl === "https://cdn.discordapp.com/role-icons/100000000000000001/abcdef0123456789abcdef0123456789.png?size=64" &&
      puniRoleVisual("100000000000000002", fakeMap.get("100000000000000002"))?.emoji === "🔥" &&
      puniRoleVisual("100000000000000003", fakeMap.get("100000000000000003")) === null &&
      puniRoleVisual("100000000000000099", undefined) === null);
    const TIERS_ROLE = JSON.stringify([
      { name: "Đồng", minSpendVnd: 0, roleId: "100000000000000001" },
      { name: "Bạc", minSpendVnd: 500000, roleId: "100000000000000002" },
      { name: "Vàng", minSpendVnd: 2000000, roleId: "" },
    ]);
    const rkRole = computePuniRank(TIERS_ROLE, 50000);
    check("rank: tierRoleId/nextTierRoleId lấy đúng từ cấu hình bậc", rkRole.tierRoleId === "100000000000000001" && rkRole.nextTierRoleId === "100000000000000002", rkRole);
    const rkNoRole = computePuniRank(TIERS_ROLE, 2500000);
    check("rank: bậc chưa gắn role -> tierRoleId null sạch", rkNoRole.tierName === "Vàng" && rkNoRole.tierRoleId === null && rkNoRole.nextTierRoleId === null, rkNoRole);
    // Live: icon rank trong response của A phải khớp role gắn với
    // bậc theo Setting production + roles thật của guild (bậc đã
    // gắn role có icon -> URL CDN; chưa gắn -> null).
    const prodTiers = parseDiscordRankTiers(s.discord_rank_tiers);
    const expectVisual = (tierName: string | null) => {
      const t = prodTiers.find((x) => x.name === tierName);
      if (!t?.roleId) return null;
      const role = roleById.get(t.roleId);
      if (!role) return null;
      const iconUrl = discordRoleIconUrl(t.roleId, typeof role.icon === "string" && role.icon ? role.icon : null);
      const emoji = typeof role.unicode_emoji === "string" && role.unicode_emoji ? role.unicode_emoji : null;
      return iconUrl || emoji ? { iconUrl, emoji } : null;
    };
    check("rank live: tierIcon của A khớp icon role của bậc hiện tại", JSON.stringify(jp2.rank?.tierIcon ?? null) === JSON.stringify(expectVisual(jp2.rank?.tierName ?? null)), { got: jp2.rank?.tierIcon, tier: jp2.rank?.tierName });
    check("rank live: nextTierIcon của A khớp icon role của bậc kế", JSON.stringify(jp2.rank?.nextTierIcon ?? null) === JSON.stringify(expectVisual(jp2.rank?.nextTierName ?? null)), { got: jp2.rank?.nextTierIcon, next: jp2.rank?.nextTierName });

    // ---------- 8d. DECO avatar đang đeo (Tín lệnh 2026-11-30) ----------
    // Mock response GET /users/{id} của Discord: có deco ->
    // URL CDN avatar-decoration-presets đúng format; không deco
    // (avatar_decoration_data null / asset rỗng) -> null sạch.
    const mockUserDeco: any = { id: A, avatar_decoration_data: { asset: "a_8f3e2d1c0b9a87654321fedcba098765", sku_id: "1144058845997527111" } };
    const mockUserNoDeco: any = { id: B, avatar_decoration_data: null };
    check("deco: mock user có avatar_decoration_data -> URL CDN avatar-decoration-presets đúng format",
      discordAvatarDecorationUrl(mockUserDeco.avatar_decoration_data?.asset) === "https://cdn.discordapp.com/avatar-decoration-presets/a_8f3e2d1c0b9a87654321fedcba098765.png",
      mockUserDeco.avatar_decoration_data);
    check("deco: user không đeo (avatar_decoration_data null) -> null",
      discordAvatarDecorationUrl(mockUserNoDeco.avatar_decoration_data?.asset) === null &&
      discordAvatarDecorationUrl(null) === null && discordAvatarDecorationUrl("") === null && discordAvatarDecorationUrl(undefined) === null);
    // Route profile: user giả A không có dữ liệu Discord -> null.
    check("deco: profile A (user giả) -> avatarDecorationUrl null", jp2.discord?.avatarDecorationUrl === null, jp2.discord);
    // Đối chiếu 1-1 dữ liệu Discord THẬT: bot + user thật của Tín
    // (847746890808164383) — gọi thẳng API so với lib + route.
    const decoFromApi = async (uid: string) => {
      const u = await fetch(`${apiBase}/users/${uid}`, { headers: { Authorization: `Bot ${botToken}` } }).then((x) => x.json()).catch(() => null);
      const asset = typeof (u as any)?.avatar_decoration_data?.asset === "string" && (u as any).avatar_decoration_data.asset ? (u as any).avatar_decoration_data.asset : null;
      return discordAvatarDecorationUrl(asset);
    };
    const botDecoExpected = await decoFromApi(BOT_ID);
    check("deco live: profile bot khớp 1-1 Discord API (avatar_decoration_data)", (jpb.discord?.avatarDecorationUrl ?? null) === botDecoExpected, { got: jpb.discord?.avatarDecorationUrl, expected: botDecoExpected });
    const TIN_ID = "847746890808164383";
    const tinIdentity = await getPuniDiscordIdentity(TIN_ID);
    const tinDecoExpected = await decoFromApi(TIN_ID);
    check("deco live: identity của Tín khớp 1-1 Discord API (đang đeo -> URL preset, không đeo -> null)", tinIdentity.avatarDecorationUrl === tinDecoExpected, { got: tinIdentity.avatarDecorationUrl, expected: tinDecoExpected });

    // ---------- 15. KIỂU TÊN HIỂN THỊ (display_name_styles) ----------
    // Ca THẬT của Tín (probe 2026-11-30): font 3 (Sakura),
    // effect 7 (Prism), 5 màu thập phân -> đúng bộ hex này.
    const tinStyle = parseDisplayNameStyles({ font_id: 3, effect_id: 7, colors: [8316888, 8178687, 8359167, 11890175, 15960792] });
    check("name style: ca thật của Tín (font 3, Prism, 5 màu) -> hex đúng",
      JSON.stringify(tinStyle) === JSON.stringify({ fontId: 3, effectId: 7, colors: ["#7ee7d8", "#7ccbff", "#7f8cff", "#b56dff", "#f38ad8"] }), tinStyle);
    check("name style: không đặt style / dữ liệu rác -> null",
      parseDisplayNameStyles(null) === null && parseDisplayNameStyles(undefined) === null &&
      parseDisplayNameStyles({}) === null && parseDisplayNameStyles("x") === null && parseDisplayNameStyles([]) === null);
    check("name style: chỉ có font -> effect mặc định Solid, colors rỗng",
      JSON.stringify(parseDisplayNameStyles({ font_id: 11 })) === JSON.stringify({ fontId: 11, effectId: 1, colors: [] }));
    check("name style: màu rác bị lọc, màu hợp lệ giữ",
      JSON.stringify(parseDisplayNameStyles({ font_id: 1, effect_id: 1, colors: [16777215, -5, 99999999, "abc"] })?.colors) === JSON.stringify(["#ffffff"]));
    check("name style: discordColorHex biên (0, max, ngoài miền)",
      discordColorHex(0) === "#000000" && discordColorHex(16777215) === "#ffffff" &&
      discordColorHex(-1) === null && discordColorHex(16777216) === null && discordColorHex("x") === null);
    // Route profile: user giả A không có style -> null sạch.
    check("name style: profile A (user giả) -> displayNameStyle null", (jp2.discord as any)?.displayNameStyle === null, jp2.discord);
    // Đối chiếu live: identity của Tín vs GET /users/{id} trực tiếp.
    const styleFromApi = async (uid: string) => {
      const u = await fetch(`${apiBase}/users/${uid}`, { headers: { Authorization: `Bot ${botToken}` } }).then((x) => x.json()).catch(() => null);
      return parseDisplayNameStyles((u as any)?.display_name_styles);
    };
    const tinStyleExpected = await styleFromApi(TIN_ID);
    check("name style live: identity của Tín khớp 1-1 Discord API (display_name_styles)",
      JSON.stringify(tinIdentity.displayNameStyle) === JSON.stringify(tinStyleExpected),
      { got: tinIdentity.displayNameStyle, expected: tinStyleExpected });

    // ---------- 16. HIỆU ỨNG HỒ SƠ (profile effect) ----------
    check("effect: trích id từ profile_effect.id / sku_id / user_profile",
      extractProfileEffectId({ profile_effect: { id: "123", expires_at: null } }) === "123" &&
      extractProfileEffectId({ profile_effect: { sku_id: "9" } }) === "9" &&
      extractProfileEffectId({ user_profile: { profile_effect_id: "7" } }) === "7" &&
      extractProfileEffectId({ profile_effect: null }) === null &&
      extractProfileEffectId({}) === null && extractProfileEffectId(null) === null);
    const fxConfig: any = {
      id: "111", sku_id: "222", title: "Test FX", animationType: 1,
      thumbnailPreviewSrc: "https://cdn.example/thumb.png",
      reducedMotionSrc: "https://cdn.example/reduced.png",
      staticFrameSrc: "https://cdn.example/static.png",
      effects: [
        { src: "https://cdn.example/front.png", position: { x: 0, y: 0 }, zIndex: 2, loop: true },
        { src: "https://cdn.example/back.png", position: { x: 10, y: 20 }, zIndex: -1 },
        { src: "", position: { x: 0, y: 0 }, zIndex: 5 },
      ],
    };
    const fxCatalog: any = { profile_effect_configs: [{ id: "999", sku_id: "888", effects: [] }, fxConfig] };
    check("effect: tra catalog theo id và theo sku_id đều trúng",
      findProfileEffectConfig(fxCatalog, "111") === fxConfig && findProfileEffectConfig(fxCatalog, "222") === fxConfig &&
      findProfileEffectConfig(fxCatalog, "000") === null && findProfileEffectConfig(null, "111") === null);
    const fxRender = buildProfileEffectRender(fxConfig);
    check("effect: chuẩn hoá render — lớp rỗng bị bỏ, xếp zIndex tăng dần, đủ src tĩnh",
      !!fxRender && fxRender.id === "111" && fxRender.layers.length === 2 &&
      fxRender.layers[0].src === "https://cdn.example/back.png" && fxRender.layers[0].zIndex === -1 &&
      fxRender.layers[1].src === "https://cdn.example/front.png" && fxRender.layers[1].zIndex === 2 &&
      fxRender.reducedMotionSrc === "https://cdn.example/reduced.png" && fxRender.staticFrameSrc === "https://cdn.example/static.png",
      fxRender);
    check("effect: config không lớp/không bản tĩnh -> null",
      buildProfileEffectRender({ id: "x", effects: [] }) === null && buildProfileEffectRender(null) === null && buildProfileEffectRender({ effects: [] }) === null);
    check("effect: parse cache — roundtrip đúng, rác -> null",
      (() => {
        const raw = JSON.stringify({ effectId: "111", render: fxRender, fetchedAt: "2026-11-30T00:00:00.000Z" });
        const back = parseStoredProfileEffect(raw);
        return !!back && back.effectId === "111" && back.render?.id === "111" && back.fetchedAt.startsWith("2026-11-30") &&
          parseStoredProfileEffect("") === null && parseStoredProfileEffect("{hỏng") === null && parseStoredProfileEffect(null) === null;
      })());
    // Tầng lưu/đọc qua Setting + route profile: ghi cache giả cho
    // A -> route trả đúng render; xoá cache -> null sạch.
    await setSetting(profileEffectSettingKey(A), JSON.stringify({ effectId: "111", render: fxRender, fetchedAt: new Date().toISOString() }));
    try {
      const storedRender = await getStoredPuniProfileEffectRender(A);
      check("effect: đọc cache Setting theo đúng Discord ID", storedRender?.id === "111" && storedRender.layers.length === 2, storedRender);
      const rpFx = await profileGET(req(`${base}/api/activity/user/profile`, tokenA));
      const jpFx = await rpFx.json();
      check("effect: route profile trả profileEffect từ cache của chính chủ",
        jpFx.profileEffect?.id === "111" && jpFx.profileEffect?.layers?.length === 2, jpFx.profileEffect);
    } finally {
      await prisma.setting.deleteMany({ where: { key: profileEffectSettingKey(A) } }).catch(() => {});
    }
    const rpFx2 = await profileGET(req(`${base}/api/activity/user/profile`, tokenA));
    const jpFx2 = await rpFx2.json();
    check("effect: chưa có cache -> route trả profileEffect null sạch", jpFx2.profileEffect === null, jpFx2.profileEffect);

    // ---------- 9. Đơn hàng: tìm kiếm + lọc + phân trang (khoá chủ đơn) ----------
    const oq = async (token: string, qs: string) => {
      const r = await ordersGET(req(`${base}/api/activity/user/orders?${qs}`, token));
      return r.json() as Promise<any>;
    };
    const s1 = await oq(tokenA, "q=PUNI990001");
    check("tìm theo mã đơn: A thấy đúng đơn của mình", s1.total === 1 && s1.orders?.[0]?.code === CODE_A_PAID, s1);
    const s2 = await oq(tokenA, "q=990003");
    check("tìm mã đơn của B bằng phiên A -> 0 kết quả", s2.total === 0 && (s2.orders || []).length === 0, s2);
    const s3 = await oq(tokenA, "q=Fixture");
    check("tìm theo tên sản phẩm: A có 2 đơn khớp", s3.total === 2, s3);
    const s4 = await oq(tokenB, "q=Fixture");
    check("tìm theo tên sản phẩm: B chỉ thấy 1 đơn của B", s4.total === 1 && s4.orders?.[0]?.code === CODE_B_PAID, s4);
    const s5 = await oq(tokenA, "q=%25"); // ký tự % phải được thoát, không thành wildcard
    check("tìm ký tự % -> 0 kết quả (LIKE đã thoát)", s5.total === 0, s5);
    const f1 = await oq(tokenA, "status=delivered");
    check("lọc Đã giao: chỉ đơn DELIVERED của A", f1.total === 1 && f1.orders?.[0]?.code === CODE_A_PAID, f1);
    const f2 = await oq(tokenA, "status=awaiting");
    check("lọc Chờ thanh toán: chỉ đơn AWAITING_PAYMENT của A", f2.total === 1 && f2.orders?.[0]?.code === CODE_A_WAIT, f2);
    const f3 = await oq(tokenA, "status=canceled");
    check("lọc Đã huỷ: A không có đơn huỷ", f3.total === 0, f3);
    const pg1 = await oq(tokenA, "limit=1&offset=0");
    const pg2 = await oq(tokenA, "limit=1&offset=1");
    const pgCodes = [...(pg1.orders || []), ...(pg2.orders || [])].map((o: any) => o.code).sort();
    check("phân trang: 2 trang x 1 đơn phủ đủ 2 đơn của A, total = 2", pg1.total === 2 && pgCodes.join(",") === [CODE_A_PAID, CODE_A_WAIT].sort().join(","), { pg1, pg2 });

    // ---------- 11. Giveaway: đang chạy + join + lịch sử (khoá phiên) ----------
    const FG2 = "990000000000000777"; // guild giả cô lập cho giveaway
    const gaRunId = rid(), gaEndId = rid(), gaEndBId = rid();
    const hasTable = async (name: string) => {
      const r = await pool.query(`SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1`, [name]);
      return !!r.rowCount;
    };
    try {
      const mkGa = async (id: string, seq: number, status: string, prize: string, winners: string, endsOffset: string, ended: boolean) => {
        await pool.query(
          `INSERT INTO "Giveaway" (id, seq, "guildId", "channelId", "messageId", prize, "winnersCount", "hostId", "hostName", status, "endsAt", "endedAt", winners, "createdAt", "updatedAt")
           VALUES ($1,$2,$3,'990000000000000701',$4,$5,1,$6,'Fixture Host',$7, now() + $8::interval, ${ended ? "now()" : "NULL"}, $9, now(), now())`,
          [id, seq, FG2, `msg-${id}`, prize, A, status, endsOffset, winners],
        );
      };
      await mkGa(gaRunId, 991001, "RUNNING", "Giải đang chạy fixture", "[]", "2 hours", false);
      await mkGa(gaEndId, 991002, "ENDED", "Giải A trúng fixture", JSON.stringify([A]), "-1 hours", true);
      await mkGa(gaEndBId, 991003, "ENDED", "Giải B trúng fixture", JSON.stringify([B]), "-2 hours", true);
      // A tham gia cả 2 đợt đã kết thúc (bản chụp entries), B chỉ đợt của B.
      await pool.query(`INSERT INTO "GiveawayEntry" ("giveawayId", "userId", "createdAt") VALUES ($1,$2,now()),($3,$2,now())`, [gaEndId, A, gaEndBId]);
      await pool.query(`INSERT INTO "GiveawayEntry" ("giveawayId", "userId", "createdAt") VALUES ($1,$2,now())`, [gaEndBId, B]);

      const rJoin401 = await joinPOST(reqPost(`${base}/api/activity/user/giveaways/join`, { giveawayId: gaRunId }));
      check("join giveaway không phiên -> 401", rJoin401.status === 401, rJoin401.status);

      const run1 = await getPuniRunningGiveaways(A, FG2);
      check("giveaway: A thấy đúng 1 đợt đang chạy ở guild fixture", run1.length === 1 && run1[0].id === gaRunId, run1);
      check("giveaway: A chưa join + số người tham gia ghi nhận = 0", run1[0]?.joined === false && run1[0]?.participants === 0, run1[0]);

      const histA = await getPuniGiveawayHistory(A, FG2);
      check("giveaway: lịch sử A = 2 đợt, đợt của A won=true, đợt của B won=false",
        histA.length === 2 && histA.find((h) => h.id === gaEndId)?.won === true && histA.find((h) => h.id === gaEndBId)?.won === false, histA);
      const histB = await getPuniGiveawayHistory(B, FG2);
      check("giveaway: lịch sử B = đúng 1 đợt của B, won=true", histB.length === 1 && histB[0].id === gaEndBId && histB[0].won === true, histB);

      if (await hasTable("GiveawayJoin")) {
        const j1 = await joinPuniGiveaway(A, gaRunId, [], FG2);
        check("giveaway: A join lần đầu ok", j1.ok === true && j1.alreadyJoined === false, j1);
        const j2 = await joinPuniGiveaway(A, gaRunId, [], FG2);
        check("giveaway: A join lại = alreadyJoined (không trùng)", j2.ok === true && j2.alreadyJoined === true, j2);
        const run2 = await getPuniRunningGiveaways(A, FG2);
        check("giveaway: sau join — A joined=true, participants=1", run2[0]?.joined === true && run2[0]?.participants === 1, run2[0]);
        const runB = await getPuniRunningGiveaways(B, FG2);
        check("giveaway: B vẫn chưa join (join của A không lây)", runB[0]?.joined === false && runB[0]?.participants === 1, runB[0]);
        // Route join chỉ phục vụ guild Puni Store thật: đợt ở guild
        // fixture (guild lạ) -> 404, không join chéo guild được.
        const rJoinRoute = await joinPOST(reqPost(`${base}/api/activity/user/giveaways/join`, { giveawayId: gaRunId, userId: B }, tokenA));
        check("giveaway: route join đợt ở guild lạ -> 404 (không join chéo guild)", rJoinRoute.status === 404, rJoinRoute.status);
        await pool.query(`INSERT INTO "GiveawayBan" (id, "guildId", "userId", "modId", "createdAt") VALUES ($1,$2,$3,$4,now())`, [rid(), FG2, B, A]);
        const jBan = await joinPuniGiveaway(B, gaRunId, [], FG2);
        check("giveaway: B bị ban -> join bị chặn (banned)", jBan.ok === false && jBan.reason === "banned", jBan);
        const jEnd = await joinPuniGiveaway(A, gaEndId, [], FG2);
        check("giveaway: join đợt đã kết thúc -> ended", jEnd.ok === false && jEnd.reason === "ended", jEnd);
      } else {
        const j = await joinPuniGiveaway(A, gaRunId, [], FG2);
        check("giveaway: chưa có bảng GiveawayJoin phía bot -> join = not_ready (fail-closed)", j.ok === false && j.reason === "not_ready", j);
        console.log("NOTE: bảng GiveawayJoin chưa có trên DB này — các ca join thật sẽ chạy khi phía bot đẩy bảng.");
      }
    } finally {
      await pool.query(`DELETE FROM "GiveawayJoin" WHERE "giveawayId" = ANY($1)`, [[gaRunId, gaEndId, gaEndBId]]).catch(() => {});
      await pool.query(`DELETE FROM "GiveawayBan" WHERE "guildId" = $1`, [FG2]).catch(() => {});
      await pool.query(`DELETE FROM "GiveawayEntry" WHERE "giveawayId" = ANY($1)`, [[gaEndId, gaEndBId]]).catch(() => {});
      await pool.query(`DELETE FROM "Giveaway" WHERE id = ANY($1)`, [[gaRunId, gaEndId, gaEndBId]]).catch(() => {});
    }

    // Route join THÀNH CÔNG ở guild Puni Store thật (fixture sống
    // rất ngắn trong lúc test chạy, tự dọn ngay sau): phiên A +
    // body gắn userId của B -> vẫn chỉ ghi join cho A.
    const gaRouteId = rid();
    try {
      await pool.query(
        `INSERT INTO "Giveaway" (id, seq, "guildId", "channelId", "messageId", prize, "winnersCount", "hostId", "hostName", status, "endsAt", winners, "createdAt", "updatedAt")
         VALUES ($1, 991004, '1505404647924564091', '990000000000000701', $2, 'Giải route fixture — test tự động', 1, $3, 'Fixture Host', 'RUNNING', now() + interval '2 hours', '[]', now(), now())`,
        [gaRouteId, `msg-${gaRouteId}`, A],
      );
      if (await hasTable("GiveawayJoin")) {
        const rJoinOk = await joinPOST(reqPost(`${base}/api/activity/user/giveaways/join`, { giveawayId: gaRouteId, userId: B }, tokenA));
        const jJoinOk: any = await rJoinOk.json();
        check("giveaway: route join (phiên A, body userId=B) -> 200 ok cho A", rJoinOk.status === 200 && jJoinOk.ok === true && jJoinOk.alreadyJoined === false, jJoinOk);
        const rowsJoin = await pool.query(`SELECT "userId" FROM "GiveawayJoin" WHERE "giveawayId" = $1`, [gaRouteId]);
        check("giveaway: DB chỉ có join của A, không có của B", rowsJoin.rows.length === 1 && rowsJoin.rows[0].userId === A, rowsJoin.rows);
      }
    } finally {
      await pool.query(`DELETE FROM "GiveawayJoin" WHERE "giveawayId" = $1`, [gaRouteId]).catch(() => {});
      await pool.query(`DELETE FROM "Giveaway" WHERE id = $1`, [gaRouteId]).catch(() => {});
    }

    // ---------- 12. Tiền tiết kiệm ----------
    const sav = await getPuniSelfSavings(A);
    check("savings: trả đúng dạng (balanceVnd chuỗi + recent mảng)", typeof sav.balanceVnd === "string" && Array.isArray(sav.recent), sav);
    const savCol = await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name='DiscordUser' AND column_name='savingsVnd'`);
    if (savCol.rowCount) {
      try {
        await pool.query(`UPDATE "DiscordUser" SET "savingsVnd" = 12000 WHERE id = $1`, [A]);
        const sav2 = await getPuniSelfSavings(A);
        check("savings: số dư đọc đúng 12000 của chính chủ", sav2.balanceVnd === "12000", sav2);
        const savCols = await pool.query(
          `SELECT column_name FROM information_schema.columns WHERE table_name='SavingsLog'`,
        );
        const sc = new Set((savCols.rows as { column_name: string }[]).map((r) => r.column_name));
        if (sc.has("userId") && sc.has("amountVnd") && sc.has("orderId") && sc.has("createdAt") && sc.has("id")) {
          // Schema thật phía bot (đã đẩy): SavingsLog ghi orderId +
          // kind; tầng đọc tự tra mã đơn từ orderId.
          await pool.query(
            sc.has("kind")
              ? `INSERT INTO "SavingsLog" (id, "userId", "orderId", "amountVnd", kind, "createdAt") VALUES ($1,$2,$3,7000,'TEST',now()),($4,$2,$5,5000,'TEST',now() - interval '1 hour')`
              : `INSERT INTO "SavingsLog" (id, "userId", "orderId", "amountVnd", "createdAt") VALUES ($1,$2,$3,7000,now()),($4,$2,$5,5000,now() - interval '1 hour')`,
            [rid(), A, orderIds[0], rid(), orderIds[1]],
          );
          const sav3 = await getPuniSelfSavings(A);
          check("savings: 2 lần cộng gần nhất, mới nhất trước, kèm mã đơn",
            sav3.recent.length === 2 && sav3.recent[0].amountVnd === "7000" && sav3.recent[0].orderCode === CODE_A_PAID, sav3);
          const savB = await getPuniSelfSavings(B);
          check("savings: B không thấy lịch sử cộng của A", savB.recent.length === 0, savB);
        } else {
          console.log("NOTE: SavingsLog có cột khác hợp đồng dự kiến — bỏ qua ca fixture lịch sử, chỉ kiểm số dư.");
        }
      } finally {
        await pool.query(`DELETE FROM "SavingsLog" WHERE "userId" = $1`, [A]).catch(() => {});
        await pool.query(`UPDATE "DiscordUser" SET "savingsVnd" = 0 WHERE id = $1`, [A]).catch(() => {});
      }
    } else {
      check("savings: hạ tầng bot chưa có -> 0đ + lịch sử rỗng (fail-closed)", sav.balanceVnd === "0" && sav.recent.length === 0, sav);
      console.log("NOTE: cột savingsVnd/SavingsLog chưa có trên DB này — ca số thật sẽ chạy khi phía bot đẩy.");
    }
    // ---------- 18. BXH bục vinh danh: top 10 + payload đầy đủ ----------
    {
      const uiSrc2 = readFileSync(fileURLToPath(new URL("../src/app/miniapp/activity-user.tsx", import.meta.url)), "utf8");
      const disp = uiSrc2.slice(uiSrc2.indexOf("export function BoardDisplay"));
      check("bxh UI: BoardDisplay tách riêng, lưới 3 cột giữ hạng 1 ở giữa",
        disp.length > 0 && disp.includes("grid grid-cols-3") && disp.includes("PodiumCol row={first} place={1}"), disp.slice(0, 80));
      check("bxh UI: cột hạng 2/3 chỉ render khi có dòng (ca <3 khách)",
        disp.includes("{second && <PodiumCol row={second} place={2} />") && disp.includes("{third && <PodiumCol row={third} place={3} />"));
      check("bxh UI: nhánh trạng thái trống khi top rỗng (ca 0 khách)",
        disp.includes("data.top.length === 0") && disp.includes("Chưa có dữ liệu xếp hạng"));
      check("bxh UI: danh sách dưới bục lấy từ hạng 4 (slice(3))",
        disp.includes("data.top.slice(3)"));

      const TOP10: { id: string; uname: string; spent: number; tier: string }[] = [
        { id: "990000000000000103", uname: "fixture_user_c", spent: 900000, tier: "Bạc" },
        { id: "990000000000000104", uname: "fixture_user_d", spent: 800000, tier: "Bạc" },
        { id: "990000000000000105", uname: "fixture_user_e", spent: 700000, tier: "Bạc" },
        { id: "990000000000000106", uname: "fixture_user_f", spent: 600000, tier: "Bạc" },
        { id: "990000000000000107", uname: "fixture_user_g", spent: 500000, tier: "Bạc" },
        { id: "990000000000000108", uname: "fixture_user_h", spent: 400000, tier: "Đồng" },
        { id: "990000000000000109", uname: "fixture_user_i", spent: 300000, tier: "Đồng" },
        { id: "990000000000000110", uname: "fixture_user_j", spent: 200000, tier: "Đồng" },
        { id: "990000000000000111", uname: "fixture_user_k", spent: 150000, tier: "Đồng" },
        { id: "990000000000000112", uname: "fixture_user_l", spent: 120000, tier: "Đồng" },
      ];
      const topCodes = TOP10.map((_, i) => `PUNI9901${String(i + 1).padStart(2, "0")}`);
      const clash2 = await pool.query(`SELECT code FROM "Order" WHERE code = ANY($1)`, [topCodes]);
      if (clash2.rowCount) {
        console.log("NOTE: mã đơn fixture top 10 đã tồn tại — bỏ qua ca route top 10:", clash2.rows.map((r: any) => r.code).join(","));
      } else {
        const topOrderIds: string[] = [];
        try {
          for (let i = 0; i < TOP10.length; i++) {
            const u = TOP10[i];
            await pool.query(
              `INSERT INTO "DiscordUser" (id, username, "globalName", "createdAt", "updatedAt") VALUES ($1,$2,$3,now(),now())
               ON CONFLICT (id) DO UPDATE SET username=EXCLUDED.username, "globalName"=EXCLUDED."globalName", "updatedAt"=now()`,
              [u.id, u.uname, `Fixture ${u.uname.slice(-1).toUpperCase()}`],
            );
            const oid = rid();
            topOrderIds.push(oid);
            await pool.query(
              `INSERT INTO "Order" (id, code, "userId", status, "totalVnd", "paidAt", "payMethod", "createdAt", "updatedAt")
               VALUES ($1,$2,$3,'COMPLETED',$4,now(),'SEPAY',now(),now())`,
              [oid, topCodes[i], u.id, u.spent],
            );
            await pool.query(
              `INSERT INTO "OrderItem" (id, "orderId", "productName", "variantName", "priceVnd", quantity, "deliveryData")
               VALUES ($1,$2,'Fixture Product','Gói fixture',$3,1,NULL)`,
              [rid(), oid, u.spent],
            );
          }
          const rTop = await boardGET(req(`${base}/api/activity/user/leaderboard`, tokenB));
          const jTop: any = await rTop.json();
          check("bxh top10: route 200", rTop.status === 200 && jTop.ok === true, rTop.status);
          check("bxh top10: đúng 10 dòng (cắt ở 10)", Array.isArray(jTop.top) && jTop.top.length === 10, jTop.top?.length);
          const spentSeq = (jTop.top || []).map((r: any) => Number(r.spentVnd));
          check("bxh top10: thứ tự chi tiêu giảm dần nghiêm ngặt",
            spentSeq.length === 10 && spentSeq.every((v: number, i: number) => i === 0 || v < spentSeq[i - 1]), spentSeq);
          check("bxh top10: hạng 1 là fixture_user_c (900.000)",
            jTop.top?.[0]?.username === "fixture_user_c" && jTop.top?.[0]?.spentVnd === "900000", jTop.top?.[0]);
          check("bxh top10: B (99.000) bị cắt khỏi top, self của B vẫn hạng 11",
            !(jTop.top || []).some((r: any) => r.username === "fixture_user_b") && jTop.self?.rank === 11 && jTop.self?.spentVnd === "99000", jTop.self);
          check("bxh top10: mọi dòng có discordId + avatar CDN + key deco + key tierIcon",
            (jTop.top || []).every((r: any) => typeof r.discordId === "string" && r.discordId.length >= 5
              && typeof r.avatarUrl === "string" && r.avatarUrl.startsWith("https://cdn.discordapp.com/")
              && "avatarDecorationUrl" in r && "tierIcon" in r), jTop.top?.[0]);
          check("bxh top10: deco của khách giả = null (không bịa)",
            (jTop.top || []).every((r: any) => r.avatarDecorationUrl === null), (jTop.top || []).map((r: any) => r.avatarDecorationUrl));
          check("bxh top10: ánh xạ bậc theo mốc seed (900k/500k -> Bạc, 400k/120k -> Đồng)",
            jTop.top?.[0]?.tierName === "Bạc" && jTop.top?.[4]?.tierName === "Bạc"
            && jTop.top?.[5]?.tierName === "Đồng" && jTop.top?.[9]?.tierName === "Đồng",
            (jTop.top || []).map((r: any) => r.tierName));
          const tokenC = signActivityToken({ id: TOP10[0].id, name: TOP10[0].uname }, keyMat);
          const rSelf = await boardGET(req(`${base}/api/activity/user/leaderboard`, tokenC));
          const jSelf: any = await rSelf.json();
          const rowC = (jSelf.top || []).find((r: any) => r.username === "fixture_user_c");
          check("bxh top10: isSelf đúng khách mang phiên (C)",
            rowC?.isSelf === true && (jSelf.top || []).every((r: any) => r.username === "fixture_user_c" || r.isSelf === false), rowC);
        } finally {
          for (const oid of topOrderIds) {
            await pool.query(`DELETE FROM "OrderItem" WHERE "orderId" = $1`, [oid]).catch(() => {});
            await pool.query(`DELETE FROM "Order" WHERE id = $1`, [oid]).catch(() => {});
          }
          await pool.query(`DELETE FROM "DiscordUser" WHERE id = ANY($1)`, [TOP10.map((u) => u.id)]).catch(() => {});
        }
      }
    }
    // ---------- 19. Ticket BẢO HÀNH theo đơn ----------
    {
      const uiSrc3 = readFileSync(fileURLToPath(new URL("../src/app/miniapp/activity-user.tsx", import.meta.url)), "utf8");
      check("warranty UI: có WarrantyBlock + chỉ render khi đơn đã giao",
        uiSrc3.includes("function WarrantyBlock") && uiSrc3.includes("{delivered && <WarrantyBlock"));
      check("warranty UI: đủ trạng thái đang mở + link mở ticket + endpoint warranty",
        uiSrc3.includes("Đang mở ticket bảo hành") && uiSrc3.includes("Mở ticket bảo hành") && uiSrc3.includes("/warranty"));

      const wTable = await pool.query(`SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='WarrantyTicketJob'`);
      if (!wTable.rowCount) {
        console.log("NOTE: bảng WarrantyTicketJob chưa có trên DB này — bỏ qua ca route bảo hành (chạy khi phía bot đã đẩy schema).");
      } else {
        const wTicketIds: string[] = [];
        try {
          const rNoSess = await warrantyGET(req(`${base}/api/activity/user/order/${CODE_A_PAID}/warranty`), { params: Promise.resolve({ code: CODE_A_PAID }) });
          check("warranty: không phiên -> 401", rNoSess.status === 401, rNoSess.status);

          const rGet0 = await warrantyGET(req(`${base}/api/activity/user/order/${CODE_A_PAID}/warranty`, tokenA), { params: Promise.resolve({ code: CODE_A_PAID }) });
          const jGet0: any = await rGet0.json();
          check("warranty: GET đơn đã giao chưa mở -> state none", rGet0.status === 200 && jGet0.warranty?.state === "none", jGet0);

          const rPost1 = await warrantyPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_PAID}/warranty`, {}, tokenA), { params: Promise.resolve({ code: CODE_A_PAID }) });
          const jPost1: any = await rPost1.json();
          check("warranty: POST mở -> state opening", rPost1.status === 200 && jPost1.warranty?.state === "opening", jPost1);
          const cnt1 = await pool.query(`SELECT COUNT(*)::int AS n FROM "WarrantyTicketJob" WHERE "orderId" = $1`, [orderIds[0]]);
          check("warranty: đúng 1 job PENDING được ghi", cnt1.rows[0].n === 1, cnt1.rows[0]);

          const rPost2 = await warrantyPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_PAID}/warranty`, {}, tokenA), { params: Promise.resolve({ code: CODE_A_PAID }) });
          const jPost2: any = await rPost2.json();
          const cnt2 = await pool.query(`SELECT COUNT(*)::int AS n FROM "WarrantyTicketJob" WHERE "orderId" = $1`, [orderIds[0]]);
          check("warranty: bấm lại không tạo job trùng (vẫn opening, vẫn 1 job)", jPost2.warranty?.state === "opening" && cnt2.rows[0].n === 1, { jPost2, n: cnt2.rows[0].n });

          const rOther = await warrantyPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_PAID}/warranty`, {}, tokenB), { params: Promise.resolve({ code: CODE_A_PAID }) });
          check("warranty: POST đơn của người khác -> 404", rOther.status === 404, rOther.status);
          const rWait = await warrantyPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_WAIT}/warranty`, {}, tokenA), { params: Promise.resolve({ code: CODE_A_WAIT }) });
          const jWait: any = await rWait.json();
          check("warranty: POST đơn chưa giao -> 400 báo chỉ đơn đã giao", rWait.status === 400 && String(jWait.error || "").includes("đã giao"), { status: rWait.status, jWait });
          const rWaitGet = await warrantyGET(req(`${base}/api/activity/user/order/${CODE_A_WAIT}/warranty`, tokenA), { params: Promise.resolve({ code: CODE_A_WAIT }) });
          const jWaitGet: any = await rWaitGet.json();
          check("warranty: GET đơn chưa giao -> state unavailable", jWaitGet.warranty?.state === "unavailable", jWaitGet);

          // Giả lập bot mở xong: record ticket OPEN + job DONE trỏ vào.
          const wTicketId = rid();
          wTicketIds.push(wTicketId);
          await pool.query(
            `INSERT INTO "DiscordTicket" (id, "guildId", "channelId", "openerId", category, number, topic, status, "createdAt")
             VALUES ($1,$2,'990000000000000901',$3,'baohanh',9901,$4,'OPEN',now())`,
            [wTicketId, "1505404647924564091", A, `Bảo hành đơn ${CODE_A_PAID}`],
          );
          await pool.query(`UPDATE "WarrantyTicketJob" SET status='DONE', "ticketId"=$2, "channelId"='990000000000000901', "updatedAt"=now() WHERE "orderId"=$1`, [orderIds[0], wTicketId]);
          const rOpen = await warrantyGET(req(`${base}/api/activity/user/order/${CODE_A_PAID}/warranty`, tokenA), { params: Promise.resolve({ code: CODE_A_PAID }) });
          const jOpen: any = await rOpen.json();
          check("warranty: bot mở xong -> state open + link kênh đúng", jOpen.warranty?.state === "open" && String(jOpen.warranty?.channelUrl || "").endsWith("/990000000000000901"), jOpen);
          const rPost3 = await warrantyPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_PAID}/warranty`, {}, tokenA), { params: Promise.resolve({ code: CODE_A_PAID }) });
          const jPost3: any = await rPost3.json();
          const cnt3 = await pool.query(`SELECT COUNT(*)::int AS n FROM "WarrantyTicketJob" WHERE "orderId" = $1`, [orderIds[0]]);
          check("warranty: đang mở bấm lại -> vẫn open, không job mới", jPost3.warranty?.state === "open" && cnt3.rows[0].n === 1, { jPost3, n: cnt3.rows[0].n });

          // Đóng ticket bảo hành + khách có ticket mở khác -> blocked.
          await pool.query(`UPDATE "DiscordTicket" SET status='CLOSED', "closedAt"=now() WHERE id=$1`, [wTicketId]);
          const otherTicketId = rid();
          wTicketIds.push(otherTicketId);
          await pool.query(
            `INSERT INTO "DiscordTicket" (id, "guildId", "channelId", "openerId", category, number, topic, status, "createdAt")
             VALUES ($1,$2,'990000000000000902',$3,'hotro',9902,'Hỗ trợ khác','OPEN',now())`,
            [otherTicketId, "1505404647924564091", A],
          );
          const rBlocked = await warrantyGET(req(`${base}/api/activity/user/order/${CODE_A_PAID}/warranty`, tokenA), { params: Promise.resolve({ code: CODE_A_PAID }) });
          const jBlocked: any = await rBlocked.json();
          check("warranty: đang có ticket mở khác -> state blocked + link kênh đó", jBlocked.warranty?.state === "blocked" && jBlocked.warranty?.channelId === "990000000000000902", jBlocked);
          const rPostBlocked = await warrantyPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_PAID}/warranty`, {}, tokenA), { params: Promise.resolve({ code: CODE_A_PAID }) });
          const jPostBlocked: any = await rPostBlocked.json();
          const cnt4 = await pool.query(`SELECT COUNT(*)::int AS n FROM "WarrantyTicketJob" WHERE "orderId" = $1`, [orderIds[0]]);
          check("warranty: POST khi blocked -> blocked, không ghi job mới", jPostBlocked.warranty?.state === "blocked" && cnt4.rows[0].n === 1, { jPostBlocked, n: cnt4.rows[0].n });
        } finally {
          await pool.query(`DELETE FROM "WarrantyTicketJob" WHERE "orderId" = $1`, [orderIds[0]]).catch(() => {});
          if (wTicketIds.length) await pool.query(`DELETE FROM "DiscordTicket" WHERE id = ANY($1)`, [wTicketIds]).catch(() => {});
        }
      }
    }

    // ---------- 20b. ĐỢT A: khách TỰ HUỶ đơn chưa thanh toán ----------
    {
      const rNoSess = await cancelPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_WAIT}/cancel`, {}), { params: Promise.resolve({ code: CODE_A_WAIT }) });
      check("đợt A cancel: không phiên -> 401", rNoSess.status === 401, rNoSess.status);
      const rOther = await cancelPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_WAIT}/cancel`, {}, tokenB), { params: Promise.resolve({ code: CODE_A_WAIT }) });
      check("đợt A cancel: B huỷ đơn của A -> 404 (không lộ đơn tồn tại)", rOther.status === 404, rOther.status);
      const stAfterOther = await pool.query(`SELECT status::text AS s FROM "Order" WHERE code = $1`, [CODE_A_WAIT]);
      check("đợt A cancel: đơn của A vẫn AWAITING_PAYMENT sau lần huỷ của người khác", stAfterOther.rows[0]?.s === "AWAITING_PAYMENT", stAfterOther.rows[0]);
      const rPaid = await cancelPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_PAID}/cancel`, {}, tokenA), { params: Promise.resolve({ code: CODE_A_PAID }) });
      check("đợt A cancel: huỷ đơn ĐÃ GIAO -> 400, fail-closed", rPaid.status === 400, rPaid.status);
      const stPaid = await pool.query(`SELECT status::text AS s FROM "Order" WHERE code = $1`, [CODE_A_PAID]);
      check("đợt A cancel: đơn đã giao giữ nguyên DELIVERED", stPaid.rows[0]?.s === "DELIVERED", stPaid.rows[0]);
      const rOwn = await cancelPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_WAIT}/cancel`, {}, tokenA), { params: Promise.resolve({ code: CODE_A_WAIT }) });
      const jOwn: any = await rOwn.json();
      check("đợt A cancel: A tự huỷ đơn chờ thanh toán -> 200 CANCELED", rOwn.status === 200 && jOwn.order?.status === "CANCELED", { status: rOwn.status, jOwn });
      const stOwn = await pool.query(`SELECT status::text AS s FROM "Order" WHERE code = $1`, [CODE_A_WAIT]);
      check("đợt A cancel: DB ghi CANCELED thật", stOwn.rows[0]?.s === "CANCELED", stOwn.rows[0]);
      const rAgain = await cancelPOST(reqPost(`${base}/api/activity/user/order/${CODE_A_WAIT}/cancel`, {}, tokenA), { params: Promise.resolve({ code: CODE_A_WAIT }) });
      check("đợt A cancel: huỷ lại đơn đã huỷ -> 400 (CAS chặn)", rAgain.status === 400, rAgain.status);
      const rBadCode = await cancelPOST(reqPost(`${base}/api/activity/user/order/MA-RAC/cancel`, {}, tokenA), { params: Promise.resolve({ code: "MA-RAC" }) });
      check("đợt A cancel: mã sai định dạng -> 404", rBadCode.status === 404, rBadCode.status);
    }
  } finally {
    // ---------- Dọn fixture sạch ----------
    for (const oid of orderIds) {
      await pool.query(`DELETE FROM "OrderItem" WHERE "orderId" = $1`, [oid]).catch(() => {});
      await pool.query(`DELETE FROM "Order" WHERE id = $1`, [oid]).catch(() => {});
    }
    await pool.query(`DELETE FROM "DiscordUser" WHERE id = ANY($1)`, [[A, B]]).catch(() => {});
    await prisma.activityLaunchIntent.deleteMany({ where: { discordId: { in: [A, B] } } }).catch(() => {});
  }

  console.log(`\n== test-activity-user: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

void main();
