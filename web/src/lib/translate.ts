/**
 * AI DỊCH 1 LẦN — nội dung động của shop (tên/mô tả sản phẩm +
 * gói, gói Boost, bộ sưu tập + TOÀN BỘ món decor, FAQ) được dịch
 * bằng Gemini ĐÚNG 1 LẦN rồi lưu vào bảng Translation (web DB).
 * Lần sau đọc thẳng bản lưu — không tốn token lại. Nguồn chủ yếu
 * là tiếng Việt; riêng tên/tagline decor nguồn là tiếng Anh —
 * prompt tự nhận diện ngôn ngữ nguồn từng chuỗi.
 *
 * Luật bất biến:
 * - sourceHash = hash của nội dung VI gốc tại lúc dịch. Nội dung
 *   đổi -> hash đổi -> mục đó tự vào hàng chờ dịch lại; hash khớp
 *   thì KHÔNG BAO GIỜ dịch lại.
 * - Dịch lỗi/thiếu key -> hiển thị VI gốc + ghi log, không chặn
 *   trang, không ghi bản dịch rỗng vào DB.
 * - Đọc thiếu bản dịch -> trả VI ngay + xếp hàng dịch nền
 *   (fire-and-forget, khử trùng theo khoá) để lần đọc sau có.
 * - Gọi Gemini theo LÔ (tối đa 40 chuỗi/request), JSON mảng vào ->
 *   JSON mảng ra, kiểm đủ số lượng + đúng thứ tự mới ghi.
 */
import * as crypto from "crypto";
import { prisma } from "./db";
import { getSettings } from "./settings";
import type { Lang } from "@/app/pub/i18n";

/** Ngôn ngữ đích của hệ dịch (mọi ngôn ngữ hiển thị trừ VI gốc). */
export const TRANSLATE_TARGET_LANGS: Lang[] = [
  "en", "zh", "ko", "ja", "th", "id", "ru", "fil", "es", "fr", "de", "pt", "hi", "ar",
];

const LANG_NAME: Record<string, string> = {
  vi: "Vietnamese",
  en: "English", zh: "Simplified Chinese", ko: "Korean", ja: "Japanese",
  th: "Thai", id: "Indonesian", ru: "Russian", fil: "Filipino",
  es: "Spanish", fr: "French", de: "German", pt: "Portuguese",
  hi: "Hindi", ar: "Arabic",
};

export interface TranslateItem {
  entityType: string;
  entityId: string;
  field: string;
  source: string;
}

const keyOf = (i: TranslateItem, lang: string) => `${i.entityType}|${i.entityId}|${i.field}|${lang}`;

export function sourceHash(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 32);
}

/* ---------------- Gemini ---------------- */

export interface GeminiCfg { apiKey: string; model: string; baseUrl: string; configured: boolean }

export function geminiCfgFromSettings(s: Record<string, string>): GeminiCfg {
  const apiKey = (s.discord_chat_ai_api_key || "").trim();
  const model = (s.discord_chat_ai_model || "").trim() || "gemini-2.5-flash";
  const baseUrl = ((s.discord_chat_ai_base_url || "").trim() || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/+$/, "");
  return { apiKey, model, baseUrl, configured: !!apiKey };
}

/** Tách JSON mảng chuỗi từ câu trả lời của model (chịu được rào
 *  ```json và chữ thừa quanh mảng). Sai dạng -> throw. */
export function parseTranslatedArray(raw: string, expected: number): string[] {
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start < 0 || end <= start) throw new Error("translate_no_json_array");
  const arr = JSON.parse(raw.slice(start, end + 1)) as unknown;
  if (!Array.isArray(arr) || arr.length !== expected) throw new Error("translate_count_mismatch");
  return arr.map((x) => {
    if (typeof x !== "string") throw new Error("translate_non_string_item");
    return x;
  });
}

const BATCH = 40;

