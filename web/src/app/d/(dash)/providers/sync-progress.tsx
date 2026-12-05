"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { SubsavrSyncProgress } from "@/lib/subsavr-progress";

/* Thanh TIẾN TRÌNH đồng bộ SubSavr trên trang Nhà cung cấp
 * (Tín lệnh 2026-11-28). Dữ liệu tiến trình do server render từ
 * setting subsavr_sync_progress (lib/subsavr-progress); khi
 * phiên đang chạy còn tươi, component này tự thăm dò bằng
 * router.refresh() mỗi 1,5 giây để server đọc lại tiến trình.
 * Phát hiện chuyển running -> done/error thì bắn TOAST CHUẨN
 * của dashboard bằng cách thay ?msg=/?err= trên URL (DashFlash
 * đọc useSearchParams — cùng cơ chế thông báo sau lưu sẵn có):
 * done kèm tóm tắt số sản phẩm/gói, error kèm lý do.
 *
 * Chỉ import TYPE từ lib/subsavr-progress (import giá trị sẽ kéo
 * chuỗi settings -> db vào bundle client); nhãn giai đoạn + mốc
 * stale chép tại chỗ như tiền lệ flash.tsx. */
const STAGE_LABEL: Record<string, string> = {
  start: "Đang khởi động",
  catalog: "Đã lấy catalog từ SubSavr",
  items: "Đang nhập sản phẩm",
  finalize: "Đang tắt các gói đã biến mất khỏi nguồn",
};
const STALE_MS = 15 * 60 * 1000;
const POLL_MS = 1500;

function percent(p: SubsavrSyncProgress): number | null {
  if (p.state === "done") return 100;
  if (!p.total || p.total <= 0) return null;
  return Math.min(100, Math.floor((p.processed / p.total) * 100));
}

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

export function SyncProgressPanel({ progress, polling }: { progress: SubsavrSyncProgress | null; polling: boolean }) {
  const router = useRouter();
  const prevState = useRef<string | null>(null);
  const toasted = useRef(false);

  // Thăm dò khi đang chạy: refresh để server render lại tiến trình.
  useEffect(() => {
    if (!polling || progress?.state !== "running") return;
    const t = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [polling, progress?.state, router]);

  // Chuyển trạng thái running -> done/error ngay trong phiên xem
  // này: bắn toast chuẩn qua ?msg=/?err= (đúng một lần mỗi phiên).
  // Đồng bộ quá nhanh (xong trước khi trang kịp thấy running) vẫn
  // phải có toast tóm tắt: trạng thái kết thúc trong 90 giây gần
  // nhất khi trang mở cũng được tính.
  useEffect(() => {
    const prev = prevState.current;
    prevState.current = progress?.state ?? null;
    if (!progress || toasted.current) return;
    const justFinished =
      progress.finishedAt !== null && Date.now() - Date.parse(progress.finishedAt) < 90_000;
    if (prev !== "running" && !justFinished) return;
    if (progress.state === "done" && progress.result) {
      toasted.current = true;
      const r = progress.result;
      const text = `Đồng bộ SubSavr xong: ${r.total} sản phẩm, ${r.variants} gói — tạo mới ${r.created}, cập nhật ${r.updated}, tắt ${r.deactivated} gói.`;
      router.replace(`/providers?msg=${encodeURIComponent(text)}`, { scroll: false });
    } else if (progress.state === "error") {
      toasted.current = true;
      router.replace(`/providers?err=${encodeURIComponent(progress.error || "Đồng bộ SubSavr lỗi.")}`, { scroll: false });
    }
  }, [progress, router]);

  if (!progress) return null;
  const pct = percent(progress);
  const stale = progress.state === "running" && Date.now() - Date.parse(progress.startedAt) > STALE_MS;

  if (progress.state === "running") {
    return (
      <div className="mt-4 rounded-[10px] bg-[#f5f9ff] p-3 ring-1 ring-[#d7e4fd]" role="status" aria-label="Tiến trình đồng bộ SubSavr">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
          <span className="font-bold text-slate-700">
            {stale ? "Phiên đồng bộ có vẻ đã treo" : `Đang đồng bộ — ${STAGE_LABEL[progress.stage] || "Đang xử lý"}`}
          </span>
          <span className="font-semibold text-slate-500">
            {progress.total !== null ? `${progress.processed}/${progress.total} sản phẩm` : "Đang lấy catalog…"}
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
            ? "Phiên này bắt đầu quá lâu mà chưa xong — có thể tiến trình web đã khởi động lại giữa chừng. Bấm “Đồng bộ ngay” để chạy lại."
            : `Bắt đầu lúc ${fmtTime(progress.startedAt)} — trang tự cập nhật tiến trình, đừng bấm đồng bộ hai lần.`}
        </p>
      </div>
    );
  }

  if (progress.state === "done" && progress.result) {
    const r = progress.result;
    return (
      <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-[13px] font-semibold text-emerald-700 ring-1 ring-emerald-200" role="status">
        Đồng bộ gần nhất xong lúc {fmtTime(progress.finishedAt)}: {r.total} sản phẩm, {r.variants} gói — tạo mới {r.created}, cập nhật {r.updated}, tắt {r.deactivated} gói.
      </p>
    );
  }

  if (progress.state === "error") {
    return (
      <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-[13px] font-semibold text-rose-700 ring-1 ring-rose-200" role="alert">
        Đồng bộ gần nhất lỗi lúc {fmtTime(progress.finishedAt)}: {progress.error || "Không rõ lý do."}
      </p>
    );
  }

  return null;
}
