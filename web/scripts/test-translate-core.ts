import "./test-bootstrap";
/* Test THUẦN Pha 2 (2026-12-02): hash nguồn, parse JSON trả về
 * của Gemini, dịch theo lô bằng mock fetch (không DB, không mạng). */
import {
  geminiCfgFromSettings, parseTranslatedArray, sourceHash, translateMany,
} from "../src/lib/translate";

let pass = 0, fail = 0;
function ok(cond: boolean, name: string) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name); }
}
function eq(a: unknown, b: unknown, name: string) {
  ok(a === b, `${name} (got=${JSON.stringify(a)} want=${JSON.stringify(b)})`);
}

function geminiFetch(payload: unknown, httpOk = true) {
  return (async () => ({
    ok: httpOk,
    status: httpOk ? 200 : 500,
    json: async () => ({ choices: [{ message: { content: typeof payload === "string" ? payload : JSON.stringify(payload) } }] }),
  })) as unknown as typeof fetch;
}

async function main() {
  // Hash: ổn định + đổi khi nội dung đổi
  eq(sourceHash("Tài khoản Premium"), sourceHash("Tài khoản Premium"), "hash ổn định");
  ok(sourceHash("Tài khoản Premium") !== sourceHash("Tài khoản Premium "), "hash đổi khi nội dung đổi");
  eq(sourceHash("x").length, 32, "hash dài 32");

  // Cấu hình Gemini từ Setting web
  const cfg0 = geminiCfgFromSettings({});
  eq(cfg0.configured, false, "chưa key -> configured=false");
  eq(cfg0.model, "gemini-2.5-flash", "model mặc định gemini-2.5-flash");
  ok(cfg0.baseUrl.includes("/v1beta/openai"), "base mặc định OpenAI-compatible của Gemini");
  const cfg1 = geminiCfgFromSettings({ discord_chat_ai_api_key: "k", discord_chat_ai_model: "m2" });
  eq(cfg1.configured, true, "có key -> configured=true");
  eq(cfg1.model, "m2", "model theo Setting");

  // Parse mảng dịch: sạch / có rào ```json / có chữ thừa
  eq(JSON.stringify(parseTranslatedArray('["a","b"]', 2)), '["a","b"]', "parse mảng sạch");
  eq(JSON.stringify(parseTranslatedArray('```json\n["a","b"]\n```', 2)), '["a","b"]', "parse mảng có rào code");
  eq(JSON.stringify(parseTranslatedArray('Đây là bản dịch: ["a","b"] xong.', 2)), '["a","b"]', "parse mảng lẫn chữ thừa");
  let threw = false;
  try { parseTranslatedArray('["a"]', 2); } catch { threw = true; }
  ok(threw, "thiếu mục -> throw (không ghi bản dịch lệch)");
  threw = false;
  try { parseTranslatedArray("không có json", 1); } catch { threw = true; }
  ok(threw, "không JSON -> throw");

  // translateMany: thành công giữ thứ tự
  const cfg = { apiKey: "k", model: "m", baseUrl: "https://example.invalid/v1", configured: true };
  const done = await translateMany(["Xin chào", "Tạm biệt"], "en", cfg, geminiFetch(["Hello", "Bye"]));
  eq(JSON.stringify(done), '["Hello","Bye"]', "dịch lô thành công đúng thứ tự");

  // HTTP lỗi -> null từng mục (caller giữ VI), không throw ra ngoài
  const failed = await translateMany(["Xin chào"], "en", cfg, geminiFetch("x", false));
  eq(JSON.stringify(failed), "[null]", "lỗi HTTP -> null (fallback VI)");

  // Model trả sai số lượng ở MỌI cỡ lô (cả khi tách lẻ) -> null
  const wrong = await translateMany(["a", "b"], "en", cfg, geminiFetch(["x", "y", "z"]));
  eq(JSON.stringify(wrong), "[null,null]", "sai số lượng mọi cỡ lô -> null");

  // Lô lớn lỗi (JSON hỏng) nhưng tách nhỏ thì được -> cứu được
  // các chuỗi tốt, chỉ chuỗi lẻ vẫn lỗi mới null (ca Hindi thật).
  const flakyFetch = (async (url: unknown, init: { body: string }) => {
    const req = JSON.parse(init.body) as { messages: { content: string }[] };
    const arr = JSON.parse(req.messages[0].content.split("\n").pop() as string) as string[];
    if (arr.length > 1) {
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: " hỏng json" } }] }) };
    }
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(arr.map((s) => `T:${s}`)) } }] }) };
  }) as unknown as typeof fetch;
  const salvaged = await translateMany(["a", "b", "c"], "hi", cfg, flakyFetch);
  eq(JSON.stringify(salvaged), '["T:a","T:b","T:c"]', "lô lỗi -> tách đôi cứu được từng chuỗi");

  // Chưa cấu hình key -> translateBatch phải từ chối (qua translateMany = null)
  const noCfg = await translateMany(["a"], "en", { ...cfg, configured: false, apiKey: "" });
  eq(JSON.stringify(noCfg), "[null]", "chưa key -> null, không gọi mạng");

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
