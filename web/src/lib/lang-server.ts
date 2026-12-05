import { cache } from "react";
import { cookies } from "next/headers";
import { getSettings, DEFAULT_SETTINGS } from "./settings";
import { resolveLangConfig, type ResolvedLangConfig } from "./lang-config";
import { tr, trd, formatMoney, CURRENCIES } from "./i18n";
import { vndPerUsd } from "./rates";

/** Ngôn ngữ hiển thị đọc phía SERVER từ cookie smmv2-lang (DisplaySettings ghi đồng thời
 *  vào localStorage + cookie này). Chưa có cookie -> "vi", khớp ngôn ngữ mặc định phía khách. */
export async function getLang(): Promise<string> {
  try {
    return (await cookies()).get("smmv2-lang")?.value || "vi";
  } catch {
    return "vi";
  }
}

export type ServerI18n = {
  lang: string;
  cfg: ResolvedLangConfig;
  /** Dịch khớp chính xác, đã gồm bản dịch tuỳ chỉnh (Admin → Ngôn ngữ). */
  L: (t: string) => string;
  /** Như L nhưng thêm dịch theo mảnh cho dòng ghép có số. */
  Ld: (t: string) => string;
  /** Tiền tệ hiển thị (GĐ3: chỉ còn VND — tiền lõi là VNĐ nguyên). */
  cur: string;
  /** Tỉ giá hiển thị: { VND } khi admin đã đặt tỉ giá SePay, ngược lại rỗng. */
  rates: Record<string, number>;
  /** Định dạng số tiền (VNĐ nguyên) tại lúc render. */
  M: (n: number) => string;
};

/** Tiền tệ hiển thị từ cookie smmv2-cur (DisplaySettings ghi đồng thời
 *  localStorage + cookie). GĐ3: CURRENCIES chỉ còn VND — cookie lạ/cũ
 *  (kể cả "USD" của bản trước) rơi về VND, đơn vị tiền thật của web. */
export async function getCur(): Promise<string> {
  try {
    const v = (await cookies()).get("smmv2-cur")?.value || "";
    return CURRENCIES.some((c) => c.key === v) ? v : "VND";
  } catch {
    return "VND";
  }
}

/** Chọn nội dung admin nhập theo ngôn ngữ hiển thị: lang = en và có bản
 *  tiếng Anh thì dùng bản Anh; còn lại dùng bản gốc (tiếng Việt). */
export function pickLocalized(lang: string, en: string | null | undefined, vi: string | null | undefined): string | null {
  return lang === "en" && en && en.trim() ? en : (vi ?? null);
}

/** Tỉ giá hiển thị: GĐ3 không còn quy đổi hiển thị (tiền lõi là VNĐ);
 *  giữ hàm để chữ ký getServerI18n không đổi — rates.VND vẫn nạp từ
 *  Quản lý tiền tệ cho các nơi còn đọc trực tiếp. */
const loadRates = cache(async (): Promise<Record<string, number>> => {
  const s = await getSettings().catch(() => ({}) as Record<string, string>);
  const vnd = vndPerUsd(s);
  return vnd > 0 ? { VND: vnd } : {};
});

const loadCfg = cache(async (): Promise<ResolvedLangConfig> => {
  const s = await getSettings().catch(() => ({}) as Record<string, string>);
  return resolveLangConfig(s);
});

/** Bộ dịch phía server cho một request.
 *  Ngôn ngữ hiệu lực: cookie của khách nếu còn được bật, ngược lại ngôn ngữ mặc định đã cấu hình. */
export async function getServerI18n(_panelRaw?: string | null): Promise<ServerI18n> {
  const cfg = await loadCfg();
  let cookieLang: string | null = null;
  try {
    cookieLang = (await cookies()).get("smmv2-lang")?.value || null;
  } catch { /* ngoài request */ }
  const lang = cookieLang && cfg.enabled.includes(cookieLang) ? cookieLang : cfg.defaultLang;
  const ov = cfg.overrides[lang];
  const cur = await getCur();
  const rates = await loadRates();
  return {
    lang,
    cfg,
    L: (t: string) => tr(lang, t, ov),
    Ld: (t: string) => trd(lang, t, ov),
    cur,
    rates,
    M: (n: number) => formatMoney(n, cur, lang, rates),
  };
}
