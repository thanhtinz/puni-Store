"use client";
import { useState } from "react";
import { btnGhost, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { saveHomeSectionsAction } from "./actions";
import type { HomeCatSection } from "@/lib/home-sections";

/** Editor danh sách MỤC TRANG CHỦ THEO DANH MỤC: mỗi mục =
 *  chọn 1 danh mục catalog + title tuỳ ý + thứ tự + bật/tắt;
 *  xoá dòng = bỏ mục. Lưu 1 lần qua server action (payload
 *  JSON), server kiểm lại danh mục/title từng dòng. */
export function HomeSectionsForm({ initial, categories }: {
  initial: HomeCatSection[];
  categories: { id: string; name: string }[];
}) {
  const [rows, setRows] = useState<HomeCatSection[]>(initial);
  const patch = (i: number, p: Partial<HomeCatSection>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const add = () =>
    setRows((rs) => [
      ...rs,
      {
        id: `sec-${Date.now()}-${rs.length}`,
        categoryId: categories[0]?.id ?? "",
        title: "",
        sort: rs.length * 10,
        active: true,
      },
    ]);
  const remove = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i));

  return (
    <form action={saveHomeSectionsAction} className={`${cardCls} space-y-4`}>
      <input type="hidden" name="payload" value={JSON.stringify(rows)} />
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">
          Chưa có mục nào — bấm “Thêm mục” để tạo mục đầu tiên. Chưa có mục nào bật thì trang chủ không hiện mục theo danh mục.
        </p>
      ) : null}
      {rows.map((r, i) => (
        <div key={r.id} className="space-y-3 rounded-[10px] border border-[#e4e9f2] p-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-44 flex-1">
              <label className={labelCls}>Danh mục</label>
              <select value={r.categoryId} onChange={(e) => patch(i, { categoryId: e.target.value })} className={inputCls}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="min-w-52 flex-[2]">
              <label className={labelCls}>Tiêu đề mục (tuỳ ý)</label>
              <input
                value={r.title}
                onChange={(e) => patch(i, { title: e.target.value })}
                className={inputCls}
                maxLength={80}
                placeholder="Ví dụ: Sản phẩm giải trí hay dùng"
              />
            </div>
            <div className="w-24">
              <label className={labelCls}>Thứ tự</label>
              <input type="number" min={0} max={999} value={r.sort} onChange={(e) => patch(i, { sort: Number(e.target.value) || 0 })} className={inputCls} />
            </div>
            <label className="flex items-center gap-1.5 pb-2 text-sm">
              <span className="tk-sw"><input type="checkbox" checked={r.active} onChange={(e) => patch(i, { active: e.target.checked })} /><i /></span> Đang bật
            </label>
            <button type="button" onClick={() => remove(i)} className={btnGhost}>Xoá mục</button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={add} className={btnGhost} disabled={categories.length === 0}>+ Thêm mục</button>
        <button type="submit" className={btnPrimary}>Lưu các mục</button>
      </div>
      {categories.length === 0 ? (
        <div className="alert amber" style={{ marginBottom: 0 }}>
          <p>Catalog chưa có danh mục nào — tạo danh mục ở trang Sản phẩm &amp; Giá trước.</p>
        </div>
      ) : null}
    </form>
  );
}
