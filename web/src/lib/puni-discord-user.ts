import { getSettings } from "./settings";

/**
 * DANH TÍNH DISCORD cho Mini App người dùng (/user): avatar +
 * banner THẬT của khách + DECO avatar đang đeo (avatar decoration
 * — Tín lệnh 2026-11-30) + danh sách role của khách trong guild
 * Puni Store — lấy phía server qua Discord REST bằng token bot
 * SHOP đang giữ trong Setting web (discord_bot_token, getSettings
 * đã giải mã — cùng cơ chế lib/discord-directory đang dùng cho
 * dropdown kênh/role). Token KHÔNG bao giờ ra log/response.
 *
 * Cache trong bộ nhớ tiến trình theo Discord ID: danh tính
 * (avatar/banner/deco/role của khách) chỉ 60 GIÂY — khách đổi
 * avatar/deco trên Discord là Mini App phải thấy gần như ngay
 * (Tín báo 2026-11-30: đổi khung rồi vẫn hiện khung cũ vì TTL
 * cũ 10 phút); riêng map role của guild giữ 10 phút (endpoint
 * roles nặng hơn, role guild đổi hiếm).
 * Mọi lỗi (thiếu token, Discord trả lỗi, khách không ở trong
 * guild) đều FAIL-SOFT: avatar lùi về avatar mặc định của Discord
 * tính từ ID, banner = null (UI ẩn hẳn khối banner), roles = []
 * (tính lượt pick stock coi như không có rule role — engine bot
 * vẫn là nơi chốt khi pick thật).
 */

export const PUNI_GUILD_ID = "1505404647924564091";

/** Role STAFF của guild Puni Store (hợp đồng app nhân viên 2026-11-30):
 *  Nhân viên + Quản lý. Staff khi identity.roles giao tập này khác rỗng. */
export const PUNI_STAFF_ROLE_IDS = ["1505406310311657624", "1505406211636592780"] as const;

export function isPuniStaffRoles(roles: string[] | null | undefined): boolean {
  if (!roles?.length) return false;
  return roles.some((r) => (PUNI_STAFF_ROLE_IDS as readonly string[]).includes(r));
}

export type PuniDiscordIdentity = {
  avatarUrl: string;
  bannerUrl: string | null;
  /** URL ảnh DECO avatar khách đang đeo (avatar_decoration_data
   *  của GET /users/{id} -> CDN avatar-decoration-presets). Khách
   *  không đeo deco / không lấy được dữ liệu -> null sạch (UI
   *  không phủ lớp deco). */
  avatarDecorationUrl: string | null;
  /** Username THẬT (@...) từ Discord API — nguồn chuẩn duy nhất
   *  cho tên đăng nhập hiển thị (DB bot/web từng giữ tên sai —
   *  sự cố "probe-prefix" 2026-11-30). null = không lấy được. */
  username: string | null;
  /** Tên hiển thị THẬT (global_name) từ Discord API; null khi
   *  user không đặt tên hiển thị (UI lùi về username) hoặc khi
   *  không lấy được dữ liệu Discord. */
  globalName: string | null;
  /** KIỂU TÊN HIỂN THỊ Discord (display_name_styles của GET
   *  /users/{id} — font/effect/màu Nitro, Tín lệnh 2026-11-30):
   *  đã chuẩn hoá màu sang hex; null khi user không đặt style
   *  hoặc không lấy được dữ liệu (UI hiện tên như thường). */
  displayNameStyle: PuniDisplayNameStyle | null;
  /** Role ID khách đang giữ trong guild Puni Store. */
  roles: string[];
  /** Role của khách kèm TÊN + MÀU + ICON Discord (đã bỏ
   *  @everyone, sắp theo vị trí role cao -> thấp như Discord hiển
   *  thị) — hồ sơ /user hiện dạng chip (Tín lệnh 2026-11-30). */
  guildRoles: PuniGuildRole[];
};

export type PuniGuildRole = {
  id: string;
  name: string;
  color: string;
  /** URL icon ẢNH của role (CDN role-icons) — role không đặt icon
   *  ảnh thì null (Tín lệnh 2026-11-30: chip role + rank phải lấy
   *  ĐÚNG icon của role). */
  iconUrl: string | null;
  /** Emoji unicode của role (role dùng emoji thay icon ảnh);
   *  không có thì null. */
  emoji: string | null;
};

