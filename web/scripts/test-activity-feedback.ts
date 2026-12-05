import "./test-bootstrap";
/* Test FEEDBACK THEO ĐƠN + cấu hình Góp ý & Chat AI (Tín lệnh
 * 2026-11-30): khách gửi feedback cho đơn ĐÃ GIAO của chính mình
 * trong /user — 1 đơn 1 feedback; phía web ghi Feedback +
 * FeedbackPostJob (bot đăng kênh sau); admin xem danh sách + cấu
 * hình kênh feedback/Chat AI (API key lưu MÃ HOÁ, chỉ trả hasApiKey).
 *
 * Phạm vi kiểm:
 *  1. Cổng: route user không phiên -> 401; route admin bằng phiên
 *     user thường -> 403; admin (super) qua được.
 *  2. Gửi: nội dung quá ngắn -> 400; đơn chưa giao -> 400; gửi hợp
 *     lệ -> DB đúng 1 Feedback + 1 job PENDING; gửi lại ->
 *     already:true, DB vẫn 1 dòng.
 *  3. Riêng tư: B gửi/đọc feedback trên đơn của A -> không được
 *     (đọc = null như chưa gửi, gửi = lỗi không tìm thấy đơn).
 *  4. Cấu hình: ID kênh sai định dạng -> 400; bật AI chưa có key ->
 *     400; lưu hợp lệ -> GET lại thấy hasApiKey=true và key trong
 *     Setting là bản MÃ HOÁ giải ra đúng key gốc.
 *  5. Admin: danh sách feedback có đơn của A kèm jobStatus PENDING.
 *
 * Fixture: 2 user + 3 đơn chèn thẳng vào DB puni_store — XOÁ SẠCH
 * sau (kể cả khi fail); 5 khoá Setting liên quan được snapshot +
 * khôi phục.
 * Chạy: npx tsx scripts/test-activity-feedback.ts
 * Cần env: DATABASE_URL (DB web), PUNI_STORE_DATABASE_URL,
 * APP_ENC_KEY. Thiếu PUNI_STORE_DATABASE_URL -> SKIP (exit 2).
 */
import { NextRequest } from "next/server";
import { signActivityToken } from "../src/lib/discord-activity";
import { getSettings } from "../src/lib/settings";
import { DASH_SUPER_ADMIN_ID } from "../src/lib/discord-dash";
import { getPuniPool, decryptStockData } from "../src/lib/puni-store-db";
import { GET as fbGET, POST as fbPOST } from "../src/app/api/activity/user/order/[code]/feedback/route";
import { GET as adminFbGET } from "../src/app/api/activity/admin/puni-store/feedback/route";
import { GET as cfgGET, POST as cfgPOST } from "../src/app/api/activity/admin/puni-store/support-config/route";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const A = "990000000000000301";
const B = "990000000000000302";
const CODE_DELIVERED = "PUNI990301";
const CODE_WAITING = "PUNI990302";
const CODE_B = "PUNI990303";
const SETTING_KEYS = ["feedback_channel_id", "ai_chat_enabled", "ai_chat_api_key", "ai_chat_model", "ai_chat_system_prompt"];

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
const ctx = (code: string) => ({ params: Promise.resolve({ code }) });

