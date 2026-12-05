import "./test-bootstrap";
/* Test NỘI DUNG HỖ TRỢ Đợt B (Tín lệnh 2026-11-30): FAQ / KB /
 * Product Guide / Wizard / Trạng thái dịch vụ / Thông báo.
 *  1. Cổng: user không phiên -> 401; user thường gọi admin -> 403.
 *  2. CRUD admin qua route: nhóm FAQ + FAQ, chuyên mục + bài KB,
 *     guide sản phẩm (fixture Product), wizard, trạng thái, thông báo.
 *  3. Sanitize 2 lớp: HTML chứa script/onclick/javascript: bị gỡ ở
 *     bản LƯU và bản khách ĐỌC.
 *  4. Khách chỉ thấy nội dung active + thông báo đang hiệu lực;
 *     thông báo tương lai/hết hạn không xuất hiện.
 *  5. Wizard: cây hợp lệ lưu + khách chạy được dữ liệu cây; cây
 *     hỏng (đích không tồn tại / thiếu start / node mồ côi) -> 400;
 *     cây hỏng ghi thẳng vào DB -> khách KHÔNG nhận được wizard đó.
 *  6. Đã đọc thông báo: A đánh dấu -> bundle của A read=true, của B
 *     vẫn false; ghi DB đúng 1 dòng theo (announcementId, A); đánh
 *     dấu lại idempotent.
 *  7. Trạng thái dịch vụ: admin đặt INCIDENT + ghi chú -> khách
 *     thấy đúng; autoSignals có mặt với nguồn rõ (không rỗng).
 *  8. Guide theo sản phẩm: khách thấy guide của sản phẩm; myGuides
 *     rỗng khi chưa mua (không bịa).
 * Fixture tạo qua route/lib, XOÁ SẠCH sau (kể cả khi fail).
 * Chạy: npx tsx scripts/test-activity-support.ts — cần DATABASE_URL,
 * PUNI_STORE_DATABASE_URL, APP_ENC_KEY. Thiếu -> SKIP (exit 2).
 */
import { NextRequest } from "next/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { signActivityToken } from "../src/lib/discord-activity";
import { getSettings } from "../src/lib/settings";
import { DASH_SUPER_ADMIN_ID } from "../src/lib/discord-dash";
import { getPuniPool, validatePuniWizardTree } from "../src/lib/puni-store-db";
import { GET as adminGET, POST as adminPOST } from "../src/app/api/activity/admin/puni-store/support/route";
import { GET as userGET, POST as userPOST } from "../src/app/api/activity/user/support/route";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const A = "990000000000000301";
const B = "990000000000000302";
const XSS = `<p onclick="alert(1)">Nội dung <b>an toàn</b></p><script>alert("xss")</script><a href="javascript:alert(1)">xấu</a>`;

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

const GOOD_TREE = {
  startNodeId: "start",
  nodes: [
    { id: "start", type: "question", text: "Bạn gặp vấn đề gì?", options: [{ label: "Chưa nhận hàng", nextId: "fix" }] },
    { id: "fix", type: "result", resultHtml: "<p>Chờ 5 phút rồi kiểm tra lại đơn.</p>", openTicket: true },
  ],
};

