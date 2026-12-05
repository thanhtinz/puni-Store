import { randomUUID } from "node:crypto";
import { prisma } from "./db";
import { writeAudit } from "./audit";
import { parseIdList } from "./tickets";

/* =====================================================================
 * AUTORESPONDER — tự động phản hồi tin nhắn Discord theo từ khoá
 * (Tín lệnh 2026-11-29). Cấu hình TOÀN BỘ ở Mini App admin qua
 * /api/activity/admin/autoresponder/* — KHÔNG có slash/prefix command
 * quản lý. Engine chạy trong bot shop (bot/index.ts, messageCreate)
 * dùng các hàm THUẦN ở đây để quyết định + dựng payload; file này giữ:
 *   1) Kiểu dữ liệu cấu hình (JSON trong 2 cột triggers/responses).
 *   2) Validate fail-closed cho form lưu (API chặn trước khi ghi DB).
 *   3) CRUD + nhân bản + bật/tắt (mọi thao tác ghi đều audit).
 *   4) Đánh giá khớp trigger + điều kiện (thuần — test không cần DB).
 *   5) Ghi log kích hoạt + analytics suy từ log.
 * Luật engine: một tin nhắn bắn TỐI ĐA một responder (priority cao
 * nhất thắng, id nhỏ thắng khi bằng); tin @mention bot shop thuộc
 * đường Chat AI nên bot KHÔNG gọi engine cho các tin đó.
 * ===================================================================== */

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
  id: number;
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

type ArAdmin = { discordId: string; username?: string; isSuper: boolean };
type ArResult<T> = { ok: true; data: T } | { ok: false; error: string };
const errRes = (error: string): { ok: false; error: string } => ({ ok: false, error });

/* ---------------- Parse JSON an toàn ---------------- */

function jsonArray(raw: string | null | undefined): unknown[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v : [];
  } catch { return []; }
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
      const title = cleanStr(e.title, 256); if (title) embed.title = title;
      const description = cleanStr(e.description, 4000); if (description) embed.description = description;
      const color = cleanStr(e.color, 16); if (color) embed.color = color;
      const imageUrl = cleanStr(e.imageUrl, 512); if (imageUrl) embed.imageUrl = imageUrl;
      const thumbnailUrl = cleanStr(e.thumbnailUrl, 512); if (thumbnailUrl) embed.thumbnailUrl = thumbnailUrl;
      const footer = cleanStr(e.footer, 2048); if (footer) embed.footer = footer;
      if (Object.keys(embed).length) resp.embed = embed;
    }
    if (Array.isArray(r.buttons)) {
      const buttons: ArButtonCfg[] = [];
      for (const b of r.buttons) {
        if (!b || typeof b !== "object") continue;
        const bb = b as Record<string, unknown>;
        const label = cleanStr(bb.label, 80);
        const url = cleanStr(bb.url, 512);
        if (label && url) buttons.push({ label, url });
      }
      if (buttons.length) resp.buttons = buttons.slice(0, 5);
    }
    if (r.select && typeof r.select === "object") {
      const sel = r.select as Record<string, unknown>;
      const options: ArSelectOptionCfg[] = [];
      if (Array.isArray(sel.options)) {
        for (const o of sel.options) {
          if (!o || typeof o !== "object") continue;
          const oo = o as Record<string, unknown>;
          const label = cleanStr(oo.label, 100);
          const responseIndex = typeof oo.responseIndex === "number" ? Math.floor(oo.responseIndex) : -1;
          if (label && responseIndex >= 0) options.push({ label, responseIndex });
        }
      }
      if (options.length) {
        resp.select = { options: options.slice(0, 25) };
        const ph = cleanStr(sel.placeholder, 150);
        if (ph) resp.select.placeholder = ph;
      } else resp.select = null;
    }
    if (r.mentionUser === true) resp.mentionUser = true;
    if (Array.isArray(r.mentionRoleIds)) {
      const ids = r.mentionRoleIds.filter((x): x is string => typeof x === "string" && SNOWFLAKE.test(x));
      if (ids.length) resp.mentionRoleIds = [...new Set(ids)].slice(0, 10);
    }
    out.push(resp);
  }
  return out.slice(0, 10);
}

type ArRow = {
  id: number; guildId: string; name: string; enabled: boolean; priority: number;
  matchType: string; triggers: string; caseSensitive: boolean; responses: string;
  randomResponse: boolean; channelIds: string; ticketOnly: boolean; roleIds: string;
  ignoreStaff: boolean; ignoreBots: boolean; perUserLimit: number; cooldownSec: number;
  activeFrom: string | null; activeTo: string | null; maxTriggers: number;
  delaySec: number; deleteTrigger: boolean; replyMode: boolean; dmMode: boolean;
  triggerCount: number; lastTriggeredAt: Date | null; createdAt: Date; updatedAt: Date;
};