async function main() {
  if (!process.env.PUNI_STORE_DATABASE_URL) {
    console.log("SKIP: thiếu PUNI_STORE_DATABASE_URL — không kiểm được feedback.");
    process.exit(2);
  }
  const pool = getPuniPool();
  const s = await getSettings();
  const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
  const tokenA = signActivityToken({ id: A, name: "fixture_fb_a" }, keyMat);
  const tokenB = signActivityToken({ id: B, name: "fixture_fb_b" }, keyMat);
  const tokenAdmin = signActivityToken({ id: DASH_SUPER_ADMIN_ID, name: "super" }, keyMat);

  const snap = await pool.query(`SELECT key, value, "isSecret" FROM "Setting" WHERE key = ANY($1)`, [SETTING_KEYS]);
  const snapRows = snap.rows as { key: string; value: string; isSecret: boolean }[];

  try {
    /* Fixture: users + orders */
    for (const [id, name] of [[A, "fixture_fb_a"], [B, "fixture_fb_b"]] as const) {
      await pool.query(
        `INSERT INTO "DiscordUser" (id, username, "balanceVnd", "savingsVnd", "createdAt", "updatedAt") VALUES ($1,$2,0,0,now(),now())
         ON CONFLICT (id) DO NOTHING`,
        [id, name],
      );
    }
    const mkOrder = async (code: string, userId: string, status: string) => {
      await pool.query(
        `INSERT INTO "Order" (id, code, "userId", status, "totalVnd", "discountVnd", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,100000,0,now(),now())`,
        [`ord_${code}`, code, userId, status],
      );
    };
    await mkOrder(CODE_DELIVERED, A, "DELIVERED");
    await mkOrder(CODE_WAITING, A, "AWAITING_PAYMENT");
    await mkOrder(CODE_B, B, "DELIVERED");

    /* 1) Cổng */
    const noSession = await fbGET(req(`http://x/api/activity/user/order/${CODE_DELIVERED}/feedback`), ctx(CODE_DELIVERED));
    check("1a user feedback không phiên -> 401", noSession.status === 401, noSession.status);
    const userOnAdmin = await adminFbGET(req("http://x/api/activity/admin/puni-store/feedback", tokenA));
    check("1b user thường vào route admin feedback -> 403", userOnAdmin.status === 403, userOnAdmin.status);
    const adminList0 = await adminFbGET(req("http://x/api/activity/admin/puni-store/feedback", tokenAdmin));
    check("1c admin qua được route feedback", adminList0.status === 200, adminList0.status);

    /* 2) Gửi feedback */
    const before = await fbGET(req(`http://x/fb`, tokenA), ctx(CODE_DELIVERED));
    const beforeJson = await before.json();
    check("2a chưa gửi -> feedback null", before.status === 200 && beforeJson.feedback === null, beforeJson);
    const tooShort = await fbPOST(reqPost("http://x/fb", { content: "ok" }, tokenA), ctx(CODE_DELIVERED));
    check("2b nội dung quá ngắn -> 400", tooShort.status === 400, tooShort.status);
    const notDelivered = await fbPOST(reqPost("http://x/fb", { content: "Đơn chưa giao mà gửi" }, tokenA), ctx(CODE_WAITING));
    check("2c đơn chưa giao -> 400", notDelivered.status === 400, notDelivered.status);
    const sent = await fbPOST(reqPost("http://x/fb", { content: "Hàng ngon, giao nhanh, sẽ ủng hộ tiếp!" }, tokenA), ctx(CODE_DELIVERED));
    const sentJson = await sent.json();
    check("2d gửi hợp lệ -> ok, already=false", sent.status === 200 && sentJson.ok && sentJson.already === false, sentJson);
    const dbCount = await pool.query(
      `SELECT (SELECT COUNT(*)::int FROM "Feedback" f JOIN "Order" o ON o.id = f."orderId" WHERE o.code = $1) AS fb,
              (SELECT COUNT(*)::int FROM "FeedbackPostJob" j JOIN "Feedback" f ON f.id = j."feedbackId" JOIN "Order" o ON o.id = f."orderId" WHERE o.code = $1 AND j.status = 'PENDING') AS jobs`,
      [CODE_DELIVERED],
    );
    check("2e DB đúng 1 feedback + 1 job PENDING", dbCount.rows[0].fb === 1 && dbCount.rows[0].jobs === 1, dbCount.rows[0]);
    const again = await fbPOST(reqPost("http://x/fb", { content: "Gửi lần hai nè" }, tokenA), ctx(CODE_DELIVERED));
    const againJson = await again.json();
    check("2f gửi lại -> already=true", again.status === 200 && againJson.already === true, againJson);
    const dbCount2 = await pool.query(`SELECT COUNT(*)::int AS fb FROM "Feedback" f JOIN "Order" o ON o.id = f."orderId" WHERE o.code = $1`, [CODE_DELIVERED]);
    check("2g DB vẫn đúng 1 feedback", dbCount2.rows[0].fb === 1, dbCount2.rows[0]);

    /* 3) Riêng tư */
    const bRead = await fbGET(req(`http://x/fb`, tokenB), ctx(CODE_DELIVERED));
    const bReadJson = await bRead.json();
    check("3a B đọc feedback đơn của A -> null", bRead.status === 200 && bReadJson.feedback === null, bReadJson);
    const bSend = await fbPOST(reqPost("http://x/fb", { content: "B gửi trộm vào đơn của A" }, tokenB), ctx(CODE_DELIVERED));
    check("3b B gửi vào đơn của A -> lỗi", bSend.status === 400, bSend.status);

    /* 4) Cấu hình */
    const badChannel = await cfgPOST(reqPost("http://x/cfg", { feedbackChannelId: "abc", aiChat: { enabled: false } }, tokenAdmin));
    check("4a ID kênh sai định dạng -> 400", badChannel.status === 400, badChannel.status);
    const enableNoKey = await cfgPOST(reqPost("http://x/cfg", { feedbackChannelId: "", aiChat: { enabled: true, apiKey: "" } }, tokenAdmin));
    check("4b bật AI chưa có key -> 400", enableNoKey.status === 400, enableNoKey.status);
    const saved = await cfgPOST(reqPost("http://x/cfg", {
      feedbackChannelId: "1505410533938172054",
      aiChat: { enabled: true, model: "gemini-2.5-flash", systemPrompt: "Prompt test", apiKey: "test-gemini-key-123" },
    }, tokenAdmin));
    const savedJson = await saved.json();
    check("4c lưu cấu hình hợp lệ -> ok + hasApiKey", saved.status === 200 && savedJson.config?.aiChat?.hasApiKey === true && savedJson.config?.feedbackChannelId === "1505410533938172054", savedJson);
    check("4d phản hồi cấu hình KHÔNG chứa key thô", !JSON.stringify(savedJson).includes("test-gemini-key-123"));
    const rawKey = await pool.query(`SELECT value FROM "Setting" WHERE key = 'ai_chat_api_key'`);
    const stored = String(rawKey.rows[0]?.value ?? "");
    let decrypted = "";
    try { decrypted = decryptStockData(stored); } catch { decrypted = ""; }
    check("4e key trong DB là bản mã hoá, giải ra đúng key gốc", stored.startsWith("v1.") && decrypted === "test-gemini-key-123", stored.slice(0, 12));

    /* 5) Danh sách admin */
    const list = await adminFbGET(req("http://x/api/activity/admin/puni-store/feedback", tokenAdmin));
    const listJson = await list.json();
    const mine = (listJson.rows as { orderCode: string; jobStatus: string | null }[]).find((r) => r.orderCode === CODE_DELIVERED);
    check("5a admin thấy feedback của A + job PENDING", !!mine && mine.jobStatus === "PENDING", mine);
  } finally {
    await pool.query(`DELETE FROM "FeedbackPostJob" WHERE "feedbackId" IN (SELECT id FROM "Feedback" WHERE "orderId" IN (SELECT id FROM "Order" WHERE code = ANY($1)))`, [[CODE_DELIVERED, CODE_WAITING, CODE_B]]);
    await pool.query(`DELETE FROM "Feedback" WHERE "orderId" IN (SELECT id FROM "Order" WHERE code = ANY($1))`, [[CODE_DELIVERED, CODE_WAITING, CODE_B]]);
    await pool.query(`DELETE FROM "Order" WHERE code = ANY($1)`, [[CODE_DELIVERED, CODE_WAITING, CODE_B]]);
    await pool.query(`DELETE FROM "DiscordUser" WHERE id = ANY($1)`, [[A, B]]);
    await pool.query(`DELETE FROM "Setting" WHERE key = ANY($1)`, [SETTING_KEYS]);
    for (const r of snapRows) {
      await pool.query(
        `INSERT INTO "Setting" (key, value, "isSecret", "createdAt", "updatedAt") VALUES ($1,$2,$3,now(),now())`,
        [r.key, r.value, r.isSecret],
      );
    }
    await pool.end();
  }
  console.log(fail === 0 ? `ALL PASS (${pass})` : `FAILED: ${fail} fail / ${pass} pass`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
