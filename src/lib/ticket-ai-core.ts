// Lõi THUẦN của Đợt C — AI cho ticket (Tín lệnh 2026-11-30 19:04):
// tóm tắt (11), nhận diện ý định (12), gợi ý sản phẩm (13), cảm xúc
// (14), cờ spam (15), gợi ý trả lời (16), dịch (17), sinh nháp FAQ
// (18). Không chạm DB/Discord: mọi lời gọi AI đi qua `AiCaller` —
// tầng service truyền vào hàm gọi Gemini DUY NHẤT của chat-ai-core
// (callGeminiChat), test truyền caller giả (mock). Lõi này KHÔNG log
// và KHÔNG giữ API key ở bất kỳ đâu.
// An toàn: nhãn intent/sentiment/spam validate về TẬP CỐ ĐỊNH phía
// server — AI trả ngoài tập -> coi như lỗi, bỏ qua (null). Mọi input
// đưa lên AI đều cắt trần; output cắt trần trước khi lưu/hiển thị.
import type { ChatMessage } from "./chat-ai-core";

/** Hàm gọi AI tối thiểu mà lõi cần — đúng chữ ký của callGeminiChat
 *  sau khi đã bind key/model ở tầng service. */
export type AiCaller = (messages: ChatMessage[]) => Promise<string>;

/** Cooldown giữa 2 lần staff bấm AI trên cùng 1 ticket. */
export const TICKET_AI_COOLDOWN_MS = 15_000;
/** Cooldown phân loại thụ động theo ticket (tin khách mới). */
export const TICKET_AI_PASSIVE_COOLDOWN_MS = 10 * 60_000;
/** Trần độ dài transcript gửi lên AI. */
export const TICKET_AI_INPUT_MAX_LEN = 6_000;
/** Trần 1 tin trong transcript. */
export const TICKET_AI_MSG_MAX_LEN = 500;
export const TICKET_AI_SUMMARY_MAX_LEN = 1_200;
export const TICKET_AI_REPLY_MAX_LEN = 1_500;
export const TICKET_AI_TRANSLATION_MAX_LEN = 3_000;

// ---------- Tập nhãn CỐ ĐỊNH (validate phía server) ----------

export const AI_INTENTS = ["mua_hang", "bao_hanh", "khieu_nai", "hoi_gia", "khac"] as const;
export type AiIntent = (typeof AI_INTENTS)[number];
export const AI_INTENT_LABELS: Record<AiIntent, string> = {
  mua_hang: "Mua hàng",
  bao_hanh: "Bảo hành",
  khieu_nai: "Khiếu nại",
  hoi_gia: "Hỏi giá",
  khac: "Khác",
};

export const AI_SENTIMENTS = ["tich_cuc", "trung_tinh", "tieu_cuc"] as const;
export type AiSentiment = (typeof AI_SENTIMENTS)[number];
export const AI_SENTIMENT_LABELS: Record<AiSentiment, string> = {
  tich_cuc: "Tích cực",
  trung_tinh: "Trung tính",
  tieu_cuc: "Tiêu cực",
};

export function isAiIntent(v: unknown): v is AiIntent {
  return typeof v === "string" && (AI_INTENTS as readonly string[]).includes(v);
}
export function isAiSentiment(v: unknown): v is AiSentiment {
  return typeof v === "string" && (AI_SENTIMENTS as readonly string[]).includes(v);
}

export interface TicketClassification {
  intent: AiIntent;
  sentiment: AiSentiment;
  spam: boolean;
  spamReason: string | null;
}

// ---------- Transcript ----------

export interface TranscriptMsg {
  authorKind: string; // "user" | "staff" | "system"
  content: string;
}

const KIND_LABEL: Record<string, string> = { user: "Khách", staff: "Nhân viên", system: "Hệ thống" };

/** Ghép transcript từ các tin của ticket: chỉ nội dung hội thoại cần
 *  thiết (không đơn/kho/mật khẩu), mỗi tin cắt trần, tổng cắt trần —
 *  giữ các tin MỚI NHẤT khi vượt trần. */
export function buildTranscript(messages: TranscriptMsg[], maxLen = TICKET_AI_INPUT_MAX_LEN): string {
  const lines: string[] = [];
  for (const m of messages) {
    const content = (m.content ?? "").replace(/\s+/g, " ").trim().slice(0, TICKET_AI_MSG_MAX_LEN);
    if (!content) continue;
    lines.push(`[${KIND_LABEL[m.authorKind] ?? "Khách"}] ${content}`);
  }
  let out = lines.join("\n");
  while (out.length > maxLen && lines.length > 1) {
    lines.shift();
    out = lines.join("\n");
  }
  return out.slice(0, maxLen);
}

