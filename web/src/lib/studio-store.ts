import { prisma } from "./db";
import { getSettings } from "./settings";
import { writeAudit } from "./audit";
import { encryptSecret, decryptSecret } from "./secret-box";
import {
  parseWebhookUrl, fetchWebhookMeta, executeWebhookMessage,
  validateStudioPayload, type WebhookMeta,
} from "./studio";

/**
 * Discord Message Studio — tầng dữ liệu (server-only). MỌI hàm đều
 * nhận ownerId và khoá mọi truy vấn theo owner (chống IDOR). URL
 * webhook chỉ tồn tại dạng mã hoá trong DB; DTO trả ra ngoài không
 * bao giờ chứa URL hay token — chỉ tên, trạng thái và 4 ký tự cuối
 * của webhook id.
 */

/**
 * Ghi AuditLog cho thao tác ghi của Studio (audit 2026-11-29, S2) —
 * đồng chuẩn với Autoresponder/Ticket: mọi thao tác ghi đều để lại
 * dấu vết. writeAudit tự fail-soft (lỗi ghi log không làm hỏng thao
 * tác chính). KHÔNG audit updateDesign (autosave liên tục sẽ làm
 * ngập chuỗi audit) và sendToWebhook (đã có SendLog chuyên trách).
 * Detail chỉ chứa tên/tiêu đề — TUYỆT ĐỐI không chứa URL webhook.
 */
async function studioAudit(ownerId: string, action: string, targetType: string, targetId: number, detail: string): Promise<void> {
  await writeAudit({
    actorId: null,
    actorName: `discord:${ownerId}`,
    role: "STUDIO_OWNER",
    action,
    targetType,
    targetId,
    detail,
  });
}

export interface WebhookDTO {
  id: number;
  name: string;
  note: string;
  folderId: number | null;
  webhookIdTail: string;
  channelId: string;
  guildId: string | null;
  channelName: string | null;
  avatar: string | null;
  status: string;
  lastCheckedAt: string | null;
  createdAt: string;
}

function toDTO(w: any): WebhookDTO {
  return {
    id: w.id,
    name: w.name,
    note: w.note || "",
    folderId: w.folderId ?? null,
    webhookIdTail: String(w.webhookId || "").slice(-4),
    channelId: w.channelId,
    guildId: w.guildId ?? null,
    channelName: w.channelName ?? null,
    avatar: w.avatar ?? null,
    status: w.status,
    lastCheckedAt: w.lastCheckedAt ? new Date(w.lastCheckedAt).toISOString() : null,
    createdAt: new Date(w.createdAt).toISOString(),
  };
}

export async function listFolders(ownerId: string) {
  return prisma.studioWebhookFolder.findMany({ where: { ownerId }, orderBy: { name: "asc" } });
}

export async function createFolder(ownerId: string, name: string) {
  const row = await prisma.studioWebhookFolder.create({ data: { ownerId, name } });
  await studioAudit(ownerId, "studio.folder.create", "studio_folder", row.id, `Tạo thư mục webhook "${row.name}".`);
  return row;
}

export async function deleteFolder(ownerId: string, id: number) {
  const f = await prisma.studioWebhookFolder.findFirst({ where: { id, ownerId } });
  if (!f) return false;
  await prisma.studioWebhookFolder.delete({ where: { id } });
  await studioAudit(ownerId, "studio.folder.delete", "studio_folder", id, `Xoá thư mục webhook "${f.name}" (webhook bên trong được giữ).`);
  return true;
}

export async function listWebhooks(ownerId: string): Promise<WebhookDTO[]> {
  const rows = await prisma.studioWebhook.findMany({ where: { ownerId }, orderBy: { createdAt: "asc" } });
  return rows.map(toDTO);
}

export async function getWebhook(ownerId: string, id: number) {
  const w = await prisma.studioWebhook.findFirst({ where: { id, ownerId } });
  return w ? toDTO(w) : null;
}

/** Tên kênh qua bot shop (best-effort, fail-soft) để hiển thị thân thiện. */
async function resolveChannelName(channelId: string): Promise<string | null> {
  try {
    const s = await getSettings();
    const token = s.discord_bot_token || s.ticket_bot_token || "";
    if (!token || !channelId) return null;
    const res = await fetch(`https://discord.com/api/v10/channels/${channelId}`, { headers: { Authorization: `Bot ${token}` } });
    if (!res.ok) return null;
    const d: any = await res.json().catch(() => null);
    return d?.name ? `#${d.name}` : null;
  } catch { return null; }
}

