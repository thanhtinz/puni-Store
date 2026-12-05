/**
 * DỊCH TỪ ĐIỂN UI PUB 1 LẦN BẰNG AI (Pha 2a — 2026-12-02):
 * dịch PUB_DICT.vi sang 13 ngôn ngữ (zh, ko, ja, th, id, ru, fil,
 * es, fr, de, pt, hi, ar) bằng Gemini (key/model từ Setting web),
 * ghi thành file tĩnh src/app/pub/i18n-extra.ts. Chạy trên server
 * có DATABASE_URL + Setting chứa key Gemini:
 *   npx tsx scripts/translate-pub-dict.ts [--force]
 * - Idempotent: mục nào trong file hiện tại đã khác bản EN giữ chỗ
 *   và khác nguồn VI thì GIỮ NGUYÊN (đã dịch hoặc Tín sửa tay),
 *   chỉ dịch phần còn thiếu; --force dịch lại tất cả.
 * - Bền: mục nào model trả rỗng/lỗi thì DỊCH BỔ SUNG theo lô nhỏ
 *   (8 chuỗi); vẫn thiếu thì lùi về EN cho mục đó + ghi log (không
 *   chặn cả đợt). Ghi file sau TỪNG ngôn ngữ để chết giữa chừng
 *   cũng không mất phần đã xong.
 */
import { writeFileSync } from "fs";
import { getSettings } from "../src/lib/settings";
import { geminiCfgFromSettings, translateMany, type GeminiCfg } from "../src/lib/translate";
import { PUB_DICT, type PubDict } from "../src/app/pub/i18n";
import { PUB_DICT_EXTRA, type ExtraLang } from "../src/app/pub/i18n-extra";

const EXTRA_LANGS: ExtraLang[] = ["zh", "ko", "ja", "th", "id", "ru", "fil", "es", "fr", "de", "pt", "hi", "ar"];
const FORCE = process.argv.includes("--force");
const OUT_URL = new URL("../src/app/pub/i18n-extra.ts", import.meta.url);

/** Dịch danh sách chuỗi; mục null/rỗng được dịch bổ sung theo lô
 *  8; cuối cùng vẫn thiếu -> null (caller lùi EN + log). */
async function translateWithRetry(texts: string[], lang: string, cfg: GeminiCfg): Promise<(string | null)[]> {
  const out = await translateMany(texts, lang, cfg);
  const missingIdx = out.map((v, i) => (v && v.trim() ? -1 : i)).filter((i) => i >= 0);
  if (missingIdx.length) {
    console.log(`… ${lang}: dịch bổ sung ${missingIdx.length} mục theo lô nhỏ`);
    for (let s = 0; s < missingIdx.length; s += 8) {
      const idxs = missingIdx.slice(s, s + 8);
      const redo = await translateMany(idxs.map((i) => texts[i]), lang, cfg);
      idxs.forEach((origIdx, j) => { if (redo[j] && redo[j]!.trim()) out[origIdx] = redo[j]; });
    }
  }
  return out.map((v) => (v && v.trim() ? v : null));
}

function writeOut(out: Record<string, PubDict>) {
  const body = `/**
 * BẢN DỊCH MÁY (AI) của từ điển pub cho các ngôn ngữ ngoài VI/EN —
 * file này do scripts/translate-pub-dict.ts SINH RA (dịch 1 lần
 * bằng Gemini, Tín sửa tay được). Đừng sửa tay phần đầu file.
 */
import type { PubDict } from "./i18n";

export type ExtraLang = "zh" | "ko" | "ja" | "th" | "id" | "ru" | "fil" | "es" | "fr" | "de" | "pt" | "hi" | "ar";

export const PUB_DICT_EXTRA: Record<ExtraLang, PubDict> = ${JSON.stringify(out, null, 2)};
`;
  writeFileSync(OUT_URL, body);
  return body.length;
}

async function main() {
  const cfg = geminiCfgFromSettings(await getSettings());
  if (!cfg.configured) {
    console.error("⛔ Chưa có key Gemini trong Setting web (discord_chat_ai_api_key) — không dịch được.");
    process.exit(1);
  }
  const vi = PUB_DICT.vi;
  const en = PUB_DICT.en;
  const keys = Object.keys(vi).filter((k) => k !== "strip") as (keyof PubDict)[];
  // Khởi tạo từ file hiện tại để ngôn ngữ chưa tới lượt vẫn còn nguyên.
  const out: Record<string, PubDict> = {};
  for (const l of EXTRA_LANGS) out[l] = PUB_DICT_EXTRA[l];
  let failedLangs = 0;

  for (const lang of EXTRA_LANGS) {
    const existing = PUB_DICT_EXTRA[lang] as PubDict;
    const dict = {} as Record<string, unknown>;
    const todoKeys: string[] = [];
    const todoTexts: string[] = [];
    for (const k of keys) {
      const src = String(vi[k]);
      if (src === "") { dict[k] = ""; continue; } // khoá rỗng cố ý (vd heroSubBold) — không dịch, không tính thiếu
      const cur = String(existing[k] ?? "");
      if (!FORCE && cur && cur !== String(en[k]) && cur !== src) {
        dict[k] = cur; // đã dịch/sửa tay -> giữ
      } else {
        todoKeys.push(k);
        todoTexts.push(src);
      }
    }
    const stripTodo: number[] = [];
    const stripOut: string[] = vi.strip.map((s, i) => {
      const cur = existing.strip?.[i] ?? "";
      if (!FORCE && cur && cur !== en.strip[i] && cur !== s) return cur;
      stripTodo.push(i);
      return s;
    });
    const allTexts = [...todoTexts, ...stripTodo.map((i) => vi.strip[i])];
    if (allTexts.length) {
      const done = await translateWithRetry(allTexts, lang, cfg);
      const fellBack: string[] = [];
      todoKeys.forEach((k, idx) => {
        if (done[idx]) dict[k] = done[idx];
        else { dict[k] = String(en[k as keyof PubDict]); fellBack.push(k); }
      });
      stripTodo.forEach((stripIdx, j) => {
        const v = done[todoTexts.length + j];
        stripOut[stripIdx] = v || en.strip[stripIdx];
      });
      if (fellBack.length) {
        failedLangs++;
        console.error(`⚠️ ${lang}: ${fellBack.length} khoá lùi về EN: ${fellBack.join(",")}`);
      }
    }
    dict.strip = stripOut;
    const missing = (Object.keys(vi) as (keyof PubDict)[]).filter((k) => String(vi[k]) !== "" && (dict[k] === undefined || dict[k] === ""));
    if (missing.length) {
      failedLangs++;
      console.error(`⛔ ${lang}: vẫn thiếu ${missing.length} khoá: ${missing.join(",")} — giữ bản cũ của ngôn ngữ này`);
      continue;
    }
    out[lang] = dict as unknown as PubDict;
    const bytes = writeOut(out);
    console.log(`✓ ${lang}: dịch mới ${allTexts.length}, giữ cũ ${keys.length + vi.strip.length - allTexts.length} (file ${bytes} bytes)`);
  }

  console.log(`\nXong. Ngôn ngữ có mục lùi EN/thiếu: ${failedLangs}.`);
  process.exit(failedLangs ? 2 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