/** Kiểu tên hiển thị Discord đã chuẩn hoá: font_id + effect_id
 *  giữ nguyên số của Discord (UI map sang font/CSS tương đương —
 *  xem activity-user), colors đã đổi từ số thập phân sang hex
 *  "#RRGGBB" theo đúng thứ tự Discord trả (Solid/Neon/Toon/Pop/
 *  Glow dùng colors[0]; Gradient dùng 2 màu; Prism dùng 5 màu). */
export type PuniDisplayNameStyle = {
  fontId: number;
  effectId: number;
  colors: string[];
};

/** Icon hiển thị của 1 role: icon ảnh (iconUrl) hoặc emoji
 *  unicode; role không có cả hai -> null (UI lùi về icon mặc
 *  định/chấm màu). Dùng cho huy hiệu + thẻ Rank. */
export type PuniRoleVisual = { iconUrl: string | null; emoji: string | null };

/** 1 dòng trong map role của guild (tên/màu/vị trí + icon thô từ
 *  Discord API: hash icon ảnh + unicode_emoji). */
export type PuniGuildRoleEntry = {
  name: string; color: string; position: number;
  icon: string | null; emoji: string | null;
};

const API_BASE = process.env.DISCORD_API_BASE || "https://discord.com/api/v10";
/** TTL cache DANH TÍNH theo Discord ID (avatar/banner/deco/
 *  role của khách): 60 giây. */
const IDENTITY_CACHE_TTL_MS = 60_000;
/** TTL cache MAP ROLE của guild (/guilds/{id}/roles): 10 phút. */
const GUILD_ROLES_CACHE_TTL_MS = 10 * 60_000;
const cache = new Map<string, { at: number; value: PuniDiscordIdentity }>();
const guildRolesCache = new Map<string, { at: number; value: Map<string, PuniGuildRoleEntry> }>();

export function clearPuniDiscordIdentityCache() {
  cache.clear();
  guildRolesCache.clear();
}

/** Màu role Discord (số nguyên) -> hex cho chip hồ sơ. 0 = role
 *  không đặt màu -> xám mặc định kiểu Discord. */
export function discordRoleColorHex(color: number | null | undefined): string {
  const n = Math.floor(Number(color) || 0);
  if (n <= 0) return "#99AAB5";
  return `#${n.toString(16).padStart(6, "0")}`;
}

/** Màu Discord dạng số thập phân (0..16777215) -> "#RRGGBB".
 *  Số ngoài miền/không hợp lệ -> null (nơi gọi tự bỏ màu đó). */
export function discordColorHex(value: unknown): string | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 0xffffff) return null;
  return `#${Math.floor(n).toString(16).padStart(6, "0")}`;
}

/** Chuẩn hoá `display_name_styles` THÔ từ user object của
 *  Discord ({ font_id, effect_id, colors: number[] }) -> kiểu
 *  đã đổi màu sang hex. User không đặt style (null/thiếu) hoặc
 *  dữ liệu rác -> null sạch. Font/effect thiếu số -> mặc định
 *  11 (gg sans) / 1 (Solid) như Discord. Hàm thuần — test trực
 *  tiếp bằng mock response. */
export function parseDisplayNameStyles(raw: unknown): PuniDisplayNameStyle | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const fontId = Number(r.font_id);
  const effectId = Number(r.effect_id);
  const colorsRaw = Array.isArray(r.colors) ? r.colors : [];
  const colors = colorsRaw.map((c) => discordColorHex(c)).filter((c): c is string => !!c);
  const hasFont = Number.isFinite(fontId) && fontId > 0;
  const hasEffect = Number.isFinite(effectId) && effectId > 0;
  if (!hasFont && !hasEffect && colors.length === 0) return null;
  return {
    fontId: hasFont ? Math.floor(fontId) : 11,
    effectId: hasEffect ? Math.floor(effectId) : 1,
    colors,
  };
}

