// Lõi THUẦN của Chat AI @mention bot (Tín lệnh 2026-11-30) — không
// chạm DB/Discord để test độc lập: parse cấu hình từ Setting, tách
// câu hỏi khỏi tin nhắn có mention, dựng ngữ cảnh sản phẩm, gọi
// Gemini qua endpoint OpenAI-compatible (fetch tiêm được để test).
// API KEY chỉ đi qua tham số hàm gọi — lõi này KHÔNG log và KHÔNG
// lưu key ở bất kỳ đâu.

/** Khoá Setting của Chat AI (bảng Setting DB puni_store, quản trị ở
 *  Mini App admin; apiKey lưu MÃ HOÁ secret-box, isSecret=true). */
export const AI_CHAT_KEYS = {
  enabled: "ai_chat_enabled",
  apiKey: "ai_chat_api_key",
  model: "ai_chat_model",
  systemPrompt: "ai_chat_system_prompt",
} as const;

/** Base OpenAI-compatible của Gemini (Tín đã chốt base này). */
export const GEMINI_OPENAI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai/";
export const AI_CHAT_DEFAULT_MODEL = "gemini-2.5-flash";

/** Cooldown mỗi user giữa 2 câu hỏi AI: 10 giây. */
export const AI_CHAT_COOLDOWN_MS = 10_000;
/** Trần độ dài câu hỏi gửi lên AI. */
export const AI_QUESTION_MAX_LEN = 1000;
/** Trần độ dài câu trả lời đăng lên Discord (tin nhắn tối đa 2000). */
export const AI_REPLY_MAX_LEN = 1900;
/** Timeout 1 lần gọi API (ms). */
export const AI_API_TIMEOUT_MS = 20_000;

export const AI_CHAT_DEFAULT_PROMPT =
  "Bạn là trợ lý của shop Puni Store (shop bán hàng trên Discord). " +
  "Trả lời bằng tiếng Việt, ngắn gọn, thân thiện, dễ hiểu. " +
  "Chỉ tư vấn sản phẩm và giá theo đúng danh sách được cung cấp trong ngữ cảnh — không bịa sản phẩm, giá hay khuyến mãi không có trong danh sách. " +
  "Nếu khách hỏi ngoài phạm vi sản phẩm của shop, trả lời lịch sự và hướng khách mở ticket hỗ trợ hoặc dùng lệnh /user để xem hồ sơ, đơn hàng.";

export interface AiChatConfig {
  enabled: boolean;
  /** Đã GIẢI MÃ ở tầng gọi; rỗng = chưa cấu hình. */
  apiKey: string;
  model: string;
  systemPrompt: string;
}

/** Ghép cấu hình từ map Setting thô + apiKey đã giải mã ở tầng gọi. */
export function buildAiChatConfig(
  settings: Map<string, string | null>,
  apiKeyPlain: string | null,
): AiChatConfig {
  const model = (settings.get(AI_CHAT_KEYS.model) ?? "").trim().slice(0, 80);
  const prompt = (settings.get(AI_CHAT_KEYS.systemPrompt) ?? "").trim().slice(0, 4000);
  return {
    enabled: settings.get(AI_CHAT_KEYS.enabled) === "1",
    apiKey: (apiKeyPlain ?? "").trim(),
    model: model || AI_CHAT_DEFAULT_MODEL,
    systemPrompt: prompt || AI_CHAT_DEFAULT_PROMPT,
  };
}

/** Chat AI chạy được = bật + có API key. Thiếu một trong hai -> im lặng. */
export function aiChatReady(cfg: AiChatConfig): boolean {
  return cfg.enabled && cfg.apiKey.length > 0;
}

/** Tách câu hỏi từ nội dung tin nhắn: bỏ mention của bot (mọi dạng
 *  <@id> / <@!id>), gom khoảng trắng, cắt trần. */
export function extractAiQuestion(content: string, botId: string): string {
  const withoutBot = content
    .split(`<@${botId}>`).join(" ")
    .split(`<@!${botId}>`).join(" ");
  return withoutBot.replace(/\s+/g, " ").trim().slice(0, AI_QUESTION_MAX_LEN);
}

export interface AiCatalogProduct {
  name: string;
  variants: { name: string; priceText: string }[];
}

/** Dòng ngữ cảnh sản phẩm cho prompt: "Tên SP — Gói A: 100.000đ · Gói
 *  B: 200.000đ". Trần số dòng để prompt không phình. */
export function buildAiCatalogLines(products: AiCatalogProduct[], maxLines = 60): string[] {
  const lines: string[] = [];
  for (const p of products) {
    if (lines.length >= maxLines) break;
    const name = (p.name ?? "").trim();
    if (!name) continue;
    const vs = (p.variants ?? [])
      .map((v) => `${(v.name ?? "").trim()}: ${v.priceText}`)
      .filter((s) => !s.startsWith(":"));
    lines.push(vs.length ? `${name} — ${vs.join(" · ")}` : name);
  }
  return lines;
}

/** System prompt cuối = prompt cấu hình + ngữ cảnh sản phẩm thật. */
export function buildAiSystemPrompt(basePrompt: string, catalogLines: string[]): string {
  if (!catalogLines.length) return basePrompt;
  return (
    `${basePrompt}\n\nDanh sách sản phẩm đang bán của shop (nguồn sự thật duy nhất về sản phẩm/giá):\n` +
    catalogLines.map((l) => `- ${l}`).join("\n")
  );
}

/** Cắt câu trả lời AI về trần Discord, cắt ở ranh giới câu/cuối dòng
 *  gần nhất khi có thể. */
export function clampAiReply(text: string): string {
  const t = (text ?? "").trim();
  if (t.length <= AI_REPLY_MAX_LEN) return t;
  const cut = t.slice(0, AI_REPLY_MAX_LEN);
  const boundary = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(". "));
  return (boundary > AI_REPLY_MAX_LEN * 0.5 ? cut.slice(0, boundary + 1) : cut).trimEnd();
}

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

type FetchImpl = (url: string, init: Record<string, unknown>) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

/** Gọi Gemini (OpenAI-compatible) lấy 1 câu trả lời. Mọi lỗi (mạng,
 *  HTTP, JSON hỏng, rỗng) -> throw Error với thông điệp KHÔNG chứa
 *  API key; tầng gọi quyết định im lặng/xin lỗi. */
export async function callGeminiChat(opts: {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  fetchImpl?: FetchImpl;
  timeoutMs?: number;
}): Promise<string> {
  const fetchImpl = (opts.fetchImpl ?? (globalThis.fetch as unknown)) as FetchImpl;
  const timeoutMs = opts.timeoutMs ?? AI_API_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${GEMINI_OPENAI_BASE}chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.apiKey}`,
      },
      body: JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        max_tokens: 600,
        temperature: 0.6,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Gemini trả HTTP ${res.status}`);
    const data = (await res.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("Gemini trả nội dung rỗng");
    }
    return clampAiReply(content);
  } finally {
    clearTimeout(timer);
  }
}
