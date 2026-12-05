/** ================================================================
 *  BOARD DISCORD — MỘT EMBED DUY NHẤT, SỬA TẠI CHỖ (luật Tín
 *  2026-11-20): mỗi lần bot khởi động lại, bot phải CẬP NHẬT embed
 *  cũ, hoặc XOÁ cũ rồi mới gửi mới — tuyệt đối không để hai embed
 *  board (bảng xếp hạng / board cố định) nằm cạnh nhau trong kênh.
 *
 *  Cơ chế 3 lớp của syncBoardMessage:
 *   1. Còn tin đã lưu (storedMsgId) và đúng là board của bot ->
 *      sửa tại chỗ; nội dung không đổi (unchanged) thì chỉ xác minh
 *      tin còn đó rồi thôi. Sửa hỏng -> xoá tin đó, rơi xuống lớp 2.
 *   2. Mất id lưu / tin lưu đã bị xoá -> quét 50 tin gần nhất trong
 *      kênh, NHẬN NUÔI board mới nhất của chính bot (khớp title +
 *      có timestamp — tin trả lời lệnh /leaderboard không có timestamp nên
 *      không bị nhận nhầm), sửa nó, lưu lại id, XOÁ mọi bản trùng.
 *   3. Không còn board nào dùng được -> gửi mới, lưu id.
 *  Chỉ tin của chính bot + đúng title + có timestamp mới bị sửa/xoá;
 *  tin của người khác không bao giờ bị đụng vào.
 *  NGOẠI LỆ CÓ CHỦ ĐÍCH (opts.marker): board Components V2 không
 *  có embed — nhận diện bằng marker bất biến nằm trong components
 *  của tin (custom_id nút pick của board stock), vẫn giữ nguyên 3
 *  lớp sửa-tại-chỗ/nhận-nuôi/gửi-mới và điều kiện "của chính bot".
 *  Tầng này thuần giao diện (interface) để test bằng kênh giả —
 *  bot/index.ts bọc discord.js vào đúng interface này.
 *  ================================================================ */

export interface BoardMessageLike {
  id: string;
  authorId: string;
  embedTitle?: string;
  embedHasTimestamp?: boolean;
  /** Toàn bộ chữ đọc được của tin (embed + nội dung components,
   *  gồm cả custom_id của nút) — chỉ dùng khi nhận diện theo
   *  marker cho board Components V2 (không có embed để khớp
   *  title/timestamp). */
  text?: string;
  edit: (payload: unknown) => Promise<void>;
  delete: () => Promise<void>;
}

export interface BoardChannelLike {
  fetchMessage: (id: string) => Promise<BoardMessageLike | null>;
  fetchRecent: (limit: number) => Promise<BoardMessageLike[]>;
  send: (payload: unknown) => Promise<BoardMessageLike | null>;
}

export interface BoardSyncOptions {
  botUserId: string;
  boardTitle: string;
  /** Nhận diện theo MARKER (board Components V2 — Tín lệnh
   *  2026-11-29 cho board Stock): khi đặt, tin của chính bot mà
   *  `text` CHỨA marker là board — thay cho khớp title+timestamp
   *  của embed thường. Marker của board stock là custom_id nút
   *  pick `stock:pick:<campaignId>`: bất biến theo campaign (đổi
   *  tên/thiết kế không làm mất nhận diện) và board ĐỜI CŨ dạng
   *  embed cũng mang đúng custom_id này trên nút của nó nên vẫn
   *  được nhận nuôi rồi sửa thành bản V2 tại chỗ. */
  marker?: string;
  /** true = khớp title theo TIỀN TỐ (board BXH có title đổi theo
   *  tháng "Bảng xếp hạng chi tiêu tháng M/YYYY" — vẫn nhận ra board
   *  cũ khi sang tháng mới để sửa tại chỗ thay vì đăng trùng). */
  titlePrefix?: boolean;
  storedMsgId?: string;
  /** Nội dung không đổi so với lần đồng bộ trước: chỉ xác minh tin
   *  board còn tồn tại, không sửa nếu còn. */
  unchanged?: boolean;
  payload: unknown;
  saveMsgId: (id: string) => Promise<void>;
}

export type BoardSyncResult = "unchanged" | "edited" | "adopted" | "posted" | "failed";

const isBoardOf = (opts: BoardSyncOptions) => (m: BoardMessageLike) =>
  m.authorId === opts.botUserId
  && (opts.marker
    ? !!m.text?.includes(opts.marker)
    : (opts.titlePrefix ? !!m.embedTitle?.startsWith(opts.boardTitle) : m.embedTitle === opts.boardTitle)
      && !!m.embedHasTimestamp);

export async function syncBoardMessage(ch: BoardChannelLike, opts: BoardSyncOptions): Promise<BoardSyncResult> {
  const isBoard = isBoardOf(opts);

  /* Lớp 1: tin đã lưu */
  if (opts.storedMsgId) {
    const stored = await ch.fetchMessage(opts.storedMsgId).catch(() => null);
    if (stored && isBoard(stored)) {
      if (opts.unchanged) {
        await sweepDuplicates(ch, isBoard, stored.id);
        return "unchanged";
      }
      const ok = await stored.edit(opts.payload).then(() => true).catch(() => false);
      if (ok) {
        await sweepDuplicates(ch, isBoard, stored.id);
        return "edited";
      }
      // Sửa hỏng (hết quyền sửa, payload bị Discord từ chối...) ->
      // xoá cũ trước khi gửi mới, đúng luật "xoá cũ để gửi mới".
      await stored.delete().catch(() => {});
    }
    // stored không tồn tại hoặc không phải board của bot: không đụng
    // vào tin lạ, rơi xuống lớp nhận nuôi.
  }

  /* Lớp 2: nhận nuôi board cũ trong kênh */
  const recent = await ch.fetchRecent(50).catch(() => [] as BoardMessageLike[]);
  const boards = recent.filter(isBoard);
  if (boards.length) {
    const [keep, ...dupes] = boards;
    const ok = opts.unchanged
      ? true
      : await keep.edit(opts.payload).then(() => true).catch(() => false);
    if (ok) {
      await opts.saveMsgId(keep.id);
      for (const d of dupes) await d.delete().catch(() => {});
      return opts.unchanged ? "unchanged" : "adopted";
    }
    await keep.delete().catch(() => {});
    for (const d of dupes) await d.delete().catch(() => {});
  }

  /* Lớp 3: gửi mới */
  const msg = await ch.send(opts.payload).catch(() => null);
  if (!msg) return "failed";
  await opts.saveMsgId(msg.id);
  return "posted";
}

/** Xoá mọi board trùng trong kênh, giữ lại đúng tin keepId. */
async function sweepDuplicates(
  ch: BoardChannelLike,
  isBoard: (m: BoardMessageLike) => boolean,
  keepId: string,
): Promise<void> {
  const recent = await ch.fetchRecent(50).catch(() => [] as BoardMessageLike[]);
  for (const m of recent) {
    if (m.id !== keepId && isBoard(m)) await m.delete().catch(() => {});
  }
}
