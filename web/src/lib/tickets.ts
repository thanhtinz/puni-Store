import { prisma } from "./db";

/**
 * HỆ TICKET DISCORD (PRD Discord Ticket Bot 2026-11-29).
 *
 * Kiến trúc đã chốt: bot ticket là PROCESS RIÊNG với token riêng
 * (bot/ticket-index.ts, service puni-store-ticket-bot) nhưng CHUNG
 * database với Shop — file này là domain service dùng chung cho cả
 * bot lẫn khu vận hành ticket trong dashboard shop. Mọi truy vấn
 * BẮT BUỘC scope theo guildId (multi-tenant, PRD §11/§13).
 *
 * Quyền (PRD §2): OWNER (chủ guild) > ADMIN (Bot Admin) > MANAGER
 * (Support Manager) > STAFF (Support Staff) > MEMBER. Việc phân giải
 * role của một Discord user nằm ở tầng bot/dashboard (đọc role thật
 * từ Discord); lib này chỉ nhận role đã phân giải và áp luật.
 */

/** Guild của hệ ticket: lấy từ setting discord_guild_id (server của
 *  shop), thiếu thì rơi về guild production của shop. Trước đây hàm
 *  này nằm ở lib phiên dashboard ticket (đã gỡ cùng dashboard đó) —
 *  chuyển về đây vì bot, directory và khu vận hành trong dashboard
 *  shop đều dùng. */
export function ticketGuildId(s: Record<string, string>): string {
  return s.discord_guild_id || "1505404647924564091";
}

export const TICKET_STATUSES = [
  "OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "WAITING_STAFF",
  "RESOLVED", "CLOSED", "REOPENED", "CANCELLED",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/** Máy trạng thái PRD §3 — chuyển đổi hợp lệ theo từng trạng thái. */
export const TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  OPEN: ["IN_PROGRESS", "CLOSED", "CANCELLED"],
  IN_PROGRESS: ["WAITING_CUSTOMER", "WAITING_STAFF", "RESOLVED", "CLOSED"],
  WAITING_CUSTOMER: ["IN_PROGRESS", "CLOSED"],
  WAITING_STAFF: ["IN_PROGRESS", "CLOSED"],
  RESOLVED: ["CLOSED", "REOPENED"],
  CLOSED: ["REOPENED"],
  REOPENED: ["IN_PROGRESS", "CLOSED"],
  CANCELLED: [],
};

export function canTransition(from: string, to: string): boolean {
  const list = TICKET_TRANSITIONS[from as TicketStatus];
  return Array.isArray(list) && (list as string[]).includes(to);
}

