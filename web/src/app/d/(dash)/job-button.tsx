"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { DashJobView, JobStartResult } from "@/lib/dash-jobs";

/**
 * NÚT TÁC VỤ DÀI CÓ THANH TIẾN TRÌNH — client của cơ chế job
 * nền dashboard (lib/dash-jobs; Tín lệnh 2026-12-02 20:41: bấm
 * nút đồng bộ/dịch/kiểm tra là phải THẤY hệ thống đang chạy).
 *
 * Hành vi:
 *  - Bấm nút -> gọi server action `start` (begin job ở server,
 *    thân việc chạy nền) -> nút KHOÁ + spinner, hiện panel tiến
 *    trình: thanh % + số đếm đã xử lý/tổng + dòng trạng thái.
 *  - Poll GET /api/dash/jobs?id= mỗi 1,5 giây tới khi job xong;
 *    XONG -> panel xanh hiện kết quả tóm tắt TẠI CHỖ + refresh
 *    trang một lần để số liệu server-render (độ phủ dịch, bảng
 *    tỉ giá...) cập nhật; LỖI -> panel đỏ hiện lỗi NGUYÊN VĂN.
 *    Không qua cầu nối flash ?msg= (trần 500 ký tự từng nuốt
 *    thông báo kiểm tra PayMeGate, sự cố 2026-12-02).
 *  - Server đang có job cùng loại chạy -> start trả attached,
 *    nút bám vào job đó thay vì tạo phiên mới.
 *  - initialJob (server render job mới nhất của loại này): mở
 *    trang ra là thấy ngay phiên đang chạy (tự poll tiếp) hoặc
 *    kết quả phiên gần nhất — không reload mất dấu.
 *  - Job running quá 15 phút = coi như treo: panel cảnh báo và
 *    nút mở khoá để bấm chạy phiên mới (server cũng tự đóng
 *    phiên treo khi begin phiên mới).
 *
 * Chỉ import TYPE từ lib/dash-jobs (import giá trị sẽ kéo prisma
 * vào bundle client); hàm % + mốc stale chép tại chỗ như tiền lệ
 * sync-progress.tsx.
 */
const POLL_MS = 1500;
const STALE_MS = 15 * 60 * 1000;

function percent(j: DashJobView): number | null {
  if (j.status === "done") return 100;
  if (!j.total || j.total <= 0) return null;
  return Math.min(100, Math.floor((j.processed / j.total) * 100));
}

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M22 12a10 10 0 0 0-10-10v3a7 7 0 0 1 7 7h3z" fill="currentColor" />
    </svg>
  );
}

export function JobButton({
  label,
  start,
  initialJob = null,
  primary = false,
}: {
  label: string;
  start: () => Promise<JobStartResult>;
  initialJob?: DashJobView | null;
  primary?: boolean;
}) {
  const router = useRouter();
  const [job, setJob] = useState<DashJobView | null>(initialJob);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const refreshedFor = useRef<number | null>(null);

  const running = job?.status === "running";
  const stale = running && job !== null && Date.now() - Date.parse(job.startedAt) > STALE_MS;
  const busy = starting || (running && !stale);

  // Poll khi job đang chạy.
  useEffect(() => {
    if (!job || job.status !== "running") return;
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch(`/api/dash/jobs?id=${job.id}`, { headers: { Accept: "application/json" } });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; job?: DashJobView } | null;
        if (alive && data?.ok && data.job) setJob(data.job);
      } catch {
        /* trượt một nhịp poll không sao — nhịp sau thử lại */
      }
    };
    const t = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [job?.id, job?.status]);

  // Job vừa xong trong phiên xem này -> refresh số liệu trang 1 lần.
  useEffect(() => {
    if (job && job.status === "done" && refreshedFor.current !== job.id) {
      refreshedFor.current = job.id;
      router.refresh();
    }
  }, [job, router]);

  const onClick = async () => {
    if (busy) return;
    setStarting(true);
    setStartError(null);
    try {
      const r = await start();
      if (!r.ok) {
        setStartError(r.error);
        return;
      }
      const res = await fetch(`/api/dash/jobs?id=${r.jobId}`, { headers: { Accept: "application/json" } });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; job?: DashJobView } | null;
      if (data?.ok && data.job) {
        setJob(data.job);
      } else {
        // Chưa đọc được bản ghi ngay: dựng khung running tối thiểu
        // để poll ở effect phía trên bám vào theo id.
        setJob({
          id: r.jobId, kind: "", status: "running", processed: 0, total: null,
          message: r.attached ? "Đang bám theo phiên đang chạy…" : "Đã bắt đầu — đang chờ tiến trình…",
          result: null, error: null, startedAt: new Date().toISOString(), finishedAt: null,
        });
      }
    } catch (e) {
      setStartError(e instanceof Error ? e.message : "Không bắt đầu được tác vụ.");
    } finally {
      setStarting(false);
    }
  };

  const pct = job ? percent(job) : null;
  const btnCls = primary ? "btn pri" : "btn ghost sm";

  return (
    <div>
      <button type="button" onClick={onClick} disabled={busy} className={btnCls}>
        {busy ? <Spinner /> : null}
        {starting ? "Đang bắt đầu…" : running ? (stale ? `${label} (chạy lại)` : "Đang chạy…") : label}
      </button>

      {startError && (
        <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[13px] font-semibold text-rose-700 ring-1 ring-rose-200" role="alert">
          Không bắt đầu được: {startError}
        </p>
      )}

      {job?.status === "running" && (
        <div className="mt-3 rounded-[10px] bg-[#f5f9ff] p-3 ring-1 ring-[#d7e4fd]" role="status" aria-label="Tiến trình tác vụ">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
            <span className="font-bold text-slate-700">
              {stale ? "Phiên chạy có vẻ đã treo" : job.message || "Đang chạy…"}
            </span>
            <span className="font-semibold text-slate-500">
              {job.total !== null ? `${job.processed}/${job.total}` : "Đang xử lý…"}
              {pct !== null ? ` · ${pct}%` : ""}
            </span>
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
            {pct !== null ? (
              <div className="h-full rounded-full bg-[#2563eb] transition-all duration-500" style={{ width: `${pct}%` }} />
            ) : (
              <div className="h-full w-full animate-pulse rounded-full bg-[#93b4f5]" />
            )}
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            {stale
              ? "Phiên này bắt đầu quá lâu mà chưa xong — có thể tiến trình web đã khởi động lại giữa chừng. Bấm nút phía trên để chạy phiên mới."
              : `Bắt đầu lúc ${fmtTime(job.startedAt)} — trang tự cập nhật tiến trình, đừng bấm hai lần.`}
          </p>
        </div>
      )}

      {job?.status === "done" && (
        <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-[13px] font-semibold text-emerald-700 ring-1 ring-emerald-200" role="status">
          Xong lúc {fmtTime(job.finishedAt)}: {job.result || "Đã hoàn thành."}
        </p>
      )}

      {job?.status === "failed" && (
        <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[13px] font-semibold text-rose-700 ring-1 ring-rose-200" role="alert">
          Lỗi lúc {fmtTime(job.finishedAt)}: {job.error || "Không rõ lý do."}
        </p>
      )}
    </div>
  );
}