/** Avatar mặc định của Discord cho tài khoản không avatar:
 *  index = (user_id >> 22) % 6 (chuẩn Discord cho username mới). */
export function discordDefaultAvatarUrl(discordId: string): string {
  let idx = 0;
  try { idx = Number((BigInt(discordId) >> BigInt(22)) % BigInt(6)); } catch { idx = 0; }
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

/** Dựng URL CDN từ hash Discord: hash bắt đầu "a_" = ảnh động
 *  (gif), còn lại png cho avatar / webp cho banner. */
export function discordAvatarUrl(discordId: string, avatarHash: string | null | undefined): string {
  if (!avatarHash) return discordDefaultAvatarUrl(discordId);
  const ext = avatarHash.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/avatars/${discordId}/${avatarHash}.${ext}?size=256`;
}

export function discordBannerUrl(discordId: string, bannerHash: string | null | undefined): string | null {
  if (!bannerHash) return null;
  const ext = bannerHash.startsWith("a_") ? "gif" : "webp";
  return `https://cdn.discordapp.com/banners/${discordId}/${bannerHash}.${ext}?size=600`;
}

/** URL ảnh DECO avatar từ `asset` của avatar_decoration_data
 *  (GET /users/{id}): ảnh preset trên CDN avatar-decoration-
 *  presets, luôn .png. Asset rỗng/null -> null (không đeo deco).
 *  Hàm thuần — test trực tiếp. */
export function discordAvatarDecorationUrl(asset: string | null | undefined): string | null {
  if (!asset) return null;
  return `https://cdn.discordapp.com/avatar-decoration-presets/${asset}.png`;
}

/** URL icon ẢNH của role trên CDN Discord (role-icons). Hash
 *  rỗng/null -> null (role không có icon ảnh). */
export function discordRoleIconUrl(roleId: string, iconHash: string | null | undefined): string | null {
  if (!iconHash) return null;
  return `https://cdn.discordapp.com/role-icons/${roleId}/${iconHash}.png?size=64`;
}

/** Icon hiển thị của role từ 1 dòng map guild: có icon ảnh ->
 *  iconUrl; có unicode_emoji -> emoji; KHÔNG có cả hai -> null
 *  sạch (UI lùi về icon mặc định). Hàm thuần — test trực tiếp. */
export function puniRoleVisual(roleId: string, entry: { icon: string | null; emoji: string | null } | null | undefined): PuniRoleVisual | null {
  if (!entry) return null;
  const iconUrl = discordRoleIconUrl(roleId, entry.icon);
  const emoji = entry.emoji || null;
  if (!iconUrl && !emoji) return null;
  return { iconUrl, emoji };
}

/** Dựng danh sách role của 1 member từ map guild: bỏ @everyone,
 *  sắp vị trí cao -> thấp, kèm icon/emoji từng role. Hàm thuần —
 *  test trực tiếp không cần Discord. */
export function buildGuildRoles(roleIds: string[], guildId: string, roleMap: Map<string, PuniGuildRoleEntry>): PuniGuildRole[] {
  return roleIds
    .filter((id) => id !== guildId && roleMap.has(id))
    .map((id) => ({ id, entry: roleMap.get(id)! }))
    .sort((a, b) => b.entry.position - a.entry.position)
    .map(({ id, entry }) => ({
      id,
      name: entry.name,
      color: entry.color,
      iconUrl: discordRoleIconUrl(id, entry.icon),
      emoji: entry.emoji || null,
    }));
}

async function discordGet(token: string, path: string): Promise<any | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, { headers: { Authorization: `Bot ${token}` } });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

/** Map role của cả guild (id -> tên/màu/vị trí/icon), cache 10
 *  phút theo guild. Lỗi Discord -> trả map cache cũ (nếu có) hoặc
 *  rỗng. */