export async function addWebhook(
  ownerId: string, rawUrl: string, opts: { name?: string; note?: string; folderId?: number | null } = {},
): Promise<{ ok: boolean; error?: string; webhook?: WebhookDTO }> {
  const parsed = parseWebhookUrl(rawUrl);
  if (!parsed) {
    return { ok: false, error: "URL webhook không đúng mẫu Discord (https://discord.com/api/webhooks/<id>/<token>)." };
  }
  const dup = await prisma.studioWebhook.findFirst({ where: { ownerId, webhookId: parsed.id } });
  if (dup) return { ok: false, error: "Webhook này đã được thêm trước đó." };
  const metaRes = await fetchWebhookMeta(parsed.id, parsed.token);
  if (!metaRes.ok || !metaRes.meta) {
    return { ok: false, error: metaRes.error || "Discord không xác nhận được webhook này." };
  }
  const meta: WebhookMeta = metaRes.meta;
  let folderId: number | null = null;
  if (opts.folderId) {
    const f = await prisma.studioWebhookFolder.findFirst({ where: { id: opts.folderId, ownerId } });
    if (f) folderId = f.id;
  }
  const channelName = await resolveChannelName(meta.channelId);
  const row = await prisma.studioWebhook.create({
    data: {
      ownerId,
      folderId,
      name: (opts.name || "").trim().slice(0, 120) || meta.name,
      note: (opts.note || "").trim().slice(0, 2000) || null,
      urlEnc: encryptSecret(rawUrl.trim()),
      webhookId: meta.id,
      channelId: meta.channelId,
      guildId: meta.guildId,
      channelName,
      avatar: meta.avatar,
      status: "ACTIVE",
      lastCheckedAt: new Date(),
    },
  });
  await studioAudit(ownerId, "studio.webhook.create", "studio_webhook", row.id, `Thêm webhook "${row.name}" (kênh ${meta.channelId}).`);
  return { ok: true, webhook: toDTO(row) };
}

export async function updateWebhook(
  ownerId: string, id: number, patch: { name?: string; note?: string; folderId?: number | null },
): Promise<boolean> {
  const w = await prisma.studioWebhook.findFirst({ where: { id, ownerId } });
  if (!w) return false;
  const data: Record<string, any> = {};
  if (patch.name !== undefined) data.name = patch.name.trim().slice(0, 120) || w.name;
  if (patch.note !== undefined) data.note = patch.note.trim().slice(0, 2000) || null;
  if (patch.folderId !== undefined) {
    if (patch.folderId === null) data.folderId = null;
    else {
      const f = await prisma.studioWebhookFolder.findFirst({ where: { id: patch.folderId, ownerId } });
      if (!f) return false;
      data.folderId = f.id;
    }
  }
  await prisma.studioWebhook.update({ where: { id }, data });
  await studioAudit(ownerId, "studio.webhook.update", "studio_webhook", id, `Sửa webhook "${w.name}" (tên/ghi chú/thư mục).`);
  return true;
}

export async function checkWebhook(ownerId: string, id: number): Promise<{ ok: boolean; error?: string; webhook?: WebhookDTO }> {
  const w = await prisma.studioWebhook.findFirst({ where: { id, ownerId } });
  if (!w) return { ok: false, error: "Không tìm thấy webhook." };
  const parsed = parseWebhookUrl(decryptSecret(w.urlEnc));
  if (!parsed) {
    await prisma.studioWebhook.update({ where: { id }, data: { status: "INVALID", lastCheckedAt: new Date() } });
    return { ok: false, error: "URL đã lưu không còn đọc được." };
  }
  const metaRes = await fetchWebhookMeta(parsed.id, parsed.token);
  if (!metaRes.ok || !metaRes.meta) {
    await prisma.studioWebhook.update({ where: { id }, data: { status: "INVALID", lastCheckedAt: new Date() } });
    return { ok: false, error: metaRes.error || "Webhook không còn hoạt động." };
  }
  const channelName = (await resolveChannelName(metaRes.meta.channelId)) || w.channelName;
  const row = await prisma.studioWebhook.update({
    where: { id },
    data: {
      status: "ACTIVE", lastCheckedAt: new Date(),
      channelId: metaRes.meta.channelId, guildId: metaRes.meta.guildId,
      avatar: metaRes.meta.avatar, channelName,
    },
  });
  return { ok: true, webhook: toDTO(row) };
}