export function arRowToConfig(row: ArRow): ArConfig {
  return {
    id: row.id,
    guildId: row.guildId,
    name: row.name,
    enabled: row.enabled,
    priority: row.priority,
    matchType: (AR_MATCH_TYPES as readonly string[]).includes(row.matchType) ? (row.matchType as ArMatchType) : "CONTAINS",
    triggers: parseArTriggers(row.triggers),
    caseSensitive: row.caseSensitive,
    responses: parseArResponses(row.responses),
    randomResponse: row.randomResponse,
    channelIds: parseArSnowflakes(row.channelIds),
    ticketOnly: row.ticketOnly,
    roleIds: parseArSnowflakes(row.roleIds),
    ignoreStaff: row.ignoreStaff,
    ignoreBots: row.ignoreBots,
    perUserLimit: row.perUserLimit,
    cooldownSec: row.cooldownSec,
    activeFrom: row.activeFrom,
    activeTo: row.activeTo,
    maxTriggers: row.maxTriggers,
    delaySec: row.delaySec,
    deleteTrigger: row.deleteTrigger,
    replyMode: row.replyMode,
    dmMode: row.dmMode,
    triggerCount: row.triggerCount,
    lastTriggeredAt: row.lastTriggeredAt ? row.lastTriggeredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/* ---------------- Khớp trigger (thuần) ---------------- */

const regexCache = new Map<string, RegExp | null>();
export function compileArRegex(pattern: string, insensitive = false): RegExp | null {
  const key = `${insensitive ? "i" : "s"}|${pattern}`;
  const hit = regexCache.get(key);
  if (hit !== undefined) return hit;
  let re: RegExp | null = null;
  try { re = new RegExp(pattern, insensitive ? "i" : ""); } catch { re = null; }
  if (regexCache.size > 500) regexCache.clear();
  regexCache.set(key, re);
  return re;
}

/**
 * Heuristic chặn regex THẢM HOẠ (ReDoS) ngay ở validate (audit
 * 2026-11-29, A1): một NHÓM bị lượng hoá không giới hạn (+, *, {n,},
 * {n,m} với m lớn) mà BÊN TRONG thân nhóm lại có quantifier không
 * giới hạn → thời gian khớp bùng nổ hàm mũ theo độ dài tin. Engine
 * chạy ĐỒNG BỘ trên event loop của bot cho mọi tin nhắn, nên một
 * pattern như (a+)+$ là treo cứng cả bot — và pattern nằm trong DB
 * nên restart bot vẫn treo lại. Quantifier GIỚI HẠN bên trong nhóm
 * ({n}, {n,m} nhỏ) được coi là an toàn: (\d{2})+ vẫn cho qua. Đây là
 * lớp tĩnh bắt các dạng kinh điển (kể cả lồng nhau kiểu ((a+))+),
 * không phải chứng minh an toàn cho mọi pattern kỳ quái.
 */
export function arRegexDangerous(pattern: string): boolean {
  const n = pattern.length;
  let i = 0;
  let inClass = false;
  // Mỗi khung = một nhóm đang mở; cờ = thân nhóm (tính cả nhóm con)
  // có chứa quantifier không giới hạn hay không.
  const stack: boolean[] = [];
  const markTop = () => { if (stack.length) stack[stack.length - 1] = true; };
  while (i < n) {
    const ch = pattern[i];
    if (ch === "\\") { i += 2; continue; }
    if (inClass) { if (ch === "]") inClass = false; i++; continue; }
    if (ch === "[") { inClass = true; i++; continue; }
    if (ch === "(") { stack.push(false); i++; continue; }
    if (ch === "+" || ch === "*") { markTop(); i++; continue; }
    if (ch === ")") {
      const had = stack.pop() ?? false;
      // Thân nhóm con (kèm quantifier của nó) nằm TRONG thân nhóm cha:
      // cờ nguy hiểm lan lên cha — ((a+))+ nguy hiểm như (a+)+.
      if (had) markTop();
      if (had) {
        const next = pattern[i + 1];
        if (next === "+" || next === "*") return true;
        if (next === "{") {
          const m = /^\{(\d+)(?:,(\d*))?\}/.exec(pattern.slice(i + 1));
          // {n,} không trần trên, hoặc {n,m} trần rất lớn = thực tế không giới hạn.
          // ({n} và {n,m} nhỏ là lượng hoá giới hạn → an toàn.)
          if (m && (m[2] === "" || (m[2] !== undefined && Number(m[2]) > 20))) return true;
        }
      }
      i++; continue;
    }
    i++;
  }
  return false;
}

/** Regex hỏng được phát hiện ở đâu để bot log lỗi cấu hình 1 lần. */
export function arRegexBroken(r: Pick<ArConfig, "matchType" | "triggers">): string | null {
  if (r.matchType !== "REGEX") return null;
  for (const t of r.triggers) if (!compileArRegex(t)) return t;
  return null;
}

/**
 * Kiểm một responder có khớp nội dung tin không. Trả về từ khoá đã
 * khớp (để ghi log); ANY trả "" (khớp không cần từ khoá); không
 * khớp trả null. Regex hỏng → null (responder bị bỏ qua êm).
 */
export function matchArTrigger(
  r: Pick<ArConfig, "matchType" | "triggers" | "caseSensitive">,
  content: string,
): string | null {
  if (r.matchType === "ANY") return "";
  const text = String(content || "");
  if (!text) return null;
  const hay = r.caseSensitive ? text : text.toLowerCase();
  for (const raw of r.triggers) {
    if (r.matchType === "REGEX") {
      // caseSensitive=false (mặc định) = khớp không phân biệt hoa
      // thường như mọi loại khớp khác → biên dịch với flag "i"
      // (audit 2026-11-29, A4 — trước đây REGEX phớt lờ công tắc này).
      const re = compileArRegex(raw, !r.caseSensitive);
      if (re && re.test(text)) return raw;
      continue;
    }
    const needle = r.caseSensitive ? raw : raw.toLowerCase();
    if (!needle) continue;
    if (r.matchType === "EXACT" && hay.trim() === needle.trim()) return raw;
    if (r.matchType === "CONTAINS" && hay.includes(needle)) return raw;
    if (r.matchType === "STARTS_WITH" && hay.trimStart().startsWith(needle)) return raw;
    if (r.matchType === "ENDS_WITH" && hay.trimEnd().endsWith(needle)) return raw;
  }
  return null;
}

/* ---------------- Khung giờ hoạt động (thuần) ---------------- */

function minutesOfDayInShopTz(d: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return h * 60 + m;
}

function hhmmToMinutes(v: string): number {
  const [h, m] = v.split(":").map((x) => Number(x));
  return (h || 0) * 60 + (m || 0);
}

/** from/to null → cả ngày. from == to → cả ngày. from > to → qua nửa đêm. */
export function arInActiveWindow(from: string | null, to: string | null, now: Date): boolean {
  if (!from || !to) return true;
  const f = hhmmToMinutes(from), t = hhmmToMinutes(to);
  if (f === t) return true;
  const cur = minutesOfDayInShopTz(now);
  return f < t ? cur >= f && cur < t : cur >= f || cur < t;
}

/* ---------------- Đánh giá engine (thuần, stats bơm từ ngoài) ---------------- */

export interface ArEvalCtx {
  content: string;
  channelId: string;
  isTicketChannel: boolean;
  memberRoleIds: string[];
  isStaff: boolean;
  authorIsBot: boolean;
  now: Date;
}
export interface ArUserStats { sentCount: number; lastSentAt: number | null }

/** Điều kiện TĨNH (không cần DB): mọi điều kiện trừ cooldown/limit/trần tổng. */
export function arPassesStaticConditions(r: ArConfig, ctx: ArEvalCtx): boolean {
  if (!r.enabled) return false;
  if (ctx.authorIsBot && r.ignoreBots) return false;
  if (r.channelIds.length && !r.channelIds.includes(ctx.channelId)) return false;
  if (r.ticketOnly && !ctx.isTicketChannel) return false;
  if (r.roleIds.length && !r.roleIds.some((id) => ctx.memberRoleIds.includes(id))) return false;
  if (r.ignoreStaff && ctx.isStaff) return false;
  if (!arInActiveWindow(r.activeFrom, r.activeTo, ctx.now)) return false;
  if (!r.responses.length) return false;
  return true;
}

/** Điều kiện ĐỘNG (đọc từ log + triggerCount): trần tổng, trần/người, cooldown. */
export function arPassesDynamicConditions(r: ArConfig, stats: ArUserStats, totalSent: number, now: Date): boolean {
  if (r.maxTriggers > 0 && totalSent >= r.maxTriggers) return false;
  if (r.perUserLimit > 0 && stats.sentCount >= r.perUserLimit) return false;
  if (r.cooldownSec > 0 && stats.lastSentAt !== null && now.getTime() - stats.lastSentAt < r.cooldownSec * 1000) return false;
  return true;
}

/** Sàn cooldown cho lượt chọn từ select menu (giây): kể cả khi
 *  responder đặt cooldownSec = 0, một người không thể bấm menu liên
 *  tục để bot đăng tin công khai không giới hạn. */
export const AR_MENU_MIN_COOLDOWN_SEC = 5;

/**
 * Cổng cho lượt chọn từ SELECT MENU (audit 2026-11-29, A2): trước đây
 * handler menu chỉ kiểm responder còn tồn tại/bật rồi gửi ngay — bỏ
 * qua MỌI điều kiện của responder (kênh áp dụng, role yêu cầu, khung
 * giờ) và MỌI giới hạn (cooldown/perUserLimit/maxTriggers), nên bất
 * kỳ ai cũng bấm không giới hạn, mỗi lần bot đăng 1 tin công khai và
 * ăn vào triggerCount. Nay lượt menu qua đúng cổng TĨNH + ĐỘNG như
 * tin nhắn thường, cộng sàn cooldown riêng cho đường menu. ctx.content
 * không dùng ở cổng này (không khớp trigger — người dùng đã chọn mục).
 */
export function arSelectGate(r: ArConfig, ctx: ArEvalCtx, stats: ArUserStats, totalSent: number): boolean {
  if (!arPassesStaticConditions(r, ctx)) return false;
  const gated: ArConfig = { ...r, cooldownSec: Math.max(r.cooldownSec, AR_MENU_MIN_COOLDOWN_SEC) };
  return arPassesDynamicConditions(gated, stats, totalSent, ctx.now);
}

/**
 * Đếm lượt ĐANG BAY của engine (audit 2026-11-29, A3): stats giới hạn
 * (cooldown/perUserLimit/maxTriggers) vốn đọc từ AutoresponderLog,
 * mà log chỉ ghi SAU khi gửi xong — lại thêm delaySec (tới 60s) và
 * việc gửi chạy nền (fire-and-forget). Không có tracker này, một
 * người gửi dồn dập nhiều tin trong cửa sổ đó thì MỌI tin đều qua
 * cổng (DB chưa thấy lượt nào) → bot bắn đủ bấy nhiêu phản hồi, vượt
 * mọi giới hạn đã cấu hình. Tracker cộng các lượt đã pick nhưng chưa
 * ghi log vào stats khi xét cổng; settle() gọi khi lượt gửi kết thúc
 * (thành công hay thất bại đều đã có dòng log tương ứng). Chỉ đúng
 * trong MỘT tiến trình bot (production chạy 1 tiến trình puni-store-bot).
 */
export class ArInflightTracker {
  private byUser = new Map<string, { count: number; lastAt: number }>();
  private byResponder = new Map<number, number>();

  private key(responderId: number, userId: string): string {
    return `${responderId}:${userId}`;
  }

  /** Ghi nhận một lượt vừa pick xong, chưa ghi log. */
  register(responderId: number, userId: string, at: number): void {
    const k = this.key(responderId, userId);
    const cur = this.byUser.get(k);
    this.byUser.set(k, { count: (cur?.count ?? 0) + 1, lastAt: Math.max(cur?.lastAt ?? 0, at) });
    this.byResponder.set(responderId, (this.byResponder.get(responderId) ?? 0) + 1);
  }

  /** Lượt gửi đã kết thúc (log đã ghi) — thôi tính đang bay. */
  settle(responderId: number, userId: string): void {
    const k = this.key(responderId, userId);
    const cur = this.byUser.get(k);
    if (cur) {
      if (cur.count <= 1) this.byUser.delete(k);
      else this.byUser.set(k, { count: cur.count - 1, lastAt: cur.lastAt });
    }
    const t = (this.byResponder.get(responderId) ?? 0) - 1;
    if (t <= 0) this.byResponder.delete(responderId);
    else this.byResponder.set(responderId, t);
  }

  /** Trộn stats từ DB với lượt đang bay để cổng động thấy đủ. */
  mergeStats(
    responderId: number, userId: string, stats: ArUserStats, totalSent: number,
  ): { stats: ArUserStats; totalSent: number } {
    const total = totalSent + (this.byResponder.get(responderId) ?? 0);
    const cur = this.byUser.get(this.key(responderId, userId));
    if (!cur) return { stats, totalSent: total };
    return {
      stats: {
        sentCount: stats.sentCount + cur.count,
        lastSentAt: stats.lastSentAt === null ? cur.lastAt : Math.max(stats.lastSentAt, cur.lastAt),
      },
      totalSent: total,
    };
  }
}

export function arPickResponseIndex(r: ArConfig, rng: () => number = Math.random): number {
  if (!r.responses.length) return -1;
  if (r.randomResponse && r.responses.length > 1) return Math.floor(rng() * r.responses.length);
  return 0;
}

export interface ArPick {
  responder: ArConfig;
  matchedTrigger: string;
  responseIndex: number;
}

/**
 * Chọn responder bắn cho một tin nhắn: duyệt priority giảm dần (id
 * tăng dần khi bằng), responder đầu tiên qua TĨNH + khớp trigger +
 * ĐỘNG thì thắng — chỉ MỘT pick cho mỗi tin. getStats chỉ được gọi
 * cho ứng viên đã qua tĩnh + khớp trigger (tiết kiệm query).
 */
export async function pickAutoresponder(
  candidates: ArConfig[],
  ctx: ArEvalCtx,
  getStats: (responderId: number) => Promise<{ stats: ArUserStats; totalSent: number }>,
): Promise<ArPick | null> {
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority || a.id - b.id);
  for (const r of sorted) {
    if (!arPassesStaticConditions(r, ctx)) continue;
    const matched = matchArTrigger(r, ctx.content);
    if (matched === null) continue;
    const { stats, totalSent } = await getStats(r.id);
    if (!arPassesDynamicConditions(r, stats, totalSent, ctx.now)) continue;
    const responseIndex = arPickResponseIndex(r);
    if (responseIndex < 0) continue;
    return { responder: r, matchedTrigger: matched, responseIndex };
  }
  return null;
}

/* ---------------- Render nội dung + dựng payload (thuần) ---------------- */

export interface ArRenderCtx {
  responderId: number;
  userId: string;
  channelId: string;
  guildName: string;
}

/** Token động: {user} → mention người gửi, {channel} → mention kênh, {server} → tên server. */
export function renderArText(text: string, ctx: Pick<ArRenderCtx, "userId" | "channelId" | "guildName">): string {
  return String(text || "")
    .replaceAll("{user}", `<@${ctx.userId}>`)
    .replaceAll("{channel}", `<#${ctx.channelId}>`)
    .replaceAll("{server}", ctx.guildName || "");
}

export interface ArPayload {
  content?: string;
  embeds?: Record<string, unknown>[];
  components?: Record<string, unknown>[];
  allowedMentions: { parse: never[]; users: string[]; roles: string[] };
}

function hexColorToInt(color?: string): number | undefined {
  if (!color) return undefined;
  const m = color.trim().match(/^#?([0-9a-fA-F]{6})$/);
  return m ? parseInt(m[1], 16) : undefined;
}

/**
 * Dựng payload gửi Discord (plain object — bot gửi thẳng qua
 * channel.send/message.reply/author.send). allowedMentions khoá
 * chặt: parse rỗng, chỉ ping người gửi (khi response bật mention
 * hoặc nội dung chứa {user}) + các role đã cấu hình trong response.
 * Role đã cấu hình được gắn mention vào content để Discord ping thật.
 */
export function buildArPayload(resp: ArResponse, ctx: ArRenderCtx): ArPayload {
  const render = (t?: string) => (t ? renderArText(t, ctx) : undefined);
  let content = render(resp.content);
  const payload: ArPayload = { allowedMentions: { parse: [], users: [], roles: [] } };

  if (resp.kind === "EMBED" && resp.embed) {
    const e = resp.embed;
    const embed: Record<string, unknown> = {};
    const title = render(e.title); if (title) embed.title = title;
    const description = render(e.description); if (description) embed.description = description;
    const color = hexColorToInt(e.color); if (color !== undefined) embed.color = color;
    if (e.imageUrl) embed.image = { url: e.imageUrl };
    if (e.thumbnailUrl) embed.thumbnail = { url: e.thumbnailUrl };
    const footer = render(e.footer); if (footer) embed.footer = { text: footer };
    if (Object.keys(embed).length) payload.embeds = [embed];
  }

  const roleIds = resp.mentionRoleIds ?? [];
  if (roleIds.length) {
    const pings = roleIds.map((id) => `<@&${id}>`).join(" ");
    content = content ? `${content} ${pings}` : pings;
    payload.allowedMentions.roles = [...roleIds];
  }
  if (content) payload.content = content;
  if (resp.mentionUser || (content && content.includes(`<@${ctx.userId}>`))) {
    payload.allowedMentions.users = [ctx.userId];
  }

  const rows: Record<string, unknown>[] = [];
  if (resp.buttons?.length) {
    for (let i = 0; i < resp.buttons.length; i += 5) {
      rows.push({
        type: 1,
        components: resp.buttons.slice(i, i + 5).map((b) => ({ type: 2, style: 5, label: b.label, url: b.url })),
      });
    }
  }
  if (resp.select?.options.length) {
    rows.push({
      type: 1,
      components: [{
        type: 3,
        custom_id: `ar:${ctx.responderId}`,
        placeholder: resp.select.placeholder || "Chọn một mục…",
        options: resp.select.options.map((o) => ({ label: o.label, value: String(o.responseIndex) })),
      }],
    });
  }
  if (rows.length) payload.components = rows.slice(0, 5);
  return payload;
}

/* ---------------- Validate form lưu (fail-closed) ---------------- */

function boolOf(v: unknown, dflt: boolean): boolean {
  if (v === true || v === 1 || v === "1") return true;
  if (v === false || v === 0 || v === "0") return false;
  return dflt;
}
function intOf(v: unknown, dflt: number): number | null {
  if (v === null || v === undefined || v === "") return dflt;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.floor(n) : null;
}
function snowflakeList(v: unknown, max: number): string[] | null {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v)) return null;
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== "string" || !SNOWFLAKE.test(x.trim())) return null;
    out.push(x.trim());
  }
  const deduped = [...new Set(out)];
  // Vượt trần = lỗi rõ ràng, KHÔNG cắt thầm (audit 2026-11-29, A5):
  // cắt thầm làm cấu hình đã lưu khác cấu hình admin đã nhập mà
  // không ai biết — ngược tinh thần fail-closed của form này.
  return deduped.length > max ? null : deduped;
}
function httpUrl(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || t.length > max) return null;
  try {
    const u = new URL(t);
    return u.protocol === "http:" || u.protocol === "https:" ? t : null;
  } catch { return null; }
}

