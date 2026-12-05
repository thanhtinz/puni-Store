"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Tab ĐÁNH GIÁ NHÂN VIÊN trong Mini App admin — khu Bot Puni
 * Store (Tín lệnh 2026-11-30): khách đánh giá ẨN DANH trong app
 * /user; tại đây admin chỉ thấy điểm trung bình + số lượt theo
 * từng nhân viên và danh sách nhận xét (sao, nội dung, thời gian,
 * nhân viên được đánh giá). KHÔNG có thông tin người gửi ở bất
 * kỳ đâu — bảng dữ liệu không lưu định danh người gửi.
 * Dữ liệu qua /api/activity/admin/puni-store/staff-ratings.
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

interface StaffSummary {
  staffId: string; staffName: string; name: string; avatarUrl: string;
  count: number; avgStars: number;
}
interface RatingRow {
  id: string; staffId: string; staffName: string;
  stars: number; comment: string | null; createdAt: string;
}

const card = "rounded-2xl border border-[#E7ECF3] bg-white p-4 shadow-[0_2px_10px_rgba(16,24,40,0.04)]";
const btnGhost = "rounded-lg bg-slate-100 px-3 py-2 text-[13px] font-bold text-slate-700 disabled:opacity-50";

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("vi-VN", { hour12: false });
  } catch {
    return iso;
  }
}

function Stars({ n, size = 13 }: { n: number; size?: number }) {
  return (
    <span className="whitespace-nowrap leading-none" aria-label={`${n}/5 sao`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} style={{ fontSize: size, color: i <= Math.round(n) ? "#F5A623" : "#D8E0EC" }}>★</span>
      ))}
    </span>
  );
}

export default function StaffRatingsTab({ api, notify }: { api: Api; notify: (t: string, e?: boolean) => void }) {
  const [summary, setSummary] = useState<StaffSummary[]>([]);
  const [rows, setRows] = useState<RatingRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [staffFilter, setStaffFilter] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (p: number, filter: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(p) });
      if (filter) qs.set("staffId", filter);
      const d = await api(`/api/activity/admin/puni-store/staff-ratings?${qs.toString()}`);
      if (!d.ok) throw new Error(d.error || "Không tải được danh sách đánh giá.");
      setSummary(d.summary as StaffSummary[]);
      setRows(d.rows as RatingRow[]);
      setTotal(d.total as number);
      setPage(p);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Không tải được danh sách đánh giá.", true);
    } finally {
      setLoading(false);
    }
  }, [api, notify]);

  useEffect(() => { void load(1, ""); }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / 20));
  const nameOf = (id: string, fallback: string) => summary.find((s) => s.staffId === id)?.name || fallback;

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#EEF4FF] px-3 py-2 text-[12.5px] font-medium leading-relaxed text-[#2F5BC0]">
        Đánh giá của khách là <b>ẩn danh</b> — hệ thống không lưu ai đã gửi, tại đây chỉ xem được nhân viên được đánh giá, số sao và nhận xét.
      </div>

      <div className={card}>
        <div className="mb-3 flex items-center justify-between">
          <div className="text-[15px] font-extrabold text-slate-800">Tổng quan theo nhân viên</div>
          <button className={btnGhost} onClick={() => void load(page, staffFilter)} disabled={loading}>Tải lại</button>
        </div>
        {loading && summary.length === 0 ? (
          <p className="text-sm text-slate-500">Đang tải...</p>
        ) : summary.length === 0 ? (
          <p className="text-sm text-slate-500">Chưa có đánh giá nào. Khách gửi đánh giá trong app /user, mục Menu mở rộng → Đánh giá nhân viên.</p>
        ) : (
          <div className="space-y-2.5">
            {summary.map((s) => (
              <button
                key={s.staffId}
                onClick={() => { setStaffFilter(s.staffId); void load(1, s.staffId); }}
                className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left ${staffFilter === s.staffId ? "border-[#2F5BC0] bg-[#F4F8FF]" : "border-[#E7ECF3]"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.avatarUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-slate-800">{s.name}</span>
                  <span className="mt-0.5 block text-[12px] text-slate-500">{s.count} lượt đánh giá</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[17px] font-extrabold leading-none text-slate-800">{s.avgStars.toFixed(2).replace(".", ",")}</span>
                  <span className="mt-1 block"><Stars n={s.avgStars} /></span>
                </span>
              </button>
            ))}
          </div>
        )}
        {staffFilter && (
          <button className={`${btnGhost} mt-3`} onClick={() => { setStaffFilter(""); void load(1, ""); }}>
            Bỏ lọc — xem tất cả nhân viên
          </button>
        )}
      </div>

      <div className={card}>
        <div className="mb-3 text-[15px] font-extrabold text-slate-800">
          Nhận xét mới nhất ({total}){staffFilter ? ` — ${nameOf(staffFilter, staffFilter)}` : ""}
        </div>
        {loading ? (
          <p className="text-sm text-slate-500">Đang tải...</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">Chưa có nhận xét nào.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => (
              <div key={r.id} className="rounded-xl border border-[#E7ECF3] p-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                  <Stars n={r.stars} />
                  <span className="font-bold text-slate-700">{nameOf(r.staffId, r.staffName)}</span>
                  <span className="text-slate-400">{fmtTime(r.createdAt)}</span>
                </div>
                {r.comment ? (
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{r.comment}</p>
                ) : (
                  <p className="mt-1.5 text-sm italic text-slate-400">Không có nhận xét chữ.</p>
                )}
              </div>
            ))}
          </div>
        )}
        {totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between">
            <button className={btnGhost} disabled={page <= 1 || loading} onClick={() => void load(page - 1, staffFilter)}>Trang trước</button>
            <span className="text-[13px] font-semibold text-slate-500">Trang {page}/{totalPages}</span>
            <button className={btnGhost} disabled={page >= totalPages || loading} onClick={() => void load(page + 1, staffFilter)}>Trang sau</button>
          </div>
        )}
      </div>
    </div>
  );
}