export function buildTranslatePrompt(texts: string[], lang: string): string {
  const name = LANG_NAME[lang] || lang;
  return [
    `You are a professional e-commerce translator. Translate each string in the JSON array below into ${name}. The source strings may be in Vietnamese or English (e.g. Discord decor product names come from an English source) — detect the source language of each string yourself and translate accordingly. If a string is already in ${name}, return it unchanged.`,
    `Rules: keep brand names unchanged (Puni Store, Discord, CapCut, Nitro, SePay, Boltcoin, USDT, Premium, Boost) and keep well-known franchise/character names in their official form; keep numbers, prices and codes unchanged; keep the tone friendly and concise; do not add explanations. IMPORTANT: in product titles and taglines, translate the generic descriptive words into ${name} (e.g. "Avatar Decoration", "Nameplate", "Profile Effect", "Frame", "Bundle" are generic category words and MUST be translated) — keep unchanged ONLY true proper names (franchise, character and brand names). Never return a full string untranslated when it contains generic descriptive words.`,
    `Return ONLY a JSON array of ${texts.length} strings, same order, nothing else.`,
    JSON.stringify(texts),
  ].join("\n");
}

/** Dịch 1 lô chuỗi sang `lang` bằng Gemini (chat completions
 *  tương thích OpenAI). Lỗi bất kỳ -> throw (caller lùi về VI). */
export async function translateBatch(
  texts: string[],
  lang: string,
  cfg: GeminiCfg,
  fetchFn: typeof fetch = fetch,
): Promise<string[]> {
  if (!cfg.configured) throw new Error("gemini_not_configured");
  const res = await fetchFn(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(60000),
    headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: "user", content: buildTranslatePrompt(texts, lang) }],
      temperature: 0.2,
    }),
  });
  if (!res.ok) throw new Error(`gemini_http_${res.status}`);
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = j.choices?.[0]?.message?.content;
  if (!content) throw new Error("gemini_empty_response");
  return parseTranslatedArray(content, texts.length);
}

/** Dịch nhiều chuỗi (tự chia lô 40). Trả mảng cùng thứ tự; lô nào
 *  lỗi thì phần tử của lô đó = null (caller giữ VI cho mục đó).
 *  onBatchDone (tuỳ chọn): gọi sau mỗi lô với TỔNG số chuỗi đã
 *  xử lý trong lần gọi này — dùng cho thanh tiến trình job dịch
 *  toàn bộ (lib/dash-jobs); hàng chờ nền không truyền. */
/** Dịch 1 đoạn, lỗi thì TỰ TÁCH ĐÔI thử lại tới từng chuỗi lẻ:
 *  1 chuỗi khiến Gemini trả JSON hỏng (đã gặp thật ở tiếng Hindi
 *  2026-12-02: cả lô 40 chuỗi mất trắng vì 1 chuỗi) chỉ được làm
 *  mất chính nó, không kéo cả lô. Mỗi lần thử lại là 1 request
 *  riêng có kiểm số lượng riêng nên không lệch thứ tự. */
async function translateSliceResilient(
  slice: string[],
  lang: string,
  cfg: GeminiCfg,
  fetchFn: typeof fetch,
): Promise<(string | null)[]> {
  try {
    return await translateBatch(slice, lang, cfg, fetchFn);
  } catch (e) {
    if (slice.length <= 1) {
      console.error(`[translate] batch lang=${lang} size=${slice.length} failed:`, e instanceof Error ? e.message : e);
      return slice.map(() => null);
    }
    const mid = Math.ceil(slice.length / 2);
    const left = await translateSliceResilient(slice.slice(0, mid), lang, cfg, fetchFn);
    const right = await translateSliceResilient(slice.slice(mid), lang, cfg, fetchFn);
    return [...left, ...right];
  }
}

export async function translateMany(
  texts: string[],
  lang: string,
  cfg: GeminiCfg,
  fetchFn: typeof fetch = fetch,
  onBatchDone?: (doneCount: number) => void | Promise<void>,
): Promise<(string | null)[]> {
  const out: (string | null)[] = new Array(texts.length).fill(null);
  for (let i = 0; i < texts.length; i += BATCH) {
    const slice = texts.slice(i, i + BATCH);
    const done = await translateSliceResilient(slice, lang, cfg, fetchFn);
    done.forEach((v, k) => { out[i + k] = v; });
    if (onBatchDone) await onBatchDone(Math.min(i + BATCH, texts.length));
  }
  return out;
}

/* ---------------- Kho lưu (bảng Translation) ---------------- */

