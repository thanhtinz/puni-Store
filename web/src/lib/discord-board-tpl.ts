import { createHash } from "crypto";

/**
 * Lớp MẪU GHI ĐÈ (template override) cho các board/embed cố định của
 * bot (đặc tả DAC-TA-DASHBOARD-PUNI-v1 mục 7).
 *
 * Mỗi board có một setting `discord_board_tpl_<khoá>` chứa JSON các
 * trường admin đã sửa trong dashboard: {title?, description?, color?,
 * image?, footer?}. Bot đọc override tại đúng điểm dựng payload của
 * board đó và áp lên embed trước khi đồng bộ — tin đang có trong kênh
 * được SỬA TẠI CHỖ ở lần đồng bộ kế tiếp (hash nội dung của board có
 * trộn boardTplHash nên bot luôn nhận ra thay đổi).
 *
 * Ranh giới trung thực: phần DỮ LIỆU của board (dòng giá, danh sách
 * vật phẩm, thứ hạng...) vẫn tự sinh từ catalog/cấu hình nghiệp vụ —
 * override chỉ chạm vào KHUNG (tiêu đề, mô tả tĩnh/mở đầu, màu, ảnh,
 * footer) tuỳ khả năng từng board (BoardCaps).
 */

export interface BoardTpl {
  title?: string;
  description?: string;
  color?: number;
  image?: string;
  footer?: string;
}

export interface BoardCaps {
  title: boolean;
  /** Mô tả thay TOÀN BỘ (chỉ board tĩnh). */
  description: boolean;
  /** Mô tả chỉ thay DÒNG ĐẦU TIÊN (board có dòng mở đầu tĩnh, phần
   *  dữ liệu phía dưới vẫn tự sinh theo cấu hình). */
  descriptionFirstLine: boolean;
  color: boolean;
  image: boolean;
  footer: boolean;
}

export const BOARD_CAPS: Record<string, BoardCaps> = {
  rank: { title: false, description: false, descriptionFirstLine: false, color: true, image: false, footer: false },
};

export function boardTplSettingKey(boardKey: string): string {
  return `discord_board_tpl_${boardKey}`;
}

function parseColor(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const n = Math.floor(raw);
    return n >= 0 && n <= 0xffffff ? n : undefined;
  }
  if (typeof raw === "string") {
    const m = raw.trim().match(/^#?([0-9a-fA-F]{6})$/);
    if (m) return parseInt(m[1], 16);
  }
  return undefined;
}

/** Chuẩn hoá override từ JSON setting / form: chỉ giữ trường hợp lệ,
 *  cắt đúng giới hạn độ dài của Discord. */
export function parseBoardTpl(raw: string | null | undefined): BoardTpl {
  let obj: any = null;
  try { obj = JSON.parse(raw || "{}"); } catch { obj = null; }
  if (!obj || typeof obj !== "object") return {};
  const tpl: BoardTpl = {};
  if (typeof obj.title === "string" && obj.title.trim()) tpl.title = obj.title.trim().slice(0, 256);
  if (typeof obj.description === "string" && obj.description.trim()) tpl.description = obj.description.slice(0, 4000);
  const color = parseColor(obj.color);
  if (color !== undefined) tpl.color = color;
  if (typeof obj.image === "string" && /^https:\/\/\S+$/i.test(obj.image.trim())) tpl.image = obj.image.trim().slice(0, 600);
  if (typeof obj.footer === "string" && obj.footer.trim()) tpl.footer = obj.footer.trim().slice(0, 200);
  return tpl;
}

/** Đọc override từ form dashboard (ô trống = không ghi đè trường đó). */
export function boardTplFromForm(get: (k: string) => string): BoardTpl {
  const tpl: BoardTpl = {};
  const title = get("tpl_title").trim();
  if (title) tpl.title = title.slice(0, 256);
  const description = get("tpl_description");
  if (description.trim()) tpl.description = description.slice(0, 4000);
  const color = parseColor(get("tpl_color"));
  if (color !== undefined) tpl.color = color;
  const image = get("tpl_image").trim();
  if (image) {
    if (!/^https:\/\/\S+$/i.test(image)) throw new Error("Ảnh phải là URL https.");
    tpl.image = image.slice(0, 600);
  }
  const footer = get("tpl_footer").trim();
  if (footer) tpl.footer = footer.slice(0, 200);
  return tpl;
}

export function serializeBoardTpl(tpl: BoardTpl): string {
  return JSON.stringify(tpl);
}

export function boardTplIsEmpty(tpl: BoardTpl): boolean {
  return !tpl.title && !tpl.description && tpl.color === undefined && !tpl.image && !tpl.footer;
}

/** Hash ngắn của override — trộn vào hash nội dung của board để bot
 *  nhận ra thay đổi và sửa tin tại chỗ. */
export function boardTplHash(tpl: BoardTpl): string {
  if (boardTplIsEmpty(tpl)) return "";
  return createHash("sha256").update(JSON.stringify(tpl)).digest("hex").slice(0, 12);
}

export function colorHex(color: number | undefined, fallback = ""): string {
  return color === undefined ? fallback : `#${color.toString(16).padStart(6, "0")}`;
}

/**
 * Áp override lên một EmbedBuilder (hoặc object tương thích) theo khả
 * năng của board. Trả về danh sách trường đã áp (để ghi audit/preview).
 */
export function applyBoardTpl(embed: any, tpl: BoardTpl, caps: BoardCaps): string[] {
  const applied: string[] = [];
  if (!embed) return applied;
  if (caps.title && tpl.title && typeof embed.setTitle === "function") { embed.setTitle(tpl.title); applied.push("title"); }
  if (tpl.description && typeof embed.setDescription === "function") {
    if (caps.description) { embed.setDescription(tpl.description); applied.push("description"); }
    else if (caps.descriptionFirstLine) {
      const cur = String(embed.data?.description || "");
      const lines = cur.split("\n");
      lines[0] = tpl.description.split("\n")[0];
      embed.setDescription(lines.join("\n"));
      applied.push("description");
    }
  }
  if (caps.color && tpl.color !== undefined && typeof embed.setColor === "function") { embed.setColor(tpl.color); applied.push("color"); }
  if (caps.image && tpl.image && typeof embed.setImage === "function") { embed.setImage(tpl.image); applied.push("image"); }
  if (caps.footer && tpl.footer && typeof embed.setFooter === "function") { embed.setFooter({ text: tpl.footer }); applied.push("footer"); }
  return applied;
}
