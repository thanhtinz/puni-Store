import { prisma } from "./db";

/**
 * CƠ CHẾ JOB NỀN CHUNG cho dashboard /tinklh (Tín lệnh
 * 2026-12-02 20:41: "khi bấm mấy nút đồng bộ hay dịch hay gì đó,
 * hệ thống phải có thanh tiến trình để biết nó hoạt động hay
 * không" — đây là LUẬT CHUNG cho mọi nút tác vụ dài, sau sự cố
 * nút Kiểm tra kết nối PayMeGate chạy thành công mà giao diện im
 * lặng khiến Tín tưởng hỏng).
 *
 * Mẫu dùng (theo đúng tiền lệ đồng bộ SubSavr có tiến trình):
 *  - Action bắt đầu: beginDashJob(kind, actor) -> { job,
 *    attached }. Đang có job cùng kind RUNNING còn tươi -> bám
 *    vào job đó (attached=true), KHÔNG tạo phiên thứ hai.
 *  - Thân việc chạy NỀN trong tiến trình web qua executeDashJob
 *    (action trả lời ngay với jobId; client poll tiến trình).
 *  - Runner báo mốc qua report(processed/total/message); xong
 *    trả chuỗi tóm tắt -> job done + result; ném lỗi -> job
 *    failed + error NGUYÊN VĂN (không nuốt, không rút gọn).
 *  - Client: component JobButton (app/d/(dash)/job-button.tsx)
 *    poll GET /api/dash/jobs?id= mỗi 1,5 giây, hiện thanh % +
 *    số đếm + dòng trạng thái, kết quả cuối hiện TẠI CHỖ (không
 *    qua cầu nối flash ?msg= nữa — tránh trần 500 ký tự nuốt
 *    thông báo như sự cố 2026-12-02).
 *
 * Job running quá DASH_JOB_STALE_MS mà chưa xong coi là ĐÃ TREO
 * (tiến trình web khởi động lại giữa chừng...): begin mới đánh
 * dấu job cũ failed rồi mở phiên mới — không khoá nút vĩnh viễn.
 */

export const DASH_JOB_STALE_MS = 15 * 60 * 1000;

export type DashJobStatus = "running" | "done" | "failed";

export interface DashJobView {
  id: number;
  kind: string;
  status: DashJobStatus;
  processed: number;
  /** Tổng số mục; null = chưa biết tổng (thanh vô định). */
  total: number | null;
  message: string;
  result: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export type JobStartResult =
  | { ok: true; jobId: number; attached: boolean }
  | { ok: false; error: string };

export type JobReporter = (patch: {
  processed?: number;
  total?: number | null;
  message?: string;
}) => Promise<void>;

/** % hoàn thành 0–100; done = 100; chưa biết tổng -> null (UI
 *  hiện thanh vô định). Hàm THUẦN — test được. */
export function dashJobPercent(j: {
  status: string;
  processed: number;
  total: number | null;
}): number | null {
  if (j.status === "done") return 100;
  if (!j.total || j.total <= 0) return null;
  return Math.min(100, Math.floor((j.processed / j.total) * 100));
}

/** Job running còn TƯƠI (chưa quá hạn stale) hay không — căn cứ
 *  chống chạy chồng. Hàm thuần theo mốc thời gian truyền vào. */
export function isDashJobRunningFresh(
  j: { status: string; startedAt: string | Date } | null,
  nowMs: number,
): boolean {
  if (!j || j.status !== "running") return false;
  const started = j.startedAt instanceof Date ? j.startedAt.getTime() : Date.parse(j.startedAt);
  if (!Number.isFinite(started)) return true; // mốc hỏng: coi như đang chạy, không cho đè
  return nowMs - started < DASH_JOB_STALE_MS;
}

type DashJobRow = {
  id: number;
  kind: string;
  status: string;
  processed: number;
  total: number | null;
  message: string;
  result: string | null;
  error: string | null;
  startedAt: Date;
  finishedAt: Date | null;
};

export function toDashJobView(r: DashJobRow): DashJobView {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status === "done" || r.status === "failed" ? r.status : "running",
    processed: r.processed,
    total: r.total,
    message: r.message,
    result: r.result,
    error: r.error,
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
  };
}

