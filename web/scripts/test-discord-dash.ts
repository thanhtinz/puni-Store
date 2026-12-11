import "./test-bootstrap";
/* Test Dashboard quản lý bot Puni (store.puni.bot):
 *  1. Allowlist: parse rác -> rỗng; super-admin luôn qua; ID trong
 *     danh sách qua; ID ngoài bị chặn; thêm/xoá quản lý (không xoá
 *     được super-admin, không tự xoá mình); thu hồi quyền = session
 *     cũ bị chặn vì allowlist đọc lại từ DB mỗi request.
 *  2. Token session: ký/xác minh đúng khoá; sai khoá/tamper/hết hạn
 *     đều bị loại.
 *  3. Cấp Pass thủ công: cộng hạn XẾP CHỒNG từ hạn đang còn; thu hồi
 *     xoá sạch hạn.
 *  4. Cờ bật/tắt bot: moduleOn("discord") bám discord_bot_enabled.
 *  5. Sticky: parse cả hai thể loại + rác.
 *  6. Mẫu ghi đè board: parse/form/sanitize + applyBoardTpl chỉ đổi
 *     trường tĩnh được phép, không đụng dữ liệu/field của embed.
 *  7. Phase F (trang chủ shop): cổng dashOwnerGate CHỈ super-admin —
 *     admin phụ trong allowlist bị từ chối ở trang này nhưng vẫn qua
 *     cổng Mini App (dashAccessFor); thêm/xoá admin phụ từ hai bề mặt
 *     (dashboard + Mini App) ghi/đọc ĐÚNG MỘT kho discord_dash_admins.
 * Chạy: npx tsx scripts/test-discord-dash.ts (cần DB test đã push). */
import {
  DASH_ORIGIN, DASH_STATE_COOKIE, DASH_SUPER_ADMIN_ID, parseDashAdmins, dashAccessFor, dashOwnerGate, signDashToken, verifyDashToken, dashBotName,
  addDashAdmin, removeDashAdmin, type DashSession,
} from "../src/lib/discord-dash";
import { listActivityAccess, addActivityAccessAdmin, removeActivityAccessAdmin, type ActivityAdmin } from "../src/lib/activity-admin";
import { NextRequest } from "next/server";
import { GET as dashAuthStart } from "../src/app/d/auth/discord/route";
import { GET as dashAuthCallback } from "../src/app/d/auth/discord/callback/route";
import { GET as dashLogout } from "../src/app/d/logout/route";
import { getSettings, setSetting } from "../src/lib/settings";
import { getOrCreateDiscordUser } from "../src/lib/discord-shop";
import { moduleOn } from "../src/lib/modules";
import { parseStickies } from "../src/lib/discord-sticky";
import { parseBoardTpl, boardTplFromForm, applyBoardTpl, BOARD_CAPS } from "../src/lib/discord-board-tpl";
import { EmbedBuilder } from "discord.js";
import { prisma } from "../src/lib/db";
import { listBoards, boardHomePath } from "../src/app/d/(dash)/boards/boards-data";
import { dashChangeOrderStatus, dashDeliverOrder } from "../src/lib/discord-dash-orders";
import { getDashHomeStats, bucketLast14Days, vnDayKey, vnStartOfDay, DASH_REVENUE_STATUSES } from "../src/lib/discord-dash-stats";
import { parseDiscordRankTiers } from "../src/lib/discord-rank";
import {
  STAFF_GROUPS, STAFF_ROLE_ADMIN_ID, STAFF_ROLE_STAFF_ID, normalizeDiscordId, isDiscordId,
  memberAvatarUrl, shapeStaffPerson, filterMembersByRole, staffApiErrorMessage, revokeGuardError,
} from "../src/lib/discord-staff";
import { statConfigOf, statChannelNames } from "../src/lib/discord-stats";
import { existsSync, readFileSync } from "fs";
import { join } from "path";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const superSession: DashSession = { discordId: DASH_SUPER_ADMIN_ID, username: "test-super", isSuper: true };

