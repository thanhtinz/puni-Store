// Service Đợt C — AI cho ticket (Tín lệnh 2026-11-30 19:04), phía
// BOT TICKET (bề mặt staff chính: nút + tin trong kênh ticket; app
// nhân viên chưa sẵn nên không gắn ở đó).
// Nguyên tắc cứng:
//  - Mọi lời gọi AI qua callGeminiChat của chat-ai-core + cấu hình
//    loadAiChatConfig của chat-ai (KHÔNG client/loader thứ hai).
//  - Cổng key: chưa có API key -> im lặng (thụ động) / báo gọn 1 câu
//    (staff bấm nút). KHÔNG phụ thuộc công tắc ai_chat_enabled (đó là
//    công tắc của Chat AI phía khách; không đổi trạng thái của nó).
//  - Staff BẤM mới gọi AI (trừ phân loại thụ động có cooldown 10
//    phút/ticket); gợi ý trả lời CHỈ hiện ephemeral cho staff, không
//    bao giờ tự gửi; spam CHỈ gắn cờ + cảnh báo staff, không xoá tin,
//    không chặn/kick; dịch hiện kèm bản gốc, không thay thế bản gốc.
//  - Lỗi AI -> thông báo gọn cho staff / im lặng ở đường thụ động,
//    không sập luồng ticket. API key không vào log (chỉ log message
//    lỗi của callGeminiChat — hàm đó bảo đảm không chứa key).
import type { PrismaClient } from "@prisma/client";
import {
  ButtonInteraction,
  ChatInputCommandInteraction,
  SlashCommandBuilder,
  TextChannel,
  type APIInteractionGuildMember,
  type GuildMember,
  type Message,
} from "discord.js";
import { callGeminiChat, type AiChatConfig, type ChatMessage } from "./chat-ai-core";
import { loadAiChatConfig, loadCatalogLines } from "./chat-ai";
import { CooldownMap } from "./cooldown";
import { requirePrisma } from "./db";
import { replyEphemeralSafe } from "./interaction";
import { log, warn } from "./logger";
import { findTicketByChannel, getTicketConfig } from "./ticket";
import {
  AI_ANALYZE_BUTTON_ID,
  AI_REPLY_BUTTON_ID,
  AI_SUMMARY_BUTTON_ID,
  AI_SUMMARY_REGEN_BUTTON_ID,
  AI_TRANSLATE_BUTTON_ID,
  buildSummaryRegenRow,
  categoryByKey,
  isStaffMember,
} from "./ticket-core";
import {
  TICKET_AI_COOLDOWN_MS,
  TICKET_AI_PASSIVE_COOLDOWN_MS,
  aiBuildFaqDraft,
  aiClassify,
  aiReplySuggestion,
  aiSummarize,
  aiTranslate,
  buildTranscript,
  extractFaqCandidates,
  normalizeQuestionKey,
  AI_INTENT_LABELS,
  AI_SENTIMENT_LABELS,
  type AiCaller,
  type TicketClassification,
  type TranscriptMsg,
} from "./ticket-ai-core";

const SCOPE = "ticket-ai";
type Db = PrismaClient;

// ---------- Tiêm phụ thuộc (test thay caller/config/catalog giả) ----------

export interface TicketAiDeps {
  loadConfig: () => Promise<AiChatConfig>;
  makeCaller: (cfg: AiChatConfig) => AiCaller;
  loadCatalog: () => Promise<string[]>;
}

export const defaultTicketAiDeps: TicketAiDeps = {
  loadConfig: loadAiChatConfig,
  makeCaller: (cfg) => (messages: ChatMessage[]) =>
    callGeminiChat({ apiKey: cfg.apiKey, model: cfg.model, messages }),
  loadCatalog: loadCatalogLines,
};

/** AI khả dụng cho tính năng staff = đã có API key (xem đầu file). */
export function ticketAiHasKey(cfg: AiChatConfig): boolean {
  return cfg.apiKey.trim().length > 0;
}

// ---------- Lưu trữ (export để test bằng DB giả) ----------

export async function getTicketAiInsight(db: Db, ticketId: string) {
  return db.ticketAiInsight.findUnique({ where: { ticketId } });
}

export async function saveTicketSummary(db: Db, ticketId: string, summary: string, at: Date): Promise<void> {
  await db.ticketAiInsight.upsert({
    where: { ticketId },
    create: { ticketId, summary, summaryAt: at },
    update: { summary, summaryAt: at },
  });
}

