// Test Chat AI (Tín lệnh 2026-11-30) — chạy: npm run test:chatai
// Chứng minh phần lõi thuần: (1) ghép cấu hình: tắt/chưa có key ->
// không sẵn sàng; bật + có key -> sẵn sàng, model/prompt mặc định khi
// để trống; (2) tách câu hỏi: bỏ mention bot cả 2 dạng, gom khoảng
// trắng, cắt trần; (3) dòng ngữ cảnh sản phẩm + system prompt chứa
// giá thật; (4) gọi Gemini bằng fetch GIẢ: đúng URL/header/body, lấy
// đúng nội dung trả lời; HTTP lỗi -> throw thông điệp KHÔNG chứa key;
// (5) cắt câu trả lời quá dài về trần Discord.
import * as assert from "assert";

async function main(): Promise<void> {
  const core = await import("../src/lib/chat-ai-core");

  // --- cấu hình ---
  const off = core.buildAiChatConfig(new Map(), null);
  assert.strictEqual(core.aiChatReady(off), false);
  assert.strictEqual(off.model, core.AI_CHAT_DEFAULT_MODEL);
  assert.strictEqual(off.systemPrompt, core.AI_CHAT_DEFAULT_PROMPT);
  const on = core.buildAiChatConfig(
    new Map<string, string | null>([
      [core.AI_CHAT_KEYS.enabled, "1"],
      [core.AI_CHAT_KEYS.model, "gemini-2.5-pro"],
      [core.AI_CHAT_KEYS.systemPrompt, "Prompt riêng của shop"],
    ]),
    "KEY-THAT-MUST-NOT-LEAK",
  );
  assert.strictEqual(core.aiChatReady(on), true);
  assert.strictEqual(on.model, "gemini-2.5-pro");
  assert.strictEqual(on.systemPrompt, "Prompt riêng của shop");
  const enabledNoKey = core.buildAiChatConfig(
    new Map<string, string | null>([[core.AI_CHAT_KEYS.enabled, "1"]]),
    null,
  );
  assert.strictEqual(core.aiChatReady(enabledNoKey), false, "bật mà chưa có key -> không chạy");
  console.log("PASS chat-ai-core: cấu hình + điều kiện sẵn sàng (bật + có key)");

  // --- tách câu hỏi ---
  assert.strictEqual(core.extractAiQuestion("<@999> CapCut giá bao nhiêu?", "999"), "CapCut giá bao nhiêu?");
  assert.strictEqual(core.extractAiQuestion("<@!999>  chào   shop ", "999"), "chào shop");
  assert.strictEqual(core.extractAiQuestion("<@999>", "999"), "");
  assert.strictEqual(core.extractAiQuestion("<@999> " + "a".repeat(5000), "999").length, core.AI_QUESTION_MAX_LEN);
  console.log("PASS chat-ai-core: tách câu hỏi bỏ mention, cắt trần");

  // --- ngữ cảnh sản phẩm ---
  const lines = core.buildAiCatalogLines([
    { name: "CapCut Pro", variants: [{ name: "1 tháng", priceText: "99.000đ" }, { name: "1 năm", priceText: "499.000đ" }] },
    { name: "  ", variants: [] },
    { name: "Discord Nitro", variants: [] },
  ]);
  assert.strictEqual(lines.length, 2);
  assert.ok(lines[0].includes("CapCut Pro") && lines[0].includes("99.000đ"));
  const sys = core.buildAiSystemPrompt("PROMPT", lines);
  assert.ok(sys.startsWith("PROMPT") && sys.includes("499.000đ"));
  assert.strictEqual(core.buildAiSystemPrompt("PROMPT", []), "PROMPT");
  console.log("PASS chat-ai-core: ngữ cảnh sản phẩm chứa giá thật, sản phẩm trống bị bỏ");

  // --- gọi Gemini bằng fetch giả ---
  let seenUrl = "";
  let seenInit: Record<string, unknown> = {};
  const fakeOk = async (url: string, init: Record<string, unknown>) => {
    seenUrl = url;
    seenInit = init;
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: "CapCut Pro 1 tháng giá 99.000đ bạn nhé." } }] }),
    };
  };
  const answer = await core.callGeminiChat({
    apiKey: "KEY-THAT-MUST-NOT-LEAK",
    model: "gemini-2.5-flash",
    messages: [
      { role: "system", content: "sys" },
      { role: "user", content: "giá capcut?" },
    ],
    fetchImpl: fakeOk,
  });
  assert.strictEqual(answer, "CapCut Pro 1 tháng giá 99.000đ bạn nhé.");
  assert.ok(seenUrl.startsWith(core.GEMINI_OPENAI_BASE) && seenUrl.endsWith("chat/completions"));
  const headers = seenInit.headers as Record<string, string>;
  assert.strictEqual(headers.Authorization, "Bearer KEY-THAT-MUST-NOT-LEAK");
  const body = JSON.parse(String(seenInit.body)) as { model: string; messages: unknown[] };
  assert.strictEqual(body.model, "gemini-2.5-flash");
  assert.strictEqual(body.messages.length, 2);
  console.log("PASS chat-ai-core: gọi Gemini đúng URL/header/body, lấy đúng câu trả lời");

  // --- lỗi HTTP: throw KHÔNG chứa key ---
  const fakeErr = async () => ({ ok: false, status: 429, json: async () => ({}) });
  await assert.rejects(
    core.callGeminiChat({ apiKey: "KEY-THAT-MUST-NOT-LEAK", model: "m", messages: [], fetchImpl: fakeErr }),
    (e: Error) => {
      assert.ok(!e.message.includes("KEY-THAT-MUST-NOT-LEAK"), "thông điệp lỗi không được chứa API key");
      assert.ok(e.message.includes("429"));
      return true;
    },
  );
  const fakeEmpty = async () => ({ ok: true, status: 200, json: async () => ({ choices: [] }) });
  await assert.rejects(core.callGeminiChat({ apiKey: "k", model: "m", messages: [], fetchImpl: fakeEmpty }));
  console.log("PASS chat-ai-core: lỗi API throw an toàn (không lộ key), nội dung rỗng bị chặn");

  // --- cắt câu trả lời ---
  const long = "Câu một. ".repeat(400);
  const clamped = core.clampAiReply(long);
  assert.ok(clamped.length <= core.AI_REPLY_MAX_LEN);
  assert.strictEqual(core.clampAiReply("ngắn"), "ngắn");
  console.log("PASS chat-ai-core: câu trả lời dài bị cắt về trần Discord");

  console.log("ALL PASS chat-ai");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
