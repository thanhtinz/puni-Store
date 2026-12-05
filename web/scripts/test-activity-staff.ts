import "./test-bootstrap";
/* Test APP NHÂN VIÊN Puni Store (Tín lệnh 2026-11-30 18:52 EST):
 * mặt staff của Mini App — guard 3 lớp (phiên + đích "staff" +
 * role staff TƯƠI qua Discord identity), ca làm, đánh giá ẩn danh,
 * job tạo đơn, huỷ đơn bám semantics bot.
 *
 * Phạm vi kiểm:
 *  (a) Không phiên -> 401 mọi route staff; phiên đích "user" (kể cả
 *      của staff thật) -> 403 mọi route staff; phiên đích "staff"
 *      của staff THẬT (Tín — giữ cả 2 role Nhân viên + Quản lý
 *      trong guild) -> qua guard (me 200).
 *  (b) StaffRating gieo cho 2 staff (Tín = A qua route, fixture B
 *      chỉ ở tầng lib): A đọc my-ratings chỉ thấy của A; payload
 *      KHÔNG chứa "raterHash" hay bất kỳ danh tính người gửi nào
 *      (quét toàn bộ JSON phản hồi).
 *  (c) Shift qua route (chỉ chạy khi A chưa có ca mở thật): on ->
 *      có ca mở; on lần 2 -> vẫn đúng 1 ca mở (cùng id); off ->
 *      đóng đúng ca; GET shift: open=null + lịch sử có dòng hoàn
 *      chỉnh (onAt + offAt). Dòng ca fixture bị XOÁ sau test.
 *  (d) POST orders validate qua lib createPuniStaffOrderJob (hàm
 *      route gọi): ID khách sai định dạng -> lỗi; coupon sai định
 *      dạng -> lỗi; quantity ngoài 1..10 -> lỗi; đúng -> có
 *      StaffOrderJob PENDING gắn đúng staffDiscordId. (Đường route
 *      POST orders cần phiên staff — đã phủ bởi guard ở (a); thân
 *      POST kiểm ở tầng lib để không phụ thuộc Discord role của
 *      fixture.)
 *  (e) cancelPuniOrderByStaff: đơn AWAITING_PAYMENT + StockItem
 *      RESERVED + CouponRedemption RESERVED -> CANCELED + kho
 *      AVAILABLE/orderId null + redemption RELEASED +
 *      discountVnd=0; đơn DELIVERED -> bị từ chối, trạng thái giữ
 *      nguyên.
 *  (f) Bridge: prepareStaffLaunch(staff thật) = ok + intent
 *      "staff"; prepareStaffLaunch(user không role) = not_staff;
 *      id rác = bad_request.
 *  (g) Nguồn UI: activity-staff.tsx có FOOTER MENU cố định đủ 5
 *      mục (Tạo đơn/Đơn hàng/Thanh toán/Đánh giá/Ca làm việc — Tín
 *      lệnh 2026-11-30 20:00 bỏ tab) + công tắc ca trong màn Ca;
 *      activity-app.tsx rẽ intent "staff"; puni-store-admin.tsx
 *      có khối "Đang trong ca".
 *  (h) Form tạo đơn cải tiến (Tín lệnh 2026-11-30 19:53): lib
 *      createPuniStaffOrderJob với productId — gói KHÔNG thuộc sản
 *      phẩm -> từ chối "không thuộc", gói đúng sản phẩm -> job
 *      PENDING; route POST orders gói sai sản phẩm -> 400; route
 *      customers — tra theo Discord ID đầy đủ ra đúng người kèm
 *      avatar, tra theo username ra staff thật, và tra ra cả thành
 *      viên guild CHƯA có dòng DiscordUser (isNew khớp DB).
 *
 * Bảng StaffShift/StaffRating/StaffOrderJob do PHÍA BOT tạo bằng
 * db push (Prisma schema repo puni-Store là nguồn sự thật). Test
 * này chạy được cả khi bảng chưa tồn tại: tự tạo bảng ĐÚNG hợp
 * đồng cột để kiểm, và DROP các bảng do chính test tạo khi dọn
 * (bảng có sẵn từ trước -> chỉ xoá dòng fixture).
 *
 * Chạy trên VPS: npx tsx scripts/test-activity-staff.ts
 * Cần env: DATABASE_URL, PUNI_STORE_DATABASE_URL, APP_ENC_KEY.
 * Thiếu PUNI_STORE_* -> SKIP (exit 2).
 */
