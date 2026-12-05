import "./test-bootstrap";
/* Test sửa 2 lỗi Tín báo 2026-11-30 10:12 trên Mini App:
 *
 * LỖI 3 — mở app bằng /user vẫn hiện mặt ADMIN:
 *  Cơ chế cũ: bề mặt quyết bởi launch intent đọc tại /me (hạn
 *  120 giây, không gắn với phiên) — intent hết hạn/chưa kịp đọc
 *  hoặc iframe Activity được Discord giữ sống không nạp lại
 *  trang là admin rơi về mặt admin. Cơ chế mới:
 *   - đích gắn vào TOKEN PHIÊN lúc tạo (payload tgt) + tiêu thụ
 *     intent; /me dùng đích của token;
 *   - intent hạn 10 phút;
 *   - /me báo pendingTarget khi có intent MỚI ghi sau lúc phiên
 *     tạo -> vỏ tự nạp lại trang.
 *  Kiểm ở đây (gọi thẳng route /me + các hàm lib như harness cũ):
 *   1. Tài khoản ADMIN (super-admin thật) + phiên mang tgt "user"
 *      -> /me: intent "user" VÀ isAdmin true (đúng ca của Tín:
 *      admin mở bằng /user phải là mặt khách).
 *   1b. Huy hiệu bề mặt: vỏ tiền-xác-thực không gắn nhãn admin,
 *      MiniAppHeader chỉ hiện huy hiệu khi được truyền tường
 *      minh (ảnh chụp 2026-11-30: mở /user, màn authorize đã
 *      hiện "ADMIN" vì header hardcode huy hiệu).
 *   2. Phiên mang tgt "admin" + intent "user" ghi SAU -> /me vẫn
 *      intent "admin" (bề mặt gắn với lần mở) NHƯNG pendingTarget
 *      = "user" (vỏ sẽ nạp lại để vào mặt khách).
 *   3. Intent ghi sau cùng đích với phiên -> pendingTarget null.
 *   4. Token đời cũ (không tgt) + intent "user" còn hạn -> /me
 *      intent "user" (đường lùi tương thích); không intent ->
 *      intent null (hành vi cũ).
 *   5. Tiêu thụ intent: consume đúng dòng đã đọc thì intent mất;
 *      intent bị ghi đè bởi lệnh khác thì consume dòng cũ KHÔNG
 *      xoá nhầm dòng mới.
 *
 * LỖI 2 — profile /user sai tên/username:
 *  Gốc: user bóng web dc_<id> của Tín giữ fullName "probe-prefix"
 *  (tên rác của một lần probe cũ); getOrCreateDiscordUser cập
 *  nhật DB nhưng TRẢ BẢN GHI CŨ -> phiên ký theo tên rác -> /me
 *  lấy tên rác trong phiên ghi ngược lại DB, tự giữ mãi. Kiểm:
 *   6. getOrCreateDiscordUser trả BẢN GHI ĐÃ CẬP NHẬT (fullName
 *      mới ngay trong kết quả trả về).
 *   7. Route profile của super-admin: username/globalName TRÙNG
 *      dữ liệu Discord thật qua getPuniDiscordIdentity (chạy
 *      trên VPS mới có token bot; thiếu token -> SKIP phần này)
 *      và KHÔNG còn là "probe-prefix".
 *
 * Chạy: npx tsx scripts/test-activity-intent.ts (trên VPS, env
 * của app). Fixture: user bóng dc_990000000000000777 (xoá sau).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import {
  consumeLaunchIntent,
  getActivityProfile,
  getPendingLaunchIntent,
  readLaunchIntent,
  recordLaunchIntent,
  signActivityToken,
  verifyActivityToken,
} from "../src/lib/discord-activity";
import { getOrCreateDiscordUser } from "../src/lib/discord-shop";
import { getPuniDiscordIdentity, clearPuniDiscordIdentityCache } from "../src/lib/puni-discord-user";
import { DASH_SUPER_ADMIN_ID } from "../src/lib/discord-dash";
import { getSettings } from "../src/lib/settings";
import { prisma } from "../src/lib/db";
import { GET as meGET } from "../src/app/api/activity/me/route";
import { GET as profileGET } from "../src/app/api/activity/user/profile/route";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const FIX = "990000000000000777";
const base = "http://local.test";

function req(url: string, token?: string): NextRequest {
  return new NextRequest(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
}

async function main() {
  const s = await getSettings();
  const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
  const SUPER = DASH_SUPER_ADMIN_ID;

  try {
    // ---------- Lỗi 3 ----------
    // 1. Admin + phiên tgt "user" -> mặt khách.
    const tokUser = signActivityToken({ id: SUPER, name: "boss" , tgt: "user" }, keyMat);
    const meUser: any = await (await meGET(req(`${base}/api/activity/me`, tokUser))).json();
    check("admin + phiên /user -> intent user", meUser?.profile?.intent === "user", meUser?.profile?.intent);
    check("admin + phiên /user -> isAdmin vẫn true (chỉ rẽ mặt)", meUser?.profile?.isAdmin === true, meUser?.profile?.isAdmin);
    check("admin + phiên /user -> không pendingTarget", !meUser?.profile?.pendingTarget, meUser?.profile?.pendingTarget);

    // 1b. Huy hiệu bề mặt (ảnh chụp Tín 2026-11-30 11:15 EST: mở
    // bằng /user mà header vỏ — màn đang authorize — đã hiện
    // "ADMIN"). Gốc lỗi: MiniAppHeader hardcode huy hiệu, vỏ
    // tiền-xác-thực (chưa rõ đích) cũng gắn nhãn admin. Khoá hồi
    // quy ở 2 lớp: (a) dữ liệu /me của phiên tgt "user" rẽ mặt
    // user (đã kiểm ở ca 1 — intent "user" là đầu vào rẽ duy
    // nhất của SPA); (b) mã nguồn đã deploy: vỏ KHÔNG truyền
    // badge, huy hiệu trong MiniAppHeader là prop tuỳ chọn có
    // điều kiện (không còn chữ "Admin" vô điều kiện), chỉ màn
    // cổng khu quản trị mới truyền badge tường minh.
    const shellSrc = readFileSync(join(process.cwd(), "src/app/miniapp/activity-shell.tsx"), "utf8");
    const appSrc = readFileSync(join(process.cwd(), "src/app/miniapp/activity-app.tsx"), "utf8");
    check("vỏ tiền-xác-thực không truyền badge (chưa rõ đích -> không nhãn admin)", !shellSrc.includes("badge="));
    check("MiniAppHeader: badge là prop tuỳ chọn", appSrc.includes("badge?: string"));
    check("MiniAppHeader: huy hiệu render có điều kiện theo badge", appSrc.includes("{badge ?"));
    check("MiniAppHeader: không còn huy hiệu Admin vô điều kiện", !appSrc.includes(">Admin<"));
    check("chỉ màn cổng quản trị truyền badge tường minh", appSrc.includes('badge="Admin"'));

    // 2. Phiên tgt "admin", intent "user" ghi sau -> giữ admin + báo pendingTarget user.
    const tokAdmin = signActivityToken({ id: SUPER, name: "boss", tgt: "admin" }, keyMat);
    await recordLaunchIntent(SUPER, "user");
    const meAdmin: any = await (await meGET(req(`${base}/api/activity/me`, tokAdmin))).json();
    check("phiên /admin + intent /user ghi sau -> intent vẫn admin (gắn với lần mở)", meAdmin?.profile?.intent === "admin", meAdmin?.profile?.intent);
    check("phiên /admin + intent /user ghi sau -> pendingTarget user (vỏ nạp lại)", meAdmin?.profile?.pendingTarget === "user", meAdmin?.profile?.pendingTarget);

    // 3. Intent cùng đích với phiên -> không báo pendingTarget.
    const meAdmin2: any = await (await meGET(req(`${base}/api/activity/me`, tokUser))).json();
    check("intent trùng đích phiên -> pendingTarget null", !meAdmin2?.profile?.pendingTarget, meAdmin2?.profile?.pendingTarget);
    await prisma.activityLaunchIntent.deleteMany({ where: { discordId: SUPER } });

    // 4. Token đời cũ (không tgt): còn intent -> dùng intent; hết intent -> null.
    const tokLegacy = signActivityToken({ id: SUPER, name: "boss" }, keyMat);
    const verifiedLegacy = verifyActivityToken(tokLegacy, keyMat);
    check("token đời cũ verify được, tgt undefined", !!verifiedLegacy && verifiedLegacy.tgt === undefined, verifiedLegacy);
    await recordLaunchIntent(SUPER, "user");
    const profLegacy = await getActivityProfile(SUPER, "boss", verifiedLegacy?.tgt);
    check("token đời cũ + intent user -> intent user", profLegacy.intent === "user", profLegacy.intent);
    await prisma.activityLaunchIntent.deleteMany({ where: { discordId: SUPER } });
    const profNone = await getActivityProfile(SUPER, "boss", undefined);
    check("không intent -> intent null (hành vi cũ)", profNone.intent === null, profNone.intent);

    // 5. Tiêu thụ intent đúng dòng; ghi đè thì không xoá nhầm.
    await recordLaunchIntent(FIX, "user");
    const row1 = await getPendingLaunchIntent(FIX);
    check("ghi intent -> đọc lại được kèm mốc", !!row1 && row1.target === "user", row1);
    await recordLaunchIntent(FIX, "admin"); // lệnh khác ghi đè
    await consumeLaunchIntent(FIX, { target: row1!.target, createdAt: row1!.createdAt, expiresAt: new Date() });
    const after = await readLaunchIntent(FIX);
    check("consume dòng cũ không xoá intent mới (admin còn nguyên)", after === "admin", after);
    const row2 = await getPendingLaunchIntent(FIX);
    await consumeLaunchIntent(FIX, { target: row2!.target, createdAt: row2!.createdAt, expiresAt: new Date() });
    check("consume đúng dòng -> intent mất", (await readLaunchIntent(FIX)) === null);

    // ---------- Lỗi 2 ----------
    // 6. getOrCreateDiscordUser trả bản ghi đã cập nhật.
    const created = await getOrCreateDiscordUser(FIX, "Tên Cũ Fixture");
    check("tạo user bóng fixture", created.fullName === "Tên Cũ Fixture", created.fullName);
    const updated = await getOrCreateDiscordUser(FIX, "Tên Mới Fixture");
    check("getOrCreateDiscordUser trả fullName MỚI ngay (không stale)", updated.fullName === "Tên Mới Fixture", updated.fullName);
    const reread = await getOrCreateDiscordUser(FIX, "Tên Mới Fixture");
    check("đọc lại vẫn tên mới", reread.fullName === "Tên Mới Fixture", reread.fullName);

    // 7. Profile route của super-admin khớp Discord thật.
    clearPuniDiscordIdentityCache();
    const identity = await getPuniDiscordIdentity(SUPER);
    if (identity.username) {
      const tokSuper = signActivityToken({ id: SUPER, name: "boss", tgt: "user" }, keyMat);
      const profRes = await profileGET(req(`${base}/api/activity/user/profile`, tokSuper));
      const profJson: any = await profRes.json().catch(() => null);
      check("profile route 200", profRes.status === 200, profRes.status);
      check("profile.username = username Discord thật", profJson?.profile?.username === identity.username, { api: profJson?.profile?.username, discord: identity.username });
      check("profile.globalName = global_name Discord thật", (profJson?.profile?.globalName ?? null) === identity.globalName, { api: profJson?.profile?.globalName, discord: identity.globalName });
      check("profile không còn tên rác probe-prefix", profJson?.profile?.username !== "probe-prefix" && profJson?.profile?.globalName !== "probe-prefix");
      const shadow = await prisma.user.findUnique({ where: { username: `dc_${SUPER}` } });
      check("user bóng web đã tự lành tên (fullName != probe-prefix)", !!shadow && shadow.fullName !== "probe-prefix", shadow?.fullName);
    } else {
      console.log("SKIP phần Discord thật: không lấy được identity (thiếu token bot?)");
    }
  } finally {
    await prisma.activityLaunchIntent.deleteMany({ where: { discordId: FIX } }).catch(() => {});
    await prisma.activityLaunchIntent.deleteMany({ where: { discordId: SUPER } }).catch(() => {});
    await prisma.user.deleteMany({ where: { username: `dc_${FIX}` } }).catch(() => {});
    await prisma.$disconnect().catch(() => {});
  }

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error("ERROR", e);
  process.exit(1);
});
