import Link from "next/link";
import { getPuniRawSetting } from "@/lib/puni-store-db";
import { requireDashSession } from "@/lib/discord-dash";
import { parseStickies, stickyColorHex } from "@/lib/discord-sticky";
import { shopGuildDirectory } from "@/lib/discord-directory";
import { DashFlash, DashHead, btnDanger, btnGhost, cardCls } from "../ui";
import { deleteStickyAction } from "./actions";
import { StickyForm, type StickyFormInitial } from "./sticky-form";

export const dynamic = "force-dynamic";

/** Quản lý Sticky: danh sách kênh đang có sticky + tạo/sửa/xoá — ghi
 *  vào đúng setting bot đang đọc nên bot áp dụng ngay ở lần ghim kế
 *  tiếp. Đủ hai thể loại: tin nhắn thường và embed cấu hình được. */
export default async function DashSticky({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; edit?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const dir = await shopGuildDirectory();
  const map = parseStickies(await getPuniRawSetting("discord_stickies"));
  const entries = Object.entries(map);
  const editing = sp.edit ? map[sp.edit] : undefined;
  const formInitial: StickyFormInitial = {
    channelId: sp.edit || "",
    kind: editing?.kind === "embed" ? "embed" : "message",
    content: editing?.content || "",
    embedTitle: editing?.embed?.title || "",
    embedColor: stickyColorHex(editing?.embed?.color),
    embedDescription: editing?.embed?.description || "",
    embedImage: editing?.embed?.image || "",
    embedFooter: editing?.embed?.footer || "",
  };

  return (
    <div>
      <DashHead title="Sticky" desc="Tin ghim ở cuối kênh — bot tự đăng lại khi có tin nhắn mới chen vào." />
      <DashFlash msg={sp.msg} err={sp.err} />

      <div className="card tbl-wrap mb-4">
        <table className="tbl">
          <thead>
            <tr>
              <th>Kênh (ID)</th>
              <th>Thể loại</th>
              <th>Nội dung tóm tắt</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([channelId, st]) => (
              <tr key={channelId}>
                <td className="font-mono text-[12px] text-slate-700">{channelId}</td>
                <td>
                  <span className={`tag ${st.kind === "embed" ? "blue" : ""}`}>
                    {st.kind === "embed" ? "Embed" : "Tin nhắn"}
                  </span>
                </td>
                <td className="max-w-[320px] truncate text-slate-600">
                  {st.kind === "embed" ? st.embed?.title || "(embed)" : st.content || ""}
                </td>
                <td>
                  <div className="row-acts">
                    <Link className={btnGhost} href={`/sticky?edit=${channelId}`}>Sửa</Link>
                    <form action={deleteStickyAction}>
                      <input type="hidden" name="channel_id" value={channelId} />
                      <button type="submit" className={btnDanger}>Xoá</button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
            {!entries.length && (
              <tr><td colSpan={4} className="px-4 py-5 text-slate-400">Chưa có kênh nào có sticky.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className={cardCls}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">{editing ? `Sửa sticky — kênh ${sp.edit}` : "Tạo sticky mới"}</h2>
        <StickyForm initial={formInitial} editing={!!editing} dir={dir} />
        <p className="mt-3 text-xs leading-5 text-slate-400">
          Bot áp dụng sticky khi có tin nhắn mới trong kênh (tự ghim lại ở cuối kênh). Xoá sticky thì bot ngừng
          ghim lại — tin sticky cũ đã đăng trong kênh không tự biến mất, hãy xoá tay trong Discord nếu cần.
        </p>
      </div>
    </div>
  );
}