export async function deleteWebhook(ownerId: string, id: number): Promise<boolean> {
  const w = await prisma.studioWebhook.findFirst({ where: { id, ownerId } });
  if (!w) return false;
  await prisma.studioWebhook.delete({ where: { id } });
  await studioAudit(ownerId, "studio.webhook.delete", "studio_webhook", id, `Xoá webhook "${w.name}" khỏi Studio.`);
  return true;
}

// ---------------- Designs & Templates ----------------

export interface DesignDTO {
  id: number;
  title: string;
  payload: any;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

function designDTO(d: any): DesignDTO {
  let payload: any = { messages: [{ content: "" }] };
  try { payload = JSON.parse(d.payloadJson); } catch { /* payload hỏng → trả khung rỗng */ }
  return {
    id: d.id, title: d.title, payload, schemaVersion: d.schemaVersion,
    createdAt: new Date(d.createdAt).toISOString(), updatedAt: new Date(d.updatedAt).toISOString(),
  };
}

export async function listDesigns(ownerId: string): Promise<DesignDTO[]> {
  const rows = await prisma.studioDesign.findMany({ where: { ownerId }, orderBy: { updatedAt: "desc" } });
  return rows.map(designDTO);
}

export async function getDesign(ownerId: string, id: number): Promise<DesignDTO | null> {
  const d = await prisma.studioDesign.findFirst({ where: { id, ownerId } });
  return d ? designDTO(d) : null;
}

export async function createDesign(ownerId: string, title: string, payload: any): Promise<DesignDTO> {
  const d = await prisma.studioDesign.create({
    data: { ownerId, title: title.trim().slice(0, 200) || "Thiết kế chưa đặt tên", payloadJson: JSON.stringify(payload) },
  });
  await studioAudit(ownerId, "studio.design.create", "studio_design", d.id, `Tạo thiết kế "${d.title}".`);
  return designDTO(d);
}

export async function updateDesign(ownerId: string, id: number, patch: { title?: string; payload?: any }): Promise<DesignDTO | null> {
  const d = await prisma.studioDesign.findFirst({ where: { id, ownerId } });
  if (!d) return null;
  const data: Record<string, any> = {};
  if (patch.title !== undefined) data.title = patch.title.trim().slice(0, 200) || d.title;
  if (patch.payload !== undefined) data.payloadJson = JSON.stringify(patch.payload);
  const row = await prisma.studioDesign.update({ where: { id }, data });
  return designDTO(row);
}

export async function duplicateDesign(ownerId: string, id: number): Promise<DesignDTO | null> {
  const d = await getDesign(ownerId, id);
  if (!d) return null;
  return createDesign(ownerId, `${d.title} (bản sao)`, d.payload);
}

export async function deleteDesign(ownerId: string, id: number): Promise<boolean> {
  const d = await prisma.studioDesign.findFirst({ where: { id, ownerId } });
  if (!d) return false;
  await prisma.studioDesign.delete({ where: { id } });
  await studioAudit(ownerId, "studio.design.delete", "studio_design", id, `Xoá thiết kế "${d.title}".`);
  return true;
}

export interface TemplateDTO {
  id: number;
  name: string;
  description: string;
  tags: string[];
  payload: any;
  createdAt: string;
  updatedAt: string;
}

function templateDTO(t: any): TemplateDTO {
  let payload: any = { messages: [{ content: "" }] };
  let tags: string[] = [];
  try { payload = JSON.parse(t.payloadJson); } catch { /* giữ khung rỗng */ }
  try { const p = JSON.parse(t.tags); if (Array.isArray(p)) tags = p.map(String); } catch { /* tags hỏng → rỗng */ }
  return {
    id: t.id, name: t.name, description: t.description || "", tags, payload,
    createdAt: new Date(t.createdAt).toISOString(), updatedAt: new Date(t.updatedAt).toISOString(),
  };
}

export async function listTemplates(ownerId: string): Promise<TemplateDTO[]> {
  const rows = await prisma.studioTemplate.findMany({ where: { ownerId }, orderBy: { updatedAt: "desc" } });
  return rows.map(templateDTO);
}

export async function createTemplate(
  ownerId: string, input: { name: string; description?: string; tags?: string[]; payload: any },
): Promise<TemplateDTO> {
  const t = await prisma.studioTemplate.create({
    data: {
      ownerId,
      name: input.name.trim().slice(0, 200) || "Template chưa đặt tên",
      description: (input.description || "").trim().slice(0, 2000) || null,
      tags: JSON.stringify((input.tags || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 20)),
      payloadJson: JSON.stringify(input.payload),
    },
  });
  await studioAudit(ownerId, "studio.template.create", "studio_template", t.id, `Tạo template "${t.name}".`);
  return templateDTO(t);
}

export async function deleteTemplate(ownerId: string, id: number): Promise<boolean> {
  const t = await prisma.studioTemplate.findFirst({ where: { id, ownerId } });
  if (!t) return false;
  await prisma.studioTemplate.delete({ where: { id } });
  await studioAudit(ownerId, "studio.template.delete", "studio_template", id, `Xoá template "${t.name}".`);
  return true;
}

/** Dùng template → tạo thiết kế MỚI (không sửa template gốc). */
export async function useTemplate(ownerId: string, templateId: number): Promise<DesignDTO | null> {
  const t = await prisma.studioTemplate.findFirst({ where: { id: templateId, ownerId } });
  if (!t) return null;
  const dto = templateDTO(t);
  return createDesign(ownerId, dto.name, dto.payload);
}

// ---------------- Send + Logs ----------------

export interface SendOutcome {
  ok: boolean;
  status: string;
  responseCode: number | null;
  error?: string;
  logId: number;
}

/**
 * Gửi toàn bộ messages của một payload tới 1 webhook. Ghi SendLog
 * PENDING trước, cập nhật SUCCESS/FAILED sau; snapshot payload lưu
 * nguyên payload message (không chứa URL/token webhook).
 */
export async function sendToWebhook(
  ownerId: string, webhookDbId: number, payload: any, designId?: number | null,
): Promise<SendOutcome> {
  const w = await prisma.studioWebhook.findFirst({ where: { id: webhookDbId, ownerId } });
  if (!w) return { ok: false, status: "FAILED", responseCode: null, error: "Không tìm thấy webhook.", logId: 0 };
  const v = validateStudioPayload(payload);
  if (!v.ok) return { ok: false, status: "FAILED", responseCode: null, error: v.errors.map((e) => `${e.path}: ${e.message}`).join(" · ").slice(0, 900), logId: 0 };
  // designId chỉ là nhãn lịch sử: phải thuộc CHÍNH owner này mới gắn
  // vào SendLog. Id lạ / không tồn tại → bỏ qua (null) thay vì để lỗi
  // khoá ngoại làm sập cả lượt gửi (audit 2026-11-29, S1).
  let designRef: number | null = null;
  if (designId) {
    const d = await prisma.studioDesign.findFirst({ where: { id: designId, ownerId }, select: { id: true } });
    designRef = d?.id ?? null;
  }
  const parsed = parseWebhookUrl(decryptSecret(w.urlEnc));
  if (!parsed) {
    const log = await prisma.studioSendLog.create({
      data: { ownerId, webhookId: w.id, designId: designRef, status: "FAILED", error: "URL webhook đã lưu không đọc được.", payloadSnapshot: JSON.stringify(payload).slice(0, 60000) },
    });
    return { ok: false, status: "FAILED", responseCode: null, error: "URL webhook đã lưu không đọc được.", logId: log.id };
  }
  const log = await prisma.studioSendLog.create({
    data: { ownerId, webhookId: w.id, designId: designRef, status: "PENDING", payloadSnapshot: JSON.stringify(payload).slice(0, 60000) },
  });
  let lastCode: number | null = null;
  for (const msg of payload.messages as any[]) {
    const r = await executeWebhookMessage(parsed.id, parsed.token, msg);
    lastCode = r.status || null;
    if (!r.ok) {
      await prisma.studioSendLog.update({ where: { id: log.id }, data: { status: "FAILED", responseCode: lastCode, error: r.error || "Gửi thất bại." } });
      if (r.status === 404 || r.status === 401) {
        await prisma.studioWebhook.update({ where: { id: w.id }, data: { status: "INVALID", lastCheckedAt: new Date() } }).catch(() => {});
      }
      return { ok: false, status: "FAILED", responseCode: lastCode, error: r.error, logId: log.id };
    }
  }
  await prisma.studioSendLog.update({ where: { id: log.id }, data: { status: "SUCCESS", responseCode: lastCode } });
  return { ok: true, status: "SUCCESS", responseCode: lastCode, logId: log.id };
}

export async function listSendLogs(ownerId: string, limit = 100) {
  const rows = await prisma.studioSendLog.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 200),
    include: { webhook: { select: { name: true } }, design: { select: { title: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    webhookName: r.webhook?.name || `#${r.webhookId}`,
    designTitle: r.design?.title || null,
    status: r.status,
    responseCode: r.responseCode,
    error: r.error,
    payloadSnapshot: r.payloadSnapshot,
    createdAt: new Date(r.createdAt).toISOString(),
  }));
}