export async function saveTicketClassification(
  db: Db,
  ticketId: string,
  cls: TicketClassification,
  at: Date,
): Promise<void> {
  await db.ticketAiInsight.upsert({
    where: { ticketId },
    create: {
      ticketId,
      intent: cls.intent,
      sentiment: cls.sentiment,
      spamFlag: cls.spam,
      spamReason: cls.spamReason,
      analyzedAt: at,
    },
    update: {
      intent: cls.intent,
      sentiment: cls.sentiment,
      spamFlag: cls.spam,
      spamReason: cls.spamReason,
      analyzedAt: at,
    },
  });
}

// ---------- Nghiệp vụ thuần-service (không Discord) ----------

export type AiRunStatus = "ok" | "no_key" | "empty" | "invalid" | "error";

export async function summarizeTicketCore(
  db: Db,
  ticketId: string,
  categoryLabel: string,
  msgs: TranscriptMsg[],
  deps: TicketAiDeps = defaultTicketAiDeps,
): Promise<{ status: AiRunStatus; summary?: string; at?: Date }> {
  const cfg = await deps.loadConfig();
  if (!ticketAiHasKey(cfg)) return { status: "no_key" };
  const transcript = buildTranscript(msgs);
  if (!transcript) return { status: "empty" };
  try {
    const summary = await aiSummarize(deps.makeCaller(cfg), transcript, categoryLabel);
    const at = new Date();
    await saveTicketSummary(db, ticketId, summary, at);
    return { status: "ok", summary, at };
  } catch (e) {
    warn(SCOPE, `Tóm tắt ticket ${ticketId} lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return { status: "error" };
  }
}

export async function classifyTicketCore(
  db: Db,
  ticketId: string,
  msgs: TranscriptMsg[],
  deps: TicketAiDeps = defaultTicketAiDeps,
): Promise<{ status: AiRunStatus; classification?: TicketClassification }> {
  const cfg = await deps.loadConfig();
  if (!ticketAiHasKey(cfg)) return { status: "no_key" };
  const transcript = buildTranscript(msgs);
  if (!transcript) return { status: "empty" };
  try {
    const cls = await aiClassify(deps.makeCaller(cfg), transcript);
    if (!cls) return { status: "invalid" }; // AI trả ngoài tập cố định -> bỏ qua
    await saveTicketClassification(db, ticketId, cls, new Date());
    return { status: "ok", classification: cls };
  } catch (e) {
    warn(SCOPE, `Phân loại ticket ${ticketId} lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return { status: "error" };
  }
}

export function formatClassification(cls: TicketClassification): string {
  const lines = [
    `• Mục đích: **${AI_INTENT_LABELS[cls.intent]}**`,
    `• Cảm xúc khách: **${AI_SENTIMENT_LABELS[cls.sentiment]}**`,
  ];
  if (cls.spam) lines.push(`• ⚠️ **Cờ spam (AI)**: ${cls.spamReason ?? "nghi là spam"} — chỉ cảnh báo, hệ thống không tự xoá tin/chặn khách.`);
  return lines.join("\n");
}

// ---------- 18: Sinh nháp FAQ từ câu hỏi lặp thật ----------

export interface FaqGenResult {
  status: "ok" | "no_key" | "insufficient" | "error";
  candidates: number;
  created: number;
}

/** Nguồn câu hỏi THẬT: tin của khách trong hệ ticket DB (TicketMessage
 *  authorKind=user). Gom câu hỏi lặp -> AI soạn nháp -> lưu PENDING
 *  chờ admin duyệt ở tab Hỗ trợ phía web. Không đủ dữ liệu -> báo rõ
 *  "insufficient", KHÔNG bịa câu hỏi. */
export async function generateFaqDraftsCore(
  db: Db,
  deps: TicketAiDeps = defaultTicketAiDeps,
): Promise<FaqGenResult> {
  const cfg = await deps.loadConfig();
  if (!ticketAiHasKey(cfg)) return { status: "no_key", candidates: 0, created: 0 };
  let texts: string[] = [];
  try {
    const rows = await db.ticketMessage.findMany({
      where: { authorKind: "user" },
      orderBy: { createdAt: "desc" },
      take: 2000,
      select: { content: true },
    });
    texts = rows.map((r) => r.content);
  } catch (e) {
    warn(SCOPE, `Đọc nguồn câu hỏi FAQ lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return { status: "error", candidates: 0, created: 0 };
  }
  const candidates = extractFaqCandidates(texts);
  if (!candidates.length) return { status: "insufficient", candidates: 0, created: 0 };

  // Bỏ ứng viên đã có nháp chờ duyệt/đã duyệt (theo khoá chuẩn hoá).
  const existing = await db.aiFaqDraft
    .findMany({ where: { status: { in: ["PENDING", "APPROVED"] } }, select: { question: true } })
    .catch(() => [] as { question: string }[]);
  const existingKeys = new Set(existing.map((d) => normalizeQuestionKey(d.question)));

  const catalog = await deps.loadCatalog().catch(() => [] as string[]);
  const caller = deps.makeCaller(cfg);
  let created = 0;
  for (const cand of candidates) {
    if (existingKeys.has(normalizeQuestionKey(cand.question))) continue;
    try {
      const draft = await aiBuildFaqDraft(caller, cand, catalog);
      if (!draft) continue;
      await db.aiFaqDraft.create({
        data: { question: draft.question, answer: draft.answer, sourceCount: cand.count, status: "PENDING" },
      });
      created += 1;
    } catch (e) {
      warn(SCOPE, `Sinh nháp FAQ lỗi ở 1 ứng viên: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { status: "ok", candidates: candidates.length, created };
}

// ---------- Tiện ích Discord ----------

function memberRoleIds(interaction: ButtonInteraction | ChatInputCommandInteraction): string[] {
  const m = interaction.member as GuildMember | APIInteractionGuildMember | null;
  if (!m) return [];
  if (Array.isArray((m as APIInteractionGuildMember).roles)) return [...(m as APIInteractionGuildMember).roles];
  return [...(m as GuildMember).roles.cache.keys()];
}

const staffCooldown = new CooldownMap(TICKET_AI_COOLDOWN_MS);
const passiveCooldown = new CooldownMap(TICKET_AI_PASSIVE_COOLDOWN_MS);

/** Lấy hội thoại gần nhất của kênh ticket -> TranscriptMsg[] (bỏ tin
 *  của bot). Thứ tự cũ -> mới. */
async function fetchTranscriptMsgs(channel: TextChannel, openerId: string): Promise<TranscriptMsg[]> {
  const fetched = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  if (!fetched) return [];
  return [...fetched.values()]
    .filter((m) => !m.author.bot)
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
    .map((m) => ({
      authorKind: m.author.id === openerId ? "user" : "staff",
      content: m.content ?? "",
    }));
}

function fmtTime(d: Date): string {
  return d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
}

// ---------- Handler nút AI trong kênh ticket ----------

export async function handleTicketAiButton(
  interaction: ButtonInteraction,
  deps: TicketAiDeps = defaultTicketAiDeps,
): Promise<boolean> {
  const id = interaction.customId;
  if (![AI_SUMMARY_BUTTON_ID, AI_SUMMARY_REGEN_BUTTON_ID, AI_ANALYZE_BUTTON_ID, AI_REPLY_BUTTON_ID, AI_TRANSLATE_BUTTON_ID].includes(id)) {
    return false;
  }
  if (!interaction.inGuild()) {
    await replyEphemeralSafe(interaction, "Nút này chỉ dùng được trong server.", SCOPE);
    return true;
  }
  const cfgTicket = await getTicketConfig(interaction.guildId);
  if (!cfgTicket) {
    await replyEphemeralSafe(interaction, "⚠️ Ticket chưa được cấu hình cho server này.", SCOPE);
    return true;
  }
  // Cổng staff: khách bấm -> báo rõ, không gọi AI.
  if (!isStaffMember(memberRoleIds(interaction), cfgTicket.staffRoleIds)) {
    await replyEphemeralSafe(interaction, "Chỉ nhân viên mới dùng được các nút AI này.", SCOPE);
    return true;
  }
  const db = requirePrisma();
  const ticket = await findTicketByChannel(db, interaction.channelId);
  if (!ticket) {
    await replyEphemeralSafe(interaction, "Kênh này không gắn với ticket nào trong hệ thống.", SCOPE);
    return true;
  }
  const channel = interaction.channel as TextChannel | null;
  if (!channel || typeof channel.messages?.fetch !== "function") {
    await replyEphemeralSafe(interaction, "Không đọc được nội dung kênh ticket này.", SCOPE);
    return true;
  }

  // Tóm tắt: có bản lưu -> hiện lại KHÔNG gọi AI (kèm nút tạo lại).
  if (id === AI_SUMMARY_BUTTON_ID) {
    const insight = await getTicketAiInsight(db, ticket.id).catch(() => null);
    if (insight?.summary && insight.summaryAt) {
      await interaction
        .reply({
          content: `**Tóm tắt AI** (lưu lúc ${fmtTime(insight.summaryAt)}):\n${insight.summary}`,
          components: [buildSummaryRegenRow()],
          ephemeral: true,
        })
        .catch(() => {});
      return true;
    }
  }

  const cfg = await deps.loadConfig();
  if (!ticketAiHasKey(cfg)) {
    await replyEphemeralSafe(
      interaction,
      "AI chưa được cấu hình (chưa có API key ở tab Góp ý & AI) — các tính năng AI đang tắt.",
      SCOPE,
    );
    return true;
  }
  const cdKey = `${ticket.id}:${id}`;
  if (staffCooldown.remainingMs(cdKey) > 0) {
    await replyEphemeralSafe(interaction, "Vừa gọi AI xong — chờ ít giây rồi bấm lại nhé.", SCOPE);
    return true;
  }
  staffCooldown.hit(cdKey);
  await interaction.deferReply({ ephemeral: true }).catch(() => {});
  const done = async (content: string, components: ReturnType<typeof buildSummaryRegenRow>[] = []) => {
    await interaction.editReply({ content: content.slice(0, 1900), components }).catch(() => {});
  };

  const msgs = await fetchTranscriptMsgs(channel, ticket.openerId);
  if (!msgs.length) {
    await done("Chưa có nội dung hội thoại trong ticket để AI xử lý.");
    return true;
  }
  const categoryLabel = categoryByKey(ticket.category)?.label ?? ticket.category;

  if (id === AI_SUMMARY_BUTTON_ID || id === AI_SUMMARY_REGEN_BUTTON_ID) {
    const r = await summarizeTicketCore(db, ticket.id, categoryLabel, msgs, deps);
    if (r.status === "ok") await done(`**Tóm tắt AI** (lưu lúc ${fmtTime(r.at!)}):\n${r.summary}`);
    else if (r.status === "no_key") await done("AI chưa được cấu hình — tính năng đang tắt.");
    else await done("AI chưa xử lý được lúc này — thử lại sau ít phút nhé.");
    return true;
  }
  if (id === AI_ANALYZE_BUTTON_ID) {
    const r = await classifyTicketCore(db, ticket.id, msgs, deps);
    if (r.status === "ok") await done(`**Phân tích AI:**\n${formatClassification(r.classification!)}`);
    else if (r.status === "invalid") await done("AI trả kết quả không hợp lệ — đã bỏ qua, không gắn nhãn.");
    else if (r.status === "no_key") await done("AI chưa được cấu hình — tính năng đang tắt.");
    else await done("AI chưa xử lý được lúc này — thử lại sau ít phút nhé.");
    return true;
  }
  if (id === AI_REPLY_BUTTON_ID) {
    try {
      const catalog = await deps.loadCatalog().catch(() => [] as string[]);
      const suggestion = await aiReplySuggestion(deps.makeCaller(cfg), buildTranscript(msgs), catalog);
      // CHỈ hiện cho staff xem/copy — tuyệt đối không tự gửi vào kênh.
      await done(`**Câu trả lời AI gợi ý** (chỉ bạn thấy — tự kiểm tra rồi mới gửi cho khách):\n${suggestion}`);
    } catch (e) {
      warn(SCOPE, `Gợi ý trả lời lỗi: ${e instanceof Error ? e.message : String(e)}`);
      await done("AI chưa gợi ý được lúc này — thử lại sau ít phút nhé.");
    }
    return true;
  }
  // Dịch: 20 tin gần nhất, hiện bản gốc kèm bản dịch theo từng dòng.
  const recent = msgs.slice(-20);
  const originals = recent.map((m) => m.content.replace(/\s+/g, " ").trim()).filter(Boolean);
  try {
    const translated = await aiTranslate(deps.makeCaller(cfg), originals);
    const byNum = new Map<number, string>();
    for (const line of translated.split("\n")) {
      const m = /^(\d+)[.)]\s*(.*)$/.exec(line.trim());
      if (m) byNum.set(Number(m[1]), m[2]);
    }
    let out = "**Dịch AI sang tiếng Việt** (bản gốc → bản dịch):\n";
    if (byNum.size) {
      out += originals.map((o, i) => `> ${o}\n→ ${byNum.get(i + 1) ?? "(không dịch được dòng này)"}`).join("\n");
    } else {
      out += originals.map((o) => `> ${o}`).join("\n") + "\n---\n" + translated;
    }
    await done(out);
  } catch (e) {
    warn(SCOPE, `Dịch ticket lỗi: ${e instanceof Error ? e.message : String(e)}`);
    await done("AI chưa dịch được lúc này — thử lại sau ít phút nhé.");
  }
  return true;
}

// ---------- Phân loại thụ động khi khách nhắn trong ticket ----------

/** Tin khách mới trong kênh ticket -> phân loại gộp (intent +
 *  sentiment + spam) lưu vào insight; spam -> đăng 1 tin CẢNH BÁO
 *  cho staff trong kênh (không xoá tin, không chặn khách). Không
 *  key/lỗi -> im lặng hoàn toàn. Cooldown 10 phút/ticket. */
export async function handleTicketAiChannelMessage(message: Message): Promise<void> {
  try {
    if (message.author.bot || !message.guild) return;
    const cfg = await defaultTicketAiDeps.loadConfig();
    if (!ticketAiHasKey(cfg)) return; // chưa có key -> im lặng
    const db = requirePrisma();
    const ticket = await findTicketByChannel(db, message.channelId).catch(() => null);
    if (!ticket || ticket.status !== "OPEN") return;
    if (message.author.id !== ticket.openerId) return; // chỉ phân loại tin của khách mở ticket
    if (passiveCooldown.remainingMs(ticket.id) > 0) return;
    passiveCooldown.hit(ticket.id);
    const r = await classifyTicketCore(db, ticket.id, [{ authorKind: "user", content: message.content ?? "" }]);
    if (r.status === "ok" && r.classification?.spam) {
      const channel = message.channel as TextChannel;
      await channel
        .send({
          content:
            `⚠️ **AI gắn cờ spam** cho tin nhắn gần nhất của khách trong ticket này` +
            (r.classification.spamReason ? `: ${r.classification.spamReason}` : "") +
            `. Đây chỉ là cảnh báo để nhân viên lưu ý — hệ thống không tự xoá tin hay chặn khách.`,
          allowedMentions: { parse: [] },
        })
        .catch(() => {});
      log(SCOPE, `Gắn cờ spam ticket ${ticket.id} (chỉ cảnh báo staff)`);
    }
  } catch (e) {
    warn(SCOPE, `Phân loại thụ động lỗi: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ---------- Lệnh /aifaq (admin): sinh nháp FAQ ----------

export function buildAiFaqCommand(): SlashCommandBuilder {
  return new SlashCommandBuilder()
    .setName("aifaq")
    .setDescription("AI gom câu hỏi khách hỏi lặp lại thành NHÁP FAQ chờ admin duyệt (chỉ admin)")
    .setDefaultMemberPermissions(0);
}

export async function handleAiFaqCommand(
  interaction: ChatInputCommandInteraction,
  deps: TicketAiDeps = defaultTicketAiDeps,
): Promise<void> {
  await interaction.deferReply({ ephemeral: true }).catch(() => {});
  const done = async (content: string) => {
    await interaction.editReply({ content }).catch(() => {});
  };
  try {
    const db = requirePrisma();
    const r = await generateFaqDraftsCore(db, deps);
    if (r.status === "no_key") await done("AI chưa được cấu hình (chưa có API key) — chưa sinh nháp FAQ được.");
    else if (r.status === "insufficient")
      await done("Chưa đủ dữ liệu: chưa có câu hỏi nào của khách lặp lại đủ nhiều trong hệ để thành FAQ. Hệ thống không bịa câu hỏi — chờ thêm ticket/chat thật rồi chạy lại.");
    else if (r.status === "ok")
      await done(`Đã xử lý ${r.candidates} câu hỏi lặp, tạo ${r.created} nháp FAQ mới (trạng thái chờ duyệt). Admin duyệt ở Mini App admin → tab Hỗ trợ trước khi nháp vào FAQ Center.`);
    else await done("Có lỗi khi sinh nháp FAQ — thử lại sau ít phút nhé.");
  } catch (e) {
    warn(SCOPE, `Lệnh /aifaq lỗi: ${e instanceof Error ? e.message : String(e)}`);
    await done("Có lỗi khi sinh nháp FAQ — thử lại sau ít phút nhé.");
  }
}
