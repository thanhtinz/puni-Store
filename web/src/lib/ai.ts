import { getSettings } from "./settings";
import { decryptSecret } from "./secret-box";

/** Lớp gọi AI dùng chung: OpenAI (và mọi endpoint tương thích), Google Gemini
 *  hoặc Meta Model API (Muse). Mặc định dùng cấu hình toàn hệ thống do admin
 *  dán trong Cấu hình → tab AI. Panel con có thể truyền AiConfig riêng (key
 *  của chính chủ panel) để ghi đè. */
export type AiConfig = { enabled: boolean; provider: string; baseUrl?: string | null; apiKey?: string | null; model?: string | null };

/** Mặc định theo nhà cung cấp AI khi admin chưa cấu hình base URL /
 *  model riêng — MỘT nguồn duy nhất (trước đây các literal này rải ở
 *  resolveConfig + aiChat, riêng "muse-wonder-1.0" lặp 2 lần). */
export const AI_PROVIDER_DEFAULTS: Record<string, { baseUrl: string; model: string }> = {
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-2.0-flash" },
  meta: { baseUrl: "https://api.meta.ai/v1", model: "muse-wonder-1.0" },
};
export function aiProviderDefault(provider: string): { baseUrl: string; model: string } {
  return AI_PROVIDER_DEFAULTS[provider] || AI_PROVIDER_DEFAULTS.openai;
}

/** Cấu hình AI riêng từ một bộ trường cấu hình (aiEnabled/aiProvider/aiApiKey…);
 *  null = dùng cấu hình AI chung của hệ thống. */
export function panelAiConfig(cfg: { aiEnabled: boolean; aiProvider: string; aiBaseUrl?: string | null; aiApiKey?: string | null; aiModel?: string | null } | null | undefined): AiConfig | null {
  if (!cfg || !cfg.aiEnabled || !(cfg.aiApiKey || "").trim()) return null;
  // aiApiKey có thể đang mã hoá (enc:) — giải mã tại phễu dùng chung này (idempotent với bản rõ)
  return { enabled: true, provider: cfg.aiProvider || "openai", baseUrl: cfg.aiBaseUrl, apiKey: cfg.aiApiKey ? decryptSecret(cfg.aiApiKey) : cfg.aiApiKey, model: cfg.aiModel };
}

async function resolveConfig(cfg?: AiConfig | null): Promise<AiConfig> {
  if (cfg) return cfg;
  const s = await getSettings();
  const provider = s.ai_provider || "openai";
  // Meta dùng key + model riêng (ai_meta_*) để admin dán key Meta không ghi đè
  // key OpenAI/Gemini đang lưu; model trống thì mặc định Muse Wonder.
  if (provider === "meta") {
    return { enabled: s.ai_enabled === "1", provider, baseUrl: s.ai_base_url, apiKey: s.ai_meta_api_key, model: (s.ai_meta_model || "").trim() || aiProviderDefault("meta").model };
  }
  return { enabled: s.ai_enabled === "1", provider, baseUrl: s.ai_base_url, apiKey: s.ai_api_key, model: s.ai_model };
}

export async function aiConfigured(cfg?: AiConfig | null) {
  const c = await resolveConfig(cfg);
  return c.enabled && !!(c.apiKey || "").trim();
}

/** Tuỳ chọn thêm cho một lần gọi AI (không truyền = hành vi cũ):
 *  maxTokens chặn độ dài trả lời, timeoutMs chặn treo kết nối —
 *  chat Discord khi @Puni (lib/discord-chat) cần cả hai.
 *  reasoningEffort: mức suy luận cho model có "thinking" (vd
 *  Gemini qua endpoint tương thích OpenAI) — sự cố 2026-11-29:
 *  gemini-3.8-flash để thinking mặc định đã ăn ~390/500 token
 *  ngân sách output vào suy luận, câu trả lời khách bị cắt cụt
 *  giữa chừng (finish_reason=length); chốt "low" thì reasoning
 *  ~0 token và trả lời trọn vẹn (đã chứng minh bằng lượt gọi
 *  thật trên production). Chỉ gửi khi nơi gọi đặt rõ. */
export interface AiChatOpts {
  maxTokens?: number;
  timeoutMs?: number;
  reasoningEffort?: string;
}

/** Kết quả chi tiết một lần gọi AI: nội dung + lý do model dừng
 *  ("stop" = trọn vẹn, "length" = bị cắt vì hết ngân sách token).
 *  aiChat cũ chỉ trả text nên lớp chat không hề biết câu trả lời
 *  đã bị cắt — aiChatDetailed phơi finishReason ra để nơi gọi
 *  nối tiếp/cắt biên an toàn. */
export interface AiChatResult {
  text: string;
  finishReason: string | null;
}

