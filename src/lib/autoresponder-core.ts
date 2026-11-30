// Lõi THUẦN của AUTORESPONDER (đợt 6 — đưa qua cơ chế bot cũ):
// parse cấu hình JSON, khớp 6 loại, cửa sổ giờ VN, render token,
// dựng payload snapshot. Không chạm DB/Discord client để test được.
// Hợp đồng ArResponse/ArConfig giữ đúng bản cũ để trang cấu hình
// Mini App dùng lại nguyên vẹn (chỉ đổi nguồn dữ liệu sang puni_store).

export const AR_MATCH_TYPES = ["EXACT", "CONTAINS", "STARTS_WITH", "ENDS_WITH", "REGEX", "ANY"] as const;
export type ArMatchType = (typeof AR_MATCH_TYPES)[number];

export interface ArEmbedCfg {
  title?: string;
  description?: string;
  color?: string; // "#RRGGBB"
  imageUrl?: string;
  thumbnailUrl?: string;
  footer?: string;
}
export interface ArButtonCfg { label: string; url: string }
export interface ArSelectOptionCfg { label: string; responseIndex: number }
export interface ArSelectCfg { placeholder?: string; options: ArSelectOptionCfg[] }
export interface ArResponse {
  kind: "TEXT" | "EMBED";
  content?: string;
  embed?: ArEmbedCfg;
  buttons?: ArButtonCfg[];
  select?: ArSelectCfg | null;
  mentionUser?: boolean;
  mentionRoleIds?: string[];
}

/** Cấu hình đã parse của một responder (dạng engine/API dùng). */
export interface ArConfig {
  id: string;
  guildId: string;
  name: string;
  enabled: boolean;
  priority: number;
  matchType: ArMatchType;
  triggers: string[];
  caseSensitive: boolean;
  responses: ArResponse[];
  randomResponse: boolean;
  channelIds: string[];
  ticketOnly: boolean;
  roleIds: string[];
  ignoreStaff: boolean;
  ignoreBots: boolean;
  perUserLimit: number;
  cooldownSec: number;
  activeFrom: string | null;
  activeTo: string | null;
  maxTriggers: number;
  delaySec: number;
  deleteTrigger: boolean;
  replyMode: boolean;
  dmMode: boolean;
  triggerCount: number;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Payload đã render, chốt tại lúc pick — snapshot vào hàng đợi bền. */
export interface ArPayload {
  content?: string;
  embed?: {
    title?: string;
    description?: string;
    color?: number;
    imageUrl?: string;
    thumbnailUrl?: string;
    footer?: string;
  } | null;
  buttons?: ArButtonCfg[];
  select?: ArSelectCfg | null;
  allowedMentions: { users: string[]; roles: string[] };
}

/* ---------------- Parse JSON an toàn ---------------- */

function jsonArray(raw: string | null | undefined): unknown[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function parseArTriggers(raw: string | null | undefined): string[] {
  return jsonArray(raw).filter((x): x is string => typeof x === "string" && x.length > 0);
}

const SNOWFLAKE = /^\d{5,32}$/;
export function parseArSnowflakes(raw: string | null | undefined): string[] {
  return jsonArray(raw).filter((x): x is string => typeof x === "string" && SNOWFLAKE.test(x));
}

function cleanStr(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
}

export function parseArResponses(raw: string | null | undefined): ArResponse[] {
  const out: ArResponse[] = [];
  for (const item of jsonArray(raw)) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const kind = r.kind === "EMBED" ? "EMBED" : "TEXT";
    const resp: ArResponse = { kind };
    const content = cleanStr(r.content, 2000);
    if (content) resp.content = content;
    if (r.embed && typeof r.embed === "object") {
      const e = r.embed as Record<string, unknown>;
      const embed: ArEmbedCfg = {};
      const title = cleanStr(e.title, 256);
      if (title) embed.title = title;
      const description = cleanStr(e.description, 4000);
      if (description) embed.description = description;
      const color = cleanStr(e.color, 16);
      if (color) embed.color = color;
      const imageUrl = cleanStr(e.imageUrl, 600);
      if (imageUrl) embed.imageUrl = imageUrl;
      const thumbnailUrl = cleanStr(e.thumbnailUrl, 600);
      if (thumbnailUrl) embed.thumbnailUrl = thumbnailUrl;
      const footer = cleanStr(e.footer, 2048);
      if (footer) embed.footer = footer;
      resp.embed = embed;
    }
    if (Array.isArray(r.buttons)) {
      const buttons: ArButtonCfg[] = [];
      for (const b of r.buttons.slice(0, 5)) {
        if (!b || typeof b !== "object") continue;
        const label = cleanStr((b as Record<string, unknown>).label, 80);
        const url = cleanStr((b as Record<string, unknown>).url, 600);
        if (label && url) buttons.push({ label, url });
      }
      if (buttons.length) resp.buttons = buttons;
    }
    if (r.select && typeof r.select === "object") {
      const s = r.select as Record<string, unknown>;
      const options: ArSelectOptionCfg[] = [];
      if (Array.isArray(s.options)) {
        for (const o of s.options.slice(0, 25)) {
          if (!o || typeof o !== "object") continue;
          const label = cleanStr((o as Record<string, unknown>).label, 100);
          const responseIndex = Number((o as Record<string, unknown>).responseIndex);
          if (label && Number.isInteger(responseIndex) && responseIndex >= 0) options.push({ label, responseIndex });
        }
      }
      resp.select = { placeholder: cleanStr(s.placeholder, 150), options };
    } else if (r.select === null) {
      resp.select = null;
    }
    if (r.mentionUser === true) resp.mentionUser = true;
    if (Array.isArray(r.mentionRoleIds)) {
      const ids = r.mentionRoleIds.filter((x): x is string => typeof x === "string" && SNOWFLAKE.test(x));
      if (ids.length) resp.mentionRoleIds = [...new Set(ids)].slice(0, 10);
    }
    out.push(resp);
  }
  return out;
}

/* ---------------- Khớp ---------------- */

export function compileArRegex(pattern: string, insensitive = false): RegExp | null {
  try {
    return new RegExp(pattern, insensitive ? "i" : "");
  } catch {
    return null;
  }
}

/** Heuristic chặn regex thảm hoạ (lượng tử lồng nhau kiểu (a+)+ ). */
export function arRegexDangerous(pattern: string): boolean {
  if (pattern.length > 500) return true;
  if (/\([^)]*[+*][^)]*\)\s*[+*{]/.test(pattern)) return true;
  if (/(\.\*){3,}/.test(pattern)) return true;
  return false;
}

