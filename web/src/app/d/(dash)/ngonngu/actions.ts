"use server";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { beginDashJob, type JobStartResult } from "@/lib/dash-jobs";
import { runFxRefreshJob, runTranslateAllJob } from "@/lib/dash-job-tasks";

/**
 * Nút tác vụ dài của trang Ngôn ngữ & Tiền tệ chạy qua JOB NỀN
 * (Tín lệnh 2026-12-02 20:41 — bấm là phải thấy thanh tiến
 * trình): action chỉ kiểm phiên + audit + begin job rồi TRẢ
 * jobId; thân việc chạy nền (lib/dash-job-tasks), client poll
 * tiến trình qua JobButton. Đang có job cùng loại chạy -> bám
 * vào job đó, không tạo phiên thứ hai.
 */

async function startJob(kind: string, runner: (jobId: number) => Promise<void>, auditDetail: string): Promise<JobStartResult> {
  const session = await requireDashSession();
  if (!session.isSuper) return { ok: false, error: "Trang này chỉ dành cho chủ shop." };
  const { job, attached } = await beginDashJob(kind, session.discordId);
  await dashAudit(session, attached ? "dash.job.attach" : "dash.job.start", "system", String(job.id),
    `${auditDetail}${attached ? " — bám vào phiên đang chạy" : ""} (job #${job.id})`);
  if (!attached) void runner(job.id);
  return { ok: true, jobId: job.id, attached };
}

/** Dịch toàn bộ nội dung động còn thiếu (AI dịch 1 lần, lưu DB —
 *  chạy lại khi không có gì đổi thì không tốn token). Tiến trình
 *  theo đơn vị mục × ngôn ngữ. */
export async function startTranslateAllJobAction(): Promise<JobStartResult> {
  return startJob("translate_all", runTranslateAllJob, "Bắt đầu job dịch tất cả nội dung");
}

/** Ép lấy lại tỉ giá ngay (bình thường hệ tự làm mới lười mỗi giờ). */
export async function startFxRefreshJobAction(): Promise<JobStartResult> {
  return startJob("fx_refresh", runFxRefreshJob, "Bắt đầu job cập nhật tỉ giá");
}
