import { getSettings } from "./settings";

/** MỤC SHOW THEO DANH MỤC ở trang chủ (Tín lệnh 2026-12-04
 *  14:18): quản trị tạo NHIỀU mục — mỗi mục chọn 1 danh mục
 *  catalog bot + đặt title tuỳ ý; trang chủ hiện mục đó với
 *  các sản phẩm thuộc danh mục đã chọn, nằm dưới mục Nổi bật.
 *  Quản trị ở /tinklh/home-sections (cạnh Banner). Lưu ở
 *  Setting `home_cat_sections` dạng JSON (cùng họ
 *  home_banners/home_pins — không cần migration). */
export type HomeCatSection = {
  id: string;
  /** id danh mục của CATALOG HỢP NHẤT (PremiumCategory ở DB
   *  web, id số Int) — lưu dạng CHUỖI nguyên vẹn của id đó;
   *  trang chủ so khớp String(categoryId) của sản phẩm. */
  categoryId: string;
  title: string;
  sort: number;
  active: boolean;
};

export const HOME_SECTIONS_KEY = "home_cat_sections";
export const MAX_HOME_SECTIONS = 12;

export function parseHomeSections(raw: string | null | undefined): HomeCatSection[] {
  if (!raw) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  const out: HomeCatSection[] = [];
  for (const it of arr.slice(0, MAX_HOME_SECTIONS)) {
    if (!it || typeof it !== "object") continue;
    const r = it as Record<string, unknown>;
    /* categoryId giữ CHUỖI nguyên vẹn (cuid). Dữ liệu cũ lưu
     * sai kiểu số (do bản form ép Number trước đây) được quy
     * về chuỗi để không mất mục — số đó không khớp danh mục
     * catalog nào nên mục tự ẩn ở trang chủ và trang quản trị
     * sẽ báo rõ khi lưu lại, không hiện sản phẩm sai. */
    const rawCat = r.categoryId;
    const categoryId =
      typeof rawCat === "string"
        ? rawCat.trim().slice(0, 40)
        : typeof rawCat === "number" && Number.isFinite(rawCat) && rawCat > 0
          ? String(Math.floor(rawCat))
          : "";
    const title = String(r.title ?? "").trim().slice(0, 80);
    if (!categoryId || !title) continue;
    out.push({
      id: String(r.id || `sec-${out.length}`).slice(0, 40),
      categoryId,
      title,
      sort: Math.min(999, Math.max(0, Math.floor(Number(r.sort) || 0))),
      active: r.active !== false,
    });
  }
  return out.sort((a, b) => a.sort - b.sort);
}

export async function getHomeSections(): Promise<HomeCatSection[]> {
  const s = await getSettings().catch(() => null);
  return parseHomeSections(s?.[HOME_SECTIONS_KEY]);
}

export async function getActiveHomeSections(): Promise<HomeCatSection[]> {
  return (await getHomeSections()).filter((x) => x.active);
}