import { NextRequest } from "next/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readLaunchIntent, signActivityToken } from "../src/lib/discord-activity";
import { prepareStaffLaunch } from "../src/lib/bot-bridge";
import { getSettings } from "../src/lib/settings";
import {
  cancelPuniOrderByStaff,
  createPuniStaffOrderJob,
  getPuniPool,
  getPuniStaffRatings,
} from "../src/lib/puni-store-db";
import { GET as staffMeGET } from "../src/app/api/activity/staff/me/route";
import { GET as staffOrdersGET } from "../src/app/api/activity/staff/orders/route";
import { GET as staffRatingsGET } from "../src/app/api/activity/staff/my-ratings/route";
import { GET as staffShiftGET, POST as staffShiftPOST } from "../src/app/api/activity/staff/shift/route";
import { GET as staffPaymentsGET } from "../src/app/api/activity/staff/payments/route";
import { GET as staffCatalogGET } from "../src/app/api/activity/staff/catalog/route";
import { GET as staffCustomersGET } from "../src/app/api/activity/staff/customers/route";
import { POST as staffOrdersPOST } from "../src/app/api/activity/staff/orders/route";
import { GET as staffDecorCatalogGET } from "../src/app/api/activity/staff/decor-catalog/route";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

/** Staff THẬT: Tín — giữ role Nhân viên + Quản lý (đã probe live
 *  2026-11-30 qua getPuniDiscordIdentity). */
const STAFF_A = "847746890808164383";
const STAFF_B = "990000000000000201";
const CUSTOMER = "990000000000000301";
const CODE_WAIT = "PUNI990101";
const CODE_DONE = "PUNI990102";
const RATING_COMMENT_A = "FIXTURE-RATING-A-STAFF";
const RATING_COMMENT_B = "FIXTURE-RATING-B-STAFF";

function rid(): string {
  return `ct${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`.slice(0, 25);
}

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

const STAFF_TABLE_DDL = [
  `CREATE TABLE IF NOT EXISTS "StaffShift" (
     id text PRIMARY KEY, "staffDiscordId" text NOT NULL, "staffName" text,
     "onAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "offAt" timestamp(3),
     "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamp(3) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS "StaffRating" (
     id text PRIMARY KEY, "staffDiscordId" text NOT NULL, "staffName" text,
     stars integer NOT NULL, comment text, "raterHash" text NOT NULL,
     "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS "StaffOrderJob" (
     id text PRIMARY KEY, "staffDiscordId" text NOT NULL, "staffName" text,
     "customerDiscordId" text NOT NULL, "variantId" text NOT NULL, quantity integer NOT NULL DEFAULT 1,
     "couponCode" text, status text NOT NULL DEFAULT 'PENDING', "orderId" text, "orderCode" text,
     "dmSent" boolean, "lastError" text, attempts integer NOT NULL DEFAULT 0, "nextRetryAt" timestamp(3),
     "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamp(3) NOT NULL)`,
];

