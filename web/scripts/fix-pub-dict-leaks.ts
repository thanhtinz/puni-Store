/**
 * SỬA RÒ RỈ TIẾNG VIỆT MỘT PHẦN TRONG TỪ ĐIỂN PUB (2026-12-02):
 * scripts/translate-pub-dict.ts chỉ dịch lại khoá THIẾU hoặc còn
 * == nguồn VI / == bản EN; một số bản dịch máy CŨ còn sót mảnh
 * tiếng Việt ở giữa câu (vd decorMeta ko/es/hi còn "Hiệu ứng hồ
 * sơ", fDesc ar còn chữ "Việt") thì script đó giữ nguyên. Script
 * này quét mọi giá trị của 13 ngôn ngữ phụ tìm ký tự ĐẶC TRƯNG
 * tiếng Việt (ă/ơ/ư + nguyên âm hai dấu — Pháp/Bồ/Tây không dùng
 * các ký tự này) và dịch lại đúng các khoá đó, vá file
 * i18n-extra.ts theo đúng định dạng của script sinh gốc.
 *   npx tsx scripts/fix-pub-dict-leaks.ts
 */
import { writeFileSync } from "fs";
import { getSettings } from "../src/lib/settings";
import { geminiCfgFromSettings, translateMany } from "../src/lib/translate";
import { PUB_DICT, type PubDict } from "../src/app/pub/i18n";
import { PUB_DICT_EXTRA, type ExtraLang } from "../src/app/pub/i18n-extra";

const EXTRA_LANGS: ExtraLang[] = ["zh", "ko", "ja", "th", "id", "ru", "fil", "es", "fr", "de", "pt", "hi", "ar"];
const OUT_URL = new URL("../src/app/pub/i18n-extra.ts", import.meta.url);
// Ký tự chỉ tiếng Việt mới có: ă ơ ư và nguyên âm mang 2 dấu
// (sắc/huyền + mũ/móc). "VNĐ" là mã tiền tệ giữ nguyên — loại
// khỏi vùng quét trước khi kiểm.
const VN_MARK = /[ăơưắằẳẵặấầẩẫậếềểễệốồổỗộớờởỡợứừửữự]|Việt Nam|Discord Việt/;
// Từ/cụm tiếng Việt đặc trưng chỉ mang dấu đơn (á/à/ạ/í/ó...) —
// các ngôn ngữ khác không dùng các TỪ này (bắt được các khoá
// kiểu "…tại {shop}", "Gói …", "hạn … tháng" lọt lưới ký tự).
const VN_WORDS = /Trang trí|Bộ sưu tập|Không tìm thấy|Tài khoản|Sản phẩm|Đơn hàng|Hồ sơ|Bảo hành|Đăng nhập|Thanh toán|Giao hàng|Đánh giá|Số lượng|Tổng tiền|Liên hệ|Trang chủ|Khách hàng|Chi tiết|Mua ngay|Hết hàng|Chọn gói| tại | của | đang | gói | tháng| hạn | tháng /;

const isLeak = (s: string) => {
  const clean = s.replace(/VNĐ/g, "");
  return VN_MARK.test(clean) || VN_WORDS.test(clean);
};

function leaksOf(dict: PubDict): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(dict)) {
    if (typeof v === "string" && isLeak(v)) out.push(k);
    if (Array.isArray(v)) v.forEach((s, i) => { if (typeof s === "string" && isLeak(s)) out.push(`${k}[${i}]`); });
  }
  return out;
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
}

async function main() {
  const cfg = geminiCfgFromSettings(await getSettings());
  if (!cfg.configured) {
    console.error("⛔ Chưa có key Gemini trong Setting web — không dịch được.");
    process.exit(1);
  }
  const vi = PUB_DICT.vi;
  const out: Record<string, PubDict> = {};
  for (const l of EXTRA_LANGS) out[l] = PUB_DICT_EXTRA[l];
  let totalFixed = 0;

  for (const lang of EXTRA_LANGS) {
    const dict = { ...(PUB_DICT_EXTRA[lang] as unknown as Record<string, unknown>) };
    const strip = [...((PUB_DICT_EXTRA[lang].strip ?? []) as string[])];
    const bad = leaksOf(PUB_DICT_EXTRA[lang]);
    if (!bad.length) { console.log(`✓ ${lang}: sạch`); continue; }
    const texts: string[] = [];
    const slots: { key: string; stripIdx: number | null }[] = [];
    for (const b of bad) {
      const m = b.match(/^(.*)\[(\d+)\]$/);
      if (m) { const arr = vi[m[1] as keyof PubDict] as unknown as string[]; slots.push({ key: m[1], stripIdx: Number(m[2]) }); texts.push(String(arr[Number(m[2])] ?? "")); }
      else { slots.push({ key: b, stripIdx: null }); texts.push(String(vi[b as keyof PubDict] ?? "")); }
    }
    const done = await translateMany(texts, lang, cfg);
    let fixed = 0;
    slots.forEach((s, i) => {
      const v = done[i];
      if (v && v.trim() && !isLeak(v)) {
        if (s.stripIdx != null) strip[s.stripIdx] = v; else dict[s.key] = v;
        fixed++;
      } else {
        console.error(`⚠️ ${lang}.${s.key}: bản dịch lại vẫn lỗi/sót — giữ nguyên để xử lý sau`);
      }
    });
    dict.strip = strip;
    out[lang] = dict as unknown as PubDict;
    totalFixed += fixed;
    writeOut(out);
    console.log(`✓ ${lang}: đã sửa ${fixed}/${bad.length} khoá rò (${bad.join(", ")})`);
  }
  console.log(`\nXong. Tổng khoá đã sửa: ${totalFixed}.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