/** Trả từ khoá đã khớp (để ghi log) hoặc null. ANY luôn khớp. */
export function matchArTrigger(
  matchType: ArMatchType,
  triggers: string[],
  content: string,
  caseSensitive: boolean,
): string | null {
  if (matchType === "ANY") return "(mọi tin nhắn)";
  const hay = caseSensitive ? content : content.toLowerCase();
  for (const raw of triggers) {
    const needle = caseSensitive ? raw : raw.toLowerCase();
    if (!needle) continue;
    switch (matchType) {
      case "EXACT":
        if (hay.trim() === needle.trim()) return raw;
        break;
      case "CONTAINS":
        if (hay.includes(needle)) return raw;
        break;
      case "STARTS_WITH":
        if (hay.trimStart().startsWith(needle)) return raw;
        break;
      case "ENDS_WITH":
        if (hay.trimEnd().endsWith(needle)) return raw;
        break;
      case "REGEX": {
        if (arRegexDangerous(raw)) break;
        const re = compileArRegex(raw, !caseSensitive);
        if (re && re.test(content)) return raw;
        break;
      }
      default:
        break;
    }
  }
  return null;
}

/* ---------------- Cửa sổ giờ (Asia/Ho_Chi_Minh) ---------------- */

function vnMinutesOfDay(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return (h % 24) * 60 + m;
}

