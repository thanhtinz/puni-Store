import "./test-bootstrap";
/* Test ĐÁNH GIÁ NHÂN VIÊN ẨN DANH trong /user (Tín lệnh
 * 2026-11-30 18:50 EST) — file test RIÊNG (không gộp vào
 * test-activity-user để tránh giẫm việc song song):
 *  1. Hàm thuần: shapeStaffMembers lọc đúng role Nhân viên/Quản
 *     lý, bỏ bot + thành viên thường, Quản lý đứng trước;
 *     staffRatingDayVN đúng mốc nửa đêm giờ VN; staffRaterHash
 *     xác định (cùng input -> cùng hash) và đổi theo người gửi /
 *     nhân viên / ngày, dạng hex 64, không chứa Discord ID thô.
 *  2. Route khách không phiên -> 401 (GET + POST).
 *  3. GET danh sách nhân viên bằng phiên khách: 200, có nhân
 *     viên thật, payload không chứa "raterHash".
 *  4. POST sao ngoài 1..5 (0, 6, 3.5) -> 400; staffId không
 *     phải nhân viên -> 400; tự đánh giá chính mình -> 400.
 *  5. Gửi hợp lệ -> dòng StaffRating ghi đúng (staffDiscordId,
 *     stars, comment; raterHash = hash kỳ vọng, KHÔNG chứa ID
 *     người gửi); gửi lại cùng nhân viên trong ngày ->
 *     already:true và vẫn đúng 1 dòng; người khác gửi -> dòng 2.
 *  6. Route ADMIN: khách thường -> 403, không phiên -> 403;
 *     phiên admin (chủ shop) -> 200 và TOÀN BỘ payload không
 *     chứa Discord ID / username của người gửi lẫn chuỗi
 *     "raterHash", nhưng chứa nhận xét fixture + tổng hợp của
 *     nhân viên được đánh giá.
 *  7. Kiểm nguồn UI: Menu mở rộng + StaffRatingView trong
 *     activity-user.tsx; tab "Đánh giá NV" trong
 *     puni-store-admin.tsx; component admin không nhắc raterHash.
 *
 * Fixture: 2 khách giả A/B (chỉ là ID trong token phiên — không
 * tạo user) đánh giá 1 nhân viên THẬT (lấy từ danh sách staff
 * live), comment mang dấu "FIXTURE-SR-" và bị XOÁ SẠCH sau test
 * (kể cả khi fail). Chạy: npx tsx scripts/test-activity-staff-rating.ts
 * Cần env: DATABASE_URL, PUNI_STORE_DATABASE_URL +
 * PUNI_STORE_ENC_KEY, APP_ENC_KEY. Thiếu PUNI_STORE_* -> SKIP (exit 2).
 */
import { NextRequest } from "next/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { signActivityToken } from "../src/lib/discord-activity";
import { getSettings } from "../src/lib/settings";
import { getPuniPool } from "../src/lib/puni-store-db";
import {
  getPuniStaffList, shapeStaffMembers, staffRaterHash, staffRatingDayVN,
} from "../src/lib/puni-staff-rating";
import { GET as userGET, POST as userPOST } from "../src/app/api/activity/user/staff-ratings/route";
import { GET as adminGET } from "../src/app/api/activity/admin/puni-store/staff-ratings/route";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const A = "990000000000000201";
const B = "990000000000000202";
const OWNER = "847746890808164383"; // Discord ID của Tín (super-admin)
const MARK = "FIXTURE-SR-20261130";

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

