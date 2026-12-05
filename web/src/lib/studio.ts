/**
 * Discord Message Studio — logic THUẦN (không import server-only):
 * validate payload theo giới hạn Discord API, guard URL webhook
 * (chống SSRF), client Discord cho webhook (fetch tiêm được để test),
 * làm sạch lỗi và định dạng backup. Dùng chung client + server.
 *
 * Payload thiết kế = { messages: [...] } trong đó mỗi message là một
 * body execute-webhook THÔ của Discord. Editor trực quan chỉ sửa các
 * trường nó biết ngay trong object thô này — trường lạ (poll, flags,
 * thread_name...) được giữ nguyên khi round-trip (PRD §4.5/§13).
 */

export const STUDIO_SCHEMA_VERSION = 1;
export const STUDIO_MAX_MESSAGES = 10;

export interface FieldError {
  path: string;
  message: string;
}

const LIMITS = {
  content: 2000,
  username: 80,
  embedsPerMessage: 10,
  embedTotalChars: 6000,
  embedTitle: 256,
  embedDescription: 4096,
  embedAuthorName: 256,
  embedFooterText: 2048,
  embedFields: 25,
  fieldName: 256,
  fieldValue: 1024,
  rowsPerMessage: 5,
  buttonsPerRow: 5,
  buttonLabel: 80,
  customId: 100,
  selectOptions: 25,
  optionLabel: 100,
  optionValue: 100,
  optionDescription: 100,
  selectPlaceholder: 150,
};