export interface ArPlanData {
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
}

/** Chuẩn hoá + kiểm toàn bộ input form. Lỗi → không lưu nửa vời. */
export function planAutoresponder(input: Record<string, unknown>): ArResult<ArPlanData> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) return errRes("Thiếu tên Autoresponder.");
  if (name.length > 120) return errRes("Tên tối đa 120 ký tự.");

  const matchType = String(input.matchType || "CONTAINS") as ArMatchType;
  if (!(AR_MATCH_TYPES as readonly string[]).includes(matchType)) return errRes("Loại khớp không hợp lệ.");

  let triggers: string[] = [];
  if (matchType !== "ANY") {
    if (!Array.isArray(input.triggers)) return errRes("Từ khoá kích hoạt phải là danh sách.");
    const seen = new Set<string>();
    for (const t of input.triggers) {
      if (typeof t !== "string") return errRes("Từ khoá phải là chữ.");
      const v = t.trim();
      if (!v) continue;
      if (v.length > 200) return errRes("Mỗi từ khoá tối đa 200 ký tự.");
      if (!seen.has(v)) { seen.add(v); triggers.push(v); }
    }
    if (!triggers.length) return errRes("Cần ít nhất 1 từ khoá kích hoạt (hoặc chọn loại khớp Mọi tin nhắn).");
    if (triggers.length > 20) return errRes("Tối đa 20 từ khoá cho một Autoresponder.");
    if (matchType === "REGEX") {
      for (const t of triggers) {
        try { new RegExp(t); } catch { return errRes(`Biểu thức chính quy không hợp lệ: ${t.slice(0, 60)}`); }
        if (arRegexDangerous(t)) {
          return errRes(`Biểu thức chính quy có quantifier lồng nhau gây treo máy khi khớp (ReDoS) — hãy viết lại đơn giản hơn: ${t.slice(0, 60)}`);
        }
      }
    }
  }

  if (!Array.isArray(input.responses) || !input.responses.length) return errRes("Cần ít nhất 1 nội dung phản hồi.");
  if (input.responses.length > 10) return errRes("Tối đa 10 nội dung phản hồi cho một Autoresponder.");
  const responses: ArResponse[] = [];
  for (let i = 0; i < input.responses.length; i++) {
    const raw = input.responses[i] as Record<string, unknown>;
    if (!raw || typeof raw !== "object") return errRes(`Phản hồi #${i + 1} không hợp lệ.`);
    const kind = raw.kind === "EMBED" ? "EMBED" : raw.kind === "TEXT" || raw.kind === undefined ? "TEXT" : null;
    if (!kind) return errRes(`Phản hồi #${i + 1}: loại phải là Văn bản hoặc Embed.`);
    const resp: ArResponse = { kind };
    const content = typeof raw.content === "string" ? raw.content.trim() : "";
    if (content.length > 2000) return errRes(`Phản hồi #${i + 1}: nội dung tối đa 2000 ký tự.`);
    if (content) resp.content = content;
    if (kind === "EMBED") {
      const e = (raw.embed && typeof raw.embed === "object" ? raw.embed : {}) as Record<string, unknown>;
      const embed: ArEmbedCfg = {};
      const title = cleanStr(e.title, 256); if (title) embed.title = title;
      const description = cleanStr(e.description, 4000); if (description) embed.description = description;
      const footer = cleanStr(e.footer, 2048); if (footer) embed.footer = footer;
      if (e.color !== undefined && e.color !== null && String(e.color).trim() !== "") {
        const c = String(e.color).trim();
        if (!/^#?[0-9a-fA-F]{6}$/.test(c)) return errRes(`Phản hồi #${i + 1}: màu Embed phải dạng hex 6 ký tự (vd #3666CC).`);
        embed.color = `#${c.replace(/^#/, "").toUpperCase()}`;
      }
      for (const key of ["imageUrl", "thumbnailUrl"] as const) {
        const v = e[key];
        if (v !== undefined && v !== null && String(v).trim() !== "") {
          const u = httpUrl(v, 512);
          if (!u) return errRes(`Phản hồi #${i + 1}: ${key === "imageUrl" ? "ảnh" : "thumbnail"} phải là URL http(s) hợp lệ.`);
          embed[key] = u;
        }
      }
      if (!Object.keys(embed).length && !content) return errRes(`Phản hồi #${i + 1}: Embed trống — nhập ít nhất tiêu đề hoặc mô tả.`);
      if (Object.keys(embed).length) resp.embed = embed;
    }
    if (raw.buttons !== undefined && raw.buttons !== null) {
      if (!Array.isArray(raw.buttons)) return errRes(`Phản hồi #${i + 1}: nút bấm phải là danh sách.`);
      if (raw.buttons.length > 5) return errRes(`Phản hồi #${i + 1}: tối đa 5 nút liên kết.`);
      const buttons: ArButtonCfg[] = [];
      for (const b of raw.buttons) {
        const bb = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
        const label = typeof bb.label === "string" ? bb.label.trim() : "";
        if (!label || label.length > 80) return errRes(`Phản hồi #${i + 1}: nhãn nút 1–80 ký tự.`);
        const url = httpUrl(bb.url, 512);
        if (!url) return errRes(`Phản hồi #${i + 1}: nút "${label}" cần URL http(s) hợp lệ.`);
        buttons.push({ label, url });
      }
      if (buttons.length) resp.buttons = buttons;
    }
    if (raw.select !== undefined && raw.select !== null) {
      const sel = raw.select as Record<string, unknown>;
      if (typeof sel !== "object" || !Array.isArray(sel.options)) return errRes(`Phản hồi #${i + 1}: menu chọn không hợp lệ.`);
      if (!sel.options.length || sel.options.length > 25) return errRes(`Phản hồi #${i + 1}: menu chọn cần 1–25 mục.`);
      const options: ArSelectOptionCfg[] = [];
      for (const o of sel.options) {
        const oo = (o && typeof o === "object" ? o : {}) as Record<string, unknown>;
        const label = typeof oo.label === "string" ? oo.label.trim() : "";
        if (!label || label.length > 100) return errRes(`Phản hồi #${i + 1}: nhãn mục chọn 1–100 ký tự.`);
        const responseIndex = intOf(oo.responseIndex, -1);
        if (responseIndex === null || responseIndex < 0 || responseIndex >= (input.responses as unknown[]).length) {
          return errRes(`Phản hồi #${i + 1}: mục "${label}" trỏ tới phản hồi không tồn tại.`);
        }
        options.push({ label, responseIndex });
      }
      resp.select = { options };
      const ph = cleanStr(sel.placeholder, 150);
      if (ph) resp.select.placeholder = ph;
    }
    if (raw.mentionUser === true) resp.mentionUser = true;
    if (raw.mentionRoleIds !== undefined && raw.mentionRoleIds !== null) {
      const ids = snowflakeList(raw.mentionRoleIds, 10);
      if (ids === null) return errRes(`Phản hồi #${i + 1}: role mention phải là ID Discord hợp lệ.`);
      if (ids.length) resp.mentionRoleIds = ids;
    }
    if (kind === "TEXT" && !resp.content && !resp.buttons && !resp.select) {
      return errRes(`Phản hồi #${i + 1}: phản hồi văn bản trống — nhập nội dung, nút hoặc menu chọn.`);
    }
    responses.push(resp);
  }

  const priority = intOf(input.priority, 0);
  if (priority === null || priority < -9999 || priority > 9999) return errRes("Độ ưu tiên phải là số nguyên từ -9999 tới 9999.");
  const perUserLimit = intOf(input.perUserLimit, 0);
  if (perUserLimit === null || perUserLimit < 0 || perUserLimit > 100000) return errRes("Giới hạn mỗi người dùng phải từ 0 tới 100000 (0 = không giới hạn).");
  const cooldownSec = intOf(input.cooldownSec, 0);
  if (cooldownSec === null || cooldownSec < 0 || cooldownSec > 30 * 24 * 3600) return errRes("Cooldown phải từ 0 tới 30 ngày (giây).");
  const maxTriggers = intOf(input.maxTriggers, 0);
  if (maxTriggers === null || maxTriggers < 0 || maxTriggers > 1000000) return errRes("Trần tổng lượt kích hoạt phải từ 0 tới 1000000 (0 = không giới hạn).");
  const delaySec = intOf(input.delaySec, 0);
  if (delaySec === null || delaySec < 0 || delaySec > 60) return errRes("Thời gian chờ trước khi phản hồi tối đa 60 giây.");

  const channelIds = snowflakeList(input.channelIds, 50);
  if (channelIds === null) return errRes("Kênh chỉ định phải là danh sách ID Discord hợp lệ.");
  const roleIds = snowflakeList(input.roleIds, 50);
  if (roleIds === null) return errRes("Role chỉ định phải là danh sách ID Discord hợp lệ.");

  const hhmm = (v: unknown): string | null | "bad" => {
    if (v === null || v === undefined || v === "") return null;
    const t = String(v).trim();
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : "bad";
  };
  const activeFrom = hhmm(input.activeFrom);
  const activeTo = hhmm(input.activeTo);
  if (activeFrom === "bad" || activeTo === "bad") return errRes("Khung giờ hoạt động phải dạng HH:MM (00:00–23:59).");
  if ((activeFrom === null) !== (activeTo === null)) return errRes("Khung giờ hoạt động cần nhập cả giờ bắt đầu và giờ kết thúc (hoặc để trống cả hai).");

  return {
    ok: true,
    data: {
      name,
      enabled: boolOf(input.enabled, true),
      priority,
      matchType,
      triggers,
      caseSensitive: boolOf(input.caseSensitive, false),
      responses,
      randomResponse: boolOf(input.randomResponse, false),
      channelIds,
      ticketOnly: boolOf(input.ticketOnly, false),
      roleIds,
      ignoreStaff: boolOf(input.ignoreStaff, false),
      ignoreBots: boolOf(input.ignoreBots, true),
      perUserLimit,
      cooldownSec,
      activeFrom,
      activeTo,
      maxTriggers,
      delaySec,
      deleteTrigger: boolOf(input.deleteTrigger, false),
      replyMode: boolOf(input.replyMode, false),
      dmMode: boolOf(input.dmMode, false),
    },
  };
}