export const OPEN_STATUSES: TicketStatus[] = ["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "WAITING_STAFF", "REOPENED", "RESOLVED"];

export type TicketRole = "OWNER" | "ADMIN" | "MANAGER" | "STAFF" | "MEMBER" | "NONE";
const ROLE_RANK: Record<TicketRole, number> = { OWNER: 5, ADMIN: 4, MANAGER: 3, STAFF: 2, MEMBER: 1, NONE: 0 };
export function roleAtLeast(role: TicketRole, min: TicketRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[min];
}
/** Thao tác xử lý ticket (claim/assign/note/trạng thái): STAFF trở lên. */
export const canHandleTicket = (r: TicketRole) => roleAtLeast(r, "STAFF");
/** Cấu hình (panel/category/automation/settings): ADMIN trở lên. */
export const canManageConfig = (r: TicketRole) => roleAtLeast(r, "ADMIN");
/** Xem audit log: MANAGER trở lên (tách khỏi quyền xử lý — PRD §7). */
export const canViewAudit = (r: TicketRole) => roleAtLeast(r, "MANAGER");

export function parseIdList(raw: string | null | undefined): string[] {
  try {
    const arr = JSON.parse(raw || "[]");
    if (!Array.isArray(arr)) return [];
    return arr.filter((x) => typeof x === "string" && /^\d{5,25}$/.test(x));
  } catch { return []; }
}

/** Phân giải role của member trong guild từ danh sách role Discord của họ. */
export function resolveTicketRole(input: {
  isGuildOwner: boolean;
  memberRoleIds: string[];
  adminRoleIds: string[];
  managerRoleIds: string[];
  staffRoleIds: string[]; // đã gộp staff của guild + category liên quan
}): TicketRole {
  if (input.isGuildOwner) return "OWNER";
  const has = (list: string[]) => list.some((r) => input.memberRoleIds.includes(r));
  if (has(input.adminRoleIds)) return "ADMIN";
  if (has(input.managerRoleIds)) return "MANAGER";
  if (has(input.staffRoleIds)) return "STAFF";
  return "MEMBER";
}

// ---------------- Form schema (PRD §4.2) ----------------

export interface TicketFormField {
  key: string;
  label: string;
  type: "TEXT" | "PARAGRAPH" | "SELECT";
  required: boolean;
  options?: string[];
  placeholder?: string;
  maxLength?: number;
}

export function parseFormSchema(raw: string | null | undefined): TicketFormField[] {
  try {
    const arr = JSON.parse(raw || "[]");
    if (!Array.isArray(arr)) return [];
    return arr.filter((f) => f && typeof f.key === "string" && typeof f.label === "string")
      .slice(0, 5) // Discord modal tối đa 5 trường
      .map((f) => ({
        key: String(f.key).slice(0, 40),
        label: String(f.label).slice(0, 45),
        type: f.type === "PARAGRAPH" || f.type === "SELECT" ? f.type : "TEXT",
        required: !!f.required,
        options: Array.isArray(f.options) ? f.options.map((o: any) => String(o).slice(0, 100)).slice(0, 25) : undefined,
        placeholder: f.placeholder ? String(f.placeholder).slice(0, 100) : undefined,
        maxLength: typeof f.maxLength === "number" ? Math.min(4000, Math.max(1, f.maxLength)) : undefined,
      }));
  } catch { return []; }
}

/** Kiểm đáp án form: trả lỗi chữ đầu tiên hoặc null. */
export function validateFormAnswers(fields: TicketFormField[], answers: Record<string, string>): string | null {
  for (const f of fields) {
    const v = (answers[f.key] || "").trim();
    if (f.required && !v) return `Thiếu trường bắt buộc: ${f.label}`;
    if (v && f.maxLength && v.length > f.maxLength) return `Trường "${f.label}" vượt quá ${f.maxLength} ký tự.`;
    if (v && f.type === "SELECT" && f.options && !f.options.includes(v)) return `Giá trị không hợp lệ cho "${f.label}".`;
  }
  return null;
}

// ---------------- Policy theo category ----------------

export interface CategoryPolicy {
  reminderMinutes?: number;
  autoCloseMinutes?: number;
  autoCloseWarnMinutes?: number;
  autoAssignEnabled?: boolean;
  slaFirstResponseMinutes?: number;
  slaResolutionMinutes?: number;
  feedbackEnabled?: boolean;
  allowReopen?: boolean;
}

export function parsePolicy(raw: string | null | undefined): CategoryPolicy {
  try {
    const j = JSON.parse(raw || "{}");
    return j && typeof j === "object" ? j : {};
  } catch { return {}; }
}

export interface EffectivePolicy {
  reminderMinutes: number;
  autoCloseMinutes: number;
  autoCloseWarnMinutes: number;
  autoAssignEnabled: boolean;
  slaFirstResponseMinutes: number;
  slaResolutionMinutes: number;
  slaWarnPercent: number;
  feedbackEnabled: boolean;
  allowReopen: boolean;
}

/** Gộp policy: category ghi đè guild; guild là mặc định (PRD §5). */
export function effectivePolicy(cfg: any, category: any): EffectivePolicy {
  const p = parsePolicy(category?.policyJson);
  const num = (v: any, fallback: number) => (typeof v === "number" && v >= 0 ? v : fallback);
  return {
    reminderMinutes: num(p.reminderMinutes, cfg?.reminderMinutes ?? 720),
    autoCloseMinutes: num(p.autoCloseMinutes, cfg?.autoCloseMinutes ?? 4320),
    autoCloseWarnMinutes: num(p.autoCloseWarnMinutes, cfg?.autoCloseWarnMinutes ?? 60),
    autoAssignEnabled: typeof p.autoAssignEnabled === "boolean" ? p.autoAssignEnabled : !!(cfg?.autoAssignEnabled),
    slaFirstResponseMinutes: num(p.slaFirstResponseMinutes, cfg?.slaFirstResponseMinutes ?? 240),
    slaResolutionMinutes: num(p.slaResolutionMinutes, cfg?.slaResolutionMinutes ?? 2880),
    slaWarnPercent: cfg?.slaWarnPercent ?? 80,
    feedbackEnabled: typeof p.feedbackEnabled === "boolean" ? p.feedbackEnabled : (cfg?.feedbackEnabled ?? true),
    allowReopen: typeof p.allowReopen === "boolean" ? p.allowReopen : true,
  };
}

// ---------------- SLA (thuần, có test) ----------------

export type SlaState = "OFF" | "PENDING" | "OK" | "WARN" | "BREACHED" | "MET";
export interface SlaLeg { state: SlaState; deadline: Date | null; }

function slaLeg(createdAt: Date, budgetMinutes: number, doneAt: Date | null, warnPercent: number, now: Date): SlaLeg {
  if (!budgetMinutes || budgetMinutes <= 0) return { state: "OFF", deadline: null };
  const deadline = new Date(createdAt.getTime() + budgetMinutes * 60000);
  if (doneAt) return { state: doneAt <= deadline ? "MET" : "BREACHED", deadline };
  if (now > deadline) return { state: "BREACHED", deadline };
  const warnAt = createdAt.getTime() + budgetMinutes * 60000 * (warnPercent / 100);
  return { state: now.getTime() >= warnAt ? "WARN" : "OK", deadline };
}

export function slaState(ticket: any, policy: EffectivePolicy, now = new Date()): { first: SlaLeg; resolution: SlaLeg } {
  const resDone = ticket.resolvedAt || (ticket.status === "CLOSED" || ticket.status === "CANCELLED" ? ticket.closedAt : null);
  return {
    first: slaLeg(ticket.createdAt, policy.slaFirstResponseMinutes, ticket.firstResponseAt, policy.slaWarnPercent, now),
    resolution: slaLeg(ticket.createdAt, policy.slaResolutionMinutes, resDone, policy.slaWarnPercent, now),
  };
}

// ---------------- Automation due (thuần, có test) ----------------

export interface AutomationDue {
  reminder: boolean;
  autoCloseWarn: boolean;
  autoClose: boolean;
  slaFirstWarn: boolean;
  slaFirstBreach: boolean;
  slaResWarn: boolean;
  slaResBreach: boolean;
}

const ACTIVE_FOR_AUTO = ["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "WAITING_STAFF", "REOPENED"];

/** Tính các hành động automation tới hạn cho 1 ticket — idempotent nhờ
 *  các mốc *SentAt/*WarnedAt/*BreachedAt đã ghi trên ticket: điều kiện
 *  chỉ đúng khi mốc tương ứng còn trống. */
export function automationDue(ticket: any, policy: EffectivePolicy, now = new Date()): AutomationDue {
  const due: AutomationDue = { reminder: false, autoCloseWarn: false, autoClose: false, slaFirstWarn: false, slaFirstBreach: false, slaResWarn: false, slaResBreach: false };
  if (!ACTIVE_FOR_AUTO.includes(ticket.status)) return due;
  const idleMs = now.getTime() - new Date(ticket.lastActivityAt).getTime();
  if (policy.reminderMinutes > 0 && idleMs >= policy.reminderMinutes * 60000) {
    const lastRem = ticket.reminderSentAt ? new Date(ticket.reminderSentAt).getTime() : 0;
    if (lastRem < new Date(ticket.lastActivityAt).getTime()) due.reminder = true; // mỗi đợt im lặng chỉ nhắc 1 lần
  }
  if (policy.autoCloseMinutes > 0 && idleMs >= policy.autoCloseMinutes * 60000) due.autoClose = true;
  else if (policy.autoCloseMinutes > 0 && policy.autoCloseWarnMinutes > 0 && !ticket.autoCloseWarnedAt
    && idleMs >= (policy.autoCloseMinutes - policy.autoCloseWarnMinutes) * 60000) due.autoCloseWarn = true;
  const sla = slaState(ticket, policy, now);
  if (sla.first.state === "WARN" && !ticket.slaFirstWarnedAt) due.slaFirstWarn = true;
  if (sla.first.state === "BREACHED" && !ticket.slaFirstBreachedAt) due.slaFirstBreach = true;
  if (sla.resolution.state === "WARN" && !ticket.slaResWarnedAt) due.slaResWarn = true;
  if (sla.resolution.state === "BREACHED" && !ticket.slaResBreachedAt) due.slaResBreach = true;
  return due;
}

// ---------------- Guild config + events ----------------

export async function getOrCreateGuildConfig(guildId: string, guildName?: string) {
  return prisma.discordTicketGuildConfig.upsert({
    where: { guildId },
    create: { guildId, guildName: guildName || null },
    update: guildName ? { guildName } : {},
  });
}

/** Audit append-only (PRD §7): chỉ INSERT, không có đường sửa/xoá. */
export async function logTicketEvent(input: {
  guildId: string; ticketId?: number | null; actorId?: string | null; actorName?: string | null;
  eventType: string; metadata?: Record<string, any>;
}) {
  return prisma.discordTicketEvent.create({
    data: {
      guildId: input.guildId,
      ticketId: input.ticketId ?? null,
      actorId: input.actorId ?? null,
      actorName: input.actorName ?? null,
      eventType: input.eventType,
      metadataJson: JSON.stringify(input.metadata || {}),
    },
  });
}

// ---------------- Tạo ticket (idempotent) ----------------

export interface CreateTicketInput {
  guildId: string;
  category: any; // DiscordTicketCategory row
  openerId: string;
  openerName?: string;
  formAnswers?: Record<string, string>;
  idempotencyKey: string;
  sourcePanelId?: number | null;
}

export interface CreateTicketResult {
  ticket: any;
  created: boolean;
  limitError?: string;
}

/** Tạo bản ghi ticket trong transaction: kiểm giới hạn ticket đang mở
 *  của member + cấp số theo guild + chống trùng bằng idempotencyKey
 *  (unique). Channel Discord do tầng bot tạo SAU, rồi gắn channelId —
 *  nếu tạo channel thất bại, caller huỷ ticket (CANCELLED) để không
 *  kẹt số. */
export async function createTicketRecord(input: CreateTicketInput): Promise<CreateTicketResult> {
  const existing = await prisma.discordTicket.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return { ticket: existing, created: false };

  return prisma.$transaction(async (tx) => {
    const dup = await tx.discordTicket.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (dup) return { ticket: dup, created: false };
    const maxOpen = Math.max(1, input.category.maxOpenPerUser || 1);
    const openCount = await tx.discordTicket.count({
      where: { guildId: input.guildId, openerId: input.openerId, categoryId: input.category.id, status: { in: OPEN_STATUSES as any } },
    });
    if (openCount >= maxOpen) {
      return { ticket: null, created: false, limitError: `Bạn đang có ${openCount} ticket chưa đóng ở mục này (tối đa ${maxOpen}). Hãy đóng ticket cũ trước.` };
    }
    await tx.$executeRaw`INSERT INTO "DiscordTicketCounter" ("guildId","next") VALUES (${input.guildId}, 1) ON CONFLICT ("guildId") DO NOTHING`;
    const rows = await tx.$queryRaw<Array<{ n: number }>>`UPDATE "DiscordTicketCounter" SET "next" = "next" + 1 WHERE "guildId" = ${input.guildId} RETURNING "next" - 1 AS n`;
    const number = rows[0].n;
    const ticket = await tx.discordTicket.create({
      data: {
        guildId: input.guildId,
        number,
        categoryId: input.category.id,
        categoryName: input.category.name,
        openerId: input.openerId,
        openerName: input.openerName || null,
        priority: input.category.defaultPriority || "NORMAL",
        formAnswersJson: JSON.stringify(input.formAnswers || {}),
        idempotencyKey: input.idempotencyKey,
        sourcePanelId: input.sourcePanelId ?? null,
      },
    });
    await tx.discordTicketMember.create({ data: { ticketId: ticket.id, discordId: input.openerId, addedBy: input.openerId } });
    return { ticket, created: true };
  });
}

export async function attachTicketChannel(ticketId: number, channelId: string) {
  return prisma.discordTicket.update({ where: { id: ticketId }, data: { channelId } });
}

// ---------------- Thao tác staff ----------------

async function endOpenAssignment(ticketId: number) {
  await prisma.discordTicketAssignment.updateMany({ where: { ticketId, endedAt: null }, data: { endedAt: new Date() } });
}

/** Gán người phụ trách (dùng cho claim/assign/transfer/auto). */
export async function assignTicket(ticket: any, staff: { id: string; name?: string }, kind: "CLAIM" | "ASSIGN" | "TRANSFER" | "AUTO", actorId: string) {
  const prev = ticket.assigneeId;
  await endOpenAssignment(ticket.id);
  await prisma.discordTicketAssignment.create({
    data: { ticketId: ticket.id, staffId: staff.id, staffName: staff.name || null, assignedBy: actorId, kind },
  });
  const data: any = { assigneeId: staff.id, assigneeName: staff.name || null, lastActivityAt: new Date() };
  if (ticket.status === "OPEN" || ticket.status === "REOPENED") data.status = "IN_PROGRESS";
  const updated = await prisma.discordTicket.update({ where: { id: ticket.id }, data });
  await logTicketEvent({
    guildId: ticket.guildId, ticketId: ticket.id, actorId,
    eventType: kind === "CLAIM" ? "TICKET_CLAIMED" : kind === "TRANSFER" ? "TICKET_TRANSFERRED" : "TICKET_ASSIGNED",
    metadata: { staffId: staff.id, previousAssigneeId: prev || null, kind },
  });
  return updated;
}

export async function unclaimTicket(ticket: any, actorId: string) {
  await endOpenAssignment(ticket.id);
  const updated = await prisma.discordTicket.update({
    where: { id: ticket.id },
    data: { assigneeId: null, assigneeName: null, lastActivityAt: new Date() },
  });
  await logTicketEvent({ guildId: ticket.guildId, ticketId: ticket.id, actorId, eventType: "TICKET_UNCLAIMED", metadata: { previousAssigneeId: ticket.assigneeId || null } });
  return updated;
}

/** Đổi trạng thái có kiểm máy trạng thái. Ném Error khi chuyển đổi sai.
 *  AUDIT 2026-11-29 (F1): ghi có điều kiện theo trạng thái KỲ VỌNG
 *  (updateMany where status = trạng thái trong snapshot) — hai thao
 *  tác đồng thời trên cùng một ticket (hai staff cùng đóng, sweep
 *  auto-close trùng đóng tay, đóng trùng mở lại) chỉ MỘT bên thắng;
 *  bên thua nhận Error và huỷ toàn bộ hiệu ứng phụ phía sau (đóng
 *  ticket: không archive/DM/log lần 2). Trước đây update vô điều
 *  kiện theo id nên cả hai bên cùng "thành công" → DM + log đóng
 *  gửi trùng, closedBy bị ghi đè. */
export async function setTicketStatus(ticket: any, to: TicketStatus, actor: { id: string; name?: string }, reason?: string) {
  if (ticket.status === to) return ticket;
  if (!canTransition(ticket.status, to)) throw new Error(`Không thể chuyển ticket từ ${ticket.status} sang ${to}.`);
  const data: any = { status: to, lastActivityAt: new Date() };
  if (to === "RESOLVED") data.resolvedAt = new Date();
  if (to === "CLOSED" || to === "CANCELLED") {
    data.closedAt = new Date();
    if (reason) data.closeReason = reason;
    data.closedById = actor.id;
    data.closedByName = actor.name || null;
  }
  if (to === "REOPENED") { data.closedAt = null; data.resolvedAt = null; data.autoCloseWarnedAt = null; data.closedById = null; data.closedByName = null; data.closeReason = null; }
  const res = await prisma.discordTicket.updateMany({ where: { id: ticket.id, status: ticket.status }, data });
  if (res.count === 0) throw new Error("Ticket vừa được một thao tác khác cập nhật — thao tác này bị huỷ để tránh trùng lặp.");
  const updated = await prisma.discordTicket.findUnique({ where: { id: ticket.id } });
  await logTicketEvent({
    guildId: ticket.guildId, ticketId: ticket.id, actorId: actor.id, actorName: actor.name || null,
    eventType: to === "CLOSED" ? "TICKET_CLOSED" : to === "REOPENED" ? "TICKET_REOPENED" : "TICKET_STATUS",
    metadata: { from: ticket.status, to, reason: reason || null },
  });
  return updated;
}

/** Kênh ticket có xoá hẳn được không: CHỈ khi ticket đang CLOSED và
 *  kênh chưa bị xoá. Ticket đã mở lại (REOPENED) hoặc đang mở → không
 *  (nút xoá cũ bấm vào phải bị chặn ở cả tầng bot lẫn tầng này). */
export function canDeleteTicketChannel(ticket: { status?: string | null; deletedAt?: Date | null } | null | undefined): boolean {
  return !!ticket && ticket.status === "CLOSED" && !ticket.deletedAt;
}

/** Đánh dấu kênh ticket đã bị xoá hẳn trên Discord. Record GIỮ
 *  NGUYÊN — chỉ ghi deletedAt/deletedById và gỡ channelId — vì
 *  transcript/feedback/notes đều cascade theo row DiscordTicket:
 *  xoá row sẽ làm chết link transcript đã gửi trong DM + kênh log.
 *  Ghi audit TICKET_CHANNEL_DELETED kèm người xoá. */
export async function markTicketChannelDeleted(ticket: any, actor: { id: string; name?: string }, channelId?: string | null) {
  // AUDIT 2026-11-29 (F2): chốt nguyên tử where deletedAt còn trống —
  // hai lần xác nhận xoá gần như đồng thời (hai staff cùng bấm) chỉ
  // một lần ghi + audit; lần hai ném Error "đã được xoá" thay vì ghi
  // thêm một dòng TICKET_CHANNEL_DELETED và ghi đè deletedById.
  const res = await prisma.discordTicket.updateMany({
    where: { id: ticket.id, deletedAt: null },
    data: { deletedAt: new Date(), deletedById: actor.id, channelId: null },
  });
  if (res.count === 0) throw new Error("Kênh ticket này đã được xoá rồi.");
  const updated = await prisma.discordTicket.findUnique({ where: { id: ticket.id } });
  await logTicketEvent({
    guildId: ticket.guildId, ticketId: ticket.id, actorId: actor.id, actorName: actor.name || null,
    eventType: "TICKET_CHANNEL_DELETED",
    metadata: { channelId: channelId ?? ticket.channelId ?? null },
  });
  return updated!;
}

export async function addTicketNote(ticket: any, author: { id: string; name?: string }, body: string) {
  const note = await prisma.discordTicketNote.create({
    data: { ticketId: ticket.id, authorId: author.id, authorName: author.name || null, body: body.slice(0, 4000) },
  });
  await logTicketEvent({ guildId: ticket.guildId, ticketId: ticket.id, actorId: author.id, eventType: "TICKET_NOTE_ADDED", metadata: { noteId: note.id } });
  return note;
}

/** Kênh LOG ĐÓNG ticket của guild (Tín chỉ định 2026-11-29): MỘT
 *  nguồn cấu hình duy nhất = DiscordTicketGuildConfig.closeLogChannelId
 *  (giá trị khởi tạo trong schema là kênh Tín cho). Bot đọc qua helper
 *  này — không hardcode id kênh ở nơi khác. Trống = không đăng log. */
export function closeLogChannelOf(cfg: { closeLogChannelId?: string | null } | null | undefined): string | null {
  const v = String(cfg?.closeLogChannelId || "").trim();
  return /^\d{5,25}$/.test(v) ? v : null;
}

/** Ghi feedback CHỈ khi ticket chưa từng được đánh giá — luật "1 đánh
 *  giá/ticket" của DM đóng ticket (bấm sao lần 2 không ghi đè). Trả
 *  { created:false } kèm bản ghi cũ khi đã có. (recordFeedback bên
 *  dưới giữ semantics upsert cho các đường cũ/test cũ.) */
export async function recordFeedbackOnce(ticket: any, rating: number, comment?: string) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error("Rating phải từ 1 tới 5.");
  const existing = await prisma.discordTicketFeedback.findUnique({ where: { ticketId: ticket.id } });
  if (existing) return { feedback: existing, created: false };
  try {
    const fb = await prisma.discordTicketFeedback.create({
      data: { ticketId: ticket.id, guildId: ticket.guildId, rating, comment: comment?.slice(0, 1000) || null },
    });
    await logTicketEvent({ guildId: ticket.guildId, ticketId: ticket.id, actorId: ticket.openerId, eventType: "FEEDBACK_SUBMITTED", metadata: { rating } });
    return { feedback: fb, created: true };
  } catch {
    // Race: hai lần bấm gần như đồng thời — unique ticketId chặn lại.
    const again = await prisma.discordTicketFeedback.findUnique({ where: { ticketId: ticket.id } });
    if (again) return { feedback: again, created: false };
    throw new Error("Không ghi được đánh giá.");
  }
}

/** Ghi feedback — unique theo ticket (1 feedback hợp lệ/ticket, PRD §6). */
export async function recordFeedback(ticket: any, rating: number, comment?: string) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error("Rating phải từ 1 tới 5.");
  const fb = await prisma.discordTicketFeedback.upsert({
    where: { ticketId: ticket.id },
    create: { ticketId: ticket.id, guildId: ticket.guildId, rating, comment: comment?.slice(0, 1000) || null },
    update: { rating, comment: comment?.slice(0, 1000) || null },
  });
  await logTicketEvent({ guildId: ticket.guildId, ticketId: ticket.id, actorId: ticket.openerId, eventType: "FEEDBACK_SUBMITTED", metadata: { rating } });
  return fb;
}

