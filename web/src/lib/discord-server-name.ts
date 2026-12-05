/**
 * TÊN SERVER (guild) cho lời bot nói — lệnh Tín 2026-11-29 18:53:
 * quét toàn bot, bỏ mọi tên shop CỨNG ("BNT Shop"…) khỏi các chuỗi
 * bot gửi ra cho người dùng đọc. Tên hiển thị trong lời bot LUÔN
 * lấy ĐỘNG từ tên server Discord tại runtime qua helper này — Tín
 * đổi tên server là chữ của bot tự theo, không phải sửa code.
 *
 * Thứ tự phân giải của serverNameFor(guildId, client?):
 *  1. Cache trong tiến trình (TTL 10 phút).
 *  2. discord.js client truyền vào: guild trong cache -> fetch.
 *  3. REST GET /guilds/<id> bằng token bot đọc từ settings (bot
 *     bán hàng trước, bot ticket sau) — chạy được cả ở tiến trình
 *     không giữ client.
 *  4. Cache cũ (đã quá TTL) nếu có.
 *  5. SERVER_NAME_FALLBACK — tên server đã xác minh qua Discord
 *     API khi xây helper (2026-11-29). Chỉ tới được khi Discord
 *     không đọc nổi bằng mọi đường — thực tế là lúc bot cũng
 *     không gửi được tin đi đâu.
 */
import { getSettings } from "./settings";

export const SERVER_NAME_FALLBACK = "Puni Store";

const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { name: string; at: number }>();

async function nameFromRest(guildId: string): Promise<string | null> {
  try {
    const s: any = await getSettings().catch(() => null);
    const tokens = [s?.discord_bot_token, s?.ticket_bot_token]
      .map((t: any) => String(t || "").trim())
      .filter(Boolean);
    for (const token of tokens) {
      try {
        const r = await fetch(`https://discord.com/api/v10/guilds/${guildId}`, {
          headers: { Authorization: `Bot ${token}` },
        });
        if (!r.ok) continue;
        const g: any = await r.json().catch(() => null);
        const name = String(g?.name || "").trim();
        if (name) return name;
      } catch { /* thử token kế tiếp */ }
    }
  } catch { /* nuốt lỗi — tầng gọi còn cache cũ/fallback */ }
  return null;
}

/**
 * Tên server để bot xưng/nêu trong tin gửi ra. guildId trống ->
 * guild chính trong settings (discord_guild_id). Không đọc được
 * bằng mọi đường -> SERVER_NAME_FALLBACK.
 */
export async function serverNameFor(guildId?: string | null, client?: any): Promise<string> {
  let gid = String(guildId || "").trim();
  if (!gid) {
    const s: any = await getSettings().catch(() => null);
    gid = String(s?.discord_guild_id || "").trim();
  }
  if (!gid) return SERVER_NAME_FALLBACK;
  const hit = cache.get(gid);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.name;
  let name: string | null = null;
  try {
    const cached = client?.guilds?.cache?.get?.(gid);
    const g = cached || (client?.guilds?.fetch ? await client.guilds.fetch(gid).catch(() => null) : null);
    const n = String(g?.name || "").trim();
    if (n) name = n;
  } catch { /* ignore — còn đường REST */ }
  if (!name) name = await nameFromRest(gid);
  if (name) {
    cache.set(gid, { name, at: Date.now() });
    return name;
  }
  return hit?.name || SERVER_NAME_FALLBACK;
}