async function main() {
  if (!process.env.PUNI_STORE_DATABASE_URL) {
    console.log("SKIP: thiếu PUNI_STORE_DATABASE_URL.");
    process.exit(2);
  }
  const pool = getPuniPool();
  const s = await getSettings();
  const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
  const tokenA = signActivityToken({ id: A, name: "fixture_support_a" }, keyMat);
  const tokenB = signActivityToken({ id: B, name: "fixture_support_b" }, keyMat);
  const tokenAdmin = signActivityToken({ id: DASH_SUPER_ADMIN_ID, name: "super" }, keyMat);
  const adminUrl = "http://x/api/activity/admin/puni-store/support";
  const userUrl = "http://x/api/activity/user/support";
  const created: { kind: string; id: string }[] = [];
  let productId = "";
  let fixtureProductId = "";
  const post = async (body: unknown) => {
    const r = await adminPOST(reqPost(adminUrl, body, tokenAdmin));
    return { status: r.status, body: await r.json() };
  };
  const bundle = async (token: string) => {
    const r = await userGET(req(userUrl, token));
    return { status: r.status, body: await r.json() };
  };

  try {
    /* 0. Hàm thuần validate wizard */
    check("0a cây tốt -> ok", validatePuniWizardTree(GOOD_TREE).ok === true);
    check("0b cây đích không tồn tại -> từ chối", validatePuniWizardTree({ startNodeId: "start", nodes: [{ id: "start", type: "question", text: "?", options: [{ label: "x", nextId: "nope" }] }] }).ok === false);
    check("0c thiếu start -> từ chối", validatePuniWizardTree({ nodes: GOOD_TREE.nodes }).ok === false);
    check("0d node mồ côi -> từ chối", validatePuniWizardTree({ startNodeId: "start", nodes: [...GOOD_TREE.nodes, { id: "orphan", type: "result", resultHtml: "<p>x</p>" }] }).ok === false);
    check("0e rác không phải object -> từ chối", validatePuniWizardTree("junk").ok === false && validatePuniWizardTree(null).ok === false);

    /* 1. Cổng */
    check("1a user không phiên -> 401", (await userGET(req(userUrl))).status === 401);
    check("1b user thường gọi admin -> 403", (await adminGET(req(adminUrl, tokenA))).status === 403);
    check("1c admin không phiên -> 403", (await adminGET(req(adminUrl))).status === 403);

    /* 2. CRUD + sanitize */
    const grp = await post({ action: "faqGroup", name: "FIXTURE Nhóm FAQ", sortOrder: 99, active: true });
    check("2a tạo nhóm FAQ -> 200", grp.status === 200 && !!grp.body.id, grp.status);
    created.push({ kind: "faqGroup", id: grp.body.id });
    const faq = await post({ action: "faq", groupId: grp.body.id, question: "FIXTURE Làm sao thanh toán?", answerHtml: XSS, active: true });
    check("2b tạo FAQ -> 200", faq.status === 200 && !!faq.body.id, faq.status);
    created.push({ kind: "faq", id: faq.body.id });
    const storedFaq = await pool.query(`SELECT "answerHtml" FROM "SupportFaq" WHERE id=$1`, [faq.body.id]);
    const storedHtml = String(storedFaq.rows[0]?.answerHtml ?? "");
    check("2c bản lưu FAQ: script/onclick/javascript bị gỡ, <b> còn", !/<script/i.test(storedHtml) && !/onclick/i.test(storedHtml) && !/javascript:/i.test(storedHtml) && storedHtml.includes("<b>"), storedHtml.slice(0, 160));

    const kbCat = await post({ action: "kbCategory", name: "FIXTURE Chuyên mục", active: true });
    created.push({ kind: "kbCategory", id: kbCat.body.id });
    const kb = await post({ action: "kbArticle", categoryId: kbCat.body.id, title: "FIXTURE Bài hướng dẫn", contentHtml: XSS, active: true });
    check("2d tạo bài KB -> 200", kb.status === 200 && !!kb.body.id, kb.status);
    created.push({ kind: "kbArticle", id: kb.body.id });

    let prodRow = await pool.query(`SELECT id FROM "Product" LIMIT 1`);
    if (!prodRow.rowCount) {
      // DB chưa có sản phẩm thật -> tạo fixture rồi xoá ở finally.
      const fid = `cf${Date.now().toString(36)}prod`.slice(0, 25);
      await pool.query(`INSERT INTO "Product" (id, name, slug, active, "createdAt", "updatedAt") VALUES ($1,'FIXTURE Sản phẩm','fixture-sp-dotb',true,now(),now())`, [fid]);
      fixtureProductId = fid;
      prodRow = { rowCount: 1, rows: [{ id: fid }] } as any;
    }
    if (prodRow.rowCount) {
      productId = String(prodRow.rows[0].id);
      const gd = await post({ action: "guide", productId, title: "FIXTURE Guide SP", contentHtml: XSS, active: true });
      check("2e tạo guide sản phẩm -> 200", gd.status === 200 && !!gd.body.id, gd.status);
      // guide upsert theo productId — dọn bằng productId ở finally.
    } else {
      console.log("NOTE: DB không có Product nào — bỏ qua ca guide.");
    }

    const wiz = await post({ action: "wizard", title: "FIXTURE Wizard", tree: GOOD_TREE, active: true });
    check("2f tạo wizard cây tốt -> 200", wiz.status === 200 && !!wiz.body.id, wiz.status);
    created.push({ kind: "wizard", id: wiz.body.id });
    const wizBad = await post({ action: "wizard", title: "FIXTURE Wizard hỏng", tree: { startNodeId: "start", nodes: [{ id: "start", type: "question", text: "?", options: [{ label: "x", nextId: "ghost" }] }] }, active: true });
    check("2g wizard cây hỏng -> 400 từ chối", wizBad.status === 400, wizBad.status);

    const adminData = await (await adminGET(req(adminUrl, tokenAdmin))).json();
    const statusRow = (adminData.statuses || []).find((x: any) => x.key === "store_bot");
    check("2h đầu mục trạng thái mặc định có sẵn (store_bot)", !!statusRow);
    const origStatus = statusRow ? { status: statusRow.status, note: statusRow.note || "" } : null;
    if (statusRow) {
      const st = await post({ action: "status", id: statusRow.id, status: "INCIDENT", note: "FIXTURE sự cố" });
      check("2i đặt trạng thái INCIDENT -> 200", st.status === 200, st.status);
    }

    const now = Date.now();
    const ann = await post({ action: "announcement", title: "FIXTURE Thông báo", contentHtml: XSS, startsAt: new Date(now - 3600e3).toISOString(), endsAt: new Date(now + 3600e3).toISOString(), active: true });
    check("2j tạo thông báo đang hiệu lực -> 200", ann.status === 200 && !!ann.body.id, ann.status);
    created.push({ kind: "announcement", id: ann.body.id });
    const annFuture = await post({ action: "announcement", title: "FIXTURE Thông báo tương lai", contentHtml: "<p>chưa tới</p>", startsAt: new Date(now + 86400e3).toISOString(), endsAt: new Date(now + 2 * 86400e3).toISOString(), active: true });
    created.push({ kind: "announcement", id: annFuture.body.id });
    const annBad = await post({ action: "announcement", title: "FIXTURE Sai khoảng", contentHtml: "<p>x</p>", startsAt: new Date(now + 3600e3).toISOString(), endsAt: new Date(now).toISOString(), active: true });
    check("2k thông báo endsAt <= startsAt -> 400", annBad.status === 400, annBad.status);

    /* 3–8. Mặt khách */
    const bA = await bundle(tokenA);
    check("3a bundle khách -> 200", bA.status === 200, bA.status);
    const faqHit = (bA.body.faqGroups || []).flatMap((g: any) => g.faqs).find((f: any) => f.id === faq.body.id);
    check("3b khách thấy FAQ + bản đọc đã sanitize", !!faqHit && !/javascript:/i.test(faqHit.answerHtml) && !/<script/i.test(faqHit.answerHtml));
    check("3c khách thấy bài KB", (bA.body.kbArticles || []).some((a: any) => a.id === kb.body.id));
    if (productId) {
      check("3d khách thấy guide sản phẩm", (bA.body.guides || []).some((g: any) => g.productId === productId));
      check("3e myGuides không chứa sản phẩm chưa mua (không bịa)", Array.isArray(bA.body.myGuides) && !(bA.body.myGuides || []).some((g: any) => g.productId === productId));
    }
    const wizHit = (bA.body.wizards || []).find((w: any) => w.id === wiz.body.id);
    check("4a khách nhận wizard cây hợp lệ (đủ nodes)", !!wizHit && wizHit.tree.nodes.length === 2 && wizHit.tree.startNodeId === "start");
    const stHit = (bA.body.statuses || []).find((x: any) => x.key === "store_bot");
    check("4b khách thấy trạng thái INCIDENT + ghi chú admin đặt", !!stHit && stHit.status === "INCIDENT" && stHit.note === "FIXTURE sự cố", stHit);
    check("4c autoSignals có mặt, mỗi tín hiệu ghi rõ nguồn", Array.isArray(bA.body.autoSignals) && bA.body.autoSignals.length >= 1 && bA.body.autoSignals.every((x: any) => typeof x.source === "string" && x.source.length > 0), bA.body.autoSignals);
    const annHit = (bA.body.announcements || []).find((a: any) => a.id === ann.body.id);
    check("5a khách thấy thông báo đang hiệu lực, read=false", !!annHit && annHit.read === false);
    check("5b thông báo tương lai KHÔNG xuất hiện", !(bA.body.announcements || []).some((a: any) => a.id === annFuture.body.id));

    /* 6. Đã đọc theo khách */
    const mark = await userPOST(reqPost(userUrl, { announcementId: ann.body.id }, tokenA));
    check("6a A đánh dấu đã đọc -> 200", mark.status === 200, mark.status);
    const markAgain = await userPOST(reqPost(userUrl, { announcementId: ann.body.id }, tokenA));
    check("6b đánh dấu lại -> 200 idempotent", markAgain.status === 200, markAgain.status);
    const readRows = await pool.query(`SELECT "userId" FROM "SupportAnnouncementRead" WHERE "announcementId"=$1`, [ann.body.id]);
    check("6c DB đúng 1 dòng đã đọc, của A", readRows.rowCount === 1 && String(readRows.rows[0].userId) === A, readRows.rows);
    const bA2 = await bundle(tokenA);
    check("6d bundle A: read=true (mở lại không hiện banner)", (bA2.body.announcements || []).find((a: any) => a.id === ann.body.id)?.read === true);
    const bB = await bundle(tokenB);
    check("6e bundle B: vẫn read=false (lưu theo từng khách)", (bB.body.announcements || []).find((a: any) => a.id === ann.body.id)?.read === false);
    const markBad = await userPOST(reqPost(userUrl, { announcementId: "khong-ton-tai" }, tokenA));
    check("6f đánh dấu thông báo không tồn tại -> 400", markBad.status === 400, markBad.status);

    /* 5b. Cây hỏng ghi thẳng DB -> khách không nhận */
    const badWizId = `cw${Date.now().toString(36)}bad`.slice(0, 25);
    await pool.query(`INSERT INTO "SupportWizard" (id, title, "treeJson", active, "createdAt", "updatedAt") VALUES ($1,'FIXTURE cây hỏng DB','{"startNodeId":"x","nodes":[]}',true,now(),now())`, [badWizId]);
    created.push({ kind: "wizard", id: badWizId });
    const bA3 = await bundle(tokenA);
    check("5c wizard cây hỏng trong DB bị loại khỏi bundle khách", !(bA3.body.wizards || []).some((w: any) => w.id === badWizId));

    /* UI nguồn */
    const userSrc = readFileSync(fileURLToPath(new URL("../src/app/miniapp/support-user.tsx", import.meta.url)), "utf8");
    const mainSrc = readFileSync(fileURLToPath(new URL("../src/app/miniapp/activity-user.tsx", import.meta.url)), "utf8");
    check("7a UI khách: khu Hỗ trợ mở từ Menu mở rộng + banner thông báo", mainSrc.includes("Trung tâm hỗ trợ") && mainSrc.includes("AnnouncementBanner") && mainSrc.includes('screen === "support"'));
    check("7b UI khách: wizard có tóm tắt bước + hướng dẫn panel Discord", userSrc.includes("Sao chép tóm tắt") && userSrc.includes("panel Ticket"));
    check("7c UI admin: tab Hỗ trợ nối SupportContentTab", readFileSync(fileURLToPath(new URL("../src/app/miniapp/puni-store-admin.tsx", import.meta.url)), "utf8").includes("SupportContentTab"));

    // Khôi phục trạng thái gốc của store_bot
    if (statusRow && origStatus) await post({ action: "status", id: statusRow.id, status: origStatus.status, note: origStatus.note });
  } finally {
    for (const c of created.reverse()) {
      await adminPOST(reqPost(adminUrl, { action: "delete", kind: c.kind, id: c.id }, tokenAdmin)).catch(() => {});
    }
    if (productId) await pool.query(`DELETE FROM "ProductGuide" WHERE "productId"=$1 AND title LIKE 'FIXTURE%'`, [productId]).catch(() => {});
    if (fixtureProductId) await pool.query(`DELETE FROM "Product" WHERE id=$1`, [fixtureProductId]).catch(() => {});
    await pool.query(`DELETE FROM "SupportAnnouncementRead" WHERE "userId" = ANY($1)`, [[A, B]]).catch(() => {});
  }

  console.log(`\nKẾT QUẢ: ${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