/* ---------------- Audit ---------------- */

async function arAudit(admin: ArAdmin, action: string, targetId: string | number | null, detail: string): Promise<void> {
  let actorId: number | null = null;
  try {
    const u = await prisma.user.findUnique({ where: { username: `dc_${admin.discordId}` }, select: { id: true } });
    actorId = u?.id ?? null;
  } catch { /* audit vẫn ghi được khi thiếu actorId */ }
  await writeAudit({
    actorId,
    actorName: `discord:${admin.discordId}`,
    role: admin.isSuper ? "ACTIVITY_SUPER" : "ACTIVITY_ADMIN",
    action,
    targetType: "autoresponder",
    targetId,
    detail,
  });
}

/* ---------------- CRUD ---------------- */

export async function listAutoresponders(guildId: string): Promise<ArConfig[]> {
  const rows = await prisma.autoresponder.findMany({
    where: { guildId },
    orderBy: [{ priority: "desc" }, { id: "asc" }],
  });
  return rows.map((r) => arRowToConfig(r as ArRow));
}

function planToDbData(d: ArPlanData) {
  return {
    name: d.name,
    enabled: d.enabled,
    priority: d.priority,
    matchType: d.matchType,
    triggers: JSON.stringify(d.triggers),
    caseSensitive: d.caseSensitive,
    responses: JSON.stringify(d.responses),
    randomResponse: d.randomResponse,
    channelIds: JSON.stringify(d.channelIds),
    ticketOnly: d.ticketOnly,
    roleIds: JSON.stringify(d.roleIds),
    ignoreStaff: d.ignoreStaff,
    ignoreBots: d.ignoreBots,
    perUserLimit: d.perUserLimit,
    cooldownSec: d.cooldownSec,
    activeFrom: d.activeFrom,
    activeTo: d.activeTo,
    maxTriggers: d.maxTriggers,
    delaySec: d.delaySec,
    deleteTrigger: d.deleteTrigger,
    replyMode: d.replyMode,
    dmMode: d.dmMode,
  };
}