async function main() {
  if (!process.env.PUNI_STORE_DATABASE_URL) {
    console.log("SKIP: thiếu PUNI_STORE_DATABASE_URL — không kiểm được mặt staff.");
    process.exit(2);
  }
  const pool = getPuniPool();
  const base = "http://local.test";

  // ---------- (g) Nguồn UI ----------
  {
    const staffUi = readFileSync(fileURLToPath(new URL("../src/app/miniapp/activity-staff.tsx", import.meta.url)), "utf8");
    check("UI staff: footer menu đủ 5 mục (Tạo đơn/Đơn hàng/Thanh toán/Đánh giá/Ca làm việc)",
      ["Đơn hàng", "Tạo đơn", "Thanh toán", "Đánh giá", "Ca làm việc"].every((x) => staffUi.includes(x)) && staffUi.includes("STAFF_MENU"));
    check("UI staff (20:00): footer menu CỐ ĐỊNH ở đáy + hết cơ chế tab cũ",
      staffUi.includes("fixed inset-x-0 bottom-0") && staffUi.includes('aria-label="Menu nhân viên"') && !staffUi.includes("TABS.map") && staffUi.includes("pb-24"));
    check("UI staff: có công tắc ca (Bật ca/Tắt ca + POST shift)",
      staffUi.includes("Bật ca") && staffUi.includes("Tắt ca") && staffUi.includes("/api/activity/staff/shift"));
    check("UI staff: xác nhận 2 bước cho xác nhận tiền + huỷ đơn",
      staffUi.includes("Đúng, đã nhận tiền") && staffUi.includes("Đúng, huỷ đơn"));
    check("UI staff (19:53, bố cục hàng chọn 2026-12-04): form tạo đơn chọn SẢN PHẨM trước — hàng gói khoá tới khi có sản phẩm",
      staffUi.includes("gói thuộc sản phẩm đó mới chọn được") && staffUi.includes("!productId ? ("));
    check("UI staff (19:53): danh sách sản phẩm có ô TÌM theo tên + lọc bỏ dấu (foldText)",
      staffUi.includes("Tìm sản phẩm Premium…") && staffUi.includes("foldText") && staffUi.includes("filteredProducts"));
    check("UI staff (19:53): submit gửi cả productId + variantId",
      staffUi.includes("productId, variantId"));
    check("UI staff (19:53): ô khách tìm theo username/tên/ID + chip 'Khách mới' + avatar",
      staffUi.includes("Tìm theo username, tên hiển thị hoặc Discord ID…") && staffUi.includes("Khách mới") && staffUi.includes("avatarUrl"));
    check("UI staff (22:33, segmented 2026-12-04): form có loại Trang trí + SP khoá theo bộ sưu tập",
      staffUi.includes('label: "Trang trí"') && staffUi.includes("sản phẩm thuộc bộ đó mới chọn được") && staffUi.includes('kind: "decor"'));
    const appSrc = readFileSync(fileURLToPath(new URL("../src/app/miniapp/activity-app.tsx", import.meta.url)), "utf8");
    check("activity-app: rẽ intent 'staff' sang ActivityStaffApp",
      appSrc.includes('profile.intent === "staff"') && appSrc.includes("ActivityStaffApp"));
    const adminSrc = readFileSync(fileURLToPath(new URL("../src/app/miniapp/puni-store-admin.tsx", import.meta.url)), "utf8");
    check("puni-store-admin: có khối 'Đang trong ca'",
      adminSrc.includes("Đang trong ca") && adminSrc.includes("Chưa có nhân viên nào trong ca"));
  }

  // Bảng staff: tạo đúng hợp đồng nếu chưa có (bot chưa db push).
  const existing = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1)`,
    [["StaffShift", "StaffRating", "StaffOrderJob"]],
  );
  const hadTables = new Set((existing.rows as { table_name: string }[]).map((r) => r.table_name));
  const createdTables: string[] = [];
  for (const [i, name] of ["StaffShift", "StaffRating", "StaffOrderJob"].entries()) {
    if (!hadTables.has(name)) { await pool.query(STAFF_TABLE_DDL[i]); createdTables.push(name); }
  }

  const s = await getSettings();
  const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
  const tokenStaffA = signActivityToken({ id: STAFF_A, name: "staff_a", tgt: "staff" }, keyMat);
  const tokenUserA = signActivityToken({ id: STAFF_A, name: "staff_a", tgt: "user" }, keyMat);
  const tokenStaffB = signActivityToken({ id: STAFF_B, name: "staff_b", tgt: "staff" }, keyMat);

  const orderIds: string[] = [];
  const shiftIds: string[] = [];
  const jobIds: string[] = [];
  let fixtureVariantId: string | null = null;
  let fixtureProductId: string | null = null;
  const fixtureStockIds: string[] = [];
  try {
    // ---------- (a) Guard: 401 / 403 / qua ----------
    const routes: [string, (t?: string) => Promise<Response>][] = [
      ["me", (t) => staffMeGET(req(`${base}/api/activity/staff/me`, t))],
      ["orders", (t) => staffOrdersGET(req(`${base}/api/activity/staff/orders`, t))],
      ["shift", (t) => staffShiftGET(req(`${base}/api/activity/staff/shift`, t))],
      ["my-ratings", (t) => staffRatingsGET(req(`${base}/api/activity/staff/my-ratings`, t))],
      ["payments", (t) => staffPaymentsGET(req(`${base}/api/activity/staff/payments`, t))],
      ["catalog", (t) => staffCatalogGET(req(`${base}/api/activity/staff/catalog`, t))],
      ["customers", (t) => staffCustomersGET(req(`${base}/api/activity/staff/customers`, t))],
      ["decor-catalog", (t) => staffDecorCatalogGET(req(`${base}/api/activity/staff/decor-catalog`, t))],
    ];
    for (const [name, fn] of routes) {
      const r = await fn();
      check(`(a) không phiên -> 401 (${name})`, r.status === 401, r.status);
    }
    for (const [name, fn] of routes) {
      const r = await fn(tokenUserA);
      check(`(a) phiên đích user của staff thật -> 403 (${name})`, r.status === 403, r.status);
    }
    {
      const r = await staffMeGET(req(`${base}/api/activity/staff/me`, tokenStaffB));
      check("(a) phiên staff của user KHÔNG role staff -> 403", r.status === 403, r.status);
    }
    {
      const r = await staffMeGET(req(`${base}/api/activity/staff/me`, tokenStaffA));
      const j: any = await r.json();
      check("(a) phiên staff của staff thật -> qua guard (me 200)", r.status === 200 && j.ok === true && j.staff?.discordId === STAFF_A, { status: r.status, j });
    }

    // ---------- (f) Bridge staffLaunch ----------
    {
      const ok = await prepareStaffLaunch(STAFF_A);
      check("(f) prepareStaffLaunch(staff thật) = ok", ok.ok === true, ok);
      check("(f) intent ghi đúng 'staff'", (await readLaunchIntent(STAFF_A)) === "staff");
      const no = await prepareStaffLaunch(STAFF_B);
      check("(f) prepareStaffLaunch(user không role) = not_staff", !no.ok && no.reason === "not_staff", no);
      const bad = await prepareStaffLaunch("khong-phai-so");
      check("(f) prepareStaffLaunch(id rác) = bad_request", !bad.ok && bad.reason === "bad_request", bad);
    }

    // ---------- (b) Ratings: chỉ của mình + không danh tính người gửi ----------
    await pool.query(`DELETE FROM "StaffRating" WHERE comment = ANY($1)`, [[RATING_COMMENT_A, RATING_COMMENT_B]]);
    await pool.query(
      `INSERT INTO "StaffRating" (id, "staffDiscordId", "staffName", stars, comment, "raterHash", "createdAt")
       VALUES ($1,$2,'Staff A',5,$3,'fixture-hash-a',now()), ($4,$5,'Staff B',1,$6,'fixture-hash-b',now())`,
      [rid(), STAFF_A, RATING_COMMENT_A, rid(), STAFF_B, RATING_COMMENT_B],
    );
    {
      const r = await staffRatingsGET(req(`${base}/api/activity/staff/my-ratings`, tokenStaffA));
      const raw = await r.text();
      const j: any = JSON.parse(raw);
      check("(b) my-ratings A -> 200, count=1, average=5", r.status === 200 && j.count === 1 && j.average === 5, { status: r.status, j });
      check("(b) my-ratings A chỉ thấy nhận xét của A", raw.includes(RATING_COMMENT_A) && !raw.includes(RATING_COMMENT_B));
      check("(b) payload KHÔNG có raterHash / hash người gửi ở bất kỳ trường nào",
        !raw.includes("raterHash") && !raw.includes("fixture-hash"));
      const libB = await getPuniStaffRatings(STAFF_B);
      check("(b) lib: ratings của B tách riêng (count=1, average=1)", libB.count === 1 && libB.average === 1, libB);
    }

    // ---------- (c) Shift qua route ----------
    {
      const pre = await pool.query(`SELECT id FROM "StaffShift" WHERE "staffDiscordId"=$1 AND "offAt" IS NULL`, [STAFF_A]);
      if (pre.rowCount) {
        console.log("SKIP (c): staff A đang có ca mở thật — không đụng ca thật, bỏ mục route shift.");
      } else {
        const r1 = await staffShiftPOST(reqPost(`${base}/api/activity/staff/shift`, { action: "on" }, tokenStaffA));
        const j1: any = await r1.json();
        check("(c) shift on -> 200 + ca mở (offAt null)", r1.status === 200 && j1.shift?.offAt === null, { status: r1.status, j1 });
        if (j1.shift?.id) shiftIds.push(j1.shift.id);
        const r2 = await staffShiftPOST(reqPost(`${base}/api/activity/staff/shift`, { action: "on" }, tokenStaffA));
        const j2: any = await r2.json();
        check("(c) shift on lần 2 -> cùng 1 ca mở (idempotent)", j2.shift?.id === j1.shift?.id, { j1: j1.shift?.id, j2: j2.shift?.id });
        const cnt = await pool.query(`SELECT COUNT(*)::int AS n FROM "StaffShift" WHERE "staffDiscordId"=$1 AND "offAt" IS NULL`, [STAFF_A]);
        check("(c) DB: đúng 1 ca mở của A", cnt.rows[0].n === 1, cnt.rows[0]);
        const r3 = await staffShiftPOST(reqPost(`${base}/api/activity/staff/shift`, { action: "off" }, tokenStaffA));
        const j3: any = await r3.json();
        check("(c) shift off -> đóng đúng ca (offAt có, cùng id)", j3.shift?.id === j1.shift?.id && !!j3.shift?.offAt, j3);
        const r4 = await staffShiftGET(req(`${base}/api/activity/staff/shift`, tokenStaffA));
        const j4: any = await r4.json();
        const mine = (j4.recent || []).find((x: any) => x.id === j1.shift?.id);
        check("(c) GET shift: open=null + lịch sử có dòng ca hoàn chỉnh", j4.open === null && !!mine && !!mine.onAt && !!mine.offAt, j4);
        const r5 = await staffShiftPOST(reqPost(`${base}/api/activity/staff/shift`, { action: "off" }, tokenStaffA));
        check("(c) shift off khi không có ca mở -> lỗi rõ (400)", r5.status === 400, r5.status);
      }
    }

    // ---------- (d) Job tạo đơn: validate + PENDING ----------
    {
      // DB production có thể CHƯA có sản phẩm nào (shop chưa nạp
      // catalog) -> gieo fixture Product + Variant riêng, dọn sau.
      const anyVariant = await pool.query(`SELECT id FROM "Variant" LIMIT 1`);
      if (!anyVariant.rowCount) {
        fixtureProductId = rid();
        fixtureVariantId = rid();
        await pool.query(
          `INSERT INTO "Product" (id, name, slug, active, "createdAt", "updatedAt") VALUES ($1,'Fixture Staff Product','fixture-staff-product',true,now(),now())`,
          [fixtureProductId],
        );
        await pool.query(
          `INSERT INTO "Variant" (id, "productId", name, "priceVnd", active, "createdAt", "updatedAt") VALUES ($1,$2,'Gói fixture staff',30000,true,now(),now())`,
          [fixtureVariantId, fixtureProductId],
        );
      }
      const variantId = (anyVariant.rows[0]?.id as string | undefined) || fixtureVariantId || undefined;
      check("(d) có Variant để tạo job (thật hoặc fixture)", !!variantId);
      if (variantId) {
        const badId = await createPuniStaffOrderJob({ staffDiscordId: STAFF_B, staffName: "Staff B", customerDiscordId: "abc-123", variantId, quantity: 1 }).catch((e) => e as Error);
        check("(d) ID khách sai định dạng -> từ chối", badId instanceof Error && /định dạng/.test(badId.message), badId);
        const badCoupon = await createPuniStaffOrderJob({ staffDiscordId: STAFF_B, staffName: "Staff B", customerDiscordId: CUSTOMER, variantId, quantity: 1, couponCode: "!!" }).catch((e) => e as Error);
        check("(d) coupon sai định dạng -> từ chối ngay", badCoupon instanceof Error && /Mã giảm giá/.test(badCoupon.message), badCoupon);
        const badQty = await createPuniStaffOrderJob({ staffDiscordId: STAFF_B, staffName: "Staff B", customerDiscordId: CUSTOMER, variantId, quantity: 99 }).catch((e) => e as Error);
        check("(d) quantity ngoài 1..10 -> từ chối", badQty instanceof Error && /Số lượng/.test(badQty.message), badQty);
        const ok = await createPuniStaffOrderJob({ staffDiscordId: STAFF_B, staffName: "Staff B", customerDiscordId: CUSTOMER, variantId, quantity: 2, couponCode: "sale-10" });
        jobIds.push(ok.jobId);
        const row = await pool.query(`SELECT "staffDiscordId", "customerDiscordId", quantity, "couponCode", status FROM "StaffOrderJob" WHERE id=$1`, [ok.jobId]);
        check("(d) job đúng -> PENDING, gắn đúng staff, coupon đã chuẩn hoá",
          row.rowCount === 1 && row.rows[0].status === "PENDING" && row.rows[0].staffDiscordId === STAFF_B
          && row.rows[0].customerDiscordId === CUSTOMER && row.rows[0].quantity === 2 && row.rows[0].couponCode === "SALE-10",
          row.rows[0]);
      }
    }

    // ---------- (h) Form tạo đơn cải tiến: gói↔sản phẩm + tìm khách guild ----------
    {
      const TISM = "732162704529293413"; // staff thật thứ hai trong guild (chưa chắc có dòng DiscordUser)
      const suf = rid().slice(0, 8);
      const prodH1 = rid(), prodH2 = rid(), varH1 = rid(), varH2 = rid();
      try {
        await pool.query(
          `INSERT INTO "Product" (id, name, slug, active, "createdAt", "updatedAt") VALUES ($1,'Fixture Form A','fixture-form-a-${suf}',true,now(),now()),($2,'Fixture Form B','fixture-form-b-${suf}',true,now(),now())`,
          [prodH1, prodH2],
        );
        await pool.query(
          `INSERT INTO "Variant" (id, "productId", name, "priceVnd", active, "createdAt", "updatedAt") VALUES ($1,$2,'Gói Form A',31000,true,now(),now()),($3,$4,'Gói Form B',32000,true,now(),now())`,
          [varH1, prodH1, varH2, prodH2],
        );
        // Lib: gói của B + productId của A -> TỪ CHỐI rõ "không thuộc".
        const mismatch = await createPuniStaffOrderJob({ staffDiscordId: STAFF_B, staffName: "Staff B", customerDiscordId: CUSTOMER, variantId: varH2, productId: prodH1, quantity: 1 }).catch((e) => e as Error);
        check("(h) lib: gói không thuộc sản phẩm đã chọn -> từ chối", mismatch instanceof Error && /không thuộc/.test(mismatch.message), mismatch);
        // Lib: gói đúng sản phẩm -> job PENDING.
        const okH = await createPuniStaffOrderJob({ staffDiscordId: STAFF_B, staffName: "Staff B", customerDiscordId: CUSTOMER, variantId: varH2, productId: prodH2, quantity: 1 });
        jobIds.push(okH.jobId);
        const rowH = await pool.query(`SELECT status, "variantId" FROM "StaffOrderJob" WHERE id=$1`, [okH.jobId]);
        check("(h) lib: gói đúng sản phẩm -> job PENDING đúng gói", rowH.rowCount === 1 && rowH.rows[0].status === "PENDING" && rowH.rows[0].variantId === varH2, rowH.rows[0]);
        // Route: POST orders (phiên staff thật) gói sai sản phẩm -> 400.
        const rBad = await staffOrdersPOST(reqPost(`${base}/api/activity/staff/orders`, { customerDiscordId: CUSTOMER, productId: prodH1, variantId: varH2, quantity: 1 }, tokenStaffA));
        const jBad: any = await rBad.json().catch(() => ({}));
        check("(h) route POST orders: gói sai sản phẩm -> 400", rBad.status === 400 && /không thuộc/.test(String(jBad.error || "")), { status: rBad.status, jBad });
        // Route customers: nhập thẳng Discord ID đầy đủ -> đúng người + avatar.
        const rById = await staffCustomersGET(req(`${base}/api/activity/staff/customers?q=${STAFF_A}`, tokenStaffA));
        const jById: any = await rById.json().catch(() => ({}));
        const hitA = (jById.customers || []).find((c: any) => c.id === STAFF_A);
        check("(h) customers?q=<Discord ID đầy đủ> -> đúng người, có avatar", rById.status === 200 && !!hitA && !!hitA.avatarUrl, { status: rById.status, hitA });
        // Route customers: tìm theo username -> ra staff thật.
        const rByName = await staffCustomersGET(req(`${base}/api/activity/staff/customers?q=pun`, tokenStaffA));
        const jByName: any = await rByName.json().catch(() => ({}));
        check("(h) customers?q=pun (username) -> có staff A", (jByName.customers || []).some((c: any) => c.id === STAFF_A), jByName.customers?.length);
        // Khách MỚI: thành viên guild chưa có dòng DiscordUser vẫn tìm thấy, isNew khớp DB.
        const tismRow = await pool.query(`SELECT id FROM "DiscordUser" WHERE id=$1`, [TISM]);
        const tismInDb = (tismRow.rowCount ?? 0) > 0;
        const rTism = await staffCustomersGET(req(`${base}/api/activity/staff/customers?q=${TISM}`, tokenStaffA));
        const jTism: any = await rTism.json().catch(() => ({}));
        const hitTism = (jTism.customers || []).find((c: any) => c.id === TISM);
        check("(h) customers: thành viên guild tra theo ID ra đúng người; isNew khớp trạng thái DiscordUser",
          !!hitTism && hitTism.isNew === !tismInDb, { hitTism, tismInDb });
        const rTismName = await staffCustomersGET(req(`${base}/api/activity/staff/customers?q=im_t`, tokenStaffA));
        const jTismName: any = await rTismName.json().catch(() => ({}));
        check("(h) customers?q=im_t (username) -> có Tism", (jTismName.customers || []).some((c: any) => c.id === TISM), jTismName.customers?.length);
      } finally {
        await pool.query(`DELETE FROM "Variant" WHERE id = ANY($1)`, [[varH1, varH2]]).catch(() => {});
        await pool.query(`DELETE FROM "Product" WHERE id = ANY($1)`, [[prodH1, prodH2]]).catch(() => {});
      }
    }

    // ---------- (e) Huỷ đơn bởi staff ----------
    {
      for (const [id, uname] of [[CUSTOMER, "fixture_customer"]] as const) {
        await pool.query(
          `INSERT INTO "DiscordUser" (id, username, "createdAt", "updatedAt") VALUES ($1,$2,now(),now()) ON CONFLICT (id) DO NOTHING`,
          [id, uname],
        );
      }
      const clash = await pool.query(`SELECT code FROM "Order" WHERE code = ANY($1)`, [[CODE_WAIT, CODE_DONE]]);
      check("(e) mã đơn fixture đang trống", !clash.rowCount, clash.rows);
      if (!clash.rowCount) {
        const variant = await pool.query(`SELECT id FROM "Variant" LIMIT 1`);
        const variantId = (variant.rows[0]?.id as string | undefined) || fixtureVariantId!;
        check("(e) có Variant cho StockItem fixture", !!variantId);
        const couponId = rid();
        await pool.query(
          `INSERT INTO "Coupon" (id, code, kind, "value", "minOrderVnd", active, audience, "createdAt", "updatedAt")
           VALUES ($1,'FIXTURESTAFF','FIXED',5000,0,true,'PUBLIC',now(),now())`,
          [couponId],
        );
        const mk = async (code: string, status: string) => {
          const oid = rid();
          orderIds.push(oid);
          await pool.query(
            `INSERT INTO "Order" (id, code, "userId", status, "totalVnd", "discountVnd", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,30000,5000,now(),now())`,
            [oid, code, CUSTOMER, status],
          );
          return oid;
        };
        const oidWait = await mk(CODE_WAIT, "AWAITING_PAYMENT");
        const oidDone = await mk(CODE_DONE, "DELIVERED");
        const stockId = rid();
        fixtureStockIds.push(stockId);
        await pool.query(
          `INSERT INTO "StockItem" (id, "variantId", "dataEnc", status, "orderId", "createdAt", "updatedAt") VALUES ($1,$2,'fixture-enc','RESERVED',$3,now(),now())`,
          [stockId, variantId, oidWait],
        );
        const redemptionId = rid();
        await pool.query(
          `INSERT INTO "CouponRedemption" (id, "couponId", "orderId", "userId", status, "discountVnd", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,'RESERVED',5000,now(),now())`,
          [redemptionId, couponId, oidWait, CUSTOMER],
        );
        const r = await cancelPuniOrderByStaff(CODE_WAIT, STAFF_B);
        check("(e) cancel đơn AWAITING_PAYMENT -> CANCELED", r.status === "CANCELED", r);
        const o = await pool.query(`SELECT status, "discountVnd"::text AS d FROM "Order" WHERE id=$1`, [oidWait]);
        check("(e) đơn CANCELED + discountVnd=0", o.rows[0].status === "CANCELED" && o.rows[0].d === "0", o.rows[0]);
        const st = await pool.query(`SELECT status, "orderId" FROM "StockItem" WHERE id=$1`, [stockId]);
        check("(e) StockItem RESERVED -> AVAILABLE + orderId null", st.rows[0].status === "AVAILABLE" && st.rows[0].orderId === null, st.rows[0]);
        const rd = await pool.query(`SELECT status FROM "CouponRedemption" WHERE id=$1`, [redemptionId]);
        check("(e) CouponRedemption RESERVED -> RELEASED", rd.rows[0].status === "RELEASED", rd.rows[0]);
        const rej = await cancelPuniOrderByStaff(CODE_DONE, STAFF_B).catch((e) => e as Error);
        check("(e) cancel đơn DELIVERED -> bị từ chối rõ", rej instanceof Error && /DELIVERED/.test(rej.message), rej);
        const o2 = await pool.query(`SELECT status FROM "Order" WHERE id=$1`, [oidDone]);
        check("(e) đơn DELIVERED giữ nguyên trạng thái", o2.rows[0].status === "DELIVERED", o2.rows[0]);
        await pool.query(`DELETE FROM "Coupon" WHERE id=$1`, [couponId]);
      }
    }
  } finally {
    // Dọn fixture — kể cả khi fail.
    await pool.query(`DELETE FROM "StaffRating" WHERE comment = ANY($1)`, [[RATING_COMMENT_A, RATING_COMMENT_B]]).catch(() => {});
    if (shiftIds.length) await pool.query(`DELETE FROM "StaffShift" WHERE id = ANY($1)`, [shiftIds]).catch(() => {});
    if (jobIds.length) await pool.query(`DELETE FROM "StaffOrderJob" WHERE id = ANY($1)`, [jobIds]).catch(() => {});
    if (orderIds.length) {
      await pool.query(`DELETE FROM "CouponRedemption" WHERE "orderId" = ANY($1)`, [orderIds]).catch(() => {});
      await pool.query(`DELETE FROM "StockItem" WHERE "orderId" = ANY($1)`, [orderIds]).catch(() => {});
      await pool.query(`DELETE FROM "OrderItem" WHERE "orderId" = ANY($1)`, [orderIds]).catch(() => {});
      await pool.query(`DELETE FROM "Order" WHERE id = ANY($1)`, [orderIds]).catch(() => {});
    }
    await pool.query(`DELETE FROM "DiscordUser" WHERE id = $1`, [CUSTOMER]).catch(() => {});
    if (fixtureStockIds.length) await pool.query(`DELETE FROM "StockItem" WHERE id = ANY($1)`, [fixtureStockIds]).catch(() => {});
    if (fixtureVariantId) await pool.query(`DELETE FROM "Variant" WHERE id = $1`, [fixtureVariantId]).catch(() => {});
    if (fixtureProductId) await pool.query(`DELETE FROM "Product" WHERE id = $1`, [fixtureProductId]).catch(() => {});
    for (const t of createdTables) {
      await pool.query(`DROP TABLE IF EXISTS "${t}"`).catch(() => {});
    }
  }

  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

void main().catch((e) => {
  console.error("TEST CRASH:", e);
  process.exit(1);
});