async function main() {
  if (!process.env.PUNI_STORE_DATABASE_URL || !process.env.PUNI_STORE_ENC_KEY) {
    console.log("SKIP: thiếu PUNI_STORE_DATABASE_URL / PUNI_STORE_ENC_KEY.");
    process.exit(2);
  }
  const pool = getPuniPool();
  const base = "http://test.local";

  // ---------- 1. Hàm thuần ----------
  {
    const shaped = shapeStaffMembers([
      { user: { id: "111", username: "staff_one", global_name: "Staff One", avatar: null }, nick: null, roles: ["1505406310311657624"] },
      { user: { id: "222", username: "boss", global_name: "Boss", avatar: "abc" }, nick: "Sếp", roles: ["1505406310311657624", "1505406211636592780"] },
      { user: { id: "333", username: "member", global_name: "Member", avatar: null }, nick: null, roles: ["999"] },
      { user: { id: "444", username: "robot", global_name: "Robot", avatar: null, bot: true }, nick: null, roles: ["1505406310311657624"] },
      { user: { id: "555", username: "no_role", global_name: "No Role", avatar: null }, nick: null, roles: [] },
    ]);
    check("shapeStaffMembers: chỉ giữ 2 nhân viên thật (bỏ member thường + bot)", shaped.length === 2, shaped);
    check("shapeStaffMembers: Quản lý đứng trước, tên lấy nick", shaped[0]?.discordId === "222" && shaped[0]?.name === "Sếp" && shaped[0]?.role === "manager");
    check("shapeStaffMembers: nhân viên thường role=staff + avatar mặc định theo ID",
      shaped[1]?.discordId === "111" && shaped[1]?.role === "staff" && shaped[1]?.avatarUrl.includes("cdn.discordapp.com/embed/avatars/"));
    check("shapeStaffMembers: avatar có hash -> CDN avatars",
      shaped[0]?.avatarUrl === "https://cdn.discordapp.com/avatars/222/abc.png?size=256", shaped[0]?.avatarUrl);
    check("shapeStaffMembers: dữ liệu rác -> []", shapeStaffMembers(null).length === 0 && shapeStaffMembers("x").length === 0);

    check("staffRatingDayVN: 17:30Z = 00:30 VN hôm sau", staffRatingDayVN(new Date("2026-11-30T17:30:00Z")) === "2026-12-01");
    check("staffRatingDayVN: 16:59Z vẫn cùng ngày VN", staffRatingDayVN(new Date("2026-11-30T16:59:59Z")) === "2026-11-30");

    const h1 = staffRaterHash(A, "111", "2026-11-30");
    check("staffRaterHash: xác định + hex 64", h1 === staffRaterHash(A, "111", "2026-11-30") && /^[0-9a-f]{64}$/.test(h1));
    check("staffRaterHash: đổi theo người gửi / nhân viên / ngày",
      h1 !== staffRaterHash(B, "111", "2026-11-30") && h1 !== staffRaterHash(A, "222", "2026-11-30") && h1 !== staffRaterHash(A, "111", "2026-12-01"));
    check("staffRaterHash: không chứa Discord ID thô", !h1.includes(A) && !h1.includes("111"));
  }

  // ---------- 7. Kiểm nguồn UI ----------
  {
    const ui = readFileSync(fileURLToPath(new URL("../src/app/miniapp/activity-user.tsx", import.meta.url)), "utf8");
    check("UI user: có Menu mở rộng + mục Đánh giá nhân viên", ui.includes("Menu mở rộng") && ui.includes("Đánh giá nhân viên"));
    check("UI user: có StaffRatingView mở từ menu (onOpenStaffRating)", ui.includes("function StaffRatingView") && ui.includes("onOpenStaffRating"));
    check("UI user: view đánh giá gọi đúng route staff-ratings", ui.includes("/api/activity/user/staff-ratings"));
    // Từ lượt dàn phẳng 2026-12-01 20:14: "Đánh giá NV" là mục
    // Menu TRỰC TIẾP trong activity-admin.tsx (trang gộp
    // puni-store-admin.tsx đã gỡ) — kiểm theo cấu trúc mới.
    const adm = readFileSync(fileURLToPath(new URL("../src/app/miniapp/activity-admin.tsx", import.meta.url)), "utf8");
    check("UI admin: có mục Menu 'Đánh giá NV' (dàn phẳng)", adm.includes('key: "staffratings"') && adm.includes("Đánh giá NV") && adm.includes("StaffRatingsTab"));
    const tab = readFileSync(fileURLToPath(new URL("../src/app/miniapp/staff-rating-admin.tsx", import.meta.url)), "utf8");
    check("UI admin: component đánh giá không nhắc raterHash / người gửi", !tab.includes("raterHash") && !tab.includes("người gửi là"));
  }

  const s = await getSettings();
  const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
  const tokenA = signActivityToken({ id: A, name: "fixture_rater_a" }, keyMat);
  const tokenB = signActivityToken({ id: B, name: "fixture_rater_b" }, keyMat);
  const tokenOwner = signActivityToken({ id: OWNER, name: "Thanh Tín" }, keyMat);

  // Nhân viên THẬT để fixture đánh giá (lấy live từ Discord).
  const staff = await getPuniStaffList();
  check("danh sách staff live: có ít nhất 1 nhân viên", staff.length >= 1, staff.length);
  const target = staff[0];
  if (!target) { console.log("FAIL không có staff để chạy tiếp"); process.exit(1); }
  const tokenTarget = signActivityToken({ id: target.discordId, name: "fixture_target" }, keyMat);

  const cleanup = async () => {
    await pool.query(`DELETE FROM "StaffRating" WHERE comment LIKE $1`, [`${MARK}%`]);
  };

  try {
    await cleanup(); // dọn fixture sót của lần chạy hỏng trước

    // ---------- 2. Không phiên -> 401 ----------
    {
      const g = await userGET(req(`${base}/api/activity/user/staff-ratings`));
      check("route user GET không phiên -> 401", g.status === 401, g.status);
      const p = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: target.discordId, stars: 5 }));
      check("route user POST không phiên -> 401", p.status === 401, p.status);
    }

    // ---------- 3. GET bằng phiên khách ----------
    {
      const g = await userGET(req(`${base}/api/activity/user/staff-ratings`, tokenA));
      const j: any = await g.json();
      check("route user GET có phiên -> 200 + staff thật", g.status === 200 && j.ok && Array.isArray(j.staff) && j.staff.length >= 1, g.status);
      check("route user GET: payload không chứa raterHash", !JSON.stringify(j).includes("raterHash"));
    }

    // ---------- 4. Validate ----------
    {
      const bad1 = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: target.discordId, stars: 6, comment: MARK }, tokenA));
      check("POST stars=6 -> 400", bad1.status === 400, bad1.status);
      const bad2 = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: target.discordId, stars: 0, comment: MARK }, tokenA));
      check("POST stars=0 -> 400", bad2.status === 400, bad2.status);
      const bad3 = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: target.discordId, stars: 3.5, comment: MARK }, tokenA));
      check("POST stars=3.5 -> 400", bad3.status === 400, bad3.status);
      const bad4 = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: A, stars: 5, comment: MARK }, tokenA));
      check("POST staffId không phải nhân viên -> 400", bad4.status === 400, bad4.status);
      const bad5 = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: target.discordId, stars: 5, comment: MARK }, tokenTarget));
      check("POST tự đánh giá chính mình -> 400", bad5.status === 400, bad5.status);
      const long = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: target.discordId, stars: 5, comment: "x".repeat(501) }, tokenA));
      check("POST comment 501 ký tự -> 400", long.status === 400, long.status);
    }

    // ---------- 5. Gửi hợp lệ + chống spam ----------
    {
      const ok = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: target.discordId, stars: 5, comment: `${MARK} phục vụ rất tốt` }, tokenA));
      const j: any = await ok.json();
      check("POST hợp lệ -> ok + already:false", ok.status === 200 && j.ok && j.already === false, { status: ok.status, j });

      const rows = await pool.query(`SELECT "staffDiscordId", "staffName", stars, comment, "raterHash" FROM "StaffRating" WHERE comment LIKE $1`, [`${MARK}%`]);
      check("DB: đúng 1 dòng fixture sau lần gửi đầu", rows.rowCount === 1, rows.rowCount);
      const row = rows.rows[0] as any;
      const expectHash = staffRaterHash(A, target.discordId, staffRatingDayVN());
      check("DB: dòng ghi đúng nhân viên + 5 sao + raterHash kỳ vọng",
        row && row.staffDiscordId === target.discordId && row.stars === 5 && row.raterHash === expectHash);
      check("DB: raterHash không chứa ID người gửi", row && !String(row.raterHash).includes(A));

      const dup = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: target.discordId, stars: 1, comment: `${MARK} gửi trùng` }, tokenA));
      const jd: any = await dup.json();
      check("POST trùng trong ngày -> already:true", dup.status === 200 && jd.already === true, { status: dup.status, jd });
      const rows2 = await pool.query(`SELECT COUNT(*)::int AS n FROM "StaffRating" WHERE comment LIKE $1`, [`${MARK}%`]);
      check("DB: sau gửi trùng vẫn đúng 1 dòng", rows2.rows[0].n === 1, rows2.rows[0]);

      const okB = await userPOST(reqPost(`${base}/api/activity/user/staff-ratings`, { staffId: target.discordId, stars: 4, comment: `${MARK} từ khách B` }, tokenB));
      const jb: any = await okB.json();
      check("POST khách B (khác người) -> gửi được", okB.status === 200 && jb.already === false, { status: okB.status, jb });
    }

    // ---------- 6. Route admin ----------
    {
      const noTok = await adminGET(req(`${base}/api/activity/admin/puni-store/staff-ratings`));
      check("route admin không phiên -> 403", noTok.status === 403, noTok.status);
      const userTok = await adminGET(req(`${base}/api/activity/admin/puni-store/staff-ratings`, tokenA));
      check("route admin bằng phiên khách thường -> 403", userTok.status === 403, userTok.status);

      const adm = await adminGET(req(`${base}/api/activity/admin/puni-store/staff-ratings`, tokenOwner));
      const j: any = await adm.json();
      check("route admin bằng phiên chủ shop -> 200", adm.status === 200 && j.ok === true, adm.status);
      const payload = JSON.stringify(j);
      check("payload admin: KHÔNG chứa ID/username người gửi + không raterHash",
        !payload.includes(A) && !payload.includes(B) && !payload.includes("fixture_rater_a") && !payload.includes("fixture_rater_b") && !payload.includes("raterHash"));
      check("payload admin: chứa nhận xét fixture + nhân viên được đánh giá",
        payload.includes(MARK) && payload.includes(target.discordId));
      const sum = (j.summary as any[] | undefined)?.find((x) => x.staffId === target.discordId);
      check("payload admin: tổng hợp của nhân viên có >= 2 lượt + điểm TB hợp lệ 1..5",
        !!sum && sum.count >= 2 && Number(sum.avgStars) >= 1 && Number(sum.avgStars) <= 5, sum);

      const filtered = await adminGET(req(`${base}/api/activity/admin/puni-store/staff-ratings?staffId=${target.discordId}`, tokenOwner));
      const jf: any = await filtered.json();
      check("route admin lọc theo nhân viên: mọi dòng thuộc nhân viên đó",
        filtered.status === 200 && Array.isArray(jf.rows) && jf.rows.length >= 2 && jf.rows.every((r: any) => r.staffId === target.discordId));
    }
  } finally {
    await cleanup();
    const left = await pool.query(`SELECT COUNT(*)::int AS n FROM "StaffRating" WHERE comment LIKE $1`, [`${MARK}%`]);
    check("dọn fixture: không còn dòng StaffRating fixture", left.rows[0].n === 0, left.rows[0]);
  }

  console.log(`\n== test-activity-staff-rating: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