export async function getDashJobById(id: number): Promise<DashJobView | null> {
  if (!Number.isFinite(id) || id <= 0) return null;
  const row = await prisma.dashJob.findUnique({ where: { id } });
  return row ? toDashJobView(row) : null;
}

/** Job MỚI NHẤT của một kind (đang chạy hoặc đã xong gần nhất) —
 *  trang render kèm nút để mở trang ra là thấy phiên đang chạy /
 *  kết quả phiên trước ngay, không mất dấu. */
export async function getLatestDashJob(kind: string): Promise<DashJobView | null> {
  const row = await prisma.dashJob.findFirst({
    where: { kind },
    orderBy: { startedAt: "desc" },
  });
  return row ? toDashJobView(row) : null;
}

/**
 * Mở phiên job: đang có job cùng kind running còn tươi -> bám
 * vào (attached=true, caller KHÔNG chạy thân việc lần hai). Job
 * running đã treo (quá stale) -> đánh dấu failed rồi mở mới.
 */
export async function beginDashJob(
  kind: string,
  createdBy: string,
): Promise<{ job: DashJobView; attached: boolean }> {
  const latest = await prisma.dashJob.findFirst({
    where: { kind, status: "running" },
    orderBy: { startedAt: "desc" },
  });
  if (latest) {
    if (isDashJobRunningFresh(latest, Date.now())) {
      return { job: toDashJobView(latest), attached: true };
    }
    await prisma.dashJob.update({
      where: { id: latest.id },
      data: {
        status: "failed",
        finishedAt: new Date(),
        error:
          "Phiên chạy quá lâu không có dấu hiệu sống (tiến trình web có thể đã khởi động lại giữa chừng) — đã đóng để mở phiên mới.",
      },
    });
  }
  const row = await prisma.dashJob.create({
    data: { kind, status: "running", createdBy: createdBy.slice(0, 40) },
  });
  return { job: toDashJobView(row), attached: false };
}

/** Ghi một mốc tiến trình. Lỗi ghi mốc KHÔNG được làm sập thân
 *  việc (nuốt lỗi ở đây — mốc sau ghi lại được). */
export async function reportDashJob(
  id: number,
  patch: { processed?: number; total?: number | null; message?: string },
): Promise<void> {
  try {
    await prisma.dashJob.update({
      where: { id },
      data: {
        ...(patch.processed !== undefined ? { processed: Math.max(0, Math.floor(patch.processed)) } : {}),
        ...(patch.total !== undefined ? { total: patch.total === null ? null : Math.max(0, Math.floor(patch.total)) } : {}),
        ...(patch.message !== undefined ? { message: patch.message.slice(0, 300) } : {}),
      },
    });
  } catch {
    /* mốc tiến trình trượt một nhịp không sao — nhịp sau ghi lại */
  }
}

export async function completeDashJob(id: number, result: string): Promise<void> {
  await prisma.dashJob.update({
    where: { id },
    data: { status: "done", result, error: null, finishedAt: new Date() },
  });
}

export async function failDashJob(id: number, error: string): Promise<void> {
  await prisma.dashJob.update({
    where: { id },
    data: { status: "failed", error: error.slice(0, 2000), finishedAt: new Date() },
  });
}

/**
 * Chạy thân việc của job: runner báo mốc qua `report`, TRẢ
 * chuỗi tóm tắt khi xong (-> done + result) hoặc NÉM lỗi (->
 * failed + error nguyên văn). Hàm này KHÔNG ném ra ngoài — nó
 * chạy nền sau khi action đã trả jobId cho client.
 */
export async function executeDashJob(
  jobId: number,
  runner: (report: JobReporter) => Promise<string>,
): Promise<void> {
  const report: JobReporter = (patch) => reportDashJob(jobId, patch);
  try {
    const result = await runner(report);
    await completeDashJob(jobId, result);
  } catch (e) {
    await failDashJob(jobId, e instanceof Error ? e.message : String(e)).catch(() => {});
  }
}
