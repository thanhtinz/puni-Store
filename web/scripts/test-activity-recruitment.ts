import "./test-bootstrap";
/* Test TUYỂN DỤNG Mini App (Tín lệnh 2026-11-30): admin đăng bài
 * (rich text sanitize chống XSS) -> user đọc bài + nộp đơn (khoá
 * theo phiên, chặn trùng, chặn thiếu câu bắt buộc) -> admin xem
 * đơn -> bấm PHỎNG VẤN ghi đúng 1 job mở ticket (trạng thái đơn
 * không đổi cho tới khi bot mở kênh) -> đóng đơn.
 *
 * Phạm vi kiểm:
 *  1. Cổng: route user không phiên -> 401; route admin bằng phiên
 *     user thường -> 403; admin (super) qua được.
 *  2. Sanitize: nội dung bài chứa <script>/onclick/javascript:
 *     -> bản lưu + bản user đọc đều bị gỡ, định dạng cho phép
 *     (h2/b/li/a https) còn nguyên.
 *  3. Nộp đơn: A nộp -> ok; nộp lại -> alreadyApplied, DB vẫn 1
 *     đơn; thiếu câu bắt buộc -> 400 missing_required; body gắn
 *     userId của B vẫn chỉ nộp cho A.
 *  4. Riêng tư: B đọc bài -> myApplication null; B không thấy đơn
 *     của A ở bất kỳ route user nào.
 *  5. Phỏng vấn: admin bấm -> job PENDING đúng 1 dòng, đơn vẫn
 *     PENDING; bấm lại -> vẫn 1 job; giả lập bot mở kênh xong
 *     (ghi INTERVIEWING + ticketChannelId) -> bấm nữa ->
 *     already_interviewing; user thấy trạng thái phỏng vấn.
 *  6. Đóng đơn -> CLOSED; phỏng vấn đơn đã đóng -> 409.
 *  7. Bài đóng: ẩn khỏi danh sách user; người chưa nộp -> 404 khi
 *     mở; người đã nộp vẫn xem lại được bài + đơn của mình.
 *  8. Form mặc định: bài không đặt câu hỏi -> detail trả 4 câu
 *     mặc định; nộp theo khoá mặc định chạy được.
 *
 * Fixture: 2 user giả + bài/đơn tạo qua chính route/lib — XOÁ SẠCH
 * sau (kể cả khi fail).
 * Chạy: npx tsx scripts/test-activity-recruitment.ts
 * Cần env: DATABASE_URL (DB web), PUNI_STORE_DATABASE_URL,
 * APP_ENC_KEY. Thiếu PUNI_STORE_DATABASE_URL -> SKIP (exit 2).
 */