async function storedMap(items: TranslateItem[], lang: Lang): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!items.length) return map;
  const rows = await prisma.translation.findMany({
    where: {
      lang,
      OR: items.map((i) => ({ entityType: i.entityType, entityId: i.entityId, field: i.field })),
    },
    select: { entityType: true, entityId: true, field: true, sourceHash: true, text: true },
  });
  const byKey = new Map(rows.map((r) => [`${r.entityType}|${r.entityId}|${r.field}`, r]));
  for (const i of items) {
    const r = byKey.get(keyOf(i, lang).replace(`|${lang}`, ""));
    if (r && r.sourceHash === sourceHash(i.source) && r.text.trim()) {
      map.set(keyOf(i, lang), r.text);
    }
  }
  return map;
}

async function upsertOne(item: TranslateItem, lang: Lang, text: string): Promise<void> {
  const hash = sourceHash(item.source);
  await prisma.translation.upsert({
    where: {
      entityType_entityId_field_lang: {
        entityType: item.entityType, entityId: item.entityId, field: item.field, lang,
      },
    },
    create: { entityType: item.entityType, entityId: item.entityId, field: item.field, lang, sourceHash: hash, text },
    update: { sourceHash: hash, text },
  });
}

/* Hàng chờ dịch nền: khử trùng theo khoá để 100 request cùng
 * thiếu một mục cũng chỉ dịch 1 lần. */
const inflight = new Set<string>();

export function queueTranslations(items: TranslateItem[], lang: Lang): void {
  const todo = items.filter((i) => {
    const k = keyOf(i, lang);
    if (inflight.has(k) || !i.source.trim()) return false;
    inflight.add(k);
    return true;
  });
  if (!todo.length) return;
  void (async () => {
    try {
      const cfg = geminiCfgFromSettings(await getSettings());
      if (!cfg.configured) return;
      const done = await translateMany(todo.map((i) => i.source), lang, cfg);
      for (let k = 0; k < todo.length; k++) {
        const text = done[k];
        if (text && text.trim()) {
          await upsertOne(todo[k], lang, text).catch(() => {});
        }
      }
    } catch (e) {
      console.error("[translate] queue failed:", e instanceof Error ? e.message : e);
    } finally {
      for (const i of todo) inflight.delete(keyOf(i, lang));
    }
  })();
}

/**
 * Lấy bản dịch cho 1 lô mục theo `lang` — TRÁI TIM của hệ:
 * trả Map key->text; mục chưa có/stale-hash -> text = nguồn VI
 * (fallback) + tự xếp hàng dịch nền cho lần đọc sau.
 */
export async function localizeItems(items: TranslateItem[], lang: Lang): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const clean = items.filter((i) => i.source && i.source.trim());
  for (const i of clean) out.set(keyOf(i, lang), i.source);
  if (!clean.length) return out;
  if (lang === "vi") {
    /* VI là ngôn ngữ nguồn của hầu hết nội dung (nguồn đã là
     * tiếng Việt -> trả thẳng). NGOẠI LỆ: decor (decorProduct /
     * decorCollection / decorVariant) có nguồn TIẾNG ANH
     * (SubSavr/Discord) — hàng Translation lang=vi của nhóm này
     * chứa TÊN TIẾNG VIỆT hiển thị, phải tra như mọi ngôn ngữ
     * khác; không tra thì khách VI thấy nguyên tên Anh. Không
     * xếp hàng dịch nền cho vi (bản VI của decor được nạp bằng
     * tool riêng: sync-discord-names + fill-decor-vi). */
    const foreign = clean.filter((i) => i.entityType.startsWith("decor"));
    if (foreign.length) {
      try {
        const stored = await storedMap(foreign, lang);
        for (const i of foreign) {
          const hit = stored.get(keyOf(i, lang));
          if (hit) out.set(keyOf(i, lang), hit);
        }
      } catch (e) {
        console.error("[translate] localizeItems vi read failed:", e instanceof Error ? e.message : e);
      }
    }
    return out;
  }
  try {
    const stored = await storedMap(clean, lang);
    const missing: TranslateItem[] = [];
    for (const i of clean) {
      const hit = stored.get(keyOf(i, lang));
      if (hit) out.set(keyOf(i, lang), hit);
      else missing.push(i);
    }
    if (missing.length) queueTranslations(missing, lang);
  } catch (e) {
    console.error("[translate] localizeItems read failed:", e instanceof Error ? e.message : e);
  }
  return out;
}

