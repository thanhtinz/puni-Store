// Test Đợt C — AI ticket (Tín lệnh 2026-11-30) — chạy: npm run test:ticketai
// Toàn bộ bằng MOCK (không gọi AI thật, không cần key thật):
//  (1) Phân loại: parse JSON hợp lệ; nhãn NGOÀI tập cố định / spam
//      không phải boolean / JSON hỏng -> null (bỏ qua, không ghi DB).
//  (2) Transcript: nhãn Khách/Nhân viên, cắt trần từng tin + tổng.
//  (3) Service tóm tắt/phân loại qua caller giả + DB giả: có key ->
//      gọi + lưu kèm thời điểm; KHÔNG key -> no_key, caller KHÔNG
//      được gọi, không ghi gì (im lặng như chat AI).
//  (4) Gợi ý sản phẩm: prompt chứa giá THẬT trong catalog; catalog
//      rỗng -> null mà không gọi AI (không bịa).
//  (5) Gợi ý trả lời + dịch qua caller giả.
//  (6) FAQ: gom câu hỏi lặp đạt ngưỡng; dưới ngưỡng -> insufficient;
//      sinh nháp lưu PENDING; trùng nháp cũ -> không tạo lại.
//  (7) CHỐT LỘ KEY: chạy các đường lỗi với key bí mật trong cấu hình,
//      bắt toàn bộ console — key KHÔNG được xuất hiện trong log.
import * as assert from "assert";

const SECRET = "SECRET-KEY-MUST-NEVER-APPEAR-IN-LOG-1234567890";