// ---------------- Truy vấn dashboard (luôn scope guildId) ----------------

export async function getTicketByChannel(guildId: string, channelId: string) {
  return prisma.discordTicket.findFirst({ where: { guildId, channelId } });
}
export async function getTicketScoped(guildId: string, id: number) {
  return prisma.discordTicket.findFirst({ where: { guildId, id } });
}

export async function listTickets(guildId: string, opts: { status?: string; q?: string; assigneeId?: string; take?: number; skip?: number } = {}) {
  const where: any = { guildId };
  if (opts.status && (TICKET_STATUSES as readonly string[]).includes(opts.status)) where.status = opts.status;
  if (opts.assigneeId) where.assigneeId = opts.assigneeId;
  if (opts.q) {
    const n = parseInt(opts.q.replace(/\D/g, ""), 10);
    where.OR = [
      ...(Number.isFinite(n) && n > 0 ? [{ number: n }] : []),
      { openerName: { contains: opts.q, mode: "insensitive" as const } },
      { openerId: opts.q },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.discordTicket.findMany({ where, orderBy: { createdAt: "desc" }, take: Math.min(100, opts.take || 50), skip: opts.skip || 0 }),
    prisma.discordTicket.count({ where }),
  ]);
  return { rows, total };
}

export async function ticketOverview(guildId: string) {
  const now = new Date();
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const [open, closed, newToday, byStatus, feedback] = await Promise.all([
    prisma.discordTicket.count({ where: { guildId, status: { in: OPEN_STATUSES as any } } }),
    prisma.discordTicket.count({ where: { guildId, status: "CLOSED" } }),
    prisma.discordTicket.count({ where: { guildId, createdAt: { gte: dayStart } } }),
    prisma.discordTicket.groupBy({ by: ["status"], where: { guildId }, _count: true }),
    prisma.discordTicketFeedback.aggregate({ where: { guildId }, _avg: { rating: true }, _count: true }),
  ]);
  const workloadRows = await prisma.discordTicket.groupBy({
    by: ["assigneeId", "assigneeName"], where: { guildId, assigneeId: { not: null }, status: { in: OPEN_STATUSES as any } }, _count: true,
  });
  return {
    open, closed, newToday,
    byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count])),
    feedbackAvg: feedback._avg.rating, feedbackCount: feedback._count,
    workload: workloadRows.map((r) => ({ assigneeId: r.assigneeId, assigneeName: r.assigneeName, count: r._count })),
  };
}