/** Dịch 1 chuỗi đơn lẻ (tiện cho bề mặt nhỏ). */
export async function localizeOne(item: TranslateItem, lang: Lang): Promise<string> {
  const m = await localizeItems([item], lang);
  return m.get(keyOf(item, lang)) ?? item.source;
}

export function trKey(entityType: string, entityId: string, field: string, lang: string): string {
  return `${entityType}|${entityId}|${field}|${lang}`;
}

/* ---------------- Dịch tất cả (admin) ---------------- */

/** Bỏ thẻ HTML -> text thuần (cùng luật trang pub dùng cho FAQ). */
export function htmlToText(html: string): string {
  return html
    .replace(/<\/(p|li|h\d|div)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Quét MỌI nguồn nội dung động đang hiển thị cho khách. */
export async function collectTranslatableItems(): Promise<TranslateItem[]> {
  const items: TranslateItem[] = [];
  const push = (entityType: string, entityId: string | number, field: string, source: string | null | undefined) => {
    const s = (source ?? "").trim();
    if (s) items.push({ entityType, entityId: String(entityId), field, source: s });
  };
  // Catalog HỢP NHẤT (DB web): danh mục + sản phẩm + gói
  try {
    const { listShopCatalog } = await import("./shop-catalog");
    const cat = await listShopCatalog();
    for (const c of cat.categories) push("category", c.id, "name", c.name);
    for (const p of cat.products) {
      push("product", p.id, "name", p.name);
      push("product", p.id, "description", p.description);
    }
    for (const v of cat.variants) push("variant", v.id, "name", v.name);
  } catch (e) { console.error("[translate] collect catalog failed:", e instanceof Error ? e.message : e); }
  // Gói Boost (web DB)
  try {
    const pkgs = await prisma.puniBoostPackage.findMany({ select: { id: true, name: true } });
    for (const b of pkgs) push("boostPackage", b.id, "name", b.name);
  } catch (e) { console.error("[translate] collect boost failed:", e instanceof Error ? e.message : e); }
  // Decor: bộ sưu tập + TOÀN BỘ món đang bán + gói của món (web
  // DB). Tín lệnh 2026-12-02 21:00: tên + nội dung sản phẩm cũng
  // dịch LUÔN, phủ hết — không để dịch lười theo lần đọc nữa.
  // Phạm vi khớp ĐÚNG những gì các bề mặt hiển thị
  // (listWebDecorProducts/TryOn): sản phẩm active + có provider +
  // thuộc bộ đang bật + có ≥1 gói active giá > 0. Tên/tagline
  // nguồn là TIẾNG ANH — prompt tự nhận diện ngôn ngữ nguồn.
  try {
    const { listActivityDecorCollections } = await import("./activity-admin");
    const cols = await listActivityDecorCollections();
    for (const c of cols) push("decorCollection", c.id, "name", c.name);
    const colIds = cols.map((c) => c.id);
    if (colIds.length) {
      const products = await prisma.premiumProduct.findMany({
        where: { active: true, providerId: { not: null }, categoryId: { in: colIds } },
        select: {
          id: true, name: true, tagline: true,
          variants: {
            where: { active: true, price: { gt: 0 } },
            select: { id: true, name: true },
          },
        },
      });
      for (const p of products) {
        if (!p.variants.length) continue;
        push("decorProduct", p.id, "name", p.name);
        push("decorProduct", p.id, "tagline", p.tagline);
        for (const v of p.variants) push("decorVariant", v.id, "name", v.name);
      }
    }
  } catch (e) { console.error("[translate] collect decor failed:", e instanceof Error ? e.message : e); }
  // FAQ hỗ trợ (puni_store)
  try {
    const { listPuniSupportAdmin } = await import("./puni-store-db");
    const support = await listPuniSupportAdmin();
    for (const f of support.faqs) {
      push("faq", f.id, "question", f.question);
      push("faq", f.id, "answerText", f.answerHtml ? htmlToText(f.answerHtml) : "");
    }
  } catch (e) { console.error("[translate] collect faq failed:", e instanceof Error ? e.message : e); }
  return items;
}

export interface TranslateAllResult {
  items: number;
  perLang: Record<string, { translated: number; already: number; failed: number }>;
  configured: boolean;
}

export interface TranslateProgress {
  /** Số đơn vị (mục × ngôn ngữ) đã xử lý xong (có sẵn + mới dịch + lỗi). */
  processed: number;
  /** Tổng đơn vị = số mục nguồn × số ngôn ngữ đích. */
  total: number;
  message: string;
}

/** Dịch toàn bộ nội dung còn thiếu/stale cho MỌI ngôn ngữ đích —
 *  idempotent theo hash: chạy lại khi không có gì đổi = 0 lần gọi
 *  AI. onProgress (tuỳ chọn): báo mốc theo từng ngôn ngữ + từng
 *  lô dịch cho thanh tiến trình job nền (lib/dash-jobs) — nút
 *  admin chạy qua job, KHÔNG còn chạy đồng bộ chờ trang nữa. */
export async function translateAllContent(
  langs: Lang[] = TRANSLATE_TARGET_LANGS,
  opts?: { onProgress?: (p: TranslateProgress) => void | Promise<void> },
): Promise<TranslateAllResult> {
  const cfg = geminiCfgFromSettings(await getSettings());
  const items = await collectTranslatableItems();
  const result: TranslateAllResult = { items: items.length, perLang: {}, configured: cfg.configured };
  if (!cfg.configured) return result;
  const total = items.length * langs.length;
  let processed = 0;
  const report = async (message: string) => {
    if (opts?.onProgress) await opts.onProgress({ processed, total, message });
  };
  for (let li = 0; li < langs.length; li++) {
    const lang = langs[li];
    const langLabel = `ngôn ngữ ${li + 1}/${langs.length} (${LANG_NAME[lang] || lang})`;
    await report(`Đang kiểm tra bản dịch ${langLabel}…`);
    const stored = await storedMap(items, lang).catch(() => new Map<string, string>());
    const missing = items.filter((i) => !stored.has(keyOf(i, lang)));
    const stats = { translated: 0, already: items.length - missing.length, failed: 0 };
    processed += stats.already;
    await report(`Đang dịch ${langLabel}: còn ${missing.length} mục cần dịch…`);
    if (missing.length) {
      /* Khử trùng theo NỘI DUNG NGUỒN trong 1 ngôn ngữ: nhiều
       * thực thể dùng chung 1 chuỗi (tên món decor = tên gói của
       * nó; tagline lặp theo bộ) — chỉ gọi AI 1 lần cho mỗi chuỗi
       * duy nhất rồi ghi cho mọi thực thể dùng chuỗi đó. */
      const bySource = new Map<string, TranslateItem[]>();
      for (const i of missing) {
        const arr = bySource.get(i.source) || [];
        arr.push(i);
        bySource.set(i.source, arr);
      }
      const uniques = [...bySource.keys()];
      const weights = uniques.map((s) => bySource.get(s)!.length);
      const base = processed;
      const done = await translateMany(uniques, lang, cfg, fetch, async (doneUniques) => {
        let covered = 0;
        for (let u = 0; u < doneUniques && u < weights.length; u++) covered += weights[u];
        processed = base + covered;
        await report(`Đang dịch ${langLabel}: ${covered}/${missing.length} mục…`);
      });
      processed = base + missing.length;
      for (let u = 0; u < uniques.length; u++) {
        const text = done[u];
        const targets = bySource.get(uniques[u])!;
        if (text && text.trim()) {
          for (const it of targets) {
            await upsertOne(it, lang, text).then(() => { stats.translated++; }).catch(() => { stats.failed++; });
          }
        } else stats.failed += targets.length;
      }
    }
    result.perLang[lang] = stats;
    await report(`Đã xong ${langLabel}.`);
  }
  return result;
}

/** Số liệu phủ sóng cho trang admin: tổng mục nguồn + số bản
 *  dịch đang khớp hash hiện tại theo từng ngôn ngữ. */
export async function translationCoverage(): Promise<{ items: number; perLang: Record<string, number> }> {
  const items = await collectTranslatableItems();
  const perLang: Record<string, number> = {};
  for (const lang of TRANSLATE_TARGET_LANGS) {
    const stored = await storedMap(items, lang).catch(() => new Map<string, string>());
    perLang[lang] = stored.size;
  }
  return { items: items.length, perLang };
}