function clampOut(text: string, max: number): string {
  const t = (text ?? "").trim();
  return t.length <= max ? t : t.slice(0, max).trimEnd();
}

/** Bóc object JSON đầu tiên trong văn bản AI trả (AI hay bọc ```json). */
function extractJsonObject(text: string): Record<string, unknown> | null {
  const start = (text ?? "").indexOf("{");
  const end = (text ?? "").lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1)) as unknown;
    return obj && typeof obj === "object" && !Array.isArray(obj) ? (obj as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ---------- 12+14+15: Phân loại gộp (intent + sentiment + spam) ----------

export function buildClassificationMessages(transcript: string): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "Bạn là bộ phân loại tin nhắn hỗ trợ của shop Puni Store. Chỉ trả về DUY NHẤT một object JSON, không thêm chữ nào khác, đúng dạng: " +
        '{"intent":"mua_hang|bao_hanh|khieu_nai|hoi_gia|khac","sentiment":"tich_cuc|trung_tinh|tieu_cuc","spam":true|false,"spamReason":"lý do ngắn hoặc null"}. ' +
        "intent: mục đích chính của KHÁCH trong hội thoại. sentiment: cảm xúc chung của khách. " +
        "spam=true chỉ khi nội dung là quảng cáo rác, link lạ lừa đảo, lặp nội dung vô nghĩa hoặc chào mời ngoài shop; không chắc thì spam=false.",
    },
    { role: "user", content: `Hội thoại ticket:\n${transcript}` },
  ];
}

/** Parse + validate kết quả phân loại. Ngoài tập cố định / JSON hỏng /
 *  spam không phải boolean -> null (coi như lỗi, tầng gọi bỏ qua). */
export function parseClassification(text: string): TicketClassification | null {
  const obj = extractJsonObject(text);
  if (!obj) return null;
  if (!isAiIntent(obj.intent) || !isAiSentiment(obj.sentiment)) return null;
  if (typeof obj.spam !== "boolean") return null;
  const reason =
    obj.spam && typeof obj.spamReason === "string" && obj.spamReason.trim()
      ? obj.spamReason.trim().slice(0, 200)
      : null;
  return { intent: obj.intent, sentiment: obj.sentiment, spam: obj.spam, spamReason: obj.spam ? reason : null };
}

export async function aiClassify(caller: AiCaller, transcript: string): Promise<TicketClassification | null> {
  if (!transcript.trim()) return null;
  const raw = await caller(buildClassificationMessages(transcript));
  return parseClassification(raw);
}

// ---------- 11: Tóm tắt ticket ----------

export function buildSummaryMessages(transcript: string, categoryLabel: string): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "Bạn tóm tắt ticket hỗ trợ cho nhân viên shop Puni Store. Viết tiếng Việt, tối đa 5 gạch đầu dòng ngắn: " +
        "khách cần gì, đã trao đổi gì, trạng thái xử lý, việc nhân viên cần làm tiếp. Chỉ dựa vào hội thoại được cung cấp, không bịa thêm.",
    },
    { role: "user", content: `Loại ticket: ${categoryLabel}\nHội thoại:\n${transcript}` },
  ];
}

export async function aiSummarize(caller: AiCaller, transcript: string, categoryLabel: string): Promise<string> {
  const raw = await caller(buildSummaryMessages(transcript, categoryLabel));
  const out = clampOut(raw, TICKET_AI_SUMMARY_MAX_LEN);
  if (!out) throw new Error("AI trả tóm tắt rỗng");
  return out;
}

// ---------- 16: Gợi ý trả lời cho staff (staff tự quyết gửi) ----------

export function buildReplySuggestionMessages(transcript: string, catalogLines: string[]): ChatMessage[] {
  const catalog = catalogLines.length
    ? `\n\nDanh sách sản phẩm/giá THẬT của shop (chỉ được nhắc sản phẩm/giá có trong danh sách này):\n${catalogLines.map((l) => `- ${l}`).join("\n")}`
    : "";
  return [
    {
      role: "system",
      content:
        "Bạn soạn GIÙM một câu trả lời mẫu để nhân viên shop Puni Store gửi cho khách trong ticket. " +
        "Viết tiếng Việt, lịch sự, ngắn gọn, đúng trọng tâm câu hỏi mới nhất của khách. " +
        "Chỉ xuất đúng nội dung câu trả lời, không giải thích, không ngoặc kép. Không bịa sản phẩm/giá/khuyến mãi ngoài danh sách được cung cấp." +
        catalog,
    },
    { role: "user", content: `Hội thoại ticket:\n${transcript}` },
  ];
}

