import { getSettings } from "./settings";
import { ticketGuildId } from "./tickets";

/**
 * Thư mục kênh + role của guild chính — nguồn dữ liệu cho các DROPDOWN
 * chọn kênh/role trong Mini App admin + web (thay ô nhập ID tay, lệnh
 * Tín 2026-11-29). Đọc thẳng Discord REST bằng token của bot thuộc bề
 * mặt: shop (Mini App + web owner) dùng token bot SHOP, ticket dùng
 * token bot TICKET — cùng guild 1505404647924564091.
 *
 * Cache phía server 60 giây theo bề mặt để các form không bắn REST
 * liên tục. Lỗi (thiếu token, Discord trả lỗi) KHÔNG ném ra ngoài:
 * trả { ok:false, error } để UI hiện "không tải được danh sách" và
 * GIỮ NGUYÊN giá trị đã lưu — admin không bao giờ mất cấu hình cũ
 * chỉ vì dropdown rỗng.
 */

export interface DirChannel {
  id: string;
  name: string;
  parentId: string | null;
}

export interface DirChannelGroup {
  categoryId: string | null;
  categoryName: string | null;
  channels: DirChannel[];
}

export interface DirCategory {
  id: string;
  name: string;
}

export interface DirRole {
  id: string;
  name: string;
  /** Màu role dạng #rrggbb, hoặc null khi role không đặt màu. */
  color: string | null;
}

export interface GuildDirectory {
  ok: boolean;
  error?: string;
  /** Kênh text/announcement đã nhóm theo category cha (nhóm không cha đứng đầu). */
  groups: DirChannelGroup[];
  /** Chỉ các category (cho các trường chọn "danh mục cha"). */
  categories: DirCategory[];
  roles: DirRole[];
}

const EMPTY: GuildDirectory = { ok: false, groups: [], categories: [], roles: [] };

const CH_TEXT = 0;
const CH_CATEGORY = 4;
const CH_ANNOUNCEMENT = 5;

/** Chuẩn hoá danh sách channel thô của Discord: chỉ giữ kênh text +
 *  announcement + category; sắp xếp theo position của Discord; nhóm
 *  kênh con dưới category của chúng, kênh không cha thành nhóm đầu. */
export function shapeGuildChannels(raw: any[]): { groups: DirChannelGroup[]; categories: DirCategory[] } {
  const list = Array.isArray(raw) ? raw : [];
  const cats = list
    .filter((c) => c && c.type === CH_CATEGORY)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const categories: DirCategory[] = cats.map((c) => ({ id: String(c.id), name: String(c.name || c.id) }));
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const texts = list
    .filter((c) => c && (c.type === CH_TEXT || c.type === CH_ANNOUNCEMENT))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const byParent = new Map<string | null, DirChannel[]>();
  for (const c of texts) {
    const parent = c.parent_id && catName.has(String(c.parent_id)) ? String(c.parent_id) : null;
    const arr = byParent.get(parent) || [];
    arr.push({ id: String(c.id), name: String(c.name || c.id), parentId: parent });
    byParent.set(parent, arr);
  }
  const groups: DirChannelGroup[] = [];
  if (byParent.has(null)) groups.push({ categoryId: null, categoryName: null, channels: byParent.get(null)! });
  for (const cat of categories) {
    const channels = byParent.get(cat.id);
    if (channels && channels.length) groups.push({ categoryId: cat.id, categoryName: cat.name, channels });
  }
  return { groups, categories };
}

/** Chuẩn hoá role thô: bỏ @everyone (id trùng guild) và role managed
 *  (role của bot/integration — không gán tay cho người được), sắp xếp
 *  theo position giảm dần như danh sách role trong Discord. */
export function shapeGuildRoles(raw: any[], guildId: string): DirRole[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .filter((r) => r && String(r.id) !== String(guildId) && !r.managed)
    .sort((a, b) => (b.position ?? 0) - (a.position ?? 0))
    .map((r) => ({
      id: String(r.id),
      name: String(r.name || r.id),
      color: typeof r.color === "number" && r.color > 0 ? `#${r.color.toString(16).padStart(6, "0")}` : null,
    }));
}

const API_BASE = process.env.DISCORD_API_BASE || "https://discord.com/api/v10";
const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; dir: GuildDirectory }>();

export function clearDirectoryCache() {
  cache.clear();
}

async function discordGet(token: string, path: string): Promise<any> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bot ${token}` },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (data && (data.message || data.code)) || `HTTP ${res.status}`;
    throw new Error(`Discord API GET ${path}: ${msg}`);
  }
  return data;
}

/** Đọc thư mục guild bằng token truyền vào. Không bao giờ ném lỗi. */
export async function fetchGuildDirectory(token: string, guildId: string, cacheKey: string): Promise<GuildDirectory> {
  if (!token) return { ...EMPTY, error: "Chưa cấu hình token bot — không tải được danh sách kênh/role." };
  if (!guildId) return { ...EMPTY, error: "Chưa cấu hình ID server (guild)." };
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.dir;
  try {
    const [channelsRaw, rolesRaw] = await Promise.all([
      discordGet(token, `/guilds/${guildId}/channels`),
      discordGet(token, `/guilds/${guildId}/roles`),
    ]);
    const { groups, categories } = shapeGuildChannels(channelsRaw);
    const dir: GuildDirectory = { ok: true, groups, categories, roles: shapeGuildRoles(rolesRaw, guildId) };
    cache.set(cacheKey, { at: Date.now(), dir });
    return dir;
  } catch (e: any) {
    return { ...EMPTY, error: `Không tải được danh sách từ Discord: ${String(e?.message || e)}` };
  }
}

/** Bề mặt SHOP (Mini App admin + web owner): token bot shop. Guild lấy
 *  qua ticketGuildId (setting → lùi về guild chính mặc định) giống hệt
 *  bề mặt ticket: setting discord_guild_id bị trống từng làm MỌI
 *  dropdown kênh/role phía shop báo "không tải được danh sách" dù
 *  token vẫn sống (sự cố 2026-11-30) — không để một ô cấu hình trống
 *  đánh sập cả thư mục kênh nữa. */
export async function shopGuildDirectory(): Promise<GuildDirectory> {
  const s = await getSettings();
  return fetchGuildDirectory(s.discord_bot_token || "", ticketGuildId(s), "shop");
}

/** Bề mặt TICKET: token bot ticket (guild lấy theo ticketGuildId). */
export async function ticketGuildDirectory(): Promise<GuildDirectory> {
  const s = await getSettings();
  return fetchGuildDirectory(s.ticket_bot_token || "", ticketGuildId(s), "ticket");
}
