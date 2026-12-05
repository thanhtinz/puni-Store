import "./test-bootstrap";
/* Test Mini App Discord (Activities) — TỪ 2026-11-28 CHỈ DÀNH CHO
 * ADMIN (Tín lệnh 02:05 EST: bỏ mua hàng phía khách trong Mini App,
 * xoá nút "Mua tự động" shopopen/shopbuy, mở app bằng lệnh /admin):
 *  1. Tầng quyền thuần activityAdminAccess: super hard-code qua
 *     không cần allowlist; ID trong allowlist dashboard dùng chung
 *     qua; ngoài allowlist bị chặn; allowlist rác → chỉ super qua.
 *  2. Công tắc discord_activity_enabled.
 *  3. Đích intent duy nhất còn lại: ADMIN_INTENT_TARGET = "admin".
 *  4. Token phiên HMAC: ký/kiểm đúng; sửa payload, sai khoá, hết
 *     hạn đều bị loại.
 *  5. Launch intent: ghi → đọc còn hạn; hết hạn (120s) → null + tự
 *     xoá; hạn ghi đúng ~120 giây.
 *  6. Handler lệnh /admin (lõi của bot): ngoài allowlist → trả lời
 *     ẩn từ chối, KHÔNG mở app, KHÔNG ghi intent; admin phụ trong
 *     allowlist + công tắc BẬT → ghi intent "admin" + launchActivity
 *     đúng 1 lần; công tắc TẮT → trả lời ẩn, không mở; super không
 *     nằm trong allowlist vẫn mở được; launchActivity ném lỗi →
 *     handler bắt được, trả lời ẩn, không sập.
 *  7. API /api/activity/token với code GIẢ: thiếu secret → 503
 *     not_configured; có secret → 401 exchange_failed; thiếu code
 *     → 400. Mọi trường hợp: ok=false, KHÔNG cấp cookie phiên.
 *  8. API /api/activity/me: không phiên → 401; Bearer hợp lệ → đúng
 *     tên + số dư đọc từ DB; cookie hợp lệ → 200; isAdmin/isSuper
 *     khớp allowlist (admin phụ true/false, khách thường false).
 *  9. Middleware: /miniapp + "/?instance_id=" có frame-ancestors
 *     nới cho Discord; trang thường giữ 'self'; "/" kèm
 *     instance_id được rewrite sang /miniapp.
 * 10. Bề mặt khách ĐÃ GỠ: các route /api/activity/{catalog,group,
 *     collection,search,product,quote,buy,order,orders,deposit,img}
 *     và lib discord-activity-shop KHÔNG còn tồn tại (gỡ file =
 *     Next trả 404; giữ API admin + token + me).
 * Chạy: npx tsx scripts/test-discord-activity.ts (cần DB đã push). */
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  ACTIVITY_INTENT_TTL_MS,
  ADMIN_INTENT_TARGET,
  activityAdminAccess,
  activityEnabled,
  handleAdminCommandInteraction,
  readLaunchIntent,
  recordLaunchIntent,
  signActivityToken,
  verifyActivityToken,
} from "../src/lib/discord-activity";
import { DASH_SUPER_ADMIN_ID } from "../src/lib/discord-dash";
import { NextRequest } from "next/server";
import { POST as tokenPOST } from "../src/app/api/activity/token/route";
import { GET as meGET } from "../src/app/api/activity/me/route";
import { middleware } from "../src/middleware";
import { getSettings, setSetting } from "../src/lib/settings";
import { getOrCreateDiscordUser } from "../src/lib/discord-shop";
import { prisma } from "../src/lib/db";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

function fakeInteraction(userId: string, opts: { launchThrows?: boolean } = {}) {
  const rec = { replies: [] as any[], launched: 0 };
  return {
    rec,
    user: { id: userId, username: "tester" },
    async reply(payload: any) { rec.replies.push(payload); },
    async launchActivity() {
      rec.launched++;
      if (opts.launchThrows) throw new Error("Activities not enabled (giả lập)");
    },
  };
}