import { NextRequest } from "next/server";
import { signActivityToken } from "../src/lib/discord-activity";
import { getSettings } from "../src/lib/settings";
import { DASH_SUPER_ADMIN_ID } from "../src/lib/discord-dash";
import { getPuniPool } from "../src/lib/puni-store-db";
import { GET as userListGET } from "../src/app/api/activity/user/recruitment/route";
import { GET as userDetailGET } from "../src/app/api/activity/user/recruitment/[id]/route";
import { POST as userApplyPOST } from "../src/app/api/activity/user/recruitment/[id]/apply/route";
import { GET as adminPostsGET, POST as adminPostsPOST } from "../src/app/api/activity/admin/recruitment/posts/route";
import { GET as adminAppsGET } from "../src/app/api/activity/admin/recruitment/applications/route";
import { POST as adminInterviewPOST } from "../src/app/api/activity/admin/recruitment/applications/[id]/interview/route";
import { POST as adminClosePOST } from "../src/app/api/activity/admin/recruitment/applications/[id]/close/route";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const A = "990000000000000201";
const B = "990000000000000202";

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
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function main() {
  if (!process.env.PUNI_STORE_DATABASE_URL) {
    console.log("SKIP: thiếu PUNI_STORE_DATABASE_URL — không kiểm được tuyển dụng.");
    process.exit(2);
  }
  const pool = getPuniPool();
  const s = await getSettings();
  const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
  const tokenA = signActivityToken({ id: A, name: "fixture_recruit_a" }, keyMat);
  const tokenB = signActivityToken({ id: B, name: "fixture_recruit_b" }, keyMat);
  const tokenAdmin = signActivityToken({ id: DASH_SUPER_ADMIN_ID, name: "super" }, keyMat);

  const postIds: string[] = [];
  try {
    /* 1. Cổng */
    const noSess = await userListGET(req("http://x/api/activity/user/recruitment"));
    check("1a user không phiên -> 401", noSess.status === 401, noSess.status);
    const userAsAdmin = await adminPostsGET(req("http://x/api/activity/admin/recruitment/posts", tokenA));
    check("1b user thường gọi route admin -> 403", userAsAdmin.status === 403, userAsAdmin.status);

    /* 2+3. Admin đăng bài có XSS + câu hỏi riêng */
    const dirty = `<h2>Mô tả công việc</h2><p onclick="alert(1)">Hỗ trợ khách <b>qua ticket</b></p><script>alert("xss")</script><ul><li>Ca tối</li></ul><a href="javascript:alert(1)">link xấu</a> <a href="https://example.com/job">link tốt</a>`;
    const createRes = await adminPostsPOST(reqPost("http://x/api/activity/admin/recruitment/posts", {
      title: "FIXTURE Tuyển nhân viên hỗ trợ",
      contentHtml: dirty,
      questions: [
        { label: "Họ tên", type: "text", required: true },
        { label: "Số năm kinh nghiệm", type: "text", required: false },
        { label: "Giới thiệu", type: "textarea", required: true },
      ],
      status: "OPEN",
    }, tokenAdmin));
    const createBody = await createRes.json();
    check("2a admin đăng bài -> 200", createRes.status === 200 && !!createBody.id, createRes.status);
    const postId = String(createBody.id || "");
    postIds.push(postId);

    const stored = await pool.query(`SELECT "contentHtml" FROM "RecruitmentPost" WHERE id = $1`, [postId]);
    const storedHtml = String(stored.rows[0]?.contentHtml ?? "");
    check("2b bản lưu không còn <script>", !/<script/i.test(storedHtml), storedHtml.slice(0, 120));
    check("2c bản lưu không còn onclick", !/onclick/i.test(storedHtml));
    check("2d bản lưu không còn javascript:", !/javascript:/i.test(storedHtml));
    check("2e định dạng cho phép còn nguyên", storedHtml.includes("<h2>") && storedHtml.includes("<b>") && storedHtml.includes("<li>") && storedHtml.includes("https://example.com/job"), storedHtml.slice(0, 200));

    /* User đọc bài */
    const listA = await (await userListGET(req("http://x/api/activity/user/recruitment", tokenA))).json();
    check("3a danh sách user thấy bài đang tuyển", (listA.posts as any[]).some((p) => p.id === postId && p.myStatus === null), JSON.stringify(listA).slice(0, 200));
    const detailA = await (await userDetailGET(req(`http://x/api/activity/user/recruitment/${postId}`, tokenA), ctx(postId))).json();
    check("3b chi tiết bài: nội dung đã sanitize + 3 câu hỏi", detailA.post?.questions?.length === 3 && !/<script/i.test(detailA.post?.contentHtml || ""), JSON.stringify(detailA).slice(0, 200));

    /* Nộp đơn: thiếu bắt buộc -> chặn */
    const missRes = await userApplyPOST(reqPost(`http://x/api/activity/user/recruitment/${postId}/apply`, { answers: { q1: "", gioi_thieu: "xin chào" } }, tokenA), ctx(postId));
    check("3c thiếu câu bắt buộc -> 400 missing_required", missRes.status === 400, missRes.status);

    /* Nộp đơn đúng (khoá lấy từ detail) */
    const qs = (detailA.post.questions as { key: string; label: string; required: boolean }[]);
    const answers: Record<string, string> = {};
    for (const q of qs) answers[q.key] = q.label === "Họ tên" ? "Fixture Nguyễn A" : q.label === "Giới thiệu" ? "Tôi làm hỗ trợ 2 năm" : "2";
    const applyRes = await userApplyPOST(reqPost(`http://x/api/activity/user/recruitment/${postId}/apply`, { answers, userId: B }, tokenA), ctx(postId));
    const applyBody = await applyRes.json();
    check("3d A nộp đơn -> ok", applyRes.status === 200 && applyBody.applied === true && applyBody.alreadyApplied === false, JSON.stringify(applyBody));
    const rowsA = await pool.query(`SELECT "userId" FROM "RecruitmentApplication" WHERE "postId" = $1`, [postId]);
    check("3e DB đúng 1 đơn và là của A (body gắn userId B bị bỏ qua)", rowsA.rowCount === 1 && rowsA.rows[0].userId === A, JSON.stringify(rowsA.rows));
    const againRes = await userApplyPOST(reqPost(`http://x/api/activity/user/recruitment/${postId}/apply`, { answers }, tokenA), ctx(postId));
    const againBody = await againRes.json();
    const rowsAfter = await pool.query(`SELECT COUNT(*)::int AS n FROM "RecruitmentApplication" WHERE "postId" = $1`, [postId]);
    check("3f nộp lại -> alreadyApplied, vẫn 1 đơn", againBody.alreadyApplied === true && rowsAfter.rows[0].n === 1, JSON.stringify(againBody));

    /* 4. Riêng tư của B */
    const detailB = await (await userDetailGET(req(`http://x/api/activity/user/recruitment/${postId}`, tokenB), ctx(postId))).json();
    check("4a B đọc bài -> myApplication null", detailB.post?.myApplication === null, JSON.stringify(detailB.post?.myApplication));
    const listB = await (await userListGET(req("http://x/api/activity/user/recruitment", tokenB))).json();
    check("4b danh sách của B không dính trạng thái đơn của A", (listB.posts as any[]).find((p) => p.id === postId)?.myStatus === null);
    const detailA2 = await (await userDetailGET(req(`http://x/api/activity/user/recruitment/${postId}`, tokenA), ctx(postId))).json();
    check("4c A xem lại thấy đơn của mình PENDING + câu trả lời", detailA2.post?.myApplication?.status === "PENDING" && detailA2.post?.myApplication?.answers?.some((x: any) => x.value === "Fixture Nguyễn A"));

    /* 5. Admin xem đơn + phỏng vấn */
    const appsRes = await adminAppsGET(req(`http://x/api/activity/admin/recruitment/applications?postId=${postId}`, tokenAdmin));
    const appsBody = await appsRes.json();
    const app = (appsBody.applications as any[])[0];
    check("5a admin thấy đơn của A kèm câu trả lời", !!app && app.userId === A && app.answers.length === 3, JSON.stringify(appsBody).slice(0, 200));
    const appId = String(app.id);

    const iv1 = await adminInterviewPOST(reqPost(`http://x/api/activity/admin/recruitment/applications/${appId}/interview`, {}, tokenAdmin), ctx(appId));
    const iv1Body = await iv1.json();
    check("5b bấm phỏng vấn -> queued", iv1.status === 200 && iv1Body.state === "queued", JSON.stringify(iv1Body));
    const jobRows = await pool.query(`SELECT status FROM "RecruitmentInterviewJob" WHERE "applicationId" = $1`, [appId]);
    check("5c đúng 1 job PENDING", jobRows.rowCount === 1 && jobRows.rows[0].status === "PENDING", JSON.stringify(jobRows.rows));
    const appAfterIv = await pool.query(`SELECT status FROM "RecruitmentApplication" WHERE id = $1`, [appId]);
    check("5d trạng thái đơn vẫn PENDING (bot chưa mở kênh)", appAfterIv.rows[0].status === "PENDING");
    await adminInterviewPOST(reqPost(`http://x/api/activity/admin/recruitment/applications/${appId}/interview`, {}, tokenAdmin), ctx(appId));
    const jobRows2 = await pool.query(`SELECT COUNT(*)::int AS n FROM "RecruitmentInterviewJob" WHERE "applicationId" = $1`, [appId]);
    check("5e bấm lại -> vẫn đúng 1 job", jobRows2.rows[0].n === 1);

    /* Giả lập bot mở kênh xong */
    await pool.query(`UPDATE "RecruitmentApplication" SET status = 'INTERVIEWING', "ticketChannelId" = 'chan-fixture-1', "ticketId" = 'ticket-fixture-1' WHERE id = $1`, [appId]);
    await pool.query(`UPDATE "RecruitmentInterviewJob" SET status = 'DONE', "channelId" = 'chan-fixture-1' WHERE "applicationId" = $1`, [appId]);
    const iv3 = await adminInterviewPOST(reqPost(`http://x/api/activity/admin/recruitment/applications/${appId}/interview`, {}, tokenAdmin), ctx(appId));
    const iv3Body = await iv3.json();
    check("5f đã có kênh -> already_interviewing", iv3Body.state === "already_interviewing", JSON.stringify(iv3Body));
    const detailA3 = await (await userDetailGET(req(`http://x/api/activity/user/recruitment/${postId}`, tokenA), ctx(postId))).json();
    check("5g user thấy INTERVIEWING + kênh", detailA3.post?.myApplication?.status === "INTERVIEWING" && detailA3.post?.myApplication?.ticketChannelId === "chan-fixture-1");

    /* 6. Đóng đơn */
    const closeRes = await adminClosePOST(reqPost(`http://x/api/activity/admin/recruitment/applications/${appId}/close`, {}, tokenAdmin), ctx(appId));
    check("6a admin đóng đơn -> ok", closeRes.status === 200, closeRes.status);
    const ivClosed = await adminInterviewPOST(reqPost(`http://x/api/activity/admin/recruitment/applications/${appId}/interview`, {}, tokenAdmin), ctx(appId));
    check("6b phỏng vấn đơn đã đóng -> 409", ivClosed.status === 409, ivClosed.status);

    /* 7. Đóng bài */
    const closePost = await adminPostsPOST(reqPost("http://x/api/activity/admin/recruitment/posts", {
      id: postId, title: "FIXTURE Tuyển nhân viên hỗ trợ", contentHtml: storedHtml, questions: [], status: "CLOSED",
    }, tokenAdmin));
    check("7a admin đóng bài -> ok", closePost.status === 200, closePost.status);
    const listAfter = await (await userListGET(req("http://x/api/activity/user/recruitment", tokenB))).json();
    check("7b bài đóng ẩn khỏi danh sách user", !(listAfter.posts as any[]).some((p) => p.id === postId));
    const detailBClosed = await userDetailGET(req(`http://x/api/activity/user/recruitment/${postId}`, tokenB), ctx(postId));
    check("7c người chưa nộp mở bài đã đóng -> 404", detailBClosed.status === 404, detailBClosed.status);
    const detailAClosed = await userDetailGET(req(`http://x/api/activity/user/recruitment/${postId}`, tokenA), ctx(postId));
    check("7d người đã nộp vẫn xem lại được bài + đơn", detailAClosed.status === 200, detailAClosed.status);

    /* 8. Form mặc định */
    const create2 = await adminPostsPOST(reqPost("http://x/api/activity/admin/recruitment/posts", {
      title: "FIXTURE Tuyển cộng tác viên", contentHtml: "<p>Nội dung</p>", questions: [], status: "OPEN",
    }, tokenAdmin));
    const post2Id = String((await create2.json()).id || "");
    postIds.push(post2Id);
    const detail2 = await (await userDetailGET(req(`http://x/api/activity/user/recruitment/${post2Id}`, tokenB), ctx(post2Id))).json();
    check("8a bài không đặt câu hỏi -> 4 câu mặc định", detail2.post?.questions?.length === 4, JSON.stringify(detail2.post?.questions));
    const qs2 = detail2.post.questions as { key: string; required: boolean }[];
    const answers2: Record<string, string> = {};
    for (const q of qs2) answers2[q.key] = "fixture";
    const apply2 = await userApplyPOST(reqPost(`http://x/api/activity/user/recruitment/${post2Id}/apply`, { answers: answers2 }, tokenB), ctx(post2Id));
    check("8b nộp theo form mặc định -> ok", apply2.status === 200, apply2.status);
  } finally {
    /* Dọn fixture sạch (kể cả khi fail) */
    for (const pid of postIds) {
      await pool.query(`DELETE FROM "RecruitmentInterviewJob" WHERE "applicationId" IN (SELECT id FROM "RecruitmentApplication" WHERE "postId" = $1)`, [pid]).catch(() => {});
      await pool.query(`DELETE FROM "RecruitmentApplication" WHERE "postId" = $1`, [pid]).catch(() => {});
      await pool.query(`DELETE FROM "RecruitmentPost" WHERE id = $1`, [pid]).catch(() => {});
    }
    await pool.end().catch(() => {});
  }

  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error("FAIL recruitment test (exception)", e);
  process.exit(1);
});
