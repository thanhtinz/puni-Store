/**
 * Xem trước server đích từ link invite Discord — dùng ở form TẠO
 * BOOST của tool Boost Veyra (dash → Boost Discord): admin dán
 * invite là thấy ngay icon/tên/số thành viên của server sẽ boost,
 * và invite chết (sai/hết hạn/không tồn tại) bị chặn TRƯỚC khi tạo
 * boost tốn tiền (khớp lớp lỗi invalid_invite/invite_expired phía
 * Veyra — lớp chặn phía mình, Veyra vẫn kiểm lại lần cuối).
 *
 * Nguồn dữ liệu: Discord API công khai (không cần auth):
 *   GET https://discord.com/api/v10/invites/{code}
 *       ?with_counts=true&with_expiration=true
 * Response (format thật của Discord): { code, guild: { id, name,
 * icon, ... }, channel: {...}, approximate_member_count,
 * approximate_presence_count, expires_at (ISO hoặc null) }.
 * Invite không tồn tại/đã hết hạn hẳn → HTTP 404 { code: 10006,
 * message: "Unknown Invite" }. Invite có expires_at trong quá khứ
 * (hiếm — thường Discord 404 luôn) cũng coi là đã hết hạn.
 * Icon guild: https://cdn.discordapp.com/icons/{guild_id}/{icon}
 * .png?size=64 (icon động "a_..." → .gif); guild không icon →
 * iconUrl = null, giao diện dùng khối chữ viết tắt như Discord.
 */

export const DISCORD_API_BASE = "https://discord.com/api/v10";
export const DISCORD_CDN_BASE = "https://cdn.discordapp.com";

/* ───────────────── Trích mã invite ───────────────── */

/** Mã invite Discord: chữ/số/gạch nối/gạch dưới, 2–64 ký tự. */
const CODE_RE = /^[A-Za-z0-9_-]{2,64}$/;

/**
 * Trích mã invite từ mọi dạng admin có thể dán: code trần
 * ("yourserver"), "discord.gg/code", "www.discord.gg/code",
 * "discord.com/invite/code", kèm https://, dấu / cuối, query
 * (?event=...) hoặc fragment. Không trích được → null.
 */
