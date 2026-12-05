import "./test-bootstrap";
/* Test cơ chế JOB NỀN dashboard (lib/dash-jobs — Tín lệnh
 * 2026-12-02 20:41: nút tác vụ dài phải có thanh tiến trình):
 * hàm thuần (% + stale) + vòng đời job trên DB test: begin ->
 * chống chạy chồng (bám phiên đang chạy) -> báo mốc -> done;
 * lỗi -> failed giữ lỗi nguyên văn; phiên treo quá stale ->
 * begin mới đóng phiên cũ rồi mở phiên mới. */
import { prisma } from "../src/lib/db";
import {
  DASH_JOB_STALE_MS, beginDashJob, completeDashJob, dashJobPercent, executeDashJob,
  failDashJob, getDashJobById, getLatestDashJob, isDashJobRunningFresh, reportDashJob,
} from "../src/lib/dash-jobs";

let pass = 0, fail = 0;
function ok(cond: boolean, name: string) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name); }
}
function eq(a: unknown, b: unknown, name: string) {
  ok(a === b, `${name} (got=${JSON.stringify(a)} want=${JSON.stringify(b)})`);
}

const KIND = "test_job_kind";

async function main() {
  // ---- Hàm thuần: % ----
  eq(dashJobPercent({ status: "done", processed: 3, total: 10 }), 100, "done luôn 100%");
  eq(dashJobPercent({ status: "running", processed: 320, total: 1689 }), 18, "% làm tròn xuống 320/1689");
  eq(dashJobPercent({ status: "running", processed: 0, total: null }), null, "chưa biết tổng -> null (vô định)");
  eq(dashJobPercent({ status: "running", processed: 50, total: 0 }), null, "tổng 0 -> null");
  eq(dashJobPercent({ status: "running", processed: 2000, total: 1689 }), 100, "% kẹp trần 100");

  // ---- Hàm thuần: phiên tươi/treo ----
  const now = Date.now();
  ok(isDashJobRunningFresh({ status: "running", startedAt: new Date(now - 1000).toISOString() }, now), "running mới -> tươi");
  ok(!isDashJobRunningFresh({ status: "running", startedAt: new Date(now - DASH_JOB_STALE_MS - 1000).toISOString() }, now), "running quá stale -> treo");
  ok(!isDashJobRunningFresh({ status: "done", startedAt: new Date(now - 1000).toISOString() }, now), "done -> không tính đang chạy");
  ok(!isDashJobRunningFresh(null, now), "null -> không chạy");

  // ---- Vòng đời trên DB test ----
  await prisma.dashJob.deleteMany({ where: { kind: KIND } });

  const first = await beginDashJob(KIND, "tester");
  eq(first.attached, false, "begin đầu: tạo mới");
  eq(first.job.status, "running", "job mới ở trạng thái running");

  const dup = await beginDashJob(KIND, "tester");
  eq(dup.attached, true, "begin khi đang chạy: bám vào (chống trùng)");
  eq(dup.job.id, first.job.id, "bám đúng job đang chạy");

  await reportDashJob(first.job.id, { processed: 320, total: 1689, message: "Đang nhập sản phẩm" });
  const mid = await getDashJobById(first.job.id);
  eq(mid?.processed, 320, "mốc processed ghi được");
  eq(mid?.total, 1689, "mốc total ghi được");
  eq(mid?.message, "Đang nhập sản phẩm", "mốc message ghi được");
  eq(mid ? dashJobPercent(mid) : null, 18, "% từ bản ghi thật");

  await completeDashJob(first.job.id, "Xong: 1689 mục.");
  const done = await getDashJobById(first.job.id);
  eq(done?.status, "done", "complete -> done");
  eq(done?.result, "Xong: 1689 mục.", "result lưu nguyên văn");
  ok(!!done?.finishedAt, "done có finishedAt");

  const second = await beginDashJob(KIND, "tester");
  eq(second.attached, false, "job trước đã xong -> begin tạo phiên mới");
  ok(second.job.id !== first.job.id, "phiên mới có id khác");

  // executeDashJob: runner trả tóm tắt -> done; runner ném -> failed nguyên văn
  await executeDashJob(second.job.id, async (report) => {
    await report({ processed: 5, total: 5, message: "Đang làm…" });
    return "Tóm tắt từ runner.";
  });
  const ran = await getDashJobById(second.job.id);
  eq(ran?.status, "done", "executeDashJob -> done");
  eq(ran?.result, "Tóm tắt từ runner.", "executeDashJob lưu tóm tắt của runner");

  const third = await beginDashJob(KIND, "tester");
  await executeDashJob(third.job.id, async () => {
    throw new Error("Lỗi gốc từ nhà cung cấp: HTTP 401 xyz");
  });
  const failed = await getDashJobById(third.job.id);
  eq(failed?.status, "failed", "runner ném lỗi -> failed");
  eq(failed?.error, "Lỗi gốc từ nhà cung cấp: HTTP 401 xyz", "lỗi giữ NGUYÊN VĂN");

  await failDashJob(third.job.id, "lỗi ghi tay");
  eq((await getDashJobById(third.job.id))?.error, "lỗi ghi tay", "failDashJob ghi lỗi");

  // Phiên treo: ép startedAt về quá khứ xa -> begin đóng phiên cũ, mở mới
  const fourth = await beginDashJob(KIND, "tester");
  await prisma.dashJob.update({
    where: { id: fourth.job.id },
    data: { startedAt: new Date(Date.now() - DASH_JOB_STALE_MS - 60_000) },
  });
  const fifth = await beginDashJob(KIND, "tester");
  eq(fifth.attached, false, "phiên cũ treo -> begin mở phiên mới");
  const staleRow = await getDashJobById(fourth.job.id);
  eq(staleRow?.status, "failed", "phiên treo bị đóng failed");
  ok((staleRow?.error || "").includes("quá lâu"), "phiên treo có lời giải thích");

  const latest = await getLatestDashJob(KIND);
  eq(latest?.id, fifth.job.id, "getLatestDashJob trả phiên mới nhất");

  await prisma.dashJob.deleteMany({ where: { kind: KIND } });
  await prisma.$disconnect();
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
