/**
 * DỊCH LẠI FAQ LANDING BẰNG PROMPT NGHIÊM (2026-12-02): bản dịch
 * FAQ cũ qua prompt chuẩn còn để chú thích tiếng Việt trong
 * ngoặc ở câu trả lời (vd "(Đơn hàng)", "(Hồ sơ)") vì prompt
 * chuẩn giữ tên riêng. Script này dịch lại TOÀN BỘ câu hỏi +
 * câu trả lời FAQ (entityType "faq") cho đủ 14 ngôn ngữ đích
 * bằng prompt riêng: dịch HẾT cả tên trang/menu/tính năng, cấm
 * để lại tiếng Việt và cấm chú thích tiếng Việt trong ngoặc;
 * chỉ giữ nguyên brand (Puni Store, Discord, SePay, BNT Pay,
 * USDT), mã, URL, email, số. Ghi đè Translation với sourceHash
 * hiện tại. Chạy SAU các lượt translateAll khác để không bị ghi
 * đè ngược bởi prompt chuẩn.
 *   npx tsx scripts/retranslate-faq-strict.ts
 */
import { prisma } from "../src/lib/db";
import { getSettings } from "../src/lib/settings";
import {
  TRANSLATE_TARGET_LANGS, geminiCfgFromSettings, parseTranslatedArray, sourceHash,
  htmlToText, type GeminiCfg, type TranslateItem,
} from "../src/lib/translate";
import { listPuniSupportAdmin } from "../src/lib/puni-store-db";

const LANG_NAME: Record<string, string> = {
  en: "English", zh: "Simplified Chinese", ko: "Korean", ja: "Japanese",
  th: "Thai", id: "Indonesian", ru: "Russian", fil: "Filipino",
  es: "Spanish", fr: "French", de: "German", pt: "Portuguese",
  hi: "Hindi", ar: "Arabic",
};

function strictPrompt(texts: string[], lang: string): string {
  const name = LANG_NAME[lang] || lang;
  return [
    `You are a professional e-commerce translator. Translate each string in the JSON array below from Vietnamese into ${name}.`,
    `STRICT rules:`,
    `- Translate EVERYTHING into ${name}, including the names of pages, menus and features mentioned in the text (for example the account/profile page, the orders page, the savings page, buying, warranty).`,
    `- Do NOT leave any Vietnamese word anywhere and do NOT add Vietnamese glosses or notes in parentheses.`,
    `- Keep unchanged ONLY: brand names (Puni Store, Discord, SePay, BNT Pay, USDT), order codes, URLs, email addresses, numbers and prices.`,
    `- Keep the tone friendly and concise; do not add explanations.`,
    `Return ONLY a JSON array of ${texts.length} strings, same order, nothing else.`,
    JSON.stringify(texts),
  ].join("\n");
}

/** Parse mảng dịch; model thỉnh thoảng dùng ngoặc cong “ ”
 *  làm dấu bao chuỗi (đã gặp ở zh) làm JSON.parse vỡ — khi
 *  parse chuẩn lỗi thì làm sạch ngoặc cong rồi parse lại. */
function parseLoose(raw: string, expected: number): string[] {
  try {
    return parseTranslatedArray(raw, expected);
  } catch {
    const cleaned = raw.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    return parseTranslatedArray(cleaned, expected);
  }
}

async function translateStrict(texts: string[], lang: string, cfg: GeminiCfg): Promise<string[]> {
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(60000),
    headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: "user", content: strictPrompt(texts, lang) }],
      temperature: 0.2,
    }),
  });
  if (!res.ok) throw new Error(`gemini_http_${res.status}`);
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = j.choices?.[0]?.message?.content;
  if (!content) throw new Error("gemini_empty_response");
  return parseLoose(content, texts.length);
}

async function upsert(item: TranslateItem, lang: string, text: string): Promise<void> {
  const hash = sourceHash(item.source);
  await prisma.translation.upsert({
    where: { entityType_entityId_field_lang: { entityType: item.entityType, entityId: item.entityId, field: item.field, lang } },
    create: { entityType: item.entityType, entityId: item.entityId, field: item.field, lang, sourceHash: hash, text },
    update: { sourceHash: hash, text },
  });
}

async function main() {
  const cfg = geminiCfgFromSettings(await getSettings());
  if (!cfg.configured) {
    console.error("⛔ Chưa có key Gemini trong Setting web — không dịch được.");
    process.exit(1);
  }
  const support = await listPuniSupportAdmin();
  const items: TranslateItem[] = [];
  for (const f of support.faqs) {
    const q = (f.question ?? "").trim();
    const a = f.answerHtml ? htmlToText(f.answerHtml).trim() : "";
    if (q) items.push({ entityType: "faq", entityId: String(f.id), field: "question", source: q });
    if (a) items.push({ entityType: "faq", entityId: String(f.id), field: "answerText", source: a });
  }
  const onlyLang = process.argv[2];
  const langs = onlyLang ? TRANSLATE_TARGET_LANGS.filter((l) => l === onlyLang) : TRANSLATE_TARGET_LANGS;
  console.log(`FAQ nguồn: ${support.faqs.length} câu, ${items.length} mục dịch × ${langs.length} ngôn ngữ.`);
  let failed = 0;
  for (const lang of langs) {
    const texts = items.map((i) => i.source);
    const done: (string | null)[] = new Array(texts.length).fill(null);
    for (let s = 0; s < texts.length; s += 40) {
      const slice = texts.slice(s, s + 40);
      try {
        const part = await translateStrict(slice, lang, cfg);
        part.forEach((v, k) => { done[s + k] = v; });
      } catch (e) {
        // Lô lớn lỗi dạng -> thử lại theo lô nhỏ 6 chuỗi.
        console.error(`⚠️ ${lang} lô ${s}: ${e instanceof Error ? e.message : e} — thử lô nhỏ`);
        for (let s2 = s; s2 < s + slice.length; s2 += 6) {
          const small = texts.slice(s2, s2 + 6);
          try {
            const part2 = await translateStrict(small, lang, cfg);
            part2.forEach((v, k) => { done[s2 + k] = v; });
          } catch (e2) {
            console.error(`⚠️ ${lang} lô nhỏ ${s2}: ${e2 instanceof Error ? e2.message : e2}`);
          }
        }
      }
    }
    let ok = 0;
    for (let i = 0; i < items.length; i++) {
      const v = done[i];
      if (v && v.trim()) { await upsert(items[i], lang, v); ok++; }
      else failed++;
    }
    console.log(`✓ ${lang}: ghi ${ok}/${items.length}`);
  }
  console.log(`\nXong. Mục lỗi: ${failed}.`);
  process.exit(failed ? 2 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