export async function saveAutoresponder(
  admin: ArAdmin,
  guildId: string,
  input: Record<string, unknown>,
): Promise<ArResult<{ id: number }>> {
  const plan = planAutoresponder(input);
  if (!plan.ok) return plan;
  const data = planToDbData(plan.data);
  const id = intOf(input.id, 0) || 0;
  if (id) {
    const existing = await prisma.autoresponder.findUnique({ where: { id } });
    if (!existing || existing.guildId !== guildId) return errRes("Không tìm thấy Autoresponder.");
    await prisma.autoresponder.update({ where: { id }, data });
    await arAudit(admin, "activity.autoresponder.save", id, `Sửa Autoresponder "${plan.data.name}" #${id} qua Mini App admin.`);
    return { ok: true, data: { id } };
  }
  const created = await prisma.autoresponder.create({ data: { ...data, guildId, createdBy: admin.discordId } });
  await arAudit(admin, "activity.autoresponder.create", created.id, `Tạo Autoresponder "${plan.data.name}" #${created.id} qua Mini App admin.`);
  return { ok: true, data: { id: created.id } };
}

export async function deleteAutoresponder(admin: ArAdmin, guildId: string, id: number): Promise<ArResult<{ id: number }>> {
  const existing = await prisma.autoresponder.findUnique({ where: { id } });
  if (!existing || existing.guildId !== guildId) return errRes("Không tìm thấy Autoresponder.");
  await prisma.autoresponder.delete({ where: { id } });
  await arAudit(admin, "activity.autoresponder.delete", id, `Xoá Autoresponder "${existing.name}" #${id} qua Mini App admin.`);
  return { ok: true, data: { id } };
}