function parseHm(v: string | null): number | null {
  if (!v) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** from/to dạng "HH:MM"; from > to = qua nửa đêm; thiếu 1 đầu = cả ngày. */
export function arInActiveWindow(from: string | null, to: string | null, now: Date): boolean {
  const f = parseHm(from);
  const t = parseHm(to);
  if (f === null || t === null) return true;
  if (f === t) return true;
  const cur = vnMinutesOfDay(now);
  if (f < t) return cur >= f && cur < t;
  return cur >= f || cur < t;
}

/* ---------------- Điều kiện ---------------- */

export interface ArEvalCtx {
  channelId: string;
  userId: string;
  memberRoleIds: string[];
  isStaff: boolean;
  isBot: boolean;
  isTicketChannel: boolean;
}

export interface ArUserStats {
  sentCount: number;
  lastSentAt: number | null; // epoch ms
}

/** Điều kiện TĨNH (không cần thống kê): kênh/role/staff/bot/ticket/giờ. */
export function arPassesStaticConditions(r: ArConfig, ctx: ArEvalCtx, now: Date): boolean {
  if (!r.enabled) return false;
  if (ctx.isBot && r.ignoreBots) return false;
  if (ctx.isStaff && r.ignoreStaff) return false;
  if (r.channelIds.length && !r.channelIds.includes(ctx.channelId)) return false;
  if (r.ticketOnly && !ctx.isTicketChannel) return false;
  if (r.roleIds.length && !r.roleIds.some((id) => ctx.memberRoleIds.includes(id))) return false;
  if (!arInActiveWindow(r.activeFrom, r.activeTo, now)) return false;
  return true;
}

/** Điều kiện ĐỘNG: trần/người, cooldown, trần tổng. Thống kê đã gộp
 *  cả lượt đang nằm trong hàng đợi bền (không trùng tracker). */
export function arPassesDynamicConditions(r: ArConfig, stats: ArUserStats, totalSent: number, now: Date): boolean {
  if (r.maxTriggers > 0 && totalSent >= r.maxTriggers) return false;
  if (r.perUserLimit > 0 && stats.sentCount >= r.perUserLimit) return false;
  if (r.cooldownSec > 0 && stats.lastSentAt !== null) {
    if (now.getTime() - stats.lastSentAt < r.cooldownSec * 1000) return false;
  }
  return true;
}

export function arPickResponseIndex(r: ArConfig, rng: () => number = Math.random): number {
  if (!r.responses.length) return 0;
  if (r.randomResponse) return Math.min(r.responses.length - 1, Math.floor(rng() * r.responses.length));
  return 0;
}

/* ---------------- Render + payload ---------------- */

export interface ArRenderCtx {
  userId: string;
  username: string;
  channelId: string;
  guildName: string;
}

/** Token biến: {user} mention, {username}, {server} tên guild động,
 *  {channel} mention kênh. */
export function renderArText(text: string, ctx: ArRenderCtx): string {
  return String(text || "")
    .replaceAll("{user}", `<@${ctx.userId}>`)
    .replaceAll("{username}", ctx.username)
    .replaceAll("{server}", ctx.guildName)
    .replaceAll("{channel}", `<#${ctx.channelId}>`);
}

function parseHexColor(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(v.trim());
  return m ? parseInt(m[1], 16) : undefined;
}

export function buildArPayload(resp: ArResponse, ctx: ArRenderCtx): ArPayload {
  const payload: ArPayload = { allowedMentions: { users: [], roles: [] } };
  if (resp.mentionUser) payload.allowedMentions.users.push(ctx.userId);
  if (resp.mentionRoleIds?.length) payload.allowedMentions.roles.push(...resp.mentionRoleIds);
  if (resp.kind === "EMBED") {
    const e = resp.embed || {};
    const embed: NonNullable<ArPayload["embed"]> = {};
    if (e.title) embed.title = renderArText(e.title, ctx);
    if (e.description) embed.description = renderArText(e.description, ctx);
    const color = parseHexColor(e.color);
    if (color !== undefined) embed.color = color;
    if (e.imageUrl) embed.imageUrl = e.imageUrl;
    if (e.thumbnailUrl) embed.thumbnailUrl = e.thumbnailUrl;
    if (e.footer) embed.footer = renderArText(e.footer, ctx);
    payload.embed = embed;
    if (resp.content) payload.content = renderArText(resp.content, ctx);
  } else if (resp.content) {
    payload.content = renderArText(resp.content, ctx);
  }
  if (resp.buttons?.length) payload.buttons = resp.buttons;
  if (resp.select) payload.select = resp.select;
  return payload;
}

export function parseArPayloadSnapshot(raw: string): ArPayload | null {
  try {
    const v = JSON.parse(raw) as ArPayload;
    if (!v || typeof v !== "object") return null;
    if (!v.allowedMentions) v.allowedMentions = { users: [], roles: [] };
    return v;
  } catch {
    return null;
  }
}

/** Chuỗi ghi log: từ khoá khớp + trích nội dung tin (tối đa ~200 ký tự). */
export function arTriggerText(matched: string, content: string): string {
  const excerpt = String(content || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!excerpt || excerpt === matched) return matched.slice(0, 255);
  return `${matched} — ${excerpt}`.slice(0, 255);
}