export async function aiChatDetailed(system: string, user: string, cfg?: AiConfig | null, opts?: AiChatOpts): Promise<AiChatResult> {
  const c = await resolveConfig(cfg);
  const key = (c.apiKey || "").trim();
  if (!c.enabled || !key) throw new Error("AI chưa được cấu hình");
  const provider = c.provider || "openai";
  const model = (c.model || "").trim() || aiProviderDefault(provider).model;
  const signal = opts?.timeoutMs && opts.timeoutMs > 0 ? AbortSignal.timeout(opts.timeoutMs) : undefined;

  if (provider === "gemini") {
    const base = (c.baseUrl || aiProviderDefault("gemini").baseUrl).replace(/\/$/, "");
    // Tài liệu Gemini API: gửi key qua header x-goog-api-key (cách được
    // khuyến nghị) thay cho tham số ?key= trên URL — key không lọt vào
    // URL/log. Body systemInstruction/contents/generationConfig và cách
    // đọc candidates[].content.parts[].text giữ đúng hợp đồng REST.
    const r = await fetch(`${base}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0.3, ...(opts?.maxTokens ? { maxOutputTokens: opts.maxTokens } : {}) },
      }),
    });
    const j: any = await r.json().catch(() => null);
    if (!r.ok) throw new Error(j?.error?.message || `Gemini trả lỗi ${r.status}`);
    const text = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    if (!text) throw new Error("Gemini không trả nội dung");
    const fr = String(j?.candidates?.[0]?.finishReason || "");
    return { text, finishReason: fr === "MAX_TOKENS" ? "length" : fr === "STOP" ? "stop" : fr ? fr.toLowerCase() : null };
  }

  if (provider === "meta") {
    // Meta Model API — đúng tài liệu chính thức dev.meta.ai:
    // POST https://api.meta.ai/v1/chat/completions, xác thực bằng header
    // "Authorization: Bearer <key>" (key dạng LLM_<id>_<secret>), body tương
    // thích OpenAI {model, messages}; nội dung trả lời ở
    // choices[0].message.content; lỗi là envelope {error:{message,type,...}}.
    // Muse Wonder là model suy luận: reasoning_effort mặc định của nó là
    // "max" (nặng + chậm cho chat tư vấn) nên chốt "low" — giá trị tài liệu
    // công nhận. temperature tài liệu khuyên để mặc định nên KHÔNG gửi.
    // Độ dài trả lời giới hạn bằng max_completion_tokens (tên tham số đúng
    // cho Chat Completions; max_output_tokens thuộc Responses API, bị 400).
    // Role "system" được tài liệu chấp nhận, ngang hàng "developer".
    const base = (c.baseUrl || aiProviderDefault("meta").baseUrl).replace(/\/$/, "");
    const r = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      signal,
      body: JSON.stringify({
        model,
        reasoning_effort: "low",
        max_completion_tokens: 2048,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    const j: any = await r.json().catch(() => null);
    if (!r.ok) throw new Error(j?.error?.message || `Meta Model API trả lỗi ${r.status}`);
    const text = j?.choices?.[0]?.message?.content || "";
    if (!text) throw new Error("Meta Model API không trả nội dung");
    return { text, finishReason: j?.choices?.[0]?.finish_reason ?? null };
  }

  const base = (c.baseUrl || aiProviderDefault("openai").baseUrl).replace(/\/$/, "");
  const r = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    signal,
    body: JSON.stringify({
      model,
      temperature: 0.3,
      ...(opts?.maxTokens ? { max_tokens: opts.maxTokens } : {}),
      ...(opts?.reasoningEffort ? { reasoning_effort: opts.reasoningEffort } : {}),
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  const j: any = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error?.message || `Nhà cung cấp AI trả lỗi ${r.status}`);
  const text = j?.choices?.[0]?.message?.content || "";
  if (!text) throw new Error("Nhà cung cấp AI không trả nội dung");
  return { text, finishReason: j?.choices?.[0]?.finish_reason ?? null };
}

/** Bản cũ của aiChatDetailed: chỉ trả nội dung, giữ nguyên hành
 *  vi (gồm ném lỗi khi rỗng) cho mọi nơi gọi hiện có. */
export async function aiChat(system: string, user: string, cfg?: AiConfig | null, opts?: AiChatOpts): Promise<string> {
  const r = await aiChatDetailed(system, user, cfg, opts);
  return r.text;
}

/** Kiểm tra kết nối: gửi một câu chào ngắn, trả về thông báo lỗi/thành công để admin thấy. */
export async function testAiConnection(cfg?: AiConfig | null): Promise<string> {
  const reply = await aiChat("Bạn là trợ lý kiểm tra kết nối. Trả lời đúng một từ: OK", "ping", cfg);
  return reply.slice(0, 120);
}