export async function duplicateAutoresponder(admin: ArAdmin, guildId: string, id: number): Promise<ArResult<{ id: number }>> {
  const existing = await prisma.autoresponder.findUnique({ where: { id } });
  if (!existing || existing.guildId !== guildId) return errRes("Không tìm thấy Autoresponder.");
  const copy = await prisma.autoresponder.create({
    data: {
      guildId: existing.guildId,
      name: `${existing.name} (bản sao)`.slice(0, 120),
      enabled: false, // bản sao mặc định TẮT — admin bật tay sau khi kiểm lại
      priority: existing.priority,
      matchType: existing.matchType,
      triggers: existing.triggers,
      caseSensitive: existing.caseSensitive,
      responses: existing.responses,
      randomResponse: existing.randomResponse,
      channelIds: existing.channelIds,
      ticketOnly: existing.ticketOnly,
      roleIds: existing.roleIds,
      ignoreStaff: existing.ignoreStaff,
      ignoreBots: existing.ignoreBots,
      perUserLimit: existing.perUserLimit,
      cooldownSec: existing.cooldownSec,
      activeFrom: existing.activeFrom,
      activeTo: existing.activeTo,
      maxTriggers: existing.maxTriggers,
      delaySec: existing.delaySec,
      deleteTrigger: existing.deleteTrigger,
      replyMode: existing.replyMode,
      dmMode: existing.dmMode,
      triggerCount: 0,
      lastTriggeredAt: null,
      createdBy: admin.discordId,
    },
  });
  await arAudit(admin, "activity.autoresponder.duplicate", copy.id, `Nhân bản Autoresponder "${existing.name}" #${id} → #${copy.id} (mặc định tắt) qua Mini App admin.`);
  return { ok: true, data: { id: copy.id } };
}

export async function setAutoresponderEnabled(
  admin: ArAdmin, guildId: string, id: number, enabled: boolean,
): Promise<ArResult<{ id: number; enabled: boolean }>> {
  const existing = await prisma.autoresponder.findUnique({ where: { id } });
  if (!existing || existing.guildId !== guildId) return errRes("Không tìm thấy Autoresponder.");
  await prisma.autoresponder.update({ where: { id }, data: { enabled } });
  await arAudit(admin, "activity.autoresponder.toggle", id, `${enabled ? "Bật" : "Tắt"} Autoresponder "${existing.name}" #${id} qua Mini App admin.`);
  return { ok: true, data: { id, enabled } };
}

/* ---------------- Log + đếm (engine dùng) ---------------- */

export async function recordArTrigger(input: {
  responderId: number;
  guildId: string;
  userId: string;
  channelId: string;
  triggerText: string;
  status: "SENT" | "FAILED";
  error?: string | null;
}): Promise<void> {
  const ops: unknown[] = [
    prisma.autoresponderLog.create({
      data: {
        responderId: input.responderId,
        guildId: input.guildId,
        userId: input.userId,
        channelId: input.channelId,
        triggerText: input.triggerText.slice(0, 255),
        status: input.status,
        error: input.error ? String(input.error).slice(0, 300) : null,
      },
    }),
  ];
  if (input.status === "SENT") {
    ops.push(prisma.autoresponder.update({
      where: { id: input.responderId },
      data: { triggerCount: { increment: 1 }, lastTriggeredAt: new Date() },
    }));
  }
  await prisma.$transaction(ops as never[]);
}