async function getGuildRoleMap(token: string, guildId: string): Promise<Map<string, PuniGuildRoleEntry>> {
  const hit = guildRolesCache.get(guildId);
  if (hit && Date.now() - hit.at < GUILD_ROLES_CACHE_TTL_MS) return hit.value;
  const list = await discordGet(token, `/guilds/${guildId}/roles`);
  if (!Array.isArray(list)) return hit?.value ?? new Map();
  const map = new Map<string, PuniGuildRoleEntry>();
  for (const r of list) {
    const id = String(r?.id || "");
    if (!id) continue;
    map.set(id, {
      name: String(r?.name || ""),
      color: discordRoleColorHex(r?.color),
      position: Number(r?.position) || 0,
      icon: typeof r?.icon === "string" && r.icon ? r.icon : null,
      emoji: typeof r?.unicode_emoji === "string" && r.unicode_emoji ? r.unicode_emoji : null,
    });
  }
  guildRolesCache.set(guildId, { at: Date.now(), value: map });
  return map;
}

/** Nạp map role guild từ Setting (token bot + guild cấu hình) —
 *  dùng chung cache với đường identity. Thiếu token -> null. */
async function loadGuildRoleMap(): Promise<Map<string, PuniGuildRoleEntry> | null> {
  const s = await getSettings().catch(() => null);
  const token = (s?.discord_bot_token || "").trim();
  if (!token) return null;
  const guildId = (s?.discord_guild_id || "").trim() || PUNI_GUILD_ID;
  return getGuildRoleMap(token, guildId);
}

/** Icon THẬT của 1 role theo ID (cho huy hiệu/thẻ Rank): role có
 *  icon ảnh -> URL CDN role-icons; có unicode_emoji -> emoji đó;
 *  role không có icon nào / không tìm thấy / thiếu token -> null
 *  (UI lùi về icon mặc định). Không ném lỗi. */
export async function getPuniRoleVisual(roleId: string): Promise<PuniRoleVisual | null> {
  if (!/^\d{5,25}$/.test(roleId || "")) return null;
  const map = await loadGuildRoleMap().catch(() => null);
  if (!map) return null;
  return puniRoleVisual(roleId, map.get(roleId));
}

/** Lấy danh tính Discord của 1 khách (có cache). Không ném lỗi. */
export async function getPuniDiscordIdentity(discordId: string): Promise<PuniDiscordIdentity> {
  const fallback: PuniDiscordIdentity = { avatarUrl: discordDefaultAvatarUrl(discordId), bannerUrl: null, avatarDecorationUrl: null, username: null, globalName: null, displayNameStyle: null, roles: [], guildRoles: [] };
  if (!/^\d{5,25}$/.test(discordId)) return fallback;
  const hit = cache.get(discordId);
  if (hit && Date.now() - hit.at < IDENTITY_CACHE_TTL_MS) return hit.value;

  const s = await getSettings().catch(() => null);
  const token = (s?.discord_bot_token || "").trim();
  if (!token) return fallback;
  const guildId = (s?.discord_guild_id || "").trim() || PUNI_GUILD_ID;

  const [user, member] = await Promise.all([
    discordGet(token, `/users/${discordId}`),
    discordGet(token, `/guilds/${guildId}/members/${discordId}`),
  ]);
  const roleIds: string[] = Array.isArray(member?.roles) ? member.roles.map((r: unknown) => String(r)) : [];
  // Tên + màu + icon role cho chip hồ sơ: chỉ gọi thêm endpoint
  // roles khi khách thật sự có role; bỏ @everyone (id trùng
  // guildId), sắp cao -> thấp (buildGuildRoles).
  let guildRoles: PuniGuildRole[] = [];
  if (roleIds.length) {
    const roleMap = await getGuildRoleMap(token, guildId);
    guildRoles = buildGuildRoles(roleIds, guildId, roleMap);
  }
  const value: PuniDiscordIdentity = {
    avatarUrl: discordAvatarUrl(discordId, user?.avatar),
    bannerUrl: discordBannerUrl(discordId, user?.banner),
    // Deco đang đeo: avatar_decoration_data = { asset, sku_id }
    // — chỉ lấy asset dựng URL CDN; không có object/asset -> null.
    avatarDecorationUrl: discordAvatarDecorationUrl(
      typeof user?.avatar_decoration_data?.asset === "string" && user.avatar_decoration_data.asset
        ? user.avatar_decoration_data.asset
        : null,
    ),
    username: typeof user?.username === "string" && user.username ? user.username : null,
    globalName: typeof user?.global_name === "string" && user.global_name ? user.global_name : null,
    // Kiểu tên hiển thị (font/effect/màu) — user object trả sẵn
    // display_name_styles; không đặt style -> null (UI tên thường).
    displayNameStyle: parseDisplayNameStyles(user?.display_name_styles),
    roles: roleIds,
    guildRoles,
  };
  // Chỉ cache khi ít nhất 1 trong 2 đường có dữ liệu thật — lỗi
  // tạm thời của Discord không bị ghim 10 phút.
  if (user || member) cache.set(discordId, { at: Date.now(), value });
  return value;
}

