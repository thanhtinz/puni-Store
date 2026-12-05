import { getSettings } from "@/lib/settings";
import { BOARD_CAPS, parseBoardTpl, boardTplSettingKey, type BoardCaps, type BoardTpl } from "@/lib/discord-board-tpl";

/** Dữ kiện board cho khu Embed/Board của dashboard: trạng thái từng
 *  board cố định của bot + dựng khung xem trước (mặc định trong code
 *  cộng lớp mẫu ghi đè). Phần DỮ LIỆU của board vẫn tự sinh — preview
 *  ghi rõ đoạn nào là dữ liệu tự sinh. */

export interface BoardRow {
  key: string;
  label: string;
  channelId: string;
  msgId: string;
  configured: boolean;
  hasTpl: boolean;
  editable: boolean;
  note?: string;
}

export interface BoardFrame {
  title: string;
  description: string;
  color: number;
  image?: string;
  footer?: string;
  dynamicNote?: string;
}

export const BRAND_HEX = 0x3866cc;

/** Board còn lại: bảng xếp hạng — ở trang Embed / Board. Board
 *  Pass/FAQ Pass/Cashback đã gỡ cùng hệ thống Pass + Cashback
 *  (2026-11-28); board vé coupon (thuộc hệ Flash Sale) đã gỡ cùng
 *  Flash Sale khi Stock Sale thay thế (2026-11-29) — board Stock
 *  Sale do bot tự quản theo từng campaign, không qua trang này. */
export type BoardScope = "all" | "main";

export function boardHomePath(key: string): string {
  void key;
  return "/boards";
}

function inScope(key: string, scope: BoardScope): boolean {
  void key;
  void scope;
  return true;
}

export async function listBoards(scope: BoardScope = "all"): Promise<BoardRow[]> {
  const s = await getSettings();
  const rows: BoardRow[] = [];
  // LƯU Ý KỸ THUẬT: KHÔNG bọc hàng rank qua helper "push" dùng-một-lần —
  // SWC inline helper một-chỗ-gọi bị lỗi để sót biến key chưa bind
  // (ReferenceError lúc chạy ở bản build, tsc/tsx không bắt được).
  rows.push({
    key: "rank",
    label: "Board bảng xếp hạng",
    channelId: s.discord_ch_rank || "",
    msgId: s.discord_rank_msg_id || "",
    configured: !!s.discord_ch_rank,
    hasTpl: !!s[boardTplSettingKey("rank")],
    editable: true,
    note: "Chỉ sửa được màu — tiêu đề/footer/danh sách tự sinh theo tháng",
  });

  return rows.filter((r) => inScope(r.key, scope));
}

export function capsFor(key: string): BoardCaps {
  return BOARD_CAPS[key] || BOARD_CAPS.rank;
}

export async function getBoardTpl(key: string): Promise<BoardTpl> {
  const s = await getSettings();
  return parseBoardTpl(s[boardTplSettingKey(key)]);
}

/** Khung embed mặc định (trong code) của từng board — dùng cho preview
 *  và hiển thị giá trị gốc cạnh ô sửa. */
export async function defaultFrame(key: string): Promise<BoardFrame> {
  const s = await getSettings();
  if (key === "rank") {
    return {
      title: "Bảng xếp hạng chi tiêu tháng …",
      description: "〈Danh sách khách theo tổng chi tiêu tháng — tự sinh từ đơn Discord〉",
      color: BRAND_HEX,
      dynamicNote: "Tiêu đề (theo tháng), danh sách và footer (số khách + giờ cập nhật) đều tự sinh. Chỉ sửa được màu viền.",
    };
  }
  return { title: key, description: "", color: BRAND_HEX };
}

/** Khung sau khi áp mẫu ghi đè — đúng thứ bot sẽ đăng/sửa. */
export function applyTplToFrame(frame: BoardFrame, tpl: BoardTpl, caps: BoardCaps): BoardFrame {
  const out = { ...frame };
  if (caps.title && tpl.title) out.title = tpl.title;
  if (tpl.description) {
    if (caps.description) out.description = tpl.description;
    else if (caps.descriptionFirstLine) {
      const lines = out.description.split("\n");
      lines[0] = tpl.description.split("\n")[0];
      out.description = lines.join("\n");
    }
  }
  if (caps.color && tpl.color !== undefined) out.color = tpl.color;
  if (caps.image && tpl.image) out.image = tpl.image;
  if (caps.footer && tpl.footer) out.footer = tpl.footer;
  return out;
}
