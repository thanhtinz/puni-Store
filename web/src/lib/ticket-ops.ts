/**
 * Cổng vận hành bot ticket — logic THUẦN (không DB, không mạng) dùng
 * chung cho: process bot (bot/ticket-index.ts quyết định đăng nhập),
 * trang Vận hành bot của dashboard ticket (hiển thị trạng thái) và
 * test. Nguồn sự thật duy nhất về "bot có được phép chạy không" và
 * "trạng thái kết nối suy từ nhịp tim".
 *
 * Nhịp tim: process bot ghi setting ticket_bot_status_json mỗi lần
 * đăng nhập (và agent heartbeat ghi lại định kỳ) dạng
 * {botTag, username, at}. Quá 3 phút không có nhịp mới = coi như mất
 * kết nối — cùng ngưỡng pill trạng thái ở header dashboard.
 */

export const TICKET_BOT_HEARTBEAT_FRESH_MS = 3 * 60 * 1000;

/** Công tắc vận hành: CHỈ tắt khi setting ghi đúng "0". Chưa set /
 *  giá trị lạ = BẬT (bot đang chạy thật trên production — deploy thêm
 *  công tắc không được làm bot tắt oan). */
export function ticketBotEnabled(s: Record<string, string>): boolean {
  return s.ticket_bot_enabled !== "0";
}

export interface TicketBotHeartbeat { botTag: string; username: string; at: number }

export function parseTicketBotHeartbeat(s: Record<string, string>): TicketBotHeartbeat | null {
  const raw = (s.ticket_bot_status_json || "").trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    if (!j || typeof j !== "object") return null;
    const at = j.at ? new Date(j.at).getTime() : 0;
    return {
      botTag: String(j.botTag || ""),
      username: String(j.username || ""),
      at: Number.isFinite(at) ? at : 0,
    };
  } catch { return null; }
}

export type TicketBotConnState = "DISABLED" | "UNCONFIGURED" | "ONLINE" | "OFFLINE";

export interface TicketBotConnection {
  state: TicketBotConnState;
  enabled: boolean;
  hasToken: boolean;
  heartbeat: TicketBotHeartbeat | null;
  /** Nhịp tim còn tươi (< 3 phút) tại thời điểm `now`. */
  fresh: boolean;
}

/** Suy trạng thái kết nối theo đúng thứ tự ưu tiên: công tắc tắt >
 *  chưa có token > nhịp tim tươi > mất kết nối. */
export function ticketBotConnection(s: Record<string, string>, now: number = Date.now()): TicketBotConnection {
  const enabled = ticketBotEnabled(s);
  const hasToken = !!(s.ticket_bot_token || "").trim();
  const heartbeat = parseTicketBotHeartbeat(s);
  const fresh = !!heartbeat && heartbeat.at > 0 && now - heartbeat.at < TICKET_BOT_HEARTBEAT_FRESH_MS;
  let state: TicketBotConnState;
  if (!enabled) state = "DISABLED";
  else if (!hasToken) state = "UNCONFIGURED";
  else if (fresh) state = "ONLINE";
  else state = "OFFLINE";
  return { state, enabled, hasToken, heartbeat, fresh };
}