/* ---------- Tìm thành viên guild cho ô chọn khách (form tạo đơn staff) ----------
 * Tín lệnh 2026-11-30 19:53 EST: ô khách hàng phải tìm được theo
 * username/tên hiển thị/Discord ID trong TOÀN BỘ thành viên server —
 * kể cả khách MỚI chưa từng có dòng DiscordUser trong DB bot (đường
 * tạo đơn qua lõi /taodon tự xử lý khách mới). Mọi lỗi REST đều
 * FAIL-SOFT trả rỗng/null: route gộp kết quả tự lùi về danh sách
 * khách trong DB, staff vẫn nhập ID tay được. Token không ra log. */

export type PuniGuildMemberHit = {
  id: string;
  username: string;
  globalName: string | null;
  displayName: string;
  avatarUrl: string;
};

/** Chuẩn hoá 1 member object của Discord REST ({user, nick,
 *  avatar}) — bỏ tài khoản bot. Hàm thuần, không gọi mạng. */
export function mapPuniGuildMemberHit(member: any, guildId: string): PuniGuildMemberHit | null {
  const u = member?.user;
  if (!u?.id || u.bot) return null;
  const id = String(u.id);
  const guildAvatar = typeof member?.avatar === "string" && member.avatar
    ? `https://cdn.discordapp.com/guilds/${guildId}/users/${id}/avatars/${member.avatar}.${member.avatar.startsWith("a_") ? "gif" : "png"}?size=64`
    : null;
  return {
    id,
    username: String(u.username || ""),
    globalName: typeof u.global_name === "string" && u.global_name ? u.global_name : null,
    displayName: String(member?.nick || u.global_name || u.username || id),
    avatarUrl: guildAvatar || discordAvatarUrl(id, typeof u.avatar === "string" ? u.avatar : null),
  };
}

async function loadBotRestConfig(): Promise<{ token: string; guildId: string } | null> {
  const s = await getSettings().catch(() => null);
  const token = (s?.discord_bot_token || "").trim();
  if (!token) return null;
  const guildId = (s?.discord_guild_id || "").trim() || PUNI_GUILD_ID;
  return { token, guildId };
}

/** Tìm thành viên guild theo username/tên hiển thị (Discord
 *  members/search, tối đa 20, bỏ bot). Query < 2 ký tự -> []. */
export async function searchPuniGuildMembers(query: string): Promise<PuniGuildMemberHit[]> {
  const q = query.trim().slice(0, 50);
  if (q.length < 2) return [];
  const cfg = await loadBotRestConfig();
  if (!cfg) return [];
  const rows = await discordGet(cfg.token, `/guilds/${cfg.guildId}/members/search?query=${encodeURIComponent(q)}&limit=20`);
  if (!Array.isArray(rows)) return [];
  return rows
    .map((r: any) => mapPuniGuildMemberHit(r, cfg.guildId))
    .filter((x: PuniGuildMemberHit | null): x is PuniGuildMemberHit => !!x);
}

/** Tra ĐÚNG 1 thành viên theo Discord ID đầy đủ (members/{id}).
 *  Không ở trong guild / lỗi REST -> null. */
export async function getPuniGuildMember(discordId: string): Promise<PuniGuildMemberHit | null> {
  if (!/^\d{5,25}$/.test(discordId || "")) return null;
  const cfg = await loadBotRestConfig();
  if (!cfg) return null;
  const member = await discordGet(cfg.token, `/guilds/${cfg.guildId}/members/${discordId}`);
  if (!member) return null;
  return mapPuniGuildMemberHit(member, cfg.guildId);
}