export async function staffPerformance(guildId: string) {
  const rows = await prisma.discordTicketAssignment.groupBy({
    by: ["staffId", "staffName"], where: { ticket: { guildId } }, _count: true,
  });
  const closed = await prisma.discordTicket.groupBy({
    by: ["assigneeId", "assigneeName"], where: { guildId, assigneeId: { not: null }, status: "CLOSED" }, _count: true,
  });
  const closedMap = new Map(closed.map((r) => [r.assigneeId, r._count]));
  return rows.map((r) => ({ staffId: r.staffId, staffName: r.staffName, handled: r._count, closed: closedMap.get(r.staffId) || 0 }));
}

export async function feedbackStats(guildId: string) {
  const dist = await prisma.discordTicketFeedback.groupBy({ by: ["rating"], where: { guildId }, _count: true, orderBy: { rating: "asc" } });
  const agg = await prisma.discordTicketFeedback.aggregate({ where: { guildId }, _avg: { rating: true }, _count: true });
  const recent = await prisma.discordTicketFeedback.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 20, include: { ticket: { select: { number: true } } } });
  return { avg: agg._avg.rating, count: agg._count, dist: dist.map((d) => ({ rating: d.rating, count: d._count })), recent };
}

export async function ticketAnalytics(guildId: string, days = 14) {
  const since = new Date(Date.now() - days * 86400000);
  const rows = await prisma.discordTicket.findMany({
    where: { guildId, createdAt: { gte: since } },
    select: { createdAt: true, firstResponseAt: true, resolvedAt: true, closedAt: true, status: true },
  });
  const perDay = new Map<string, number>();
  for (const r of rows) {
    const k = r.createdAt.toISOString().slice(0, 10);
    perDay.set(k, (perDay.get(k) || 0) + 1);
  }
  const fr = rows.filter((r) => r.firstResponseAt).map((r) => (r.firstResponseAt!.getTime() - r.createdAt.getTime()) / 60000);
  const res = rows.filter((r) => r.resolvedAt || r.closedAt).map((r) => ((r.resolvedAt || r.closedAt)!.getTime() - r.createdAt.getTime()) / 60000);
  const avg = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
  return {
    perDay: [...perDay.entries()].map(([day, count]) => ({ day, count })).sort((a, b) => a.day.localeCompare(b.day)),
    avgFirstResponseMinutes: avg(fr),
    avgResolutionMinutes: avg(res),
    total: rows.length,
  };
}

/** Tin ping mở ticket theo category: nội dung lưu NGUYÊN VĂN trong
 *  category.openMessage (đã gồm cả <@&roleId>). Trích các role id để
 *  engine gửi kèm allowedMentions tường minh — ping NỔ thật, không
 *  bị nuốt bởi allowedMentions rỗng và không ping lan ngoài ý muốn. */
export function buildOpenPing(category: { openMessage?: string | null } | null | undefined): { content: string; roleIds: string[] } | null {
  const content = String(category?.openMessage || "").trim();
  if (!content) return null;
  const roleIds = [...new Set([...content.matchAll(/<@&(\d{5,25})>/g)].map((m) => m[1]))];
  return { content, roleIds };
}

/** Tên channel từ template: {number} {opener} {category}. */
export function renderChannelName(template: string, vars: { number: number; opener: string; category: string }): string {
  const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "user";
  return (template || "ticket-{number}")
    .replace("{number}", String(vars.number).padStart(4, "0"))
    .replace("{opener}", slug(vars.opener))
    .replace("{category}", slug(vars.category))
    .slice(0, 100);
}