export async function aiReplySuggestion(
  caller: AiCaller,
  transcript: string,
  catalogLines: string[],
): Promise<string> {
  const raw = await caller(buildReplySuggestionMessages(transcript, catalogLines));
  const out = clampOut(raw, TICKET_AI_REPLY_MAX_LEN);
  if (!out) throw new Error("AI trả gợi ý rỗng");
  return out;
}

// ---------- 17: Dịch hội thoại sang tiếng Việt ----------

export function buildTranslationMessages(lines: string[]): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "Bạn là dịch giả cho nhân viên hỗ trợ shop Puni Store. Dịch các dòng hội thoại sau sang tiếng Việt, " +
        "giữ nguyên thứ tự và đánh số dòng như đầu vào, mỗi dòng một dòng kết quả dạng \"N. <bản dịch>\". " +
        "Dòng nào vốn đã là tiếng Việt thì chép lại nguyên văn. Chỉ xuất các dòng đã dịch, không giải thích.",
    },
    { role: "user", content: lines.map((l, i) => `${i + 1}. ${l.slice(0, TICKET_AI_MSG_MAX_LEN)}`).join("\n") },
  ];
}

export async function aiTranslate(caller: AiCaller, lines: string[]): Promise<string> {
  const clean = lines.map((l) => (l ?? "").trim()).filter(Boolean);
  if (!clean.length) throw new Error("Không có nội dung để dịch");
  const raw = await caller(buildTranslationMessages(clean));
  const out = clampOut(raw, TICKET_AI_TRANSLATION_MAX_LEN);
  if (!out) throw new Error("AI trả bản dịch rỗng");
  return out;
}

// ---------- 13: Gợi ý sản phẩm từ dữ liệu THẬT ----------

const RECOMMEND_KEYWORDS = [
  "gợi ý", "goi y", "tư vấn", "tu van", "nên mua", "nen mua", "nên chọn", "nen chon",
  "recommend", "sản phẩm nào", "san pham nao", "mua gì", "mua gi", "phù hợp", "phu hop",
];

/** Câu hỏi có ý xin gợi ý/tư vấn chọn sản phẩm không (để chat AI
 *  chuyển sang prompt gợi ý chuyên biệt). */
export function isRecommendationQuestion(question: string): boolean {
  const q = ` ${(question ?? "").toLowerCase()} `;
  return RECOMMEND_KEYWORDS.some((k) => q.includes(k));
}

/** System prompt gợi ý: ép AI chỉ dùng danh sách sản phẩm/giá thật. */
export function buildRecommendationSystemPrompt(basePrompt: string, catalogLines: string[]): string {
  return (
    `${basePrompt}\n\nChế độ GỢI Ý SẢN PHẨM: khách đang xin tư vấn chọn sản phẩm. ` +
    "Chỉ gợi ý tối đa 3 sản phẩm CÓ TRONG danh sách dưới đây, nêu đúng tên và giá trong danh sách, " +
    "kèm 1 lý do ngắn cho mỗi gợi ý. Tuyệt đối không nhắc sản phẩm/giá ngoài danh sách.\n" +
    catalogLines.map((l) => `- ${l}`).join("\n")
  );
}

/** Gợi ý sản phẩm qua AI với ngữ cảnh catalog thật. Không có dữ
 *  liệu sản phẩm -> null (tầng gọi trả lời trung thực là chưa có dữ
 *  liệu, KHÔNG để AI bịa). */
export async function aiRecommendProducts(
  caller: AiCaller,
  question: string,
  basePrompt: string,
  catalogLines: string[],
): Promise<string | null> {
  if (!catalogLines.length) return null;
  const raw = await caller([
    { role: "system", content: buildRecommendationSystemPrompt(basePrompt, catalogLines) },
    { role: "user", content: (question ?? "").trim().slice(0, 1000) },
  ]);
  const out = clampOut(raw, TICKET_AI_REPLY_MAX_LEN);
  return out || null;
}

// ---------- 18: Sinh nháp FAQ từ câu hỏi lặp THẬT ----------

/** Một câu hỏi phải lặp ít nhất ngần này lần mới thành ứng viên FAQ. */
export const FAQ_MIN_OCCURRENCES = 2;
/** Trần ứng viên xử lý trong 1 lượt sinh nháp. */
export const FAQ_MAX_CANDIDATES = 10;

const QUESTION_STARTERS = [
  "sao", "tại sao", "tai sao", "làm sao", "lam sao", "thế nào", "the nao",
  "bao nhiêu", "bao nhieu", "khi nào", "khi nao", "ở đâu", "o dau",
  "cái gì", "cai gi", "gì", "gi", "có", "co", "được không", "duoc khong",
  "how", "what", "why", "when", "where", "can i", "is there",
];