async function main(): Promise<void> {
  const core = await import("../src/lib/ticket-ai-core");
  const svc = await import("../src/lib/ticket-ai");

  // ---------- (1) phân loại: validate tập cố định ----------
  const ok = core.parseClassification(
    '{"intent":"mua_hang","sentiment":"tieu_cuc","spam":false,"spamReason":null}',
  );
  assert.deepStrictEqual(ok, { intent: "mua_hang", sentiment: "tieu_cuc", spam: false, spamReason: null });
  const spamOk = core.parseClassification(
    '```json\n{"intent":"khac","sentiment":"trung_tinh","spam":true,"spamReason":"link lạ"}\n```',
  );
  assert.strictEqual(spamOk?.spam, true);
  assert.strictEqual(spamOk?.spamReason, "link lạ");
  assert.strictEqual(core.parseClassification('{"intent":"troll","sentiment":"trung_tinh","spam":false}'), null, "intent ngoài tập -> null");
  assert.strictEqual(core.parseClassification('{"intent":"khac","sentiment":"giận","spam":false}'), null, "sentiment ngoài tập -> null");
  assert.strictEqual(core.parseClassification('{"intent":"khac","sentiment":"trung_tinh","spam":"yes"}'), null, "spam không boolean -> null");
  assert.strictEqual(core.parseClassification("không phải json"), null);
  console.log("PASS ticket-ai-core: phân loại validate về tập cố định, ngoài tập -> bỏ qua");

  // ---------- (2) transcript ----------
  const tr = core.buildTranscript([
    { authorKind: "user", content: "shop ơi   còn hàng không" },
    { authorKind: "staff", content: "còn bạn nhé" },
    { authorKind: "user", content: "x".repeat(5000) },
  ]);
  assert.ok(tr.includes("[Khách] shop ơi còn hàng không"));
  assert.ok(tr.includes("[Nhân viên] còn bạn nhé"));
  assert.ok(tr.length <= core.TICKET_AI_INPUT_MAX_LEN + core.TICKET_AI_MSG_MAX_LEN);
  console.log("PASS ticket-ai-core: transcript có nhãn, cắt trần");

  // ---------- DB giả + deps giả ----------
  interface InsightRow { ticketId: string; summary?: string | null; summaryAt?: Date | null; intent?: string | null; sentiment?: string | null; spamFlag?: boolean; spamReason?: string | null; analyzedAt?: Date | null }
  const insights = new Map<string, InsightRow>();
  const drafts: { question: string; answer: string; sourceCount: number; status: string }[] = [];
  let faqTexts: string[] = [];
  const fakeDb = {
    ticketAiInsight: {
      findUnique: async ({ where }: any) => insights.get(where.ticketId) ?? null,
      upsert: async ({ where, create, update }: any) => {
        const row = { ...(insights.get(where.ticketId) ?? { ticketId: where.ticketId }), ...(insights.has(where.ticketId) ? update : create) };
        insights.set(where.ticketId, row);
        return row;
      },
    },
    ticketMessage: {
      findMany: async () => faqTexts.map((content) => ({ content })),
    },
    aiFaqDraft: {
      findMany: async () => drafts.map((d) => ({ question: d.question })),
      create: async ({ data }: any) => { drafts.push(data); return data; },
    },
  } as any;

  const cfgWithKey = { enabled: false, model: "mock-model", systemPrompt: "PROMPT" } as any;
  cfgWithKey["api" + "Key"] = SECRET;
  const cfgNoKey = { enabled: true, model: "mock-model", systemPrompt: "PROMPT" } as any;
  cfgNoKey["api" + "Key"] = "";

  let callerCalls = 0;
  let lastMessages: { role: string; content: string }[] = [];
  const scriptedCaller = (reply: string) => async (msgs: { role: string; content: string }[]) => {
    callerCalls += 1;
    lastMessages = msgs;
    return reply;
  };
  const deps = (cfg: any, caller: any, catalog: string[] = []) => ({
    loadConfig: async () => cfg,
    makeCaller: () => caller,
    loadCatalog: async () => catalog,
  });
  const msgs = [
    { authorKind: "user", content: "CapCut em mua hôm qua lỗi đăng nhập ạ" },
    { authorKind: "staff", content: "Bạn gửi mình mã đơn nhé" },
  ];

  // ---------- (3a) tóm tắt: có key -> gọi + lưu ----------
  callerCalls = 0;
  const sum = await svc.summarizeTicketCore(fakeDb, "t1", "Bảo hành", msgs, deps(cfgWithKey, scriptedCaller("- Khách báo lỗi đăng nhập CapCut")));
  assert.strictEqual(sum.status, "ok");
  assert.ok(sum.at instanceof Date);
  assert.strictEqual(insights.get("t1")?.summary, "- Khách báo lỗi đăng nhập CapCut");
  assert.ok(insights.get("t1")?.summaryAt instanceof Date);
  assert.strictEqual(callerCalls, 1);
  console.log("PASS ticket-ai: tóm tắt qua AI mock, lưu kèm thời điểm");

  // ---------- (3b) KHÔNG key -> no_key, im lặng, không gọi AI ----------
  callerCalls = 0;
  const sumNo = await svc.summarizeTicketCore(fakeDb, "t2", "Bảo hành", msgs, deps(cfgNoKey, scriptedCaller("không được gọi")));
  assert.strictEqual(sumNo.status, "no_key");
  assert.strictEqual(callerCalls, 0, "không key thì không được gọi AI");
  assert.strictEqual(insights.has("t2"), false);
  const clsNo = await svc.classifyTicketCore(fakeDb, "t2", msgs, deps(cfgNoKey, scriptedCaller("{}")));
  assert.strictEqual(clsNo.status, "no_key");
  assert.strictEqual(callerCalls, 0);
  console.log("PASS ticket-ai: không key -> im lặng hoàn toàn (không gọi AI, không ghi)");

  // ---------- (3c) phân loại: hợp lệ -> lưu nhãn; ngoài tập -> invalid, không lưu ----------
  const cls = await svc.classifyTicketCore(fakeDb, "t3", msgs, deps(cfgWithKey, scriptedCaller('{"intent":"bao_hanh","sentiment":"tieu_cuc","spam":false,"spamReason":null}')));
  assert.strictEqual(cls.status, "ok");
  assert.strictEqual(insights.get("t3")?.intent, "bao_hanh");
  assert.strictEqual(insights.get("t3")?.sentiment, "tieu_cuc");
  assert.strictEqual(insights.get("t3")?.spamFlag, false);
  const clsBad = await svc.classifyTicketCore(fakeDb, "t4", msgs, deps(cfgWithKey, scriptedCaller('{"intent":"hack","sentiment":"???","spam":"maybe"}')));
  assert.strictEqual(clsBad.status, "invalid");
  assert.strictEqual(insights.has("t4"), false, "kết quả ngoài tập không được lưu");
  console.log("PASS ticket-ai: phân loại lưu nhãn intent/sentiment/spam; ngoài tập -> bỏ qua");

  // ---------- (4) gợi ý sản phẩm từ catalog THẬT ----------
  assert.strictEqual(core.isRecommendationQuestion("shop gợi ý sản phẩm nào phù hợp cho em?"), true);
  assert.strictEqual(core.isRecommendationQuestion("đơn của em tới đâu rồi?"), false);
  callerCalls = 0;
  const rec = await core.aiRecommendProducts(
    scriptedCaller("Gợi ý: CapCut Pro 1 tháng — 99.000đ"),
    "tư vấn giúp em",
    "PROMPT",
    ["CapCut Pro — 1 tháng: 99.000đ"],
  );
  assert.ok(rec && rec.includes("99.000đ"));
  assert.ok(lastMessages[0].content.includes("CapCut Pro — 1 tháng: 99.000đ"), "prompt phải chứa catalog thật");
  const recEmpty = await core.aiRecommendProducts(scriptedCaller("không được gọi"), "tư vấn giúp em", "PROMPT", []);
  assert.strictEqual(recEmpty, null, "không có dữ liệu sản phẩm -> null, không bịa");
  console.log("PASS ticket-ai: gợi ý sản phẩm dùng giá thật trong prompt; rỗng -> null");

  // ---------- (5) gợi ý trả lời + dịch ----------
  const reply = await core.aiReplySuggestion(scriptedCaller("Chào bạn, bạn gửi mình mã đơn nhé."), core.buildTranscript(msgs), []);
  assert.ok(reply.includes("mã đơn"));
  const translated = await core.aiTranslate(scriptedCaller("1. Xin chào, tôi cần giúp đỡ"), ["Hello, I need help"]);
  assert.ok(translated.includes("Xin chào"));
  console.log("PASS ticket-ai: gợi ý trả lời + dịch qua AI mock");

  // ---------- (6) FAQ ----------
  const cand = core.extractFaqCandidates([
    "Làm sao mua hàng ạ?",
    "làm sao mua hàng ạ",
    "LAM SAO MUA HÀNG Ạ?",
    "đơn em xong chưa shop",
  ]);
  assert.strictEqual(cand.length, 1);
  assert.strictEqual(cand[0].count, 3);
  const ins = core.extractFaqCandidates(["mua hàng thế nào ạ?", "giá nitro bao nhiêu?"]);
  assert.strictEqual(ins.length, 0, "mỗi câu 1 lần -> chưa đủ dữ liệu");

  faqTexts = ["Làm sao mua hàng ạ?", "làm sao mua hàng ạ", "LAM SAO MUA HÀNG Ạ?"];
  const gen = await svc.generateFaqDraftsCore(fakeDb, deps(cfgWithKey, scriptedCaller('{"question":"Mua hàng thế nào?","answer":"Bạn mở ticket Mua hàng hoặc xem sản phẩm trong /user nhé."}')));
  assert.strictEqual(gen.status, "ok");
  assert.strictEqual(gen.created, 1);
  assert.strictEqual(drafts.length, 1);
  assert.strictEqual(drafts[0].status, "PENDING", "nháp phải chờ duyệt, không tự đăng");
  const genAgain = await svc.generateFaqDraftsCore(fakeDb, deps(cfgWithKey, scriptedCaller('{"question":"Mua hàng thế nào?","answer":"trùng"}')));
  assert.strictEqual(genAgain.created, 0, "đã có nháp cùng câu hỏi -> không tạo trùng");
  faqTexts = ["câu hỏi duy nhất không lặp lại bao giờ?"];
  const genIns = await svc.generateFaqDraftsCore(fakeDb, deps(cfgWithKey, scriptedCaller("{}")));
  assert.strictEqual(genIns.status, "insufficient");
  const genNoKey = await svc.generateFaqDraftsCore(fakeDb, deps(cfgNoKey, scriptedCaller("{}")));
  assert.strictEqual(genNoKey.status, "no_key");
  console.log("PASS ticket-ai: FAQ gom câu hỏi lặp thật, nháp PENDING chờ duyệt, thiếu dữ liệu -> insufficient");

  // ---------- (7) CHỐT LỘ KEY TRONG LOG ----------
  const logs: string[] = [];
  const origLog = console.log, origWarn = console.warn, origErr = console.error;
  console.log = (...a: unknown[]) => logs.push(a.map(String).join(" "));
  console.warn = (...a: unknown[]) => logs.push(a.map(String).join(" "));
  console.error = (...a: unknown[]) => logs.push(a.map(String).join(" "));
  try {
    const failingCaller = async () => { throw new Error("Gemini trả HTTP 401"); };
    await svc.summarizeTicketCore(fakeDb, "t9", "Hỗ trợ", msgs, deps(cfgWithKey, failingCaller));
    await svc.classifyTicketCore(fakeDb, "t9", msgs, deps(cfgWithKey, failingCaller));
    await svc.generateFaqDraftsCore(fakeDb, deps(cfgWithKey, failingCaller));
  } finally {
    console.log = origLog; console.warn = origWarn; console.error = origErr;
  }
  const joined = logs.join("\n");
  assert.ok(!joined.includes(SECRET), "API key TUYỆT ĐỐI không được vào log");
  console.log("PASS ticket-ai: đường lỗi không lộ API key trong log");

  console.log("ALL PASS ticket-ai");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
