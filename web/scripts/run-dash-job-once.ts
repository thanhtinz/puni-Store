/**
 * Chạy THẬT một job nền dashboard từ dòng lệnh (cùng lõi
 * lib/dash-jobs + lib/dash-job-tasks mà nút trên /tinklh dùng —
 * không phải bản sao): begin job, chạy thân việc, đồng thời thăm
 * dò bản ghi mỗi 2 giây và IN các mốc tiến trình (processed/
 * total/%/message) ra màn hình cho tới khi done/failed.
 *
 * Dùng để kiểm chứng cơ chế tiến trình trên production + vận
 * hành khi cần chạy job ngoài giờ. Chạy trong thư mục app với
 * .env của môi trường đích:
 *   npx tsx scripts/run-dash-job-once.ts <kind>
 * kind thuộc: translate_all | fx_refresh | paymegate_test |
 * bot_test | chat_ai_test (xem DASH_JOB_RUNNERS).
 */
import { prisma } from "../src/lib/db";
import { beginDashJob, dashJobPercent, getDashJobById } from "../src/lib/dash-jobs";
import { DASH_JOB_RUNNERS } from "../src/lib/dash-job-tasks";

async function main() {
  const kind = String(process.argv[2] || "").trim();
  const runner = DASH_JOB_RUNNERS[kind];
  if (!runner) {
    console.error(`Kind không hợp lệ: "${kind}". Chọn một trong: ${Object.keys(DASH_JOB_RUNNERS).join(", ")}`);
    process.exit(2);
  }
  const { job, attached } = await beginDashJob(kind, "ops-script");
  console.log(`JOB #${job.id} kind=${kind} attached=${attached} startedAt=${job.startedAt}`);
  if (attached) {
    console.log("Đang có phiên cùng loại đang chạy — bám theo phiên đó, không chạy thân việc lần hai.");
  } else {
    void runner(job.id);
  }
  let lastLine = "";
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    const cur = await getDashJobById(job.id);
    if (!cur) {
      console.log("Không đọc lại được bản ghi job — dừng thăm dò.");
      break;
    }
    const pct = dashJobPercent(cur);
    const line = `[${new Date().toLocaleTimeString("vi-VN")}] status=${cur.status} processed=${cur.processed} total=${cur.total ?? "?"} pct=${pct ?? "—"} msg="${cur.message}"`;
    if (line !== lastLine) {
      console.log(line);
      lastLine = line;
    }
    if (cur.status === "done") {
      console.log(`DONE: ${cur.result}`);
      break;
    }
    if (cur.status === "failed") {
      console.log(`FAILED: ${cur.error}`);
      process.exitCode = 1;
      break;
    }
  }
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
