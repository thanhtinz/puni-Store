import { getSettings, setSetting } from "./settings";

/**
 * Tiến trình ĐỒNG BỘ SubSavr cho trang Nhà cung cấp trên web
 * (Tín lệnh 2026-11-28: đồng bộ phải có thanh tiến trình đàng
 * hoàng, không chạy mù). Trạng thái sống trong MỘT setting
 * `subsavr_sync_progress` (JSON) — lõi đồng bộ ghi ở các mốc có
 * ý nghĩa (bắt đầu / biết tổng catalog / mỗi đợt ~25 sản phẩm /
 * hoàn tất), trang web đọc lại qua getActivitySubsavrConfig +
 * tự làm mới khi đang chạy. KHÔNG ghi từng sản phẩm.
 *
 * Chống chạy chồng: begin chỉ nhận khi không có phiên "running"
 * còn TƯƠI (bắt đầu trong vòng SYNC_STALE_MS) — phiên running
 * quá hạn đó coi là đã chết (tiến trình web sập giữa chừng) và
 * cho phiên mới đè lên, tránh khoá đồng bộ vĩnh viễn.
 */

export const SUBSAVR_SYNC_PROGRESS_KEY = "subsavr_sync_progress";
export const SYNC_STALE_MS = 15 * 60 * 1000;

export type SubsavrSyncStage = "start" | "catalog" | "items" | "finalize";

export interface SubsavrSyncResultSummary {
  total: number; created: number; updated: number; variants: number; deactivated: number;
}

export interface SubsavrSyncProgress {
  state: "running" | "done" | "error";
  stage: SubsavrSyncStage | "";
  processed: number;
  /** Tổng số sản phẩm nguồn; null = chưa lấy được catalog. */
  total: number | null;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  result: SubsavrSyncResultSummary | null;
}

export const SYNC_STAGE_LABEL: Record<string, string> = {
  start: "Đang khởi động",
  catalog: "Đã lấy catalog từ SubSavr",
  items: "Đang nhập sản phẩm",
  finalize: "Đang tắt các gói đã biến mất khỏi nguồn",
};

/** Parse JSON thô trong setting -> cấu trúc tiến trình; dữ liệu
 *  hỏng/thiếu trường thì trả null (trang coi như chưa đồng bộ
 *  bằng đường có tiến trình lần nào). Hàm THUẦN — test được. */
export function parseSyncProgress(raw: string | null | undefined): SubsavrSyncProgress | null {
  if (!raw) return null;
  let v: any;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!v || typeof v !== "object") return null;
  if (v.state !== "running" && v.state !== "done" && v.state !== "error") return null;
  const num = (x: unknown, dflt: number) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) : dflt);
  const result = v.result && typeof v.result === "object"
    ? {
        total: num(v.result.total, 0), created: num(v.result.created, 0), updated: num(v.result.updated, 0),
        variants: num(v.result.variants, 0), deactivated: num(v.result.deactivated, 0),
      }
    : null;
  return {
    state: v.state,
    stage: ["start", "catalog", "items", "finalize"].includes(v.stage) ? v.stage : "",
    processed: num(v.processed, 0),
    total: v.total === null || v.total === undefined ? null : num(v.total, 0),
    startedAt: typeof v.startedAt === "string" ? v.startedAt : "",
    finishedAt: typeof v.finishedAt === "string" ? v.finishedAt : null,
    error: typeof v.error === "string" ? v.error : null,
    result,
  };
}

/** Phiên running còn TƯƠI (chưa quá hạn stale) hay không — căn
 *  cứ khoá chạy chồng. Hàm thuần theo mốc thời gian truyền vào. */
export function isSyncRunningFresh(p: SubsavrSyncProgress | null, nowMs: number): boolean {
  if (!p || p.state !== "running") return false;
  const started = Date.parse(p.startedAt);
  if (!Number.isFinite(started)) return true; // mốc hỏng: coi như đang chạy, không cho đè
  return nowMs - started < SYNC_STALE_MS;
}

/** % hoàn thành 0–100; chưa biết tổng (đang lấy catalog) -> null
 *  để UI hiện thanh vô định. */
export function syncPercent(p: SubsavrSyncProgress): number | null {
  if (p.state === "done") return 100;
  if (!p.total || p.total <= 0) return null;
  return Math.min(100, Math.floor((p.processed / p.total) * 100));
}

export async function getSyncProgress(): Promise<SubsavrSyncProgress | null> {
  const s = await getSettings();
  return parseSyncProgress(s[SUBSAVR_SYNC_PROGRESS_KEY]);
}

export async function writeSyncProgress(p: SubsavrSyncProgress): Promise<void> {
  await setSetting(SUBSAVR_SYNC_PROGRESS_KEY, JSON.stringify(p));
}