function isObj(v: unknown): v is Record<string, any> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function isHttpUrl(v: unknown): boolean {
  if (typeof v !== "string" || !v) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function embedCharCount(e: Record<string, any>): number {
  let n = 0;
  n += str(e.title).length + str(e.description).length;
  n += str(e.author?.name).length + str(e.footer?.text).length;
  if (Array.isArray(e.fields)) for (const f of e.fields) n += str(f?.name).length + str(f?.value).length;
  return n;
}

function validateEmbed(e: any, path: string, errors: FieldError[]): number {
  if (!isObj(e)) {
    errors.push({ path, message: "Embed phải là một object." });
    return 0;
  }
  if (str(e.title).length > LIMITS.embedTitle) errors.push({ path: `${path}.title`, message: `Tiêu đề embed tối đa ${LIMITS.embedTitle} ký tự.` });
  if (e.url !== undefined && e.url !== "" && !isHttpUrl(e.url)) errors.push({ path: `${path}.url`, message: "URL của tiêu đề phải là http(s) hợp lệ." });
  if (str(e.description).length > LIMITS.embedDescription) errors.push({ path: `${path}.description`, message: `Mô tả embed tối đa ${LIMITS.embedDescription} ký tự.` });
  if (e.color !== undefined && e.color !== null && !(Number.isInteger(e.color) && e.color >= 0 && e.color <= 0xffffff)) {
    errors.push({ path: `${path}.color`, message: "Màu embed phải là số nguyên 0–16777215." });
  }
  if (e.author !== undefined) {
    if (!isObj(e.author)) errors.push({ path: `${path}.author`, message: "Author phải là object." });
    else {
      if (str(e.author.name).length > LIMITS.embedAuthorName) errors.push({ path: `${path}.author.name`, message: `Tên author tối đa ${LIMITS.embedAuthorName} ký tự.` });
      if (e.author.url && !isHttpUrl(e.author.url)) errors.push({ path: `${path}.author.url`, message: "URL author phải là http(s) hợp lệ." });
      if (e.author.icon_url && !isHttpUrl(e.author.icon_url)) errors.push({ path: `${path}.author.icon_url`, message: "Icon author phải là URL http(s) hợp lệ." });
    }
  }
  if (e.footer !== undefined) {
    if (!isObj(e.footer)) errors.push({ path: `${path}.footer`, message: "Footer phải là object." });
    else {
      if (str(e.footer.text).length > LIMITS.embedFooterText) errors.push({ path: `${path}.footer.text`, message: `Footer tối đa ${LIMITS.embedFooterText} ký tự.` });
      if (e.footer.icon_url && !isHttpUrl(e.footer.icon_url)) errors.push({ path: `${path}.footer.icon_url`, message: "Icon footer phải là URL http(s) hợp lệ." });
    }
  }
  if (e.image !== undefined && e.image !== null) {
    if (!isObj(e.image) || !isHttpUrl(e.image.url)) errors.push({ path: `${path}.image.url`, message: "Ảnh lớn phải là URL http(s) hợp lệ." });
  }
  if (e.thumbnail !== undefined && e.thumbnail !== null) {
    if (!isObj(e.thumbnail) || !isHttpUrl(e.thumbnail.url)) errors.push({ path: `${path}.thumbnail.url`, message: "Thumbnail phải là URL http(s) hợp lệ." });
  }
  if (e.timestamp !== undefined && e.timestamp !== null && e.timestamp !== "" && Number.isNaN(Date.parse(String(e.timestamp)))) {
    errors.push({ path: `${path}.timestamp`, message: "Timestamp phải là thời gian ISO hợp lệ." });
  }
  if (e.fields !== undefined) {
    if (!Array.isArray(e.fields)) errors.push({ path: `${path}.fields`, message: "Fields phải là mảng." });
    else {
      if (e.fields.length > LIMITS.embedFields) errors.push({ path: `${path}.fields`, message: `Mỗi embed tối đa ${LIMITS.embedFields} fields.` });
      e.fields.forEach((f: any, i: number) => {
        const fp = `${path}.fields.${i}`;
        if (!isObj(f)) { errors.push({ path: fp, message: "Field phải là object." }); return; }
        if (!str(f.name)) errors.push({ path: `${fp}.name`, message: "Field bắt buộc có tên." });
        if (str(f.name).length > LIMITS.fieldName) errors.push({ path: `${fp}.name`, message: `Tên field tối đa ${LIMITS.fieldName} ký tự.` });
        if (!str(f.value)) errors.push({ path: `${fp}.value`, message: "Field bắt buộc có giá trị." });
        if (str(f.value).length > LIMITS.fieldValue) errors.push({ path: `${fp}.value`, message: `Giá trị field tối đa ${LIMITS.fieldValue} ký tự.` });
      });
    }
  }
  return embedCharCount(e);
}

function validateComponents(rows: any, path: string, errors: FieldError[]): void {
  if (!Array.isArray(rows)) { errors.push({ path, message: "Components phải là mảng các hàng (action rows)." }); return; }
  if (rows.length > LIMITS.rowsPerMessage) errors.push({ path, message: `Mỗi message tối đa ${LIMITS.rowsPerMessage} hàng components.` });
  rows.forEach((row: any, ri: number) => {
    const rp = `${path}.${ri}`;
    if (!isObj(row) || row.type !== 1 || !Array.isArray(row.components)) {
      errors.push({ path: rp, message: "Mỗi hàng component phải là Action Row (type 1) chứa components." });
      return;
    }
    const comps = row.components;
    const hasSelect = comps.some((c: any) => isObj(c) && c.type === 3);
    if (hasSelect && comps.length > 1) errors.push({ path: rp, message: "Hàng chứa select menu chỉ được có đúng 1 component." });
    if (!hasSelect && comps.length > LIMITS.buttonsPerRow) errors.push({ path: rp, message: `Mỗi hàng tối đa ${LIMITS.buttonsPerRow} nút.` });
    comps.forEach((c: any, ci: number) => {
      const cp = `${rp}.components.${ci}`;
      if (!isObj(c)) { errors.push({ path: cp, message: "Component phải là object." }); return; }
      if (c.type === 2) {
        // Button
        const style = c.style;
        if (![1, 2, 3, 4, 5].includes(style)) errors.push({ path: `${cp}.style`, message: "Style nút phải từ 1 đến 5." });
        if (!str(c.label) && !c.emoji) errors.push({ path: `${cp}.label`, message: "Nút cần có nhãn hoặc emoji." });
        if (str(c.label).length > LIMITS.buttonLabel) errors.push({ path: `${cp}.label`, message: `Nhãn nút tối đa ${LIMITS.buttonLabel} ký tự.` });
        if (style === 5) {
          if (!isHttpUrl(c.url)) errors.push({ path: `${cp}.url`, message: "Nút LINK bắt buộc có URL http(s) hợp lệ." });
        } else if (style !== undefined) {
          if (!str(c.custom_id)) errors.push({ path: `${cp}.custom_id`, message: "Nút tương tác bắt buộc có custom_id." });
          if (str(c.custom_id).length > LIMITS.customId) errors.push({ path: `${cp}.custom_id`, message: `custom_id tối đa ${LIMITS.customId} ký tự.` });
        }
      } else if (c.type === 3) {
        // Select menu (string select)
        if (!str(c.custom_id)) errors.push({ path: `${cp}.custom_id`, message: "Select menu bắt buộc có custom_id." });
        if (str(c.custom_id).length > LIMITS.customId) errors.push({ path: `${cp}.custom_id`, message: `custom_id tối đa ${LIMITS.customId} ký tự.` });
        if (str(c.placeholder).length > LIMITS.selectPlaceholder) errors.push({ path: `${cp}.placeholder`, message: `Placeholder tối đa ${LIMITS.selectPlaceholder} ký tự.` });
        if (!Array.isArray(c.options) || c.options.length < 1 || c.options.length > LIMITS.selectOptions) {
          errors.push({ path: `${cp}.options`, message: `Select menu cần 1–${LIMITS.selectOptions} lựa chọn.` });
        } else {
          c.options.forEach((o: any, oi: number) => {
            const op = `${cp}.options.${oi}`;
            if (!isObj(o)) { errors.push({ path: op, message: "Lựa chọn phải là object." }); return; }
            if (!str(o.label) || str(o.label).length > LIMITS.optionLabel) errors.push({ path: `${op}.label`, message: `Nhãn lựa chọn bắt buộc, tối đa ${LIMITS.optionLabel} ký tự.` });
            if (!str(o.value) || str(o.value).length > LIMITS.optionValue) errors.push({ path: `${op}.value`, message: `Giá trị lựa chọn bắt buộc, tối đa ${LIMITS.optionValue} ký tự.` });
            if (str(o.description).length > LIMITS.optionDescription) errors.push({ path: `${op}.description`, message: `Mô tả lựa chọn tối đa ${LIMITS.optionDescription} ký tự.` });
          });
        }
        if (c.min_values !== undefined && !(Number.isInteger(c.min_values) && c.min_values >= 0 && c.min_values <= 25)) errors.push({ path: `${cp}.min_values`, message: "min_values phải từ 0 đến 25." });
        if (c.max_values !== undefined && !(Number.isInteger(c.max_values) && c.max_values >= 1 && c.max_values <= 25)) errors.push({ path: `${cp}.max_values`, message: "max_values phải từ 1 đến 25." });
      } else {
        errors.push({ path: cp, message: `Loại component ${String(c.type)} chưa được hỗ trợ trong Studio (chỉ nút = 2, select = 3).` });
      }
    });
  });
}

function validateAllowedMentions(am: any, path: string, errors: FieldError[]): void {
  if (am === undefined) return;
  if (!isObj(am)) { errors.push({ path, message: "allowed_mentions phải là object." }); return; }
  if (am.parse !== undefined) {
    if (!Array.isArray(am.parse) || am.parse.some((p: any) => !["everyone", "users", "roles"].includes(p))) {
      errors.push({ path: `${path}.parse`, message: 'allowed_mentions.parse chỉ nhận "everyone", "users", "roles".' });
    }
  }
  for (const k of ["users", "roles"] as const) {
    if (am[k] !== undefined && (!Array.isArray(am[k]) || am[k].length > 100 || am[k].some((x: any) => !/^\d{5,25}$/.test(String(x))))) {
      errors.push({ path: `${path}.${k}`, message: `allowed_mentions.${k} phải là mảng tối đa 100 ID số.` });
    }
  }
}

export function validateMessage(msg: any, path: string): FieldError[] {
  const errors: FieldError[] = [];
  if (!isObj(msg)) return [{ path, message: "Message phải là một object JSON." }];
  if (str(msg.content).length > LIMITS.content) errors.push({ path: `${path}.content`, message: `Nội dung tối đa ${LIMITS.content} ký tự.` });
  if (msg.username !== undefined && msg.username !== "") {
    if (str(msg.username).length > LIMITS.username) errors.push({ path: `${path}.username`, message: `Tên webhook ghi đè tối đa ${LIMITS.username} ký tự.` });
    if (/discord|clyde/i.test(str(msg.username))) errors.push({ path: `${path}.username`, message: 'Tên webhook không được chứa "discord" hoặc "clyde" (Discord chặn).' });
  }
  if (msg.avatar_url !== undefined && msg.avatar_url !== "" && !isHttpUrl(msg.avatar_url)) {
    errors.push({ path: `${path}.avatar_url`, message: "Avatar ghi đè phải là URL http(s) hợp lệ." });
  }
  let embedTotal = 0;
  if (msg.embeds !== undefined) {
    if (!Array.isArray(msg.embeds)) errors.push({ path: `${path}.embeds`, message: "Embeds phải là mảng." });
    else {
      if (msg.embeds.length > LIMITS.embedsPerMessage) errors.push({ path: `${path}.embeds`, message: `Mỗi message tối đa ${LIMITS.embedsPerMessage} embeds.` });
      msg.embeds.forEach((e: any, i: number) => { embedTotal += validateEmbed(e, `${path}.embeds.${i}`, errors); });
      if (embedTotal > LIMITS.embedTotalChars) errors.push({ path: `${path}.embeds`, message: `Tổng ký tự của mọi embed trong 1 message tối đa ${LIMITS.embedTotalChars} (hiện ${embedTotal}).` });
    }
  }
  if (msg.components !== undefined) validateComponents(msg.components, `${path}.components`, errors);
  validateAllowedMentions(msg.allowed_mentions, `${path}.allowed_mentions`, errors);
  const hasContent = str(msg.content).trim().length > 0;
  const hasEmbeds = Array.isArray(msg.embeds) && msg.embeds.length > 0;
  const hasComponents = Array.isArray(msg.components) && msg.components.length > 0;
  if (!hasContent && !hasEmbeds && !hasComponents) {
    errors.push({ path, message: "Message trống — cần nội dung, embed hoặc components." });
  }
  return errors;
}

/** Validate toàn bộ payload thiết kế { messages: [...] }. */
export function validateStudioPayload(payload: any): { ok: boolean; errors: FieldError[] } {
  const errors: FieldError[] = [];
  if (!isObj(payload) || !Array.isArray(payload.messages)) {
    return { ok: false, errors: [{ path: "messages", message: 'Payload phải là object có mảng "messages".' }] };
  }
  if (payload.messages.length < 1) errors.push({ path: "messages", message: "Thiết kế cần ít nhất 1 message." });
  if (payload.messages.length > STUDIO_MAX_MESSAGES) errors.push({ path: "messages", message: `Một thiết kế tối đa ${STUDIO_MAX_MESSAGES} messages.` });
  payload.messages.forEach((m: any, i: number) => errors.push(...validateMessage(m, `messages.${i}`)));
  return { ok: errors.length === 0, errors };
}

/** Đếm ký tự để hiển thị trong editor. */
export function messageCharCounts(msg: any): { content: number; embeds: number; embedsTotal: number } {
  if (!isObj(msg)) return { content: 0, embeds: 0, embedsTotal: 0 };
  const embeds = Array.isArray(msg.embeds) ? msg.embeds : [];
  return {
    content: str(msg.content).length,
    embeds: embeds.length,
    embedsTotal: embeds.reduce((n: number, e: any) => n + embedCharCount(e || {}), 0),
  };
}

// ---------------- Webhook URL / SSRF guard ----------------

const WEBHOOK_URL_RE = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/(\d{17,20})\/([A-Za-z0-9_-]{20,})\/?$/;

/**
 * Phân tích URL webhook — CHỈ chấp nhận đúng mẫu Discord chính thức.
 * Trả null cho mọi biến thể khác (http thường, host lạ, subdomain,
 * path lạ, query lạ) — lớp chống SSRF đầu tiên. Mọi request về sau
 * đều TỰ DỰNG URL từ id+token đã tách, không fetch URL thô của user.
 */
export function parseWebhookUrl(raw: unknown): { id: string; token: string } | null {
  if (typeof raw !== "string") return null;
  const m = WEBHOOK_URL_RE.exec(raw.trim());
  if (!m) return null;
  return { id: m[2], token: m[3] };
}

export function webhookApiUrl(id: string, token: string): string {
  return `https://discord.com/api/v10/webhooks/${id}/${token}`;
}

/** Che token trong mọi chuỗi lỗi/log: thay mọi lần xuất hiện bằng ***. */
export function scrubSecret(text: string, secret?: string): string {
  let out = String(text ?? "");
  if (secret) out = out.split(secret).join("***");
  return out.replace(/https:\/\/(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/g, "https://discord.com/api/webhooks/***");
}

// ---------------- Discord webhook client ----------------

export type FetchImpl = (url: string, init?: Record<string, any>) => Promise<{
  status: number;
  ok: boolean;
  headers: { get(name: string): string | null };
  json(): Promise<any>;
  text(): Promise<string>;
}>;
const defaultFetch: FetchImpl = (url, init) => fetch(url, { ...(init as any), redirect: "error" }) as any;
const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface WebhookMeta {
  id: string;
  name: string;
  avatar: string | null;
  channelId: string;
  guildId: string | null;
}

export function sanitizeDiscordError(status: number, body: any, token?: string): string {
  let detail = "";
  if (isObj(body)) {
    if (typeof body.message === "string") detail = body.message;
    if (isObj(body.errors)) {
      const flat: string[] = [];
      const walk = (o: any, prefix: string) => {
        if (!isObj(o)) return;
        if (Array.isArray(o._errors)) for (const e of o._errors) if (e?.message) flat.push(prefix ? `${prefix}: ${e.message}` : String(e.message));
        for (const [k, v] of Object.entries(o)) if (k !== "_errors") walk(v, prefix ? `${prefix}.${k}` : k);
      };
      walk(body.errors, "");
      if (flat.length) detail = (detail ? `${detail} — ` : "") + flat.slice(0, 4).join("; ");
    }
  }
  const base = status === 404 ? "Webhook không còn tồn tại phía Discord (404)."
    : status === 401 ? "Discord từ chối token webhook (401)."
    : `Discord trả lỗi ${status}.`;
  return scrubSecret(detail ? `${base} ${detail}` : base, token).slice(0, 900);
}

export async function fetchWebhookMeta(
  id: string, token: string, fetchImpl: FetchImpl = defaultFetch,
): Promise<{ ok: boolean; status: number; meta?: WebhookMeta; error?: string }> {
  try {
    const res = await fetchImpl(webhookApiUrl(id, token), { method: "GET" });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, status: res.status, error: sanitizeDiscordError(res.status, body, token) };
    if (!isObj(body) || String(body.id) !== id) return { ok: false, status: res.status, error: "Discord trả metadata không khớp webhook id." };
    return {
      ok: true, status: res.status,
      meta: {
        id: String(body.id),
        name: str(body.name) || "Webhook",
        avatar: body.avatar ? `https://cdn.discordapp.com/avatars/${body.id}/${body.avatar}.png` : null,
        channelId: String(body.channel_id || ""),
        guildId: body.guild_id ? String(body.guild_id) : null,
      },
    };
  } catch {
    return { ok: false, status: 0, error: "Không gọi được Discord API (lỗi mạng)." };
  }
}

export interface ExecuteResult {
  ok: boolean;
  status: number;
  messageId?: string;
  error?: string;
  attempts: number;
}

/**
 * Gửi 1 message qua webhook (?wait=true). 429 → chờ theo retry_after
 * Discord trả (trần 10s/lần, tối đa 3 lần thử) — không retry mù.
 */
export async function executeWebhookMessage(
  id: string, token: string, message: Record<string, any>,
  fetchImpl: FetchImpl = defaultFetch, sleep: (ms: number) => Promise<void> = defaultSleep,
): Promise<ExecuteResult> {
  const url = `${webhookApiUrl(id, token)}?wait=true`;
  let attempts = 0;
  let lastStatus = 0;
  let lastBody: any = null;
  while (attempts < 3) {
    attempts++;
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(message),
      });
      lastStatus = res.status;
      lastBody = await res.json().catch(() => null);
      if (res.ok) return { ok: true, status: res.status, messageId: lastBody?.id ? String(lastBody.id) : undefined, attempts };
      if (res.status === 429 && attempts < 3) {
        const retryAfter = Number(lastBody?.retry_after) || Number(res.headers.get("retry-after")) || 1;
        await sleep(Math.min(Math.max(retryAfter, 0.1), 10) * 1000);
        continue;
      }
      return { ok: false, status: res.status, error: sanitizeDiscordError(res.status, lastBody, token), attempts };
    } catch {
      return { ok: false, status: 0, error: "Không gọi được Discord API (lỗi mạng).", attempts };
    }
  }
  return { ok: false, status: lastStatus, error: sanitizeDiscordError(lastStatus, lastBody, token), attempts };
}

