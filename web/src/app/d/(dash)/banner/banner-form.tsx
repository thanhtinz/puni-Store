"use client";

import { useRef, useState } from "react";
import type { HomeBanner } from "@/lib/home-banners";
import { MAX_HOME_BANNERS } from "@/lib/home-banners";
import { btnGhost, btnPrimary, inputCls, labelCls } from "../ui";
import { saveHomeBannersAction } from "./actions";

type Row = HomeBanner & { _busy?: boolean; _note?: string };

/**
 * Trình sửa danh sách BANNER TRANG CHỦ (Tín lệnh 2026-12-04
 * 14:06): mỗi banner = 1 dòng gồm ảnh (TẢI LÊN qua đúng cổng
 * /api/dash/upload như mọi trường ảnh của khu chủ shop — ảnh
 * lưu bền ở /media/<id>), link đích tuỳ chọn, thứ tự, bật/tắt
 * và nút xoá dòng. Nút "Thêm banner" thêm dòng trống. Lưu =
 * gửi TOÀN BỘ danh sách (JSON) cho server action kiểm lại rồi
 * ghi Setting home_banners.
 */
export function BannerDashForm({ initial }: { initial: HomeBanner[] }) {
  const [rows, setRows] = useState<Row[]>(initial);
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const patch = (id: string, p: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const addRow = () => {
    if (rows.length >= MAX_HOME_BANNERS) return;
    setRows((rs) => [
      ...rs,
      { id: `tmp${Date.now().toString(36)}${rs.length}`, imageUrl: "", href: "", sort: rs.length + 1, active: true },
    ]);
  };

  const removeRow = (id: string) => setRows((rs) => rs.filter((r) => r.id !== id));

  const upload = async (row: Row, file: File) => {
    patch(row.id, { _busy: true, _note: undefined });
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/dash/upload", { method: "POST", body: fd });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      patch(row.id, { imageUrl: String(data.url), _busy: false, _note: "Đã tải ảnh lên — bấm Lưu danh sách để áp dụng." });
    } catch (e) {
      patch(row.id, { _busy: false, _note: e instanceof Error ? e.message : "Tải ảnh thất bại." });
    }
  };

  const payload = JSON.stringify(rows.map(({ _busy, _note, ...r }) => r));

  return (
    <form action={saveHomeBannersAction}>
      <input type="hidden" name="payload" value={payload} />
      {rows.length === 0 ? (
        <p className="empty-note">
          Chưa có banner nào — hero trang chủ đang dùng hình Boost vẽ sẵn làm dự phòng. Bấm “Thêm banner” để tải banner đầu tiên lên.
        </p>
      ) : null}
      <div className="space-y-4">
        {rows.map((r, i) => (
          <div key={r.id} className="rounded-[10px] border border-[#e4e9f2] bg-[#f7f9fc] p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <b className="text-sm text-slate-800">Banner {i + 1}</b>
              <button type="button" className="btn danger-ghost sm" onClick={() => removeRow(r.id)}>
                Xoá banner này
              </button>
            </div>
            {r.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.imageUrl} alt={`Banner ${i + 1}`} className="mb-3 max-h-44 w-auto max-w-full rounded-xl border border-slate-200 bg-white object-contain" />
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Ảnh banner</label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className={`${inputCls} min-w-40 flex-1`}
                    value={r.imageUrl}
                    onChange={(e) => patch(r.id, { imageUrl: e.target.value })}
                    placeholder="/media/<id> sau khi tải lên"
                    autoComplete="off"
                  />
                  <input
                    ref={(el) => { fileRefs.current[r.id] = el; }}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void upload(r, f);
                      e.target.value = "";
                    }}
                  />
                  <button type="button" className={btnGhost} disabled={r._busy} onClick={() => fileRefs.current[r.id]?.click()}>
                    {r._busy ? "Đang tải..." : "Tải ảnh lên"}
                  </button>
                </div>
                {r._note ? <p className="mt-1 text-xs text-slate-500">{r._note}</p> : null}
              </div>
              <div>
                <label className={labelCls}>Link đích khi bấm (tuỳ chọn)</label>
                <input
                  className={inputCls}
                  value={r.href}
                  onChange={(e) => patch(r.id, { href: e.target.value })}
                  placeholder="/discord/boost hoặc https://..."
                  autoComplete="off"
                />
              </div>
              <div>
                <label className={labelCls}>Thứ tự hiện (số nhỏ hiện trước)</label>
                <input
                  className={inputCls}
                  type="number"
                  min={0}
                  max={999}
                  value={r.sort}
                  onChange={(e) => patch(r.id, { sort: Math.floor(Number(e.target.value) || 0) })}
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                  <span className="tk-sw">
                    <input
                      type="checkbox"
                      checked={r.active}
                      onChange={(e) => patch(r.id, { active: e.target.checked })}
                    />
                    <i />
                  </span>
                  Đang bật (hiện ở trang chủ)
                </label>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnGhost} onClick={addRow} disabled={rows.length >= MAX_HOME_BANNERS}>
          + Thêm banner
        </button>
        <button type="submit" className={btnPrimary}>Lưu danh sách</button>
        <span className="text-xs text-slate-400">Tối đa {MAX_HOME_BANNERS} banner. Nhiều banner đang bật sẽ tự xoay vòng ở hero trang chủ.</span>
      </div>
    </form>
  );
}