/** Số lượt SENT + mốc SENT gần nhất của một người với một responder (cho limit/cooldown). */
export async function getArUserStats(responderId: number, userId: string): Promise<ArUserStats> {
  const [count, last] = await Promise.all([
    prisma.autoresponderLog.count({ where: { responderId, userId, status: "SENT" } }),
    prisma.autoresponderLog.findFirst({
      where: { responderId, userId, status: "SENT" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);
  return { sentCount: count, lastSentAt: last ? last.createdAt.getTime() : null };
}

/** triggerCount tươi từ DB (trần tổng không đọc cache tránh vượt trần). */
export async function getArTotalSent(responderId: number): Promise<number> {
  const row = await prisma.autoresponder.findUnique({ where: { id: responderId }, select: { triggerCount: true } });
  return row?.triggerCount ?? 0;
}

/* ---------------- Hàng đợi BỀN cho delaySec (đợt O1 sau audit) ----------------
 * Trước đây delaySec hẹn bằng setTimeout trong bộ nhớ bot: bot
 * restart trong cửa sổ chờ (≤60s) là mất lượt phản hồi đã hứa. Nay
 * pick có delaySec > 0 ghi một dòng AutoresponderPending — đó là bản
 * ghi bền của "lượt đang bay" — kèm SNAPSHOT payload đã render chốt
 * tại lúc pick (nội dung/embed/nút/select + allowedMentions). Sweep
 * trong bot nhận việc nguyên tử và giao; gửi xong mới ghi log SENT +
 * tăng triggerCount như đường gửi ngay.
 *
 * Tương tác với ArInflightTracker (audit A3): một lượt pick nằm ở
 * ĐÚNG MỘT trong hai nơi — delay = 0 → tracker (gửi ngay, settle khi
 * ghi log); delay > 0 → pending row (settle khi sweep giao xong).
 * Không bao giờ cả hai, nên cộng cả hai nguồn vào stats cổng không
 * đếm trùng. Stats chỉ đếm pending ở trạng thái PENDING/SENDING:
 * khi sweep chốt SENT thì dòng log SENT tương ứng đã tồn tại và tiếp
 * tục đếm thay — liền mạch, không trùng, không hụt. */

export interface ArPendingGateStats { userCount: number; userLastAt: number | null; total: number }

/** Lượt chờ giao của một responder: tổng + theo người (cho cổng giới hạn). */
export async function getArPendingGateStats(responderId: number, userId: string): Promise<ArPendingGateStats> {
  const active = { in: ["PENDING", "SENDING"] };
  const [userCount, total, last] = await Promise.all([
    prisma.autoresponderPending.count({ where: { responderId, userId, status: active } }),
    prisma.autoresponderPending.count({ where: { responderId, status: active } }),
    prisma.autoresponderPending.findFirst({
      where: { responderId, userId, status: active },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);
  return { userCount, total, userLastAt: last ? last.createdAt.getTime() : null };
}

/** Trộn lượt chờ (hàng đợi bền) vào stats cổng — cùng ngữ nghĩa merge của tracker A3. */
export function mergeArPendingStats(
  stats: ArUserStats, totalSent: number, p: ArPendingGateStats,
): { stats: ArUserStats; totalSent: number } {
  if (!p.total && !p.userCount) return { stats, totalSent };
  return {
    stats: {
      sentCount: stats.sentCount + p.userCount,
      lastSentAt: p.userLastAt === null ? stats.lastSentAt
        : stats.lastSentAt === null ? p.userLastAt
        : Math.max(stats.lastSentAt, p.userLastAt),
    },
    totalSent: totalSent + p.total,
  };
}

/** Ghi một lượt phản hồi có delay vào hàng đợi bền. Trả id dòng pending. */
export async function enqueueArPending(input: {
  responderId: number;
  guildId: string;
  channelId: string;
  userId: string;
  messageId: string;
  responseIndex: number;
  payload: ArPayload;
  triggerText: string;
  replyMode: boolean;
  dmMode: boolean;
  deleteTrigger: boolean;
  deliverAt: Date;
}): Promise<number> {
  const row = await prisma.autoresponderPending.create({
    data: {
      responderId: input.responderId,
      guildId: input.guildId,
      channelId: input.channelId,
      userId: input.userId,
      messageId: input.messageId,
      responseIndex: input.responseIndex,
      payload: JSON.stringify(input.payload),
      triggerText: input.triggerText.slice(0, 255),
      replyMode: input.replyMode,
      dmMode: input.dmMode,
      deleteTrigger: input.deleteTrigger,
      deliverAt: input.deliverAt,
      status: "PENDING",
    },
  });
  return row.id;
}

export interface ArPendingClaim {
  id: number;
  claimId: string;
  responderId: number;
  guildId: string;
  channelId: string;
  userId: string;
  messageId: string;
  responseIndex: number;
  /** Snapshot đã parse; null = snapshot hỏng (sweep chốt FAILED, không gửi). */
  payload: ArPayload | null;
  triggerText: string;
  replyMode: boolean;
  dmMode: boolean;
  deleteTrigger: boolean;
  deliverAt: Date;
}

/** SENDING quá mốc này mà chưa chốt = sweep trước chết giữa chừng → nhận lại. */
export const AR_PENDING_STALE_CLAIM_MS = 120_000;

export function parseArPayloadSnapshot(raw: string): ArPayload | null {
  try {
    const v = JSON.parse(raw || "");
    if (!v || typeof v !== "object") return null;
    const p = v as ArPayload;
    if (!p.allowedMentions || typeof p.allowedMentions !== "object") return null;
    return p;
  } catch { return null; }
}

/**
 * Nhận các lượt đã tới hạn (hoặc SENDING quá hạn do sweep trước chết
 * giữa chừng). Nguyên tử theo từng dòng bằng CAS trên claimId: chỉ
 * sweep nào updateMany thắng (count = 1) mới sở hữu lượt đó — hai
 * sweep chạy đua không bao giờ giao trùng một lượt.
 */
export async function claimDueArPending(now: Date, limit = 20): Promise<ArPendingClaim[]> {
  const staleBefore = new Date(now.getTime() - AR_PENDING_STALE_CLAIM_MS);
  const candidates = await prisma.autoresponderPending.findMany({
    where: {
      OR: [
        { status: "PENDING", deliverAt: { lte: now } },
        { status: "SENDING", claimedAt: { lt: staleBefore } },
      ],
    },
    orderBy: { deliverAt: "asc" },
    take: Math.max(1, limit),
  });
  const claims: ArPendingClaim[] = [];
  for (const row of candidates) {
    const token = randomUUID();
    const won = await prisma.autoresponderPending.updateMany({
      where: { id: row.id, claimId: row.claimId },
      data: { status: "SENDING", claimId: token, claimedAt: now },
    });
    if (won.count !== 1) continue; // sweep khác đã thắng lượt này
    claims.push({
      id: row.id,
      claimId: token,
      responderId: row.responderId,
      guildId: row.guildId,
      channelId: row.channelId,
      userId: row.userId,
      messageId: row.messageId,
      responseIndex: row.responseIndex,
      payload: parseArPayloadSnapshot(row.payload),
      triggerText: row.triggerText,
      replyMode: row.replyMode,
      dmMode: row.dmMode,
      deleteTrigger: row.deleteTrigger,
      deliverAt: row.deliverAt,
    });
  }
  return claims;
}

/**
 * Một vòng sweep: nhận việc → kiểm responder còn BẬT ở thời điểm giao
 * (đọc tươi từ DB, không qua cache engine) → giao qua `deliver` do
 * bot bơm vào (đường gửi Discord thật, đã gồm retry) → chốt trạng
 * thái + ghi log như đường gửi ngay. Responder đã TẮT → SKIPPED
 * không gửi, không ghi log; đã XOÁ → dòng pending bị cascade xoá
 * theo nên không bao giờ tới được đây. Mọi thao tác chốt đều canh
 * claimId: mất quyền sở hữu giữa chừng thì không ghi log trùng.
 */
export async function runArPendingSweep(deps: {
  deliver: (row: ArPendingClaim & { payload: ArPayload }) => Promise<void>;
  now?: Date;
  limit?: number;
}): Promise<{ claimed: number; sent: number; failed: number; skipped: number }> {
  const now = deps.now ?? new Date();
  const claims = await claimDueArPending(now, deps.limit ?? 20);
  let sent = 0, failed = 0, skipped = 0;
  for (const claim of claims) {
    const base = {
      responderId: claim.responderId, guildId: claim.guildId,
      userId: claim.userId, channelId: claim.channelId, triggerText: claim.triggerText,
    };
    const settle = (status: "SENT" | "FAILED" | "SKIPPED", error?: string) =>
      prisma.autoresponderPending.updateMany({
        where: { id: claim.id, status: "SENDING", claimId: claim.claimId },
        data: { status, error: error ? error.slice(0, 300) : null },
      });
    const responder = await prisma.autoresponder
      .findUnique({ where: { id: claim.responderId }, select: { enabled: true } })
      .catch(() => null);
    if (!responder || !responder.enabled) {
      const won = await settle("SKIPPED");
      if (won.count === 1) skipped++;
      continue;
    }
    if (!claim.payload) {
      const won = await settle("FAILED", "Snapshot payload hỏng — không gửi được.");
      if (won.count === 1) {
        failed++;
        await recordArTrigger({ ...base, status: "FAILED", error: "Snapshot payload hỏng — không gửi được." }).catch(() => {});
      }
      continue;
    }
    try {
      await deps.deliver({ ...claim, payload: claim.payload });
      const won = await settle("SENT");
      if (won.count === 1) {
        sent++;
        await recordArTrigger({ ...base, status: "SENT" }).catch(() => {});
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const won = await settle("FAILED", msg);
      if (won.count === 1) {
        failed++;
        await recordArTrigger({ ...base, status: "FAILED", error: msg }).catch(() => {});
      }
    }
  }
  return { claimed: claims.length, sent, failed, skipped };
}

/* ---------------- Dữ kiện cho engine trong bot ---------------- */

export interface ArEngineData {
  responders: ArConfig[];
  staffRoleIds: string[];
  ticketChannelIds: Set<string>;
}

/** Role staff tin cậy: config guild ticket (staffRoleIds) + staff của mọi category ticket. */
export async function loadArStaffRoleIds(guildId: string): Promise<string[]> {
  const [cfg, cats] = await Promise.all([
    prisma.discordTicketGuildConfig.findUnique({ where: { guildId }, select: { staffRoleIds: true } }).catch(() => null),
    prisma.discordTicketCategory.findMany({ where: { guildId }, select: { staffRoleIds: true } }).catch(() => []),
  ]);
  const set = new Set<string>(parseIdList(cfg?.staffRoleIds));
  for (const c of cats) for (const r of parseIdList(c.staffRoleIds)) set.add(r);
  return [...set];
}

/** Tập channelId thuộc về một ticket (mọi trạng thái) — cho điều kiện ticketOnly. */
export async function loadArTicketChannelIds(guildId: string): Promise<Set<string>> {
  const rows = await prisma.discordTicket.findMany({
    where: { guildId, channelId: { not: null } },
    select: { channelId: true },
  }).catch(() => [] as { channelId: string | null }[]);
  return new Set(rows.map((r) => r.channelId).filter((x): x is string => !!x));
}

export async function loadArEngineData(guildId: string): Promise<ArEngineData> {
  const [rows, staffRoleIds, ticketChannelIds] = await Promise.all([
    prisma.autoresponder.findMany({ where: { guildId, enabled: true }, orderBy: [{ priority: "desc" }, { id: "asc" }] }),
    loadArStaffRoleIds(guildId),
    loadArTicketChannelIds(guildId),
  ]);
  return { responders: rows.map((r) => arRowToConfig(r as ArRow)), staffRoleIds, ticketChannelIds };
}

/* ---------------- Analytics (Mini App) ---------------- */

export interface ArAnalytics {
  perResponder: { id: number; name: string; enabled: boolean; sent: number; failed: number; triggerCount: number; lastTriggeredAt: string | null }[];
  topUsers: { userId: string; count: number }[];
  topChannels: { channelId: string; count: number }[];
  recent: { id: number; responderId: number; responderName: string; userId: string; channelId: string; triggerText: string; status: string; error: string | null; createdAt: string }[];
  totalSent: number;
  totalFailed: number;
}

export async function getArAnalytics(guildId: string): Promise<ArAnalytics> {
  const [responders, byStatus, topUsersRaw, topChannelsRaw, recentRaw] = await Promise.all([
    prisma.autoresponder.findMany({ where: { guildId }, orderBy: [{ priority: "desc" }, { id: "asc" }] }),
    prisma.autoresponderLog.groupBy({ by: ["responderId", "status"], where: { guildId }, _count: { _all: true } }),
    prisma.autoresponderLog.groupBy({ by: ["userId"], where: { guildId, status: "SENT" }, _count: { _all: true }, orderBy: { _count: { userId: "desc" } }, take: 10 }),
    prisma.autoresponderLog.groupBy({ by: ["channelId"], where: { guildId, status: "SENT" }, _count: { _all: true }, orderBy: { _count: { channelId: "desc" } }, take: 10 }),
    prisma.autoresponderLog.findMany({
      where: { guildId },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { responder: { select: { name: true } } },
    }),
  ]);
  const sentBy = new Map<number, number>();
  const failedBy = new Map<number, number>();
  let totalSent = 0, totalFailed = 0;
  for (const g of byStatus) {
    if (g.status === "SENT") { sentBy.set(g.responderId, g._count._all); totalSent += g._count._all; }
    if (g.status === "FAILED") { failedBy.set(g.responderId, g._count._all); totalFailed += g._count._all; }
  }
  return {
    perResponder: responders.map((r) => ({
      id: r.id, name: r.name, enabled: r.enabled,
      sent: sentBy.get(r.id) ?? 0, failed: failedBy.get(r.id) ?? 0,
      triggerCount: r.triggerCount,
      lastTriggeredAt: r.lastTriggeredAt ? r.lastTriggeredAt.toISOString() : null,
    })),
    topUsers: topUsersRaw.map((g) => ({ userId: g.userId, count: g._count._all })),
    topChannels: topChannelsRaw.map((g) => ({ channelId: g.channelId, count: g._count._all })),
    recent: recentRaw.map((l) => ({
      id: l.id, responderId: l.responderId, responderName: l.responder?.name || `#${l.responderId}`,
      userId: l.userId, channelId: l.channelId, triggerText: l.triggerText,
      status: l.status, error: l.error, createdAt: l.createdAt.toISOString(),
    })),
    totalSent,
    totalFailed,
  };
}