/** Trông giống câu hỏi khách thật không (dấu ? hoặc mở đầu bằng từ
 *  để hỏi), độ dài hợp lệ. */
export function isQuestionLike(text: string): boolean {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (t.length < 8 || t.length > 300) return false;
  if (t.includes("?")) return true;
  const low = t.toLowerCase();
  return QUESTION_STARTERS.some((s) => low.startsWith(s));
}

/** Khoá gom nhóm: thường hoá, BỎ DẤU tiếng Việt (khách hay gõ không
 *  dấu — "lam sao mua" và "làm sao mua" là cùng một câu hỏi), bỏ dấu
 *  câu cuối + mention, gom khoảng trắng. */
export function normalizeQuestionKey(text: string): string {
  return (text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/<@!?\d+>/g, " ")
    .replace(/[?.!,;:"“”'’()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface FaqCandidate {
  /** Câu hỏi mẫu (bản gốc dễ đọc nhất — bản ngắn nhất trong nhóm). */
  question: string;
  count: number;
  /** Vài bản gốc khác trong nhóm để AI hiểu ngữ cảnh. */
  samples: string[];
}

/** Gom câu hỏi lặp từ kho văn bản THẬT (tin khách trong ticket/chat).
 *  Nhóm dưới ngưỡng lặp -> loại. Sắp xếp theo số lần lặp giảm dần. */
export function extractFaqCandidates(
  texts: string[],
  minOccurrences = FAQ_MIN_OCCURRENCES,
  maxCandidates = FAQ_MAX_CANDIDATES,
): FaqCandidate[] {
  const groups = new Map<string, string[]>();
  for (const raw of texts) {
    if (!isQuestionLike(raw)) continue;
    const key = normalizeQuestionKey(raw);
    if (key.length < 8) continue;
    const arr = groups.get(key) ?? [];
    arr.push(raw.replace(/\s+/g, " ").trim());
    groups.set(key, arr);
  }
  const out: FaqCandidate[] = [];
  for (const arr of groups.values()) {
    if (arr.length < minOccurrences) continue;
    const sample = [...arr].sort((a, b) => a.length - b.length)[0];
    out.push({ question: sample, count: arr.length, samples: arr.slice(0, 3) });
  }
  return out.sort((a, b) => b.count - a.count).slice(0, maxCandidates);
}

export interface FaqDraft {
  question: string;
  answer: string;
}

export function buildFaqDraftMessages(candidate: FaqCandidate, catalogLines: string[]): ChatMessage[] {
  const catalog = catalogLines.length
    ? `\nDanh sách sản phẩm/giá THẬT của shop:\n${catalogLines.map((l) => `- ${l}`).join("\n")}`
    : "";
  return [
    {
      role: "system",
      content:
        "Bạn soạn NHÁP FAQ cho shop Puni Store từ một câu hỏi khách hỏi lặp lại nhiều lần. " +
        'Chỉ trả về DUY NHẤT object JSON {"question":"câu hỏi đã viết lại rõ ràng","answer":"câu trả lời ngắn gọn bằng tiếng Việt"}. ' +
        "Câu trả lời chỉ dùng thông tin chắc chắn về cách mua hàng/mở ticket/xem đơn trong Mini App /user của shop và danh sách sản phẩm được cung cấp; " +
        "không bịa giá/khuyến mãi/chính sách không có trong dữ liệu. Nếu không đủ thông tin để trả lời chắc chắn, answer hướng khách mở ticket hỗ trợ." +
        catalog,
    },
    {
      role: "user",
      content: `Câu hỏi lặp ${candidate.count} lần. Các bản gốc:\n${candidate.samples.map((s) => `- ${s}`).join("\n")}`,
    },
  ];
}

/** Parse + validate nháp FAQ AI trả. Hỏng/thiếu -> null. */
export function parseFaqDraft(text: string): FaqDraft | null {
  const obj = extractJsonObject(text);
  if (!obj) return null;
  const question = typeof obj.question === "string" ? obj.question.trim().slice(0, 300) : "";
  const answer = typeof obj.answer === "string" ? obj.answer.trim().slice(0, 1500) : "";
  if (question.length < 8 || answer.length < 10) return null;
  return { question, answer };
}

export async function aiBuildFaqDraft(
  caller: AiCaller,
  candidate: FaqCandidate,
  catalogLines: string[],
): Promise<FaqDraft | null> {
  const raw = await caller(buildFaqDraftMessages(candidate, catalogLines));
  return parseFaqDraft(raw);
}
