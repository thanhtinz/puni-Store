/**
 * Sticky theo kênh của bot (setting `discord_stickies`) — định dạng
 * JSON dùng chung với bot (sticky-core.ts phía bot: parseStickies/
 * buildStickyPayloadData):
 *   { [channelId]: { kind?: "message" | "embed", content?: string,
 *                    embed?: { title, description, color?, image?,
 *                    footer? }, msgId: string, off?: boolean } }
 * Khoá này nằm trong bảng Setting của DB BOT (puni_store) — trang
 * này + Mini App admin ghi qua get/setPuniRawSetting, bot đọc đúng
 * khoá đó (sửa 2026-12-01: trước đây ghi nhầm vào Setting DB web
 * nên bot không bao giờ thấy cấu hình). Bản ghi cũ chỉ có content =
 * thể loại message. Bot tự ghim lại tin sticky ở cuối kênh khi có
 * tin nhắn mới (nhịp tối thiểu 5 giây/kênh).
 */

export interface StickyEmbedCfg {
  title: string;
  description: string;
  color?: number;
  image?: string;
  footer?: string;
}

export interface StickyEntry {
  kind?: "message" | "embed";
  content?: string;
  embed?: StickyEmbedCfg;
  msgId: string;
  /** Tắt tạm (Mini App admin — Tín lệnh 2026-11-28): entry còn
   *  trong map (giữ nội dung + msgId) nhưng bot KHÔNG ghim lại cho
   *  tới khi bật lại. Bản ghi cũ không có cờ này = đang bật. */
  off?: boolean;
}

/** Sticky có đang hiệu lực không (bot chỉ ghim entry hiệu lực). */
export function stickyIsActive(entry: StickyEntry | undefined | null): boolean {
  return !!entry && !entry.off;
}

/** Tóm tắt 1 dòng cho danh sách quản lý: embed → tiêu đề embed;
 *  message → nội dung rút gọn. */
export function stickySummary(entry: StickyEntry): string {
  if (entry.kind === "embed") return entry.embed?.title || "(embed không tiêu đề)";
  return String(entry.content || "").slice(0, 120);
}

export type StickyMap = Record<string, StickyEntry>;

export function parseStickies(raw: string | null | undefined): StickyMap {
  try {
    const m = JSON.parse(raw || "{}");
    return m && typeof m === "object" && !Array.isArray(m) ? (m as StickyMap) : {};
  } catch {
    return {};
  }
}

/** Màu embed từ chuỗi hex (#rrggbb / rrggbb) → số, sai thì null —
 *  cùng quy tắc với parseStickyColor trong bot. */
export function parseStickyColor(raw: string): number | null {
  const m = (raw || "").trim().match(/^#?([0-9a-fA-F]{6})$/);
  return m ? parseInt(m[1], 16) : null;
}

export function stickyColorHex(color: number | undefined): string {
  return color === undefined ? "" : `#${color.toString(16).padStart(6, "0")}`;
}
