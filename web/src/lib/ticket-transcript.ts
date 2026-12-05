import { createHash, randomBytes } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "./db";
import { logTicketEvent } from "./tickets";

/**
 * TRANSCRIPT HTML (PRD §4.4/§13): file lưu ở thư mục PRIVATE trên VPS
 * (env TICKET_TRANSCRIPT_DIR, mặc định <cwd>/data/ticket-transcripts —
 * nằm ngoài thư mục public/build), chỉ đọc được qua route
 * /transcript/<token> (token ngẫu nhiên, DB chỉ lưu sha256). Checksum
 * sha256 chống sửa file; retention theo cấu hình guild (expiresAt).
 */

export interface TranscriptMessage {
  id: string;
  authorName: string;
  authorId: string;
  isBot: boolean;
  content: string;
  createdAt: Date;
  editedAt?: Date | null;
  attachments?: Array<{ name: string; url: string; contentType?: string | null }>;
}

export function transcriptDir(): string {
  return process.env.TICKET_TRANSCRIPT_DIR || path.join(process.cwd(), "data", "ticket-transcripts");
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

/** Dựng HTML transcript tự chứa (không tài nguyên ngoài). */
export function buildTranscriptHtml(ticket: any, messages: TranscriptMessage[]): string {
  const rows = messages.map((m) => {
    const atts = (m.attachments || []).map((a) =>
      `<div class="att">📎 <a href="${escapeHtml(a.url)}" rel="nofollow noopener">${escapeHtml(a.name)}</a>${a.contentType ? ` <span class="muted">(${escapeHtml(a.contentType)})</span>` : ""}</div>`).join("");
    return `<div class="msg"><div class="head"><span class="author">${escapeHtml(m.authorName)}</span> <span class="muted">${escapeHtml(m.authorId)} · ${m.createdAt.toISOString()}${m.editedAt ? " · đã sửa " + m.editedAt.toISOString() : ""}</span></div><div class="body">${escapeHtml(m.content || "").replace(/\n/g, "<br>")}</div>${atts}</div>`;
  }).join("\n");
  return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>Transcript ticket #${ticket.number}</title>
<style>body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;padding:24px}.wrap{max-width:860px;margin:0 auto}h1{font-size:20px}.muted{color:#94a3b8;font-size:12px}.msg{background:#1e293b;border-radius:10px;padding:12px 14px;margin:10px 0}.author{font-weight:700;color:#7dd3fc}.body{margin-top:6px;white-space:pre-wrap;word-break:break-word}.att{margin-top:6px;font-size:13px}a{color:#93c5fd}</style></head>
<body><div class="wrap"><h1>Ticket #${ticket.number} — ${escapeHtml(ticket.categoryName || "")}</h1>
<p class="muted">Người mở: ${escapeHtml(ticket.openerName || "")} (${escapeHtml(ticket.openerId)}) · Trạng thái: ${escapeHtml(ticket.status)} · Tạo: ${new Date(ticket.createdAt).toISOString()}${ticket.closedAt ? " · Đóng: " + new Date(ticket.closedAt).toISOString() : ""}</p>
${rows || '<p class="muted">Không có tin nhắn nào được ghi lại.</p>'}
</div></body></html>`;
}

/** Token xem transcript online: 32 byte ngẫu nhiên (base64url, 43 ký
 *  tự) — không đoán được; DB chỉ lưu sha256(token) ở cột tokenHash,
 *  token gốc chỉ tồn tại trong tin DM/log gửi lúc đóng ticket. */
export function newTranscriptToken(): string {
  return randomBytes(32).toString("base64url");
}
export function transcriptTokenHash(token: string): string {
  return createHash("sha256").update(String(token || "")).digest("hex");
}
/** Token hợp lệ về hình thức (trước khi tra DB) — sai hình thức = 404. */
export function transcriptTokenShapeOk(token: string): boolean {
  return /^[A-Za-z0-9_-]{32,64}$/.test(String(token || ""));
}

/** URL công khai của transcript (route /transcript/<token> trên app —
 *  Caddy chỉ mở đúng path này trên domain chính). */
export function transcriptPublicUrl(token: string): string {
  const base = (process.env.TICKET_PUBLIC_BASE_URL || "https://punistore.com").replace(/\/+$/, "");
  return `${base}/transcript/${token}`;
}

/** Lưu transcript xuống storage private + ghi DB + audit event.
 *  Trả row kèm `accessToken` (token gốc, chỉ có trong bộ nhớ của
 *  caller lần này — KHÔNG lưu plaintext ở bất cứ đâu). */
export async function saveTranscript(ticket: any, messages: TranscriptMessage[], retentionDays: number) {
  const html = buildTranscriptHtml(ticket, messages);
  const dir = transcriptDir();
  await mkdir(dir, { recursive: true });
  const key = `${ticket.guildId}/${ticket.id}-${Date.now()}.html`;
  const full = path.join(dir, key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, html, "utf8");
  const checksum = createHash("sha256").update(html).digest("hex");
  const expiresAt = retentionDays > 0 ? new Date(Date.now() + retentionDays * 86400000) : null;
  const accessToken = newTranscriptToken();
  const row = await prisma.discordTicketTranscript.create({
    data: { ticketId: ticket.id, storageKey: key, checksum, messageCount: messages.length, expiresAt, tokenHash: transcriptTokenHash(accessToken) },
  });
  await logTicketEvent({
    guildId: ticket.guildId, ticketId: ticket.id, eventType: "TRANSCRIPT_CREATED",
    metadata: { transcriptId: row.id, messageCount: messages.length, retentionDays },
  });
  return { ...row, accessToken };
}

/** Đọc transcript theo TOKEN công khai (route /transcript/<token>):
 *  hash token → tra row → hết retention / sai token / file bị sửa =
 *  null (route trả 404, không lộ lý do). */
export async function readTranscriptByToken(token: string): Promise<{ html: string; row: any } | null> {
  if (!transcriptTokenShapeOk(token)) return null;
  const row = await prisma.discordTicketTranscript.findUnique({
    where: { tokenHash: transcriptTokenHash(token) },
    include: { ticket: { select: { guildId: true } } },
  });
  if (!row) return null;
  return readTranscriptRow(row).catch(() => null);
}

async function readTranscriptRow(row: any): Promise<{ html: string; row: any } | null> {
  if (row.expiresAt && row.expiresAt < new Date()) return null;
  const html = await readFile(path.join(transcriptDir(), row.storageKey), "utf8");
  const checksum = createHash("sha256").update(html).digest("hex");
  if (checksum !== row.checksum) throw new Error("Transcript không khớp checksum — file có dấu hiệu bị sửa.");
  return { html, row };
}
