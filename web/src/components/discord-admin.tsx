"use client";
import { useState } from "react";
import { resetDiscordBotAction } from "@/app/actions/discord";
import { useLang } from "@/components/lang";
import { I } from "@/components/ui";

/** Nút Reset bot có xác nhận (luật Tín: reset phải có xác nhận). */
export function ResetBotForm() {
  const { t } = useLang();
  return (
    <form
      action={resetDiscordBotAction}
      onSubmit={(e) => { if (!confirm(t("Khởi động lại bot Discord ngay? Bot sẽ offline vài giây."))) e.preventDefault(); }}
    >
      <button className="btn-ghost !py-2" type="submit">{t("Khởi động lại bot")}</button>
    </form>
  );
}

export type RankTierRow = { name: string; minVnd: string; roleId: string };

export const MAX_RANK_ROWS = 50;

/** Trình sửa bậc rank chi tiêu Discord: tự THÊM / SỬA / XOÁ từng
 *  dòng (yêu cầu Tín 2026-11-20 — thay khung dòng cố định trước đây).
 *  Ô nhập giữ tên rank_<field>_<thứ tự hiện tại> để
 *  saveDiscordConfigAction đọc như cũ; xoá một dòng là dòng đó biến
 *  mất khỏi danh sách khi lưu. Rank chỉ là danh hiệu + role. */
export function RankTiersEditor({ initial }: { initial: RankTierRow[] }) {
  const { t } = useLang();
  const [rows, setRows] = useState<RankTierRow[]>(initial.length ? initial : [{ name: "", minVnd: "", roleId: "" }]);
  const set = (i: number, patch: Partial<RankTierRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => setRows((rs) => (rs.length >= MAX_RANK_ROWS ? rs : [...rs, { name: "", minVnd: "", roleId: "" }]));
  const remove = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i));
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="py-2 pr-3 font-semibold">{t("Tên rank")}</th>
              <th className="py-2 pr-3 font-semibold">{t("Chi tiêu tối thiểu (VNĐ)")}</th>
              <th className="py-2 font-semibold">{t("ID role Discord")}</th>
              <th className="py-2" aria-hidden="true"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-slate-50 last:border-0">
                <td className="py-2 pr-3"><input className="inp" name={`rank_name_${i}`} value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder={t("Ví dụ: Vàng")} maxLength={40} /></td>
                <td className="py-2 pr-3"><input className="inp" name={`rank_min_${i}`} type="number" min={0} step="1000" value={r.minVnd} onChange={(e) => set(i, { minVnd: e.target.value })} placeholder="130000" inputMode="numeric" /></td>
                <td className="py-2"><input className="inp" name={`rank_role_${i}`} value={r.roleId} onChange={(e) => set(i, { roleId: e.target.value })} placeholder="123456789012345678" inputMode="numeric" /></td>
                <td className="py-2 pl-2 text-right">
                  <button type="button" onClick={() => remove(i)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-500" aria-label={t("Xoá rank này")} title={t("Xoá rank này")}>
                    <span className="[&>svg]:h-4 [&>svg]:w-4">{I.trash}</span>
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={4} className="py-3 text-slate-400">{t("Chưa có rank nào — bấm Thêm rank để tạo bậc đầu tiên, hoặc để trống tất cả là tắt hệ thống rank.")}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={add} disabled={rows.length >= MAX_RANK_ROWS} className="btn-ghost mt-3 inline-flex items-center gap-1.5 !py-2 disabled:opacity-40">
        <span className="[&>svg]:h-4 [&>svg]:w-4">{I.plus}</span>{t("Thêm rank")}
      </button>
    </div>
  );
}