async function main() {
  /* 1. Allowlist — hàm thuần */
  check("1a parse rác -> rỗng", parseDashAdmins("not-json").length === 0);
  check("1b parse null -> rỗng", parseDashAdmins(null).length === 0);
  check("1c super luôn được vào (danh sách rỗng)", dashAccessFor([], DASH_SUPER_ADMIN_ID).allowed === true);
  check("1d super có cờ isSuper", dashAccessFor([], DASH_SUPER_ADMIN_ID).isSuper === true);
  check("1e ID lạ bị chặn", dashAccessFor([], "999888777666555444").allowed === false);
  const listed = parseDashAdmins(JSON.stringify([{ id: "111222333444555666", addedBy: "x", addedAt: "2026-01-01" }]));
  check("1f ID trong danh sách được vào", dashAccessFor(listed, "111222333444555666").allowed === true);
  check("1g ID trong danh sách không phải super", dashAccessFor(listed, "111222333444555666").isSuper === false);

  /* 1b. Allowlist — thêm/xoá qua DB (lưu setting gốc để khôi phục) */
  const origAdmins = (await getSettings()).discord_dash_admins;
  await setSetting("discord_dash_admins", "[]");
  const testId = "555444333222111000";
  const add1 = await addDashAdmin(superSession, testId);
  check("1h super thêm được quản lý", add1.ok === true, add1);
  check("1i sau khi thêm thì được vào", dashAccessFor(parseDashAdmins((await getSettings()).discord_dash_admins), testId).allowed === true);
  const addDup = await addDashAdmin(superSession, testId);
  check("1j thêm trùng bị từ chối", addDup.ok === false);
  const addSuper = await addDashAdmin(superSession, DASH_SUPER_ADMIN_ID);
  check("1k thêm super vào danh sách bị từ chối (đã là super cố định)", addSuper.ok === false);
  const addBad = await addDashAdmin(superSession, "abc");
  check("1l ID không phải số bị từ chối", addBad.ok === false);
  const rmSuper = await removeDashAdmin(superSession, DASH_SUPER_ADMIN_ID);
  check("1m xoá super-admin bị chặn", rmSuper.ok === false);
  const rmSelf = await removeDashAdmin({ discordId: testId, username: "x", isSuper: false }, testId);
  check("1n tự xoá chính mình bị chặn", rmSelf.ok === false);
  const rm1 = await removeDashAdmin(superSession, testId);
  check("1o super xoá được quản lý", rm1.ok === true, rm1);
  check("1p sau khi xoá thì bị chặn (thu hồi tức thì)", dashAccessFor(parseDashAdmins((await getSettings()).discord_dash_admins), testId).allowed === false);
  await setSetting("discord_dash_admins", origAdmins || "[]");

  /* 2. Token session */
  const key = "test-key-material-" + Date.now();
  const tok = signDashToken({ id: "123456789", name: "tester" }, key);
  const v = verifyDashToken(tok, key);
  check("2a token đúng khoá xác minh được", v?.id === "123456789" && v?.name === "tester", v);
  check("2b sai khoá bị loại", verifyDashToken(tok, "another-key") === null);
  check("2c token bị sửa bị loại", verifyDashToken(tok.slice(0, -2) + "xx", key) === null);
  check("2d token hết hạn bị loại", verifyDashToken(tok, key, Date.now() + 8 * 24 * 3600 * 1000) === null);
  check("2e token rác bị loại", verifyDashToken("garbage", key) === null);
  check("2f token rỗng bị loại", verifyDashToken("", key) === null && verifyDashToken(null, key) === null);

  /* 3. (Đã gỡ: cấp/thu hồi Pass Discord — hệ thống Pass bỏ hoàn
   * toàn theo lệnh Tín 2026-11-28.) */

  /* 4. Cờ bật/tắt bot */
  const origEnabled = (await getSettings()).discord_bot_enabled;
  await setSetting("discord_bot_enabled", "0");
  check("4a cờ 0 -> moduleOn false", (await moduleOn("discord")) === false);
  await setSetting("discord_bot_enabled", "1");
  check("4b cờ 1 -> moduleOn true", (await moduleOn("discord")) === true);
  await setSetting("discord_bot_enabled", origEnabled ?? "0");

  /* 5. Sticky parse */
  const stickies = parseStickies(JSON.stringify({
    "100": { kind: "message", content: "Xin chào", msgId: "m1" },
    "200": { kind: "embed", embed: { title: "T", description: "D", color: 123, image: "https://x/y.png", footer: "F" }, msgId: "m2" },
    "300": { content: "không kind -> message" },
    "bad": { kind: "embed" },
  }));
  check("5a sticky tin nhắn thường", stickies["100"]?.kind === "message" && stickies["100"]?.content === "Xin chào");
  check("5b sticky embed đủ trường", stickies["200"]?.kind === "embed" && stickies["200"]?.embed?.title === "T" && stickies["200"]?.embed?.color === 123);
  check("5c thiếu kind -> được hiểu là message (kind !== embed)", stickies["300"]?.kind !== "embed" && stickies["300"]?.content === "không kind -> message");
  check("5d rác -> rỗng", Object.keys(parseStickies("nope")).length === 0 && Object.keys(parseStickies("")).length === 0);

  /* 6. Mẫu ghi đè board */
  const tpl = parseBoardTpl(JSON.stringify({ title: "Tiêu đề mới", color: "#ff0000", image: "http://insecure.example/x.png", footer: "Cuối" }));
  check("6a parse màu hex -> số", tpl.color === 0xff0000, tpl);
  check("6b ảnh không phải https bị loại", tpl.image === undefined, tpl);
  const fromForm = boardTplFromForm((k) => ({ tpl_title: "  T  ", tpl_color: "3866cc", tpl_description: "", tpl_image: "", tpl_footer: "" }[k] || ""));
  check("6c form: cắt trắng + màu không # vẫn nhận", fromForm.title === "T" && fromForm.color === 0x3866cc, fromForm);
  const badColor = boardTplFromForm((k) => (k === "tpl_color" ? "red" : ""));
  check("6d form: màu rác bị bỏ qua (không ghi đè)", badColor.color === undefined, badColor);
  let threw = false;
  try { boardTplFromForm((k) => (k === "tpl_image" ? "http://insecure.example/x.png" : "")); } catch { threw = true; }
  check("6d2 form: ảnh không phải https -> báo lỗi", threw === true);

  const embed = new EmbedBuilder()
    .setTitle("Gốc")
    .setDescription("Mô tả gốc")
    .setColor(0x111111)
    .addFields({ name: "Trường dữ liệu", value: "giữ nguyên" });
  applyBoardTpl(embed as any, { title: "Mới", description: "Mô tả mới", color: 0x222222, footer: "Footer mới" }, { title: true, description: true, descriptionFirstLine: false, color: true, image: true, footer: true });
  const j: any = embed.toJSON();
  check("6e apply đổi trường tĩnh", j.title === "Mới" && j.description === "Mô tả mới" && j.color === 0x222222 && j.footer?.text === "Footer mới", j);
  check("6f apply KHÔNG đụng field dữ liệu", j.fields?.[0]?.value === "giữ nguyên", j.fields);
  const embed2 = new EmbedBuilder().setTitle("Tên board gốc").setDescription("Dòng đầu\nDòng hai tự sinh");
  applyBoardTpl(embed2 as any, { title: "Không được đổi", description: "Dòng đầu mới\nDòng thừa" }, BOARD_CAPS.rank);
  const j2: any = embed2.toJSON();
  check("6g caps rank: title KHÔNG bị ghi đè", j2.title === "Tên board gốc", j2);
  check("6h caps rank: mô tả KHÔNG bị đụng (caps khoá mô tả)", j2.description === "Dòng đầu\nDòng hai tự sinh", j2.description);

  /* 7. Redirect auth LUÔN về DASH_ORIGIN — hồi quy lỗi localhost:
   * request sau reverse proxy có origin http://localhost:3000; mọi
   * Location của luồng đăng nhập phải bắt đầu bằng
   * https://store.puni.bot, tuyệt đối không chứa localhost. */
  const origDashEnabled = (await getSettings()).discord_dash_enabled;
  const origDashSecret = (await getSettings()).discord_dash_oauth_secret;
  const locOf = (res: Response) => res.headers.get("location") || "";
  const isDashLoginFail = (loc: string) => loc.startsWith(`${DASH_ORIGIN}/login?err=`) && !loc.includes("localhost");

  await setSetting("discord_dash_enabled", "0");
  check("7a route bắt đầu: dashboard tắt -> fail về DASH_ORIGIN", isDashLoginFail(locOf(await dashAuthStart())));
  await setSetting("discord_dash_enabled", "1");
  await setSetting("discord_dash_oauth_secret", "");
  check("7b route bắt đầu: chưa có secret -> fail về DASH_ORIGIN", isDashLoginFail(locOf(await dashAuthStart())));
  await setSetting("discord_dash_oauth_secret", "test-secret-khong-that");
  const startOk = locOf(await dashAuthStart());
  check("7c route bắt đầu: sẵn sàng -> sang discord.com với redirect_uri https đúng", startOk.startsWith("https://discord.com/oauth2/authorize") && startOk.includes(encodeURIComponent("https://punistore.com/auth/discord/callback")), startOk);

  const cbReq = (qs: string, cookieState?: string) =>
    new NextRequest(`http://localhost:3000/auth/discord/callback${qs}`, {
      headers: cookieState ? { cookie: `${DASH_STATE_COOKIE}=${cookieState}` } : undefined,
    });
  await setSetting("discord_dash_enabled", "0");
  check("7d callback: dashboard tắt -> fail về DASH_ORIGIN", isDashLoginFail(locOf(await dashAuthCallback(cbReq("?code=xxx&state=yyy", "yyy")))));
  await setSetting("discord_dash_enabled", "1");
  await setSetting("discord_dash_oauth_secret", "");
  check("7e callback: chưa cấu hình OAuth -> fail về DASH_ORIGIN", isDashLoginFail(locOf(await dashAuthCallback(cbReq("?code=xxx&state=yyy", "yyy")))));
  await setSetting("discord_dash_oauth_secret", "test-secret-khong-that");
  check("7f callback: thiếu code -> fail về DASH_ORIGIN", isDashLoginFail(locOf(await dashAuthCallback(cbReq("")))));
  check("7g callback: state lệch cookie -> fail về DASH_ORIGIN", isDashLoginFail(locOf(await dashAuthCallback(cbReq("?code=xxx&state=aaa", "bbb")))));
  check("7h logout -> về đúng DASH_ORIGIN/login", locOf(await dashLogout()) === `${DASH_ORIGIN}/login`, locOf(await dashLogout()));
  await setSetting("discord_dash_enabled", origDashEnabled ?? "0");
  await setSetting("discord_dash_oauth_secret", origDashSecret ?? "");

  /* 8. Cấu trúc dashboard sau đợt PHẲNG HOÁ (luật một việc một nhà):
   * board Pass/FAQ/Cashback + bảng giá khách ĐÃ GỠ (2026-11-28);
   * board vé coupon ĐÃ GỠ cùng Flash Sale khi Stock Sale thay thế
   * (2026-11-29) — trang Embed / Board chỉ còn bảng xếp hạng.
   * Menu drawer phẳng — không nhóm ô dù, không route /infra/. */
  const s0 = await getSettings();
  const boardKeys = ["discord_ch_rank", "discord_ch_flash", "discord_promo_board_msgs"] as const;
  const savedBoardSettings: Record<string, string> = {};
  for (const k of boardKeys) savedBoardSettings[k] = s0[k] || "";
  await setSetting("discord_ch_rank", "333333333333333333");
  await setSetting("discord_ch_flash", "444444444444444444");
  await setSetting("discord_promo_board_msgs", "{}");
  const mainKeys = (await listBoards("main")).map((b) => b.key);
  check("8a Embed/Board: chỉ còn xếp hạng (coupon đã gỡ cùng Flash Sale 2026-11-29)", mainKeys.includes("rank") && !mainKeys.includes("coupon") && !mainKeys.some((k) => k.startsWith("price_")), mainKeys);
  check("8b Embed/Board: KHÔNG còn Pass/FAQ/Cashback", !mainKeys.includes("pass") && !mainKeys.includes("pass_faq") && !mainKeys.includes("cashback"), mainKeys);
  check("8c MỌI board đều ở nhà Embed / Board (Pass/Cashback/bảng giá đã gỡ)", boardHomePath("rank") === "/boards");
  for (const k of boardKeys) await setSetting(k, savedBoardSettings[k]);

  const layoutSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/layout.tsx"), "utf8");
  /* Phase F: menu trang chủ shop gồm trang chủ + 3 khu (Vận hành
   * bot / Admin phụ / Nhà cung cấp). Sửa 2026-11-28 12:31 (Tín:
   * cấu hình bot đưa lên web): mở lại 3 trang cấu hình bot (Kênh
   * Discord / Kênh thống kê / Chống raid) nhóm dưới đầu nhóm "Bot";
   * các trang nghiệp vụ cũ khác vẫn ẩn khỏi menu (ở Mini App). */
  // URL lồng /tinklh/* (Tín lệnh 2026-12-01 20:11 + luật 4 gốc
  // 20:14): mọi mục menu dash trỏ về path lồng; Admin phụ đã gộp
  // vào Nhân sự (/tinklh/nhansu).
  const ownerHrefs = ["/tinklh", "/tinklh/bot", "/tinklh/nhansu", "/tinklh/nguoncungcap"];
  check("8h menu chủ shop: đủ 4 mục (trang chủ/bot/nhân sự & admin phụ/nguồn cung cấp) — URL lồng /tinklh", ownerHrefs.every((h) => layoutSrc.includes(`href: "${h}"`)), ownerHrefs.filter((h) => !layoutSrc.includes(`href: "${h}"`)));
  const botCfgHrefs = ["/tinklh/channels", "/tinklh/stat-channels", "/tinklh/anti-raid", "/tinklh/congthanhtoan"];
  check("8h3 menu web: cấu hình bot mở lại (kênh Discord/kênh thống kê/chống raid/cổng thanh toán)", botCfgHrefs.every((h) => layoutSrc.includes(`href: "${h}"`)), botCfgHrefs.filter((h) => !layoutSrc.includes(`href: "${h}"`)));
  const hiddenHrefs = ["/users", "/orders", "/pass", "/giveaway", "/sticky", "/boards", "/payments", "/cashback", "/rank"];
  check("8h2 menu chủ shop: các trang nghiệp vụ cũ vẫn ẩn khỏi menu", hiddenHrefs.every((h) => !layoutSrc.includes(`href: "${h}"`)), hiddenHrefs.filter((h) => layoutSrc.includes(`href: "${h}"`)));
  check("8i menu phẳng: không còn route /infra/ trong menu", !layoutSrc.includes('"/infra/'));
  check("8j menu web: 4 trang cấu hình bot nằm dưới đầu nhóm \"Bot\"", layoutSrc.includes('group: "Bot"') && botCfgHrefs.every((h) => layoutSrc.includes(`href: "${h}"`) && layoutSrc.slice(layoutSrc.indexOf(`href: "${h}"`), layoutSrc.indexOf(`href: "${h}"`) + 160).includes('group: "Bot"')), layoutSrc.slice(0, 200));
  /* Các trang cấu hình bot mở lại phải nối đúng action lưu của
   * infra/actions (ghi đúng setting keys hiện hành) — trang chết
   * (mất action) là lỗi. */
  const channelsSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/channels/page.tsx"), "utf8");
  const statChSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/stat-channels/page.tsx"), "utf8");
  const raidSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/anti-raid/page.tsx"), "utf8");
  check("8k trang Kênh Discord nối action lưu kênh, KHÔNG còn mục kênh bảng giá", channelsSrc.includes("saveChannelsAction") && !channelsSrc.includes("savePriceChannelsAction") && !channelsSrc.includes("discord_price_channels"));
  const boardsDataSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/boards/boards-data.ts"), "utf8");
  check("8l boards-data: hàng rank đẩy thẳng, KHÔNG helper push-một-lần (SWC inline lỗi biến key)", boardsDataSrc.includes('boardTplSettingKey("rank")') && !boardsDataSrc.includes("const push ="));
  check("8l trang Kênh thống kê nối action lưu cấu hình + nhãn kênh", statChSrc.includes("saveStatConfigAction") && statChSrc.includes("saveStatLabelsAction"));
  check("8m trang Chống raid nối action lưu chống raid", raidSrc.includes("saveRaidAction"));
  /* Cổng thanh toán: CHỈ MỘT cổng của bot (Tín chốt 2026-11-30:
   * "Chỉ có 1 cổng thanh toán của bot thôi gồm sepay và boltcoin").
   * Mục /gateway cũ là cấu hình cổng của BOT CŨ (discord_pay_* /
   * discord_boltcoin_* ở DB web shop) — bot cũ đã xoá hẳn khi tách
   * puni-Store nên trang cũ thành redirect stub sang /puni-gateway,
   * action lưu/test cũ trong infra/actions đã gỡ. Trang duy nhất
   * /puni-gateway cấu hình cổng của bot Puni Store (DB puni_store)
   * gồm CẢ HAI nhà cung cấp: SePay (pay_*) + Boltcoin (pay_boltcoin_*). */
  const gatewaySrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/gateway/page.tsx"), "utf8");
  const puniGatewaySrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/puni-gateway/page.tsx"), "utf8");
  const infraActionsSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/infra/actions.ts"), "utf8");
  check("8n trang /gateway cũ: chỉ còn redirect sang cổng duy nhất /tinklh/congthanhtoan", gatewaySrc.includes('redirect("/tinklh/congthanhtoan")') && !gatewaySrc.includes("discord_pay_enabled"));
  check("8o menu dash: đúng MỘT mục Cổng thanh toán (/tinklh/congthanhtoan), không còn /gateway hay /puni-gateway phẳng", layoutSrc.includes('href: "/tinklh/congthanhtoan"') && !layoutSrc.includes('href: "/gateway"') && !layoutSrc.includes('href: "/puni-gateway"'));
  check("8p infra/actions: đã gỡ action cổng của bot cũ", !infraActionsSrc.includes("saveSepayGatewayAction") && !infraActionsSrc.includes("saveBoltcoinGatewayAction") && !infraActionsSrc.includes("testSepayGatewayAction") && !infraActionsSrc.includes("testBoltcoinGatewayAction"));
  check("8p2 trang Cổng thanh toán: đủ trường SePay của bot Puni Store", ["pay_enabled", "pay_provider", "pay_bank_code", "pay_bank_account", "pay_bank_holder", "pay_webhook_secret"].every((f) => puniGatewaySrc.includes(`name="${f}"`)));
  check("8p3 trang Cổng thanh toán: đủ trường Boltcoin của bot Puni Store", ["pay_boltcoin_enabled", "pay_boltcoin_api_url", "pay_boltcoin_networks", "pay_boltcoin_rate_vnd", "pay_boltcoin_api_key", "pay_boltcoin_webhook_secret"].every((f) => puniGatewaySrc.includes(`name="${f}"`)));
  check("8p4 trang Cổng thanh toán: hiện cả hai địa chỉ webhook của bot", puniGatewaySrc.includes("/api/puni-store/webhooks/sepay") && puniGatewaySrc.includes("/api/puni-store/webhooks/boltcoin"));
  /* Tên hiển thị admin = TÊN BOT (lệnh Tín 2026-11-28 12:43):
   * dashBotName đọc username bot tự báo trong
   * discord_bot_status_json; chưa báo/hỏng JSON → rơi về "Puni".
   * Các bề mặt hiển thị của dashboard (header layout, login,
   * denied) không còn chuỗi tên shop cứng. */
  check("8q dashBotName: có username bot thì dùng đúng tên bot", dashBotName({ discord_bot_status_json: JSON.stringify({ username: "Puni bán hàng", online: true }) }) === "Puni bán hàng");
  check("8q2 dashBotName: botTag dạng Tên#mã (đúng dữ liệu bot ghi thật) → lấy phần tên", dashBotName({ discord_bot_status_json: JSON.stringify({ botTag: "Puni bán hàng#6121", online: true }) }) === "Puni bán hàng" && dashBotName({ discord_bot_status_json: JSON.stringify({ botTag: "Puni" }) }) === "Puni");
  check("8r dashBotName: bot chưa báo → rơi về Puni", dashBotName({}) === "Puni" && dashBotName({ discord_bot_status_json: "" }) === "Puni");
  check("8s dashBotName: JSON hỏng/thiếu username → rơi về Puni", dashBotName({ discord_bot_status_json: "{hỏng" }) === "Puni" && dashBotName({ discord_bot_status_json: JSON.stringify({ online: true }) }) === "Puni");
  const loginSrc = readFileSync(join(process.cwd(), "src/app/d/login/page.tsx"), "utf8");
  const deniedSrc = readFileSync(join(process.cwd(), "src/app/d/denied/page.tsx"), "utf8");
  const dashRootLayoutSrc = readFileSync(join(process.cwd(), "src/app/d/layout.tsx"), "utf8");
  check("8t bề mặt admin: header/login/denied không còn tên shop cứng, dùng dashBotName", !layoutSrc.includes("Puni Shop") && !layoutSrc.includes("BNT Shop •") && layoutSrc.includes("dashBotName") && !loginSrc.includes("Puni Shop") && !loginSrc.includes("BNT Shop") && loginSrc.includes("dashBotName") && !deniedSrc.includes("Puni Shop") && !deniedSrc.includes("BNT Shop") && deniedSrc.includes("dashBotName"));
  check("8u tiêu đề trang dashboard lấy từ tên bot (d/layout generateMetadata)", dashRootLayoutSrc.includes("generateMetadata") && dashRootLayoutSrc.includes("dashBotName"));
  check("8u2 metadata dashboard ghi đè og:site_name + apple title bằng tên bot", dashRootLayoutSrc.includes("siteName") && dashRootLayoutSrc.includes("appleWebApp"));
  check("8u3 metadata dashboard ghi đè twitter:title bằng tên bot", dashRootLayoutSrc.includes("twitter"));

  /* 9. Xử lý ĐƠN THỦ CÔNG trên dashboard (lệnh Tín 2026-11-22):
   * giao hàng + đổi trạng thái qua lib/discord-dash-orders — lõi ghi
   * dùng chung lib/premium-order-ops với admin web. Kiểm: giao được
   * đơn PAID giao tay -> DELIVERED + lưu nội dung + audit actor
   * discord:<id>; trạng thái lạ/REFUNDED bị chặn; đơn chưa thanh toán
   * không giao được; phiên ngoài allowlist bị chặn; đơn kho tự động
   * và đơn web bị chặn khỏi bề mặt này. */
  const origEnabled9 = (await getSettings()).discord_dash_enabled;
  const origAdmins9 = (await getSettings()).discord_dash_admins;
  await setSetting("discord_dash_enabled", "1");
  await setSetting("discord_dash_admins", "[]");
  const dcId9 = "777666555444" + String(Date.now()).slice(-6);
  const buyer9 = await getOrCreateDiscordUser(dcId9, "dash-order-test");
  const suffix9 = String(Date.now()).slice(-8);
  const cat9 = await prisma.premiumCategory.create({ data: { name: `DashTest ${suffix9}`, slug: `dash-test-${suffix9}` } });
  const prodManual9 = await prisma.premiumProduct.create({ data: { categoryId: cat9.id, name: `DashTest Manual ${suffix9}`, slug: `dash-test-manual-${suffix9}`, fulfillment: "MANUAL" } });
  const prodAuto9 = await prisma.premiumProduct.create({ data: { categoryId: cat9.id, name: `DashTest Auto ${suffix9}`, slug: `dash-test-auto-${suffix9}`, fulfillment: "AUTO_STOCK" } });
  const varManual9 = await prisma.premiumVariant.create({ data: { productId: prodManual9.id, name: "1 tháng", price: 100000 } });
  const varAuto9 = await prisma.premiumVariant.create({ data: { productId: prodAuto9.id, name: "1 tháng", price: 100000 } });
  let seq9 = 0;
  const mkOrder9 = (variantId: number, status: string, source = "DISCORD") =>
    prisma.premiumOrder.create({
      data: {
        code: `PRE${suffix9}${String(++seq9).padStart(2, "0")}`,
        userId: buyer9.id, variantId, quantity: 1, total: 100000,
        status: status as any, source,
        ...(source === "DISCORD" ? { discordUserId: dcId9, discordName: "dash-order-test" } : {}),
      },
    });
  const orderIds9: number[] = [];
  try {
    const oDeliver = await mkOrder9(varManual9.id, "PAID"); orderIds9.push(oDeliver.id);
    const rDeliver = await dashDeliverOrder(superSession, oDeliver.id, "Tài khoản: acc9\nMật khẩu: pw9");
    check("9a giao tay qua dashboard: ok", rDeliver.ok === true, rDeliver);
    const afterDeliver = await prisma.premiumOrder.findUnique({ where: { id: oDeliver.id } });
    check("9b đơn sang DELIVERED + lưu đúng nội dung giao", afterDeliver?.status === "DELIVERED" && afterDeliver?.deliveryData === "Tài khoản: acc9\nMật khẩu: pw9", afterDeliver?.status);
    const auditDeliver = await prisma.auditLog.findFirst({ where: { action: "dash.order.deliver", targetId: String(oDeliver.id) }, orderBy: { id: "desc" } });
    check("9c audit giao hàng với actor discord:<super>", auditDeliver?.actorName === `discord:${DASH_SUPER_ADMIN_ID}`, auditDeliver?.actorName);

    const oStatus = await mkOrder9(varManual9.id, "PAID"); orderIds9.push(oStatus.id);
    const rRefund = await dashChangeOrderStatus(superSession, oStatus.id, "REFUNDED");
    check("9d đặt REFUNDED trực tiếp bị chặn", rRefund.ok === false, rRefund);
    const rGarbage = await dashChangeOrderStatus(superSession, oStatus.id, "HACKED");
    check("9e trạng thái lạ bị chặn", rGarbage.ok === false, rGarbage);
    const stillPaid = await prisma.premiumOrder.findUnique({ where: { id: oStatus.id } });
    check("9f đơn giữ nguyên PAID sau hai lần chặn", stillPaid?.status === "PAID", stillPaid?.status);
    const rStatus = await dashChangeOrderStatus(superSession, oStatus.id, "WARRANTY");
    check("9g đổi trạng thái hợp lệ: ok", rStatus.ok === true, rStatus);
    const afterStatus = await prisma.premiumOrder.findUnique({ where: { id: oStatus.id } });
    check("9h đơn sang WARRANTY", afterStatus?.status === "WARRANTY", afterStatus?.status);
    const auditStatus = await prisma.auditLog.findFirst({ where: { action: "dash.order.status", targetId: String(oStatus.id) }, orderBy: { id: "desc" } });
    check("9i audit đổi trạng thái với actor discord:<super>", auditStatus?.actorName === `discord:${DASH_SUPER_ADMIN_ID}`, auditStatus?.actorName);

    const oUnpaid = await mkOrder9(varManual9.id, "AWAITING_PAYMENT"); orderIds9.push(oUnpaid.id);
    const rUnpaid = await dashDeliverOrder(superSession, oUnpaid.id, "nội dung");
    check("9j đơn chưa thanh toán không giao được", rUnpaid.ok === false, rUnpaid);

    const oOutsider = await mkOrder9(varManual9.id, "PAID"); orderIds9.push(oOutsider.id);
    const outsider: DashSession = { discordId: "424242424242424", username: "outsider", isSuper: false };
    const rOutsider = await dashDeliverOrder(outsider, oOutsider.id, "nội dung");
    check("9k phiên ngoài allowlist bị chặn", rOutsider.ok === false, rOutsider);
    const stillPaid2 = await prisma.premiumOrder.findUnique({ where: { id: oOutsider.id } });
    check("9l đơn của lần bị chặn giữ nguyên PAID", stillPaid2?.status === "PAID" && !stillPaid2?.deliveryData, stillPaid2?.status);

    const oAuto = await mkOrder9(varAuto9.id, "PAID"); orderIds9.push(oAuto.id);
    const rAuto = await dashDeliverOrder(superSession, oAuto.id, "nội dung");
    check("9m đơn kho tự động bị chặn khỏi giao tay", rAuto.ok === false, rAuto);

    const oWeb = await mkOrder9(varManual9.id, "PAID", "WEB"); orderIds9.push(oWeb.id);
    const rWeb = await dashDeliverOrder(superSession, oWeb.id, "nội dung");
    check("9n đơn web bị chặn khỏi dashboard Discord", rWeb.ok === false, rWeb);

    const rEmpty = await dashDeliverOrder(superSession, oOutsider.id, "   ");
    check("9o nội dung giao trống bị chặn", rEmpty.ok === false, rEmpty);

    const oTerminal = await mkOrder9(varManual9.id, "REFUNDED"); orderIds9.push(oTerminal.id);
    const rTerminal = await dashChangeOrderStatus(superSession, oTerminal.id, "PARTIAL");
    check("9p đơn đã hoàn tiền không hồi sinh được", rTerminal.ok === false, rTerminal);
  } finally {
    await prisma.premiumOrder.deleteMany({ where: { id: { in: orderIds9 } } }).catch(() => {});
    await prisma.premiumVariant.deleteMany({ where: { id: { in: [varManual9.id, varAuto9.id] } } }).catch(() => {});
    await prisma.premiumProduct.deleteMany({ where: { id: { in: [prodManual9.id, prodAuto9.id] } } }).catch(() => {});
    await prisma.premiumCategory.delete({ where: { id: cat9.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: buyer9.id } }).catch(() => {});
    await setSetting("discord_dash_enabled", origEnabled9 ?? "0");
    await setSetting("discord_dash_admins", origAdmins9 || "[]");
  }

  /* 10. Đợt bổ sung 2026-11-22: editor rank ĐỘNG + nhãn kênh thống
   * kê sửa được + form sticky theo thể loại.
   * - Rank: JSON mà saveRankAction ghi ({name, minSpendVnd,
   *   roleId} — đúng định dạng gốc Admin Shop) đọc lại đúng bằng
   *   parseDiscordRankTiers; trang /rank dùng editor động, không còn
   *   số dòng cố định.
   * - Nhãn kênh thống kê: ghi setting discord_stat_labels ->
   *   statConfigOf đọc lại -> statChannelNames (hàm bot dùng mỗi
   *   vòng làm mới) dựng đúng tên mới.
   * - Sticky: action giữ phần của thể loại KHÔNG chọn (prev.embed /
   *   prev.content) và entry chứa cả hai phần vẫn parse nguyên vẹn
   *   theo đúng định dạng bot đọc. */
  const rankJson = JSON.stringify([
    { name: "Bạc", minSpendVnd: 10000, roleId: "" },
    { name: "Vàng", minSpendVnd: 50000, roleId: "123456789012345678" },
  ]);
  const tiersBack = parseDiscordRankTiers(rankJson);
  check("10a rank: JSON của action đọc lại đúng 2 bậc", tiersBack.length === 2 && tiersBack[0].name === "Bạc" && tiersBack[1].name === "Vàng", tiersBack);
  check("10b rank: mốc + role giữ nguyên, sắp tăng dần", tiersBack[0].minSpendVnd === 10000 && tiersBack[1].minSpendVnd === 50000 && tiersBack[1].roleId === "123456789012345678", tiersBack);
  const rankPageSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/rank/page.tsx"), "utf8");
  check("10c rank: trang dùng editor động DashRankTiersEditor", rankPageSrc.includes("DashRankTiersEditor"));
  check("10d rank: không còn số dòng cố định (rankRows)", !rankPageSrc.includes("rankRows"));

  const origStatLabels = (await getSettings()).discord_stat_labels;
  await setSetting("discord_stat_labels", JSON.stringify({ sold: "Doanh số", staff: "Trực ca" }));
  const cfgBack = statConfigOf(await getSettings());
  check("10e nhãn kênh: ghi setting -> đọc lại đúng", cfgBack.labels.sold === "Doanh số" && cfgBack.labels.staff === "Trực ca" && cfgBack.labels.customers === "Khách hàng", cfgBack.labels);
  const namesBack = statChannelNames(cfgBack, { customers: 10, sold: 7, reviews: 3 }, true, 600);
  check("10f nhãn kênh: dựng tên mới đúng", namesBack.sold === "Doanh số: 7" && namesBack.staff === "Trực ca: Đang trực ca" && namesBack.customers === "Khách hàng: 10", namesBack);
  await setSetting("discord_stat_labels", origStatLabels || "");

  const stickyActionsSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/sticky/actions.ts"), "utf8");
  check("10g sticky: lưu loại thường giữ phần embed cũ", stickyActionsSrc.includes("if (prev?.embed) entry.embed = prev.embed"));
  check("10h sticky: lưu loại embed giữ nội dung thường cũ", stickyActionsSrc.includes("if (prev?.content) entry.content = prev.content"));
  const bothParts = parseStickies(JSON.stringify({ "999": { kind: "embed", content: "nội dung thường", embed: { title: "T", description: "D" }, msgId: "m9" } }));
  check("10i sticky: entry có cả hai phần parse nguyên vẹn", bothParts["999"]?.kind === "embed" && bothParts["999"]?.content === "nội dung thường" && bothParts["999"]?.embed?.title === "T", bothParts);

  /* 11. Cầu nối "Đã lưu" (dashBack): redirect của server action về
   * path công khai bị Next render thành cây /_not-found trong payload
   * (không qua middleware rewrite) nên thông báo không hiện sau lưu.
   * dashBack phải redirect về trang cầu nối nội bộ /d/saved mang theo
   * `to` (path công khai) + nguyên msg/err; trang cầu nối kiểm chặt
   * `to` rồi replace mềm về đích. */
  const { dashBack } = await import("../src/app/d/(dash)/ui");
  function redirectUrlOf(fn: () => void): string {
    try { fn(); } catch (e) {
      const d = (e as { digest?: string })?.digest || "";
      const m = d.match(/^NEXT_REDIRECT;[^;]*;(.+?);?\d*;?$/);
      if (m) return m[1];
      throw e;
    }
    throw new Error("dashBack không redirect");
  }
  const u1 = redirectUrlOf(() => dashBack("/stat-channels", "msg", "Đã lưu cấu hình."));
  const p1 = new URLSearchParams(u1.split("?")[1] || "");
  check("11a dashBack: đích redirect là trang cầu nối nội bộ /d/saved", u1.startsWith("/d/saved?"), u1);
  check("11b dashBack: mang `to` = path công khai gốc", p1.get("to") === "/stat-channels", u1);
  check("11c dashBack: mang nguyên msg", p1.get("msg") === "Đã lưu cấu hình.", u1);
  const u2 = redirectUrlOf(() => dashBack("/pass?tab=grant", "err", "ID sai."));
  const p2 = new URLSearchParams(u2.split("?")[1] || "");
  check("11d dashBack: giữ query sẵn có trong `to` + err", p2.get("to") === "/pass?tab=grant" && p2.get("err") === "ID sai.", u2);
  const savedSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/saved/page.tsx"), "utf8");
  check("11e trang cầu nối: kiểm `to` (chặn //, ://, /d/) + mặc định /", savedSrc.includes("safeTarget") && savedSrc.includes('!to.startsWith("//")') && savedSrc.includes('!to.startsWith("/d/")'), savedSrc.slice(0, 200));
  const mwSrc = readFileSync(join(process.cwd(), "src/middleware.ts"), "utf8");
  check("11f middleware: rewrite idempotent (path /d/ đi thẳng)", mwSrc.includes('pathname.startsWith("/d/")) return nextWithNonce(req, nonce);'), mwSrc.slice(0, 200));

  /* 12. Phase F — CỔNG CHỦ SHOP + ALLOWLIST DÙNG CHUNG.
   * - dashOwnerGate: super qua; admin phụ (trong allowlist) BỊ TỪ
   *   CHỐI ở trang chủ shop (allowed=false) nhưng inAllowlist=true;
   *   người lạ bị từ chối hẳn.
   * - Cùng danh sách đó, cổng Mini App (dashAccessFor — hàm
   *   lib/discord-activity dùng) vẫn cho admin phụ qua: một allowlist,
   *   hai cổng khác nhau.
   * - Đọc chéo kho dùng chung: thêm bằng hàm của dashboard
   *   (addDashAdmin) -> listActivityAccess của Mini App thấy ngay;
   *   xoá bằng hàm của Mini App (removeActivityAccessAdmin) ->
   *   dashboard hết thấy; và chiều ngược lại tương tự. */
  const subId = "111222333444555666";
  const listedF = parseDashAdmins(JSON.stringify([{ id: subId, addedBy: "x", addedAt: "2026-01-01" }]));
  const gateSuper = dashOwnerGate([], DASH_SUPER_ADMIN_ID);
  check("12a cổng chủ shop: super luôn qua", gateSuper.allowed === true && gateSuper.isSuper === true, gateSuper);
  const gateSub = dashOwnerGate(listedF, subId);
  check("12b cổng chủ shop: admin phụ bị TỪ CHỐI", gateSub.allowed === false && gateSub.isSuper === false, gateSub);
  check("12c cổng chủ shop: admin phụ vẫn inAllowlist (để báo đúng lý do)", gateSub.inAllowlist === true, gateSub);
  const gateStranger = dashOwnerGate(listedF, "999888777666555444");
  check("12d cổng chủ shop: người lạ bị từ chối + không inAllowlist", gateStranger.allowed === false && gateStranger.inAllowlist === false, gateStranger);
  check("12e cổng Mini App: admin phụ vẫn qua (dashAccessFor)", dashAccessFor(listedF, subId).allowed === true);

  const dashLibSrc = readFileSync(join(process.cwd(), "src/lib/discord-dash.ts"), "utf8");
  check("12f getDashSession dùng cổng chủ shop", dashLibSrc.includes("dashOwnerGate(parseDashAdmins(s.discord_dash_admins), verified.id)"));
  const cbSrc = readFileSync(join(process.cwd(), "src/app/d/auth/discord/callback/route.ts"), "utf8");
  check("12g callback OAuth dùng cổng chủ shop (không cấp session cho admin phụ)", cbSrc.includes("dashOwnerGate(parseDashAdmins(s.discord_dash_admins), identity.id)") && cbSrc.includes("dash.login.denied"));
  const provActionsSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/providers/actions.ts"), "utf8");
  check("12h trang Nhà cung cấp dùng lõi SubSavr DÙNG CHUNG với Mini App", provActionsSrc.includes("saveActivitySubsavrConfig") && provActionsSrc.includes("beginActivitySubsavrSync") && provActionsSrc.includes("runActivitySubsavrSync"), provActionsSrc.slice(0, 120));

  const origAdminsF = (await getSettings()).discord_dash_admins;
  const superActivity: ActivityAdmin = { discordId: DASH_SUPER_ADMIN_ID, username: "test-super", isSuper: true };
  const crossId1 = "666555444333222111";
  const crossId2 = "666555444333222999";
  try {
    await setSetting("discord_dash_admins", "[]");
    const addViaDash = await addDashAdmin(superSession, crossId1);
    check("12i thêm admin phụ qua hàm dashboard: ok", addViaDash.ok === true, addViaDash);
    const seenByMiniapp = await listActivityAccess();
    check("12j Mini App đọc thấy admin phụ vừa thêm ở dashboard (cùng MỘT kho)", seenByMiniapp.admins.some((a) => a.discordId === crossId1), seenByMiniapp.admins);
    const rmViaMiniapp = await removeActivityAccessAdmin(superActivity, crossId1);
    check("12k xoá qua hàm Mini App: ok", rmViaMiniapp.ok === true, rmViaMiniapp);
    check("12l dashboard hết thấy sau khi Mini App xoá", !parseDashAdmins((await getSettings()).discord_dash_admins).some((a) => a.id === crossId1));
    const addViaMiniapp = await addActivityAccessAdmin(superActivity, crossId2);
    check("12m thêm admin phụ qua hàm Mini App: ok", addViaMiniapp.ok === true, addViaMiniapp);
    const adminsNow = parseDashAdmins((await getSettings()).discord_dash_admins);
    check("12n dashboard đọc thấy admin phụ vừa thêm ở Mini App + cổng Mini App cho qua", dashAccessFor(adminsNow, crossId2).allowed === true);
    check("12o nhưng cổng chủ shop vẫn từ chối admin phụ đó", dashOwnerGate(adminsNow, crossId2).allowed === false);
    const rmViaDash = await removeDashAdmin(superSession, crossId2);
    check("12p xoá qua hàm dashboard: ok", rmViaDash.ok === true, rmViaDash);
    const seenAfter = await listActivityAccess();
    check("12q Mini App hết thấy sau khi dashboard xoá", !seenAfter.admins.some((a) => a.discordId === crossId2), seenAfter.admins);
  } finally {
    await setSetting("discord_dash_admins", origAdminsF || "[]");
  }

  /* 13. Trang chủ THỐNG KÊ (Tín lệnh 2026-11-28): lib/discord-dash-stats
   * — ngày tính theo giờ VN; doanh thu chỉ đếm đơn Discord ở trạng
   * thái đã thu tiền; đơn chờ giao = PAID/PARTIAL + giao tay; đơn WEB
   * không lọt vào bất kỳ số nào. DB test có thể chứa dữ liệu của các
   * section trước nên mọi khẳng định đều so theo HIỆU SỐ trước/sau. */
  check("13a khoá ngày VN: 18:30 UTC = 01:30 VN hôm sau", vnDayKey(new Date("2026-11-28T18:30:00Z")) === "2026-11-29");
  check("13b mốc 00:00 VN = 17:00 UTC hôm trước", vnStartOfDay(0, new Date("2026-11-28T05:30:00Z")).toISOString() === "2026-11-27T17:00:00.000Z");
  const probeNow = new Date("2026-11-28T05:30:00Z");
  const probeDays = bucketLast14Days([
    { createdAt: new Date("2026-11-28T02:00:00Z"), total: 1000, status: "PAID" },
    { createdAt: new Date("2026-11-28T03:00:00Z"), total: 500, status: "AWAITING_PAYMENT" },
    { createdAt: new Date("2026-11-28T04:00:00Z"), total: 700, status: "CANCELED" },
    { createdAt: new Date("2026-11-01T04:00:00Z"), total: 999, status: "PAID" },
  ], probeNow);
  check("13c gộp 14 ngày: đủ 14 ô, hôm nay 2 đơn (trừ AWAITING) + doanh thu chỉ đơn đã thu tiền", probeDays.length === 14 && probeDays[13].orders === 2 && probeDays[13].revenue === 1000, probeDays[13]);
  check("13d bộ trạng thái doanh thu không chứa AWAITING/PENDING/CANCELED/REFUNDED", !(DASH_REVENUE_STATUSES as readonly string[]).some((x) => ["AWAITING_PAYMENT", "PENDING", "CANCELED", "REFUNDED"].includes(x)));

  const dcId13 = "555444333" + String(Date.now()).slice(-6);
  const buyer13 = await getOrCreateDiscordUser(dcId13, "dash-stats-test");
  const suffix13 = String(Date.now()).slice(-8);
  const cat13 = await prisma.premiumCategory.create({ data: { name: `StatsTest ${suffix13}`, slug: `stats-test-${suffix13}` } });
  const prod13 = await prisma.premiumProduct.create({ data: { categoryId: cat13.id, name: `StatsTest Manual ${suffix13}`, slug: `stats-test-manual-${suffix13}`, fulfillment: "MANUAL" } });
  const var13 = await prisma.premiumVariant.create({ data: { productId: prod13.id, name: "1 tháng", price: 5000 } });
  let seq13 = 0;
  const mk13 = (status: string, total: number, source = "DISCORD", ageMs = 0) =>
    prisma.premiumOrder.create({
      data: {
        code: `ST${suffix13}${String(++seq13).padStart(2, "0")}`,
        userId: buyer13.id, variantId: var13.id, quantity: 1, total,
        status: status as any, source,
        ...(ageMs ? { createdAt: new Date(Date.now() - ageMs) } : {}),
        ...(source === "DISCORD" ? { discordUserId: dcId13, discordName: "dash-stats-test" } : {}),
      },
    });
  const before13 = await getDashHomeStats();
  const ids13: number[] = [];
  try {
    ids13.push((await mk13("PAID", 5000)).id);        // doanh thu + chờ giao
    ids13.push((await mk13("DELIVERED", 3000)).id);   // doanh thu
    ids13.push((await mk13("AWAITING_PAYMENT", 9000)).id); // không tính gì cả
    ids13.push((await mk13("CANCELED", 7000)).id);    // không doanh thu, vẫn là đơn hôm nay
    ids13.push((await mk13("PAID", 11000, "WEB")).id); // đơn WEB: không lọt số Discord
    // Đơn chờ giao BACKDATE 30 ngày: chắc chắn là đơn cũ nhất nên luôn
    // nằm trong danh sách chờ giao (top 5 cũ nhất) dù DB test có sẵn
    // đơn chờ khác; ngoài mọi cửa sổ doanh thu/đơn hôm nay/biểu đồ.
    const oldPending13 = await mk13("PAID", 11000, "DISCORD", 30 * 86_400_000);
    ids13.push(oldPending13.id);
    const after13 = await getDashHomeStats();
    check("13e doanh thu hôm nay chỉ cộng đơn Discord đã thu tiền (+8000)", after13.revenueToday - before13.revenueToday === 8000, [before13.revenueToday, after13.revenueToday]);
    check("13f doanh thu 30 ngày cùng định nghĩa (+8000)", after13.revenue30d - before13.revenue30d === 8000, [before13.revenue30d, after13.revenue30d]);
    check("13g đơn hôm nay +3 (PAID/DELIVERED/CANCELED — trừ AWAITING và đơn WEB)", after13.ordersToday - before13.ordersToday === 3, [before13.ordersToday, after13.ordersToday]);
    check("13h đơn chờ giao +2 (PAID giao tay kênh Discord, kể cả đơn backdate)", after13.pendingDelivery - before13.pendingDelivery === 2, [before13.pendingDelivery, after13.pendingDelivery]);
    check("13i danh sách chờ giao chứa đơn PAID backdate (cũ nhất lên đầu)", after13.pendingList.some((o) => o.id === oldPending13.id && o.status === "PAID"), after13.pendingList.map((o) => o.code));
    check("13j đơn mới nhất: đơn WEB không xuất hiện trong danh sách Discord", !after13.recentOrders.some((o) => o.id === ids13[4]));
    check("13k biểu đồ 14 ngày: ô hôm nay khớp (+3 đơn, +8000 doanh thu)", after13.days[13].orders - before13.days[13].orders === 3 && after13.days[13].revenue - before13.days[13].revenue === 8000, after13.days[13]);
  } finally {
    await prisma.premiumOrder.deleteMany({ where: { id: { in: ids13 } } });
    await prisma.premiumVariant.delete({ where: { id: var13.id } }).catch(() => {});
    await prisma.premiumProduct.delete({ where: { id: prod13.id } }).catch(() => {});
    await prisma.premiumCategory.delete({ where: { id: cat13.id } }).catch(() => {});
  }

  /* 14. Sự cố rò "NEXT_REDIRECT" ra toast (Tín gặp thật 2026-11-28
   * 17:16 khi lưu Cấu hình nâng cao Boost): dashBack THÀNH CÔNG nằm
   * trong try, catch nuốt tín hiệu redirect rồi dashBack err bằng
   * e.message — mà message của lỗi redirect đúng bằng chuỗi
   * "NEXT_REDIRECT". Hai lớp sửa: (a) mọi catch của action mở đầu
   * bằng rethrowNextSignal(e); (b) bề mặt hiển thị lọc chuỗi tín
   * hiệu qua flash-guard. */
  const { rethrowNextSignal, isNextSignalError } = await import("../src/app/d/(dash)/ui");
  const { sanitizeFlashText, isNextSignalText } = await import("../src/app/d/(dash)/flash-guard");
  check("14a isNextSignalError: digest NEXT_REDIRECT -> true", isNextSignalError({ digest: "NEXT_REDIRECT;replace;/d/saved?to=%2Fboost;false" }));
  check("14b isNextSignalError: digest NEXT_NOT_FOUND -> true", isNextSignalError({ digest: "NEXT_NOT_FOUND" }));
  check("14c isNextSignalError: Error thường (không digest) -> false", !isNextSignalError(new Error("boom")));
  check("14d isNextSignalError: null/chuỗi -> false", !isNextSignalError(null) && !isNextSignalError("NEXT_REDIRECT"));
  let errToast14: string | null = null;
  let escaped14: unknown = null;
  try {
    try {
      dashBack("/boost/jobs", "msg", "Đã lưu cấu hình nâng cao.");
    } catch (e) {
      rethrowNextSignal(e);
      errToast14 = e instanceof Error ? e.message : "err";
    }
  } catch (e) {
    escaped14 = e;
  }
  check("14e mẫu action ĐÃ SỬA: redirect thoát nguyên vẹn qua catch, không thành err", isNextSignalError(escaped14) && errToast14 === null, String((escaped14 as { digest?: string })?.digest || escaped14));
  let leaked14: string | null = null;
  try {
    dashBack("/boost/jobs", "msg", "x");
  } catch (e) {
    leaked14 = e instanceof Error ? e.message : "";
  }
  check("14f đối chứng gốc rễ: message của lỗi redirect đúng bằng 'NEXT_REDIRECT'", leaked14 === "NEXT_REDIRECT", leaked14);
  check("14g sanitizeFlashText: 'NEXT_REDIRECT' -> null", sanitizeFlashText("NEXT_REDIRECT") === null);
  check("14h sanitizeFlashText: digest đầy đủ -> null", sanitizeFlashText("NEXT_REDIRECT;replace;/d/saved;false") === null);
  check("14i sanitizeFlashText: thông báo thường giữ nguyên", sanitizeFlashText("Đã lưu cấu hình nâng cao.") === "Đã lưu cấu hình nâng cao.");
  check("14j isNextSignalText: phân biệt đúng", isNextSignalText("NEXT_NOT_FOUND") && !isNextSignalText("Đã lưu."));
  // Tool Boost: bản CŨ (tự quản token/join/captcha) đã GỠ HẾT ngày
  // 2026-11-30; bản gọn qua API Veyra dựng cùng ngày ở thư mục này.
  // Từ 2026-12-01 20:10 (Tín lệnh tái cấu trúc): tool /boost GỠ
  // HẲN — thư mục không còn; dữ liệu + lõi fulfil (lib
  // veyra-boost/veyra-vault/puni-boost) giữ nguyên, cấu hình
  // nguồn chuyển về trang Nguồn cung cấp.
  const boostDir14 = join(process.cwd(), "src/app/d/(dash)/boost");
  check(
    "14k tool Boost ĐÃ GỠ hẳn (thư mục không còn) + lõi Veyra còn nguyên + bản cũ (lib boost.ts/veyra.ts) không quay lại",
    !existsSync(boostDir14) &&
      existsSync(join(process.cwd(), "src/lib/veyra-boost.ts")) &&
      existsSync(join(process.cwd(), "src/lib/veyra-vault.ts")) &&
      existsSync(join(process.cwd(), "src/lib/puni-boost.ts")) &&
      !existsSync(join(process.cwd(), "src/lib/boost.ts")) &&
      !existsSync(join(process.cwd(), "src/lib/veyra.ts")),
  );
  const infraActionsSrc14 = readFileSync(join(process.cwd(), "src/app/d/(dash)/infra/actions.ts"), "utf8");
  check("14l infra/actions.ts: catch của Kiểm tra kết nối bot có rethrowNextSignal", infraActionsSrc14.includes("rethrowNextSignal(e);"));
  const flashSrc = readFileSync(join(process.cwd(), "src/app/d/(dash)/flash.tsx"), "utf8");
  check("14m flash.tsx: toast đọc qua sanitizeFlashText", flashSrc.includes("sanitizeFlashText"));
  const savedSrc2 = readFileSync(join(process.cwd(), "src/app/d/(dash)/saved/page.tsx"), "utf8");
  check("14n trang cầu nối /d/saved: lọc msg/err qua sanitizeFlashText", savedSrc2.includes("sanitizeFlashText"));

  /* 15. Nhân sự (Tín lệnh 2026-11-30): 2 nhóm bám đúng role Quản lý
   * (Admin) + Nhân viên; hàm thuần của lib discord-staff — chuẩn
   * hoá ID, dịch lỗi Discord, dựng người từ member thô, chặn gỡ
   * fail-closed; trang + menu + action có mặt và khoá super-admin. */
  check("15a nhóm Admin = role Quản lý, nhóm Nhân viên = role Nhân viên",
    STAFF_GROUPS.admin.roleId === "1505406211636592780" && STAFF_GROUPS.admin.roleId === STAFF_ROLE_ADMIN_ID &&
    STAFF_GROUPS.staff.roleId === "1505406310311657624" && STAFF_GROUPS.staff.roleId === STAFF_ROLE_STAFF_ID);
  check("15b normalizeDiscordId: mention/khoảng trắng -> ID thuần",
    normalizeDiscordId("<@! 123456789012345678 >") === "123456789012345678" && normalizeDiscordId("abc") === "" && normalizeDiscordId(null) === "");
  check("15c isDiscordId: đúng miền snowflake",
    isDiscordId("847746890808164383") && !isDiscordId("123") && !isDiscordId("12345678901234567890123456"));
  check("15d dịch lỗi: ID không tồn tại (10013)", staffApiErrorMessage(404, 10013, "lookup").includes("không tồn tại"));
  check("15e dịch lỗi: chưa vào server (10007)", staffApiErrorMessage(404, 10007, "member").includes("chưa vào server"));
  check("15f dịch lỗi: bot thấp role/thiếu quyền (50013)", staffApiErrorMessage(403, 50013, "grant").includes("thấp hơn role"));
  check("15g dịch lỗi: token sai (401) + giới hạn tốc độ (429)",
    staffApiErrorMessage(401, null, "list").includes("Token bot") && staffApiErrorMessage(429, null, "list").includes("giới hạn tốc độ"));
  check("15h dịch lỗi: lỗi lạ vẫn có thông báo kèm mã",
    staffApiErrorMessage(500, 0, "grant").includes("500"));
  const guild15 = "1505404647924564091";
  const member15 = shapeStaffPerson({
    user: { id: "111222333444555666", username: "nv_a", global_name: "Nguyễn Văn A", avatar: "uavatar" },
    nick: "A (NV)", avatar: "gavatar", roles: [STAFF_ROLE_STAFF_ID, STAFF_ROLE_ADMIN_ID],
  }, guild15);
  check("15i shapeStaffPerson: nick thắng global_name, avatar server thắng avatar tài khoản",
    !!member15 && member15.displayName === "A (NV)" && member15.username === "nv_a" &&
    member15.avatarUrl.includes(`/guilds/${guild15}/users/111222333444555666/avatars/gavatar`) &&
    member15.roleIds.length === 2);
  const member15b = shapeStaffPerson({ user: { id: "222333444555666777", username: "nv_b", avatar: null }, roles: "rác" }, guild15);
  check("15j shapeStaffPerson: không nick -> username; roles rác -> rỗng; avatar -> mặc định theo ID",
    !!member15b && member15b.displayName === "nv_b" && member15b.roleIds.length === 0 && member15b.avatarUrl.includes("/embed/avatars/"));
  check("15k shapeStaffPerson: dữ liệu rác -> null",
    shapeStaffPerson(null, guild15) === null && shapeStaffPerson({ user: {} }, guild15) === null && shapeStaffPerson("x", guild15) === null);
  check("15l memberAvatarUrl: hash động a_ -> gif",
    memberAvatarUrl(guild15, "111222333444555666", "a_xyz", null).endsWith(".gif?size=128"));
  check("15m filterMembersByRole: một người ở cả 2 nhóm xuất hiện ở cả 2 danh sách",
    filterMembersByRole([member15!], STAFF_ROLE_ADMIN_ID).length === 1 &&
    filterMembersByRole([member15!], STAFF_ROLE_STAFF_ID).length === 1 &&
    filterMembersByRole([member15b!], STAFF_ROLE_STAFF_ID).length === 0);
  check("15n chặn gỡ: super-admin cố định khỏi nhóm Admin",
    (revokeGuardError({ group: "admin", targetId: DASH_SUPER_ADMIN_ID, sessionDiscordId: "999888777666555444", guildOwnerId: null }) || "").includes("super-admin"));
  check("15o chặn gỡ: tự gỡ chính mình khỏi nhóm Admin (nhóm Nhân viên thì không chặn)",
    revokeGuardError({ group: "admin", targetId: "999888777666555444", sessionDiscordId: "999888777666555444", guildOwnerId: null }) !== null &&
    revokeGuardError({ group: "staff", targetId: "999888777666555444", sessionDiscordId: "999888777666555444", guildOwnerId: null }) === null);
  check("15p chặn gỡ: chủ server ở cả 2 nhóm; người thường -> qua",
    revokeGuardError({ group: "staff", targetId: "555444333222111000", sessionDiscordId: "999888777666555444", guildOwnerId: "555444333222111000" }) !== null &&
    revokeGuardError({ group: "admin", targetId: "111222333444555666", sessionDiscordId: "999888777666555444", guildOwnerId: "555444333222111000" }) === null);
  const staffDir15 = join(process.cwd(), "src/app/d/(dash)/staff");
  const staffPage15 = existsSync(join(staffDir15, "page.tsx")) ? readFileSync(join(staffDir15, "page.tsx"), "utf8") : "";
  const staffActions15 = existsSync(join(staffDir15, "actions.ts")) ? readFileSync(join(staffDir15, "actions.ts"), "utf8") : "";
  const layoutSrc15 = readFileSync(join(process.cwd(), "src/app/d/(dash)/layout.tsx"), "utf8");
  check("15q trang Nhân sự & Admin phụ (gộp) có mặt + menu có mục /tinklh/nhansu + action khoá super-admin và đi qua lib discord-staff + có mục Admin phụ",
    staffPage15.includes("listStaffGroups") && staffPage15.includes("addDashAdminAction") && layoutSrc15.includes('href: "/tinklh/nhansu"') &&
    staffActions15.includes("requireDashSession") && staffActions15.includes("isSuper") &&
    staffActions15.includes("grantStaffRole") && staffActions15.includes("revokeStaffRole"));

  console.log(`\n== test-discord-dash: ${pass} PASS, ${fail} FAIL ==`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error("test-discord-dash CRASH", e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