// ---------------- Backup ----------------

export interface StudioBackup {
  app: "discord-message-studio";
  schema_version: number;
  exported_at: string;
  designs: { title: string; payload: any }[];
  templates: { name: string; description: string; tags: string[]; payload: any }[];
}

export function makeBackup(
  designs: { title: string; payload: any }[],
  templates: { name: string; description: string; tags: string[]; payload: any }[],
): StudioBackup {
  return {
    app: "discord-message-studio",
    schema_version: STUDIO_SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    designs, templates,
  };
}

/** Trần số mục trong MỘT file backup khi nhập (audit 2026-11-29,
 *  S3): nhập tạo 1 dòng DB cho mỗi mục — không có trần thì một file
 *  chế tác chứa hàng nghìn mục sẽ phình DB trong một request. */
export const STUDIO_BACKUP_MAX_ITEMS = 200;

export function validateBackup(raw: any): { ok: boolean; errors: FieldError[]; backup?: StudioBackup } {
  const errors: FieldError[] = [];
  if (!isObj(raw)) return { ok: false, errors: [{ path: "", message: "File backup phải là object JSON." }] };
  if (raw.app !== "discord-message-studio") errors.push({ path: "app", message: 'File không phải backup của Discord Message Studio (thiếu app = "discord-message-studio").' });
  if (raw.schema_version !== STUDIO_SCHEMA_VERSION) errors.push({ path: "schema_version", message: `schema_version phải bằng ${STUDIO_SCHEMA_VERSION}.` });
  const designs = Array.isArray(raw.designs) ? raw.designs : [];
  const templates = Array.isArray(raw.templates) ? raw.templates : [];
  if (!Array.isArray(raw.designs)) errors.push({ path: "designs", message: "designs phải là mảng." });
  if (!Array.isArray(raw.templates)) errors.push({ path: "templates", message: "templates phải là mảng." });
  if (designs.length > STUDIO_BACKUP_MAX_ITEMS) errors.push({ path: "designs", message: `Một file backup tối đa ${STUDIO_BACKUP_MAX_ITEMS} thiết kế.` });
  if (templates.length > STUDIO_BACKUP_MAX_ITEMS) errors.push({ path: "templates", message: `Một file backup tối đa ${STUDIO_BACKUP_MAX_ITEMS} template.` });
  designs.forEach((d: any, i: number) => {
    if (!isObj(d) || !str(d.title)) errors.push({ path: `designs.${i}.title`, message: "Mỗi thiết kế trong backup cần title." });
    const v = validateStudioPayload(d?.payload);
    if (!v.ok) for (const e of v.errors) errors.push({ path: `designs.${i}.payload.${e.path}`, message: e.message });
  });
  templates.forEach((t: any, i: number) => {
    if (!isObj(t) || !str(t.name)) errors.push({ path: `templates.${i}.name`, message: "Mỗi template trong backup cần name." });
    const v = validateStudioPayload(t?.payload);
    if (!v.ok) for (const e of v.errors) errors.push({ path: `templates.${i}.payload.${e.path}`, message: e.message });
  });
  if (errors.length) return { ok: false, errors };
  return {
    ok: true, errors: [],
    backup: {
      app: "discord-message-studio",
      schema_version: STUDIO_SCHEMA_VERSION,
      exported_at: str(raw.exported_at),
      designs: designs.map((d: any) => ({ title: str(d.title), payload: d.payload })),
      templates: templates.map((t: any) => ({
        name: str(t.name), description: str(t.description),
        tags: Array.isArray(t.tags) ? t.tags.map((x: any) => String(x)).slice(0, 20) : [],
        payload: t.payload,
      })),
    },
  };
}
