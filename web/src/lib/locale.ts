/**
 * LOCALE CỦA KHÁCH WEB — lựa chọn ngôn ngữ + tiền tệ hiển thị lưu
 * ở cookie `puni_lang` / `puni_currency` (client đặt khi đổi ở bộ
 * chọn; server đọc để render đúng ngay từ đầu). Mặc định: vi + VND
 * (giá gốc của shop). Giá trị lạ trong cookie -> lùi về mặc định.
 */
import { cookies } from "next/headers";
import { isPubLang, LANG_COOKIE, CURRENCY_COOKIE, type Lang } from "@/app/pub/i18n";
import { isCurrencyCode, type CurrencyCode } from "./money";

export { LANG_COOKIE, CURRENCY_COOKIE };

export interface PubLocale {
  lang: Lang;
  currency: CurrencyCode;
}

export async function getPubLocale(): Promise<PubLocale> {
  try {
    const jar = await cookies();
    const lang = jar.get(LANG_COOKIE)?.value;
    const currency = jar.get(CURRENCY_COOKIE)?.value;
    return {
      lang: isPubLang(lang) ? lang : "vi",
      currency: isCurrencyCode(currency) ? currency : "VND",
    };
  } catch {
    return { lang: "vi", currency: "VND" };
  }
}