async function main() {
  const SUB = "555666777888999000";
  const OUTSIDER = "999000111222333444";
  const adminsJson = JSON.stringify([{ id: SUB, addedBy: "test", addedAt: "" }]);

  /* 1. Tầng quyền thuần */
  check("1a super qua không cần allowlist", activityAdminAccess({}, DASH_SUPER_ADMIN_ID).allowed === true && activityAdminAccess({}, DASH_SUPER_ADMIN_ID).isSuper === true);
  check("1b ID trong allowlist qua (không super)", (() => { const a = activityAdminAccess({ discord_dash_admins: adminsJson }, SUB); return a.allowed === true && a.isSuper === false; })());
  check("1c ngoài allowlist bị chặn", activityAdminAccess({ discord_dash_admins: adminsJson }, OUTSIDER).allowed === false);
  check("1d allowlist rác → chỉ super qua", activityAdminAccess({ discord_dash_admins: "khong phai json" }, SUB).allowed === false && activityAdminAccess({ discord_dash_admins: "khong phai json" }, DASH_SUPER_ADMIN_ID).allowed === true);
  check("1e settings null → chỉ super qua", activityAdminAccess(null, SUB).allowed === false && activityAdminAccess(null, DASH_SUPER_ADMIN_ID).allowed === true);

  /* 2. Công tắc */
  check("2a tắt mặc định", activityEnabled({}) === false && activityEnabled(null) === false);
  check("2b bật khi =1", activityEnabled({ discord_activity_enabled: "1" }) === true);
  check("2c =0 là tắt", activityEnabled({ discord_activity_enabled: "0" }) === false);

  /* 3. Đích intent duy nhất */
  check("3a ADMIN_INTENT_TARGET = 'admin'", ADMIN_INTENT_TARGET === "admin");

  /* 4. Token phiên */
  const key = "test-key-material|secret";
  const tok = signActivityToken({ id: "123456789012345678", name: "Tester" }, key, 1_000_000);
  const v = verifyActivityToken(tok, key, 1_000_000 + 60_000);
  check("4a ký/kiểm đúng", v?.id === "123456789012345678" && v?.name === "Tester");
  check("4b sai khoá", verifyActivityToken(tok, "other-key", 1_000_000 + 60_000) === null);
  const tampered = tok.slice(0, -2) + (tok.endsWith("aa") ? "bb" : "aa");
  check("4c sửa chữ ký", verifyActivityToken(tampered, key, 1_000_000 + 60_000) === null);
  check("4d hết hạn", verifyActivityToken(tok, key, 1_000_000 + 2 * 3600 * 1000 + 1) === null);
  check("4e token rác", verifyActivityToken("khong-phai-token", key) === null && verifyActivityToken(null, key) === null && verifyActivityToken("", key) === null);

  /* 5. Launch intent */
  const intentUser = "111222333444555666";
  await prisma.activityLaunchIntent.deleteMany({ where: { discordId: intentUser } });
  const t0 = new Date();
  await recordLaunchIntent(intentUser, ADMIN_INTENT_TARGET, t0);
  check("5a ghi → đọc còn hạn", (await readLaunchIntent(intentUser, new Date(t0.getTime() + 1000))) === "admin");
  const row = await prisma.activityLaunchIntent.findUnique({ where: { discordId: intentUser } });
  const ttlMs = row ? row.expiresAt.getTime() - row.createdAt.getTime() : -1;
  check("5b hạn đúng 120s", Math.abs(ttlMs - ACTIVITY_INTENT_TTL_MS) < 2000, ttlMs);
  await recordLaunchIntent(intentUser, ADMIN_INTENT_TARGET, new Date(Date.now() - ACTIVITY_INTENT_TTL_MS - 5000));
  check("5c hết hạn → null", (await readLaunchIntent(intentUser)) === null);
  const rowAfter = await prisma.activityLaunchIntent.findUnique({ where: { discordId: intentUser } });
  check("5d hết hạn tự xoá", rowAfter === null);
  check("5e user lạ → null", (await readLaunchIntent("000111222333444555")) === null);

  /* 6. Handler lệnh /admin */
  const origEnabled = (await getSettings()).discord_activity_enabled;
  const origAdmins = (await getSettings()).discord_dash_admins;
  await setSetting("discord_dash_admins", adminsJson);
  for (const u of [SUB, OUTSIDER, DASH_SUPER_ADMIN_ID]) {
    await prisma.activityLaunchIntent.deleteMany({ where: { discordId: u } });
  }

  await setSetting("discord_activity_enabled", "1");
  const outsider = fakeInteraction(OUTSIDER);
  await handleAdminCommandInteraction(outsider);
  check("6a ngoài allowlist: không mở app", outsider.rec.launched === 0);
  check("6b ngoài allowlist: trả lời ẩn từ chối 1 lần", outsider.rec.replies.length === 1 && outsider.rec.replies[0].ephemeral === true);
  check("6c ngoài allowlist: không ghi intent", (await prisma.activityLaunchIntent.findUnique({ where: { discordId: OUTSIDER } })) === null);

  await setSetting("discord_activity_enabled", "0");
  const off = fakeInteraction(SUB);
  await handleAdminCommandInteraction(off);
  check("6d tắt: admin cũng không mở được", off.rec.launched === 0);
  check("6e tắt: trả lời ẩn 1 lần", off.rec.replies.length === 1 && off.rec.replies[0].ephemeral === true);
  check("6f tắt: không ghi intent", (await prisma.activityLaunchIntent.findUnique({ where: { discordId: SUB } })) === null);

  await setSetting("discord_activity_enabled", "1");
  const on = fakeInteraction(SUB);
  const before = Date.now();
  await handleAdminCommandInteraction(on);
  check("6g bật: mở app đúng 1 lần (LAUNCH_ACTIVITY)", on.rec.launched === 1);
  check("6h bật: không trả lời chữ", on.rec.replies.length === 0);
  const intentRow = await prisma.activityLaunchIntent.findUnique({ where: { discordId: SUB } });
  check("6i bật: intent đúng đích 'admin'", intentRow?.target === "admin", intentRow?.target);
  check("6j bật: intent hạn ~120s", !!intentRow && Math.abs(intentRow.expiresAt.getTime() - before - ACTIVITY_INTENT_TTL_MS) < 10_000, intentRow?.expiresAt);

  const sup = fakeInteraction(DASH_SUPER_ADMIN_ID);
  await handleAdminCommandInteraction(sup);
  check("6k super không trong allowlist: vẫn mở được", sup.rec.launched === 1 && sup.rec.replies.length === 0);

  const boom = fakeInteraction(SUB, { launchThrows: true });
  await handleAdminCommandInteraction(boom);
  check("6l launch lỗi: bắt được + trả lời ẩn", boom.rec.launched === 1 && boom.rec.replies.length === 1 && boom.rec.replies[0].ephemeral === true);

  /* 7. API token với code giả */
  const origSecret = (await getSettings()).discord_dash_oauth_secret;
  const postToken = (body: unknown) => tokenPOST(new NextRequest("http://localhost:3000/api/activity/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));

  await setSetting("discord_dash_oauth_secret", "");
  const r503 = await postToken({ code: "fake-code-123" });
  const b503: any = await r503.json().catch(() => null);
  check("7a thiếu secret → 503 not_configured", r503.status === 503 && b503?.ok === false && b503?.error === "not_configured", `${r503.status} ${JSON.stringify(b503)}`);
  check("7b 503 không cấp cookie phiên", !(r503.headers.get("set-cookie") || "").includes("activity_session="));

  await setSetting("discord_dash_oauth_secret", "test-secret-not-real");
  const r401 = await postToken({ code: "fake-code-123" });
  const b401: any = await r401.json().catch(() => null);
  check("7c code giả → 401 exchange_failed", r401.status === 401 && b401?.ok === false && b401?.error === "exchange_failed", `${r401.status} ${JSON.stringify(b401)}`);
  check("7d 401 không cấp cookie phiên", !(r401.headers.get("set-cookie") || "").includes("activity_session="));

  const r400 = await postToken({});
  const b400: any = await r400.json().catch(() => null);
  check("7e thiếu code → 400 missing_code", r400.status === 400 && b400?.error === "missing_code", `${r400.status}`);

  /* 8. API me (+ cờ admin theo allowlist) */
  const meUserId = "999888777666555444";
  const meUser = await getOrCreateDiscordUser(meUserId, "Activity Tester");
  await prisma.user.update({ where: { id: meUser.id }, data: { balance: 12345 } });
  const sNow = await getSettings();
  const km = `${process.env.APP_ENC_KEY || ""}|${sNow.discord_dash_oauth_secret || ""}`;
  const goodTok = signActivityToken({ id: meUserId, name: "Activity Tester" }, km);
  const subTok = signActivityToken({ id: SUB, name: "Sub Admin" }, km);

  const rNo = await meGET(new NextRequest("http://localhost:3000/api/activity/me"));
  check("8a không phiên → 401", rNo.status === 401, rNo.status);

  const rBearer = await meGET(new NextRequest("http://localhost:3000/api/activity/me", { headers: { authorization: `Bearer ${goodTok}` } }));
  const bBearer: any = await rBearer.json().catch(() => null);
  check("8b Bearer → 200 đúng user", rBearer.status === 200 && bBearer?.profile?.discordId === meUserId, `${rBearer.status} ${JSON.stringify(bBearer)}`);
  check("8c số dư đọc từ DB", bBearer?.profile?.balanceVnd === 12345, bBearer?.profile?.balanceVnd);
  check("8d khách thường: isAdmin=false, isSuper=false", bBearer?.profile?.isAdmin === false && bBearer?.profile?.isSuper === false, bBearer?.profile);

  const rSub = await meGET(new NextRequest("http://localhost:3000/api/activity/me", { headers: { authorization: `Bearer ${subTok}` } }));
  const bSub: any = await rSub.json().catch(() => null);
  check("8e admin phụ: isAdmin=true, isSuper=false", rSub.status === 200 && bSub?.profile?.isAdmin === true && bSub?.profile?.isSuper === false, bSub?.profile);

  const rCookie = await meGET(new NextRequest("http://localhost:3000/api/activity/me", { headers: { cookie: `activity_session=${goodTok}` } }));
  check("8f cookie → 200", rCookie.status === 200, rCookie.status);

  const rBad = await meGET(new NextRequest("http://localhost:3000/api/activity/me", { headers: { authorization: "Bearer token-gia" } }));
  check("8g Bearer giả → 401", rBad.status === 401, rBad.status);

  /* 9. Middleware */
  const cspOf = (res: Response) => res.headers.get("content-security-policy") || res.headers.get("content-security-policy-report-only") || "";
  const mwMini = await middleware(new NextRequest("https://bntshop.com/miniapp"));
  check("9a /miniapp frame-ancestors có discord.com", cspOf(mwMini).includes("frame-ancestors 'self' https://discord.com"), cspOf(mwMini).slice(0, 200));
  const mwHome = await middleware(new NextRequest("https://bntshop.com/"));
  check("9b trang chủ giữ frame-ancestors 'self'", cspOf(mwHome).includes("frame-ancestors 'self'") && !cspOf(mwHome).includes("discord.com"), cspOf(mwHome).slice(0, 200));
  const mwLaunch = await middleware(new NextRequest("https://bntshop.com/?instance_id=abc123"));
  check("9c launch có frame-ancestors nới", cspOf(mwLaunch).includes("https://discord.com"));
  check("9d launch rewrite sang /miniapp", (mwLaunch.headers.get("x-middleware-rewrite") || "").includes("/miniapp"), mwLaunch.headers.get("x-middleware-rewrite"));

  /* 10. Bề mặt khách đã gỡ hẳn */
  const goneRoutes = ["buy", "catalog", "collection", "group", "search", "product", "quote", "order", "orders", "deposit", "img"];
  check("10a mọi route khách /api/activity/* đã xoá", goneRoutes.every((r) => !existsSync(join(process.cwd(), "src", "app", "api", "activity", r, "route.ts")) && !existsSync(join(process.cwd(), "src", "app", "api", "activity", r))), goneRoutes.filter((r) => existsSync(join(process.cwd(), "src", "app", "api", "activity", r))));
  check("10b lib discord-activity-shop đã xoá", !existsSync(join(process.cwd(), "src", "lib", "discord-activity-shop.ts")));
  check("10c API admin + token + me còn nguyên", existsSync(join(process.cwd(), "src", "app", "api", "activity", "admin", "me", "route.ts")) && existsSync(join(process.cwd(), "src", "app", "api", "activity", "token", "route.ts")) && existsSync(join(process.cwd(), "src", "app", "api", "activity", "me", "route.ts")));

  /* Khôi phục settings đã đụng */
  if (origEnabled !== undefined) await setSetting("discord_activity_enabled", origEnabled ?? "");
  if (origAdmins !== undefined) await setSetting("discord_dash_admins", origAdmins ?? "");
  await setSetting("discord_dash_oauth_secret", origSecret ?? "");
  for (const u of [SUB, OUTSIDER, DASH_SUPER_ADMIN_ID, intentUser]) {
    await prisma.activityLaunchIntent.deleteMany({ where: { discordId: u } });
  }

  console.log(`\n== test-discord-activity: ${pass} PASS, ${fail} FAIL ==`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error("test-discord-activity CRASH", e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