export function extractInviteCode(input: string): string | null {
  let s = String(input ?? "").trim();
  if (!s) return null;
  // Bỏ query/fragment nếu là URL đầy đủ.
  s = s.split(/[?#]/)[0].trim();
  if (!s) return null;
  // Dạng link: có chứa "/" → lấy đoạn cuối theo mẫu host đã biết,
  // hoặc đoạn cuối cùng nếu là path kiểu .../invite/code.
  if (s.includes("/")) {
    const noProto = s.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
    const parts = noProto.split("/").filter(Boolean);
    if (parts.length === 0) return null;
    const host = (parts[0] || "").toLowerCase();
    let candidate = "";
    if (host === "discord.gg") {
      candidate = parts[1] || "";
    } else if (host === "discord.com" || host === "discordapp.com") {
      // discord.com/invite/<code>
      candidate = parts[1] === "invite" ? parts[2] || "" : "";
    } else if (parts[parts.length - 2] === "invite") {
      candidate = parts[parts.length - 1] || "";
    } else if (parts.length === 2) {
      // host lạ/code — chỉ nhận khi host trông như domain và phần
      // sau là code (vd bản sao link rút gọn) — giữ thận trọng:
      // KHÔNG nhận host lạ để tránh nuốt URL bất kỳ thành code.
      return null;
    }
    return CODE_RE.test(candidate) ? candidate : null;
  }
  return CODE_RE.test(s) ? s : null;
}

/* ───────────────── Parse response Discord ───────────────── */

export interface DiscordInvitePreview {
  code: string;
  guildId: string;
  guildName: string;
  /** URL icon thật trên CDN Discord; null = guild không có icon. */
  iconUrl: string | null;
  memberCount: number | null;
  presenceCount: number | null;
  /** Số boost hiện tại của server (guild.premium_subscription_count
   *  trong response invite công khai); null = Discord không trả. */
  boostCount: number | null;
  /** ISO hết hạn của invite; null = invite vĩnh viễn. */
  expiresAt: string | null;
}

/** Cấp boost của server suy từ số boost — mốc CHÍNH THỨC của
 *  Discord: 2 boost = Level 1, 7 = Level 2, 14 = Level 3. */
export function boostLevelFromCount(count: number | null | undefined): number {
  const n = typeof count === "number" && Number.isFinite(count) ? count : 0;
  if (n >= 14) return 3;
  if (n >= 7) return 2;
  if (n >= 2) return 1;
  return 0;
}

function numOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

/** URL icon guild trên CDN — icon động (tiền tố "a_") dùng .gif. */
export function guildIconUrl(guildId: string, icon: string | null, size = 64): string | null {
  if (!guildId || !icon) return null;
  const ext = icon.startsWith("a_") ? "gif" : "png";
  return `${DISCORD_CDN_BASE}/icons/${guildId}/${icon}.${ext}?size=${size}`;
}

/** Chữ viết tắt kiểu Discord cho guild không icon: chữ đầu của mỗi
 *  từ, tối đa 4 ký tự (vd "Puni Store" → "PS"). */
export function guildInitials(name: string): string {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return words.slice(0, 4).map((w) => w[0]).join("").toUpperCase();
}

/** Parse JSON thô của Discord invite API → preview; thiếu guild
 *  hoặc thiếu tên → null (không hiển thị được thì coi như hỏng). */
export function parseDiscordInvitePreview(raw: unknown): DiscordInvitePreview | null {
  const j = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const g = (j.guild && typeof j.guild === "object" ? j.guild : null) as Record<string, unknown> | null;
  if (!g) return null;
  const guildId = typeof g.id === "string" ? g.id : "";
  const guildName = typeof g.name === "string" ? g.name.trim() : "";
  if (!guildId || !guildName) return null;
  const icon = typeof g.icon === "string" && g.icon ? g.icon : null;
  return {
    code: typeof j.code === "string" ? j.code : "",
    guildId,
    guildName,
    iconUrl: guildIconUrl(guildId, icon),
    memberCount: numOrNull(j.approximate_member_count),
    presenceCount: numOrNull(j.approximate_presence_count),
    boostCount: numOrNull(g.premium_subscription_count),
    expiresAt: typeof j.expires_at === "string" && j.expires_at ? j.expires_at : null,
  };
}

/** Invite đã hết hạn chưa (expires_at ở quá khứ). */
export function inviteExpired(preview: DiscordInvitePreview, now = Date.now()): boolean {
  if (!preview.expiresAt) return false;
  const t = new Date(preview.expiresAt).getTime();
  return Number.isFinite(t) && t <= now;
}

/* ───────────────── Gọi Discord API (phía server) ───────────────── */

export type InvitePreviewResult =
  | { ok: true; code: string; preview: DiscordInvitePreview }
  | { ok: false; code: string | null; error: "invalid_format" | "not_found" | "expired" | "network" | "bad_response"; message: string };

export interface InvitePreviewOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  baseUrl?: string;
  now?: number;
}

/**
 * Kiểm tra + lấy xem trước của MỘT invite (nhận cả link đầy đủ —
 * tự trích code). KHÔNG ném lỗi: mọi tình huống đều trả kết quả có
 * cấu trúc để form hiển thị. Chỉ gọi từ phía server (route/action
 * nội bộ) — trình duyệt không gọi thẳng Discord.
 */
export async function fetchDiscordInvitePreview(input: string, opts?: InvitePreviewOptions): Promise<InvitePreviewResult> {
  const code = extractInviteCode(input);
  if (!code) {
    return { ok: false, code: null, error: "invalid_format", message: "Link invite chưa đúng định dạng — dán link kiểu discord.gg/… hoặc mã invite." };
  }
  const fetchImpl = opts?.fetchImpl || fetch;
  const base = (opts?.baseUrl || DISCORD_API_BASE).replace(/\/+$/, "");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts?.timeoutMs && opts.timeoutMs > 0 ? opts.timeoutMs : 10_000);
  let res: Response;
  try {
    res = await fetchImpl(`${base}/invites/${encodeURIComponent(code)}?with_counts=true&with_expiration=true`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: ctrl.signal,
    });
  } catch {
    return { ok: false, code, error: "network", message: "Không kiểm tra được invite lúc này (lỗi mạng tới Discord) — thử lại sau giây lát." };
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 404) {
    return { ok: false, code, error: "not_found", message: "Invite này không tồn tại hoặc đã hết hạn — kiểm tra lại link invite (nên dùng invite vĩnh viễn, không giới hạn lượt dùng)." };
  }
  if (!res.ok) {
    return { ok: false, code, error: "network", message: `Không kiểm tra được invite lúc này (Discord trả ${res.status}) — thử lại sau giây lát.` };
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  const preview = parseDiscordInvitePreview(json);
  if (!preview) {
    return { ok: false, code, error: "bad_response", message: "Discord trả dữ liệu invite không đọc được — thử lại sau giây lát." };
  }
  if (!preview.code) preview.code = code;
  if (inviteExpired(preview, opts?.now)) {
    return { ok: false, code, error: "expired", message: "Invite này đã hết hạn — tạo invite vĩnh viễn (không hết hạn, không giới hạn lượt dùng) rồi dán lại." };
  }
  return { ok: true, code, preview };
}

/* ───────────── Bản có cache ngắn (cho bề mặt khách) ─────────────
 * Form mua Boost phía khách tra invite LIÊN TỤC (mỗi lần dán/sửa
 * link) và route tạo đơn tra LẠI cùng link ngay sau đó — cache
 * trong bộ nhớ theo MÃ invite giúp: (1) không spam Discord API,
 * (2) lần tra ở bước tạo đơn gần như luôn trúng cache của lần xem
 * trước. TTL ngắn (60s khi tốt / 20s khi lỗi) để số boost/thành
 * viên không stale lâu; trần ~300 mục, quá trần thì xoá sạch (đơn
 * giản, đủ cho lưu lượng shop). */
const previewCache = new Map<string, { at: number; ttl: number; res: InvitePreviewResult }>();

export async function fetchDiscordInvitePreviewCached(input: string, opts?: InvitePreviewOptions): Promise<InvitePreviewResult> {
  const code = extractInviteCode(input);
  const key = code ?? String(input ?? "").trim().toLowerCase();
  const now = Date.now();
  const hit = previewCache.get(key);
  if (hit && now - hit.at < hit.ttl) return hit.res;
  const res = await fetchDiscordInvitePreview(input, opts);
  if (previewCache.size > 300) previewCache.clear();
  previewCache.set(key, { at: now, ttl: res.ok ? 60_000 : 20_000, res });
  return res;
}
