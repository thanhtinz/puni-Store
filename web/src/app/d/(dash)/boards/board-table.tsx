import Link from "next/link";
import { btnGhost } from "../ui";
import { resendBoardAction } from "./actions";
import type { BoardRow } from "./boards-data";

/** Bảng trạng thái board của trang Embed / Board (bảng xếp
 *  hạng + coupon). Gửi lại = bot sửa thẳng vào tin đang có; Sửa nội
 *  dung vào trang sửa mẫu ghi đè của chính board đó. */
export function BoardTable({ rows, emptyText }: { rows: BoardRow[]; emptyText: string }) {
  return (
    <div className="card tbl-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>Board</th>
            <th>Kênh (ID)</th>
            <th>Tin hiện tại</th>
            <th>Mẫu ghi đè</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.key}>
              <td>
                <span className="font-semibold text-slate-800">{b.label}</span>
                {b.note && <span className="block max-w-[260px] text-xs text-slate-400">{b.note}</span>}
              </td>
              <td className="whitespace-nowrap font-mono text-[12px] text-slate-500">{b.configured ? b.channelId : "Chưa cấu hình"}</td>
              <td className="whitespace-nowrap font-mono text-[12px] text-slate-500">{b.msgId || (b.configured ? "Chưa đăng" : "—")}</td>
              <td>
                {b.hasTpl ? (
                  <span className="badge blue"><i />Đang ghi đè</span>
                ) : (
                  <span className="text-slate-400">Mẫu gốc</span>
                )}
              </td>
              <td>
                <div className="row-acts">
                  {b.editable && (
                    <Link className={btnGhost} href={`/boards/${b.key}`}>Sửa nội dung</Link>
                  )}
                  {b.editable && (
                    <form action={resendBoardAction}>
                      <input type="hidden" name="board" value={b.key} />
                      <button type="submit" className={btnGhost}>Gửi lại</button>
                    </form>
                  )}
                </div>
              </td>
            </tr>
          ))}
          {!rows.length && (
            <tr><td colSpan={5} className="px-4 py-5 text-slate-400">{emptyText}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
