"use client";
import { useState } from "react";
import { I } from "@/components/ui";
import { RoleSelect } from "@/components/discord-selects";
import type { GuildDirectory } from "@/lib/discord-directory";
import { btnGhost, inputCls } from "../ui";

export type DashRankTierRow = { name: string; minVnd: string; roleId: string };

export const MAX_RANK_ROWS = 50;

/** Trình sửa bậc rank chi tiêu cho dashboard — khôi phục đúng hành
 *  vi của RankTiersEditor gốc ở Admin Shop (lệnh Tín 2026-11-20, nay
 *  nhắc lại 2026-11-22: không hardcode số dòng, tự bấm THÊM / XOÁ
 *  từng bậc, tối đa 50). Ô nhập giữ tên rank_<field>_<thứ tự hiện
 *  tại> để saveRankAction đọc như cũ và ghi vào đúng setting
 *  discord_rank_tiers; xoá một dòng là dòng đó biến mất khi lưu.
 *  Mỗi bậc là một thẻ xếp chồng để dùng được ở khổ điện thoại. */
export function DashRankTiersEditor({ initial, dir }: { initial: DashRankTierRow[]; dir: GuildDirectory }) {
  const [rows, setRows] = useState<DashRankTierRow[]>(initial.length ? initial : [{ name: "", minVnd: "", roleId: "" }]);
  const set = (i: number, patch: Partial<DashRankTierRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => setRows((rs) => (rs.length >= MAX_RANK_ROWS ? rs : [...rs, { name: "", minVnd: "", roleId: "" }]));
  const remove = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i));
  return (
    <div>
      <div className="grid gap-3">
        {rows.map((r, i) => (
          <div key={i} className="rounded-[10px] border border-[#e4e9f2] p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[13px] font-semibold text-slate-600">Bậc {i + 1}</span>
              <button
                type="button"
                onClick={() => remove(i)}
                className="act-btn"
                aria-label={`Xoá bậc ${i + 1}`}
                title="Xoá bậc này"
              >
                <span className="[&>svg]:h-4 [&>svg]:w-4">{I.trash}</span>
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                className={inputCls}
                name={`rank_name_${i}`}
                value={r.name}
                onChange={(e) => set(i, { name: e.target.value })}
                placeholder="Tên rank (vd: Vàng)"
                maxLength={40}
                aria-label={`Tên rank bậc ${i + 1}`}
              />
              <input
                className={inputCls}
                name={`rank_min_${i}`}
                type="number"
                min={0}
                step="1000"
                value={r.minVnd}
                onChange={(e) => set(i, { minVnd: e.target.value })}
                placeholder="Chi tiêu tối thiểu (VNĐ)"
                inputMode="numeric"
                aria-label={`Chi tiêu tối thiểu bậc ${i + 1}`}
              />
              <div>
                <input type="hidden" name={`rank_role_${i}`} value={r.roleId} />
                <RoleSelect
                  className={inputCls}
                  dir={dir}
                  value={r.roleId}
                  onChange={(v) => set(i, { roleId: v })}
                  ariaLabel={`Role bậc ${i + 1}`}
                  emptyLabel="— Không gắn role —"
                />
              </div>
            </div>
          </div>
        ))}
        {rows.length === 0 && (
          <p className="text-sm text-slate-400">Chưa có rank nào — bấm Thêm rank để tạo bậc đầu tiên, hoặc để trống tất cả là tắt hệ thống rank.</p>
        )}
      </div>
      <button
        type="button"
        onClick={add}
        disabled={rows.length >= MAX_RANK_ROWS}
        className={`${btnGhost} mt-3 gap-1.5 disabled:opacity-40`}
      >
        <span className="[&>svg]:h-4 [&>svg]:w-4">{I.plus}</span>
        Thêm rank
      </button>
    </div>
  );
}
