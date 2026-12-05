import Link from "next/link";
import { notFound } from "next/navigation";
import { requireDashSession } from "@/lib/discord-dash";
import { colorHex } from "@/lib/discord-board-tpl";
import { DashFlash, DashHead, btnDanger, btnGhost, btnPrimary, cardCls, inputCls, labelCls } from "../../ui";
import { applyTplToFrame, boardHomePath, capsFor, defaultFrame, getBoardTpl, listBoards, type BoardFrame } from "../boards-data";
import { clearBoardTplAction, saveBoardTplAction } from "../actions";
import DashImageField from "../../image-field";

export const dynamic = "force-dynamic";

/** Vẽ thẻ embed giống hệt nội dung sẽ đăng (khung + dữ liệu thật ở
 *  các phần tự sinh được, kèm ghi chú phần nào là dữ liệu tự sinh). */
function EmbedPreview({ frame }: { frame: BoardFrame }) {
  const hex = `#${frame.color.toString(16).padStart(6, "0")}`;
  return (
    <div className="max-w-xl rounded-lg bg-[#313338] p-3">
      <div className="flex overflow-hidden rounded-[4px] bg-[#2b2d31]">
        <div className="w-1 shrink-0" style={{ background: hex }} />
        <div className="min-w-0 flex-1 px-3 py-2.5">
          <div className="whitespace-pre-wrap break-words text-[15px] font-semibold leading-5 text-white">{frame.title}</div>
          <div className="mt-1 whitespace-pre-wrap break-words text-sm leading-5 text-[#dbdee1]">{frame.description}</div>
          {frame.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={frame.image} alt="Ảnh board" className="mt-2 max-h-56 w-full rounded object-cover" />
          )}
          {frame.footer && <div className="mt-2 text-xs text-[#b5bac1]">{frame.footer}</div>}
        </div>
      </div>
      {frame.dynamicNote && <p className="mt-2 text-xs leading-5 text-slate-300">{frame.dynamicNote}</p>}
    </div>
  );
}

/** Sửa nội dung một board bằng MẪU GHI ĐÈ. Tab nội bộ của riêng tính
 *  năng board: "Nội dung" (form) / "Xem trước" (đúng embed sẽ đăng).
 *  Phần dữ liệu tự sinh không sửa ở đây — chỉ khung bao quanh, theo
 *  đúng khả năng của từng board. */
export default async function DashBoardEdit({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ tab?: string; msg?: string; err?: string }>;
}) {
  await requireDashSession();
  const { key } = await params;
  const sp = await searchParams;
  const boards = await listBoards();
  const board = boards.find((b) => b.key === key);
  if (!board || !board.editable) notFound();
  const caps = capsFor(key);
  const tpl = await getBoardTpl(key);
  const frame = await defaultFrame(key);
  const tab = sp.tab === "preview" ? "preview" : "content";
  const preview = applyTplToFrame(frame, tpl, caps);

  const tabBtn = (v: string, text: string) => (
    <Link
      href={`/boards/${key}?tab=${v}`}
      className={tab === v ? "on" : undefined}
    >
      {text}
    </Link>
  );

  return (
    <div>
      <DashHead title={board.label} desc="Sửa khung trình bày bằng mẫu ghi đè — lưu xong bot sửa thẳng vào tin board đang có trong Discord." />
      <div style={{ marginBottom: 16 }}>
        <Link href={boardHomePath(key)} className="btn ghost sm">
          {"← Danh sách Embed / Board"}
        </Link>
      </div>
      <DashFlash msg={sp.msg} err={sp.err} />
      <div className="seg" style={{ marginBottom: 16 }}>
        {tabBtn("content", "Nội dung")}
        {tabBtn("preview", "Xem trước")}
      </div>

      {tab === "preview" ? (
        <div className={cardCls}>
          <EmbedPreview frame={preview} />
          <p className="mt-3 text-xs text-slate-400">
            Xem trước dựng bằng chính dữ liệu hiện tại của board (giá đang bán, thứ hạng hiện tại...) cộng mẫu
            ghi đè đang lưu. Dropdown/nút bấm dưới embed không hiển thị ở bản xem trước này.
          </p>
        </div>
      ) : (
        <div className={cardCls}>
          <form action={saveBoardTplAction} className="grid gap-3">
            <input type="hidden" name="board" value={key} />
            {caps.title ? (
              <div>
                <label className={labelCls} htmlFor="tpl_title">Tiêu đề</label>
                <input id="tpl_title" name="tpl_title" defaultValue={tpl.title || ""} placeholder={frame.title} className={inputCls} />
              </div>
            ) : (
              <p className="text-[13px] text-slate-500">Tiêu đề board này do cấu hình nghiệp vụ quyết định (vd tên gói Pass) — sửa ở trang cấu hình tương ứng, không ghi đè ở đây.</p>
            )}
            {caps.description || caps.descriptionFirstLine ? (
              <div>
                <label className={labelCls} htmlFor="tpl_description">
                  {caps.descriptionFirstLine ? "Dòng mô tả mở đầu (chỉ thay dòng đầu — phần lợi ích + giá vẫn tự sinh)" : "Mô tả"}
                </label>
                <textarea id="tpl_description" name="tpl_description" rows={4} defaultValue={tpl.description || ""} placeholder={frame.description} className={inputCls} />
              </div>
            ) : (
              <p className="text-[13px] text-slate-500">Mô tả của board này là dữ liệu tự sinh (danh sách/thứ hạng) — không ghi đè được.</p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {caps.color && (
                <div>
                  <label className={labelCls} htmlFor="tpl_color">Màu viền (hex)</label>
                  <input id="tpl_color" name="tpl_color" defaultValue={colorHex(tpl.color)} placeholder={colorHex(frame.color)} className={inputCls} />
                </div>
              )}
              {caps.footer && (
                <div>
                  <label className={labelCls} htmlFor="tpl_footer">Dòng cuối (footer)</label>
                  <input id="tpl_footer" name="tpl_footer" defaultValue={tpl.footer || ""} placeholder={frame.footer || ""} className={inputCls} />
                </div>
              )}
            </div>
            {caps.image && (
              <DashImageField id="tpl_image" name="tpl_image" label="Ảnh / banner — tải ảnh lên (để trống = ảnh mặc định của bot)" defaultValue={tpl.image || ""} />
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={btnPrimary}>Lưu và cập nhật board</button>
            </div>
          </form>
          <form action={clearBoardTplAction} className="mt-4 border-t border-slate-100 pt-4">
            <input type="hidden" name="board" value={key} />
            <button type="submit" className={btnDanger}>Xoá mẫu ghi đè — về mẫu gốc</button>
            <span className="ml-2 text-xs text-slate-400">Ô nào để trống khi lưu = trường đó dùng mẫu gốc.</span>
          </form>
        </div>
      )}
    </div>
  );
}
