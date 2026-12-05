import { getSettings } from "./settings";

/** GHIM TRANG CHỦ (Tín lệnh 2026-12-04 14:18): mục "Sản phẩm
 *  nổi bật" ở trang chủ CHỈ hiện sản phẩm đã ghim. Ghim quản ở
 *  /tinklh/sanpham (bật/tắt từng sản phẩm catalog bot + 2 thẻ
 *  ghim Boost/Decor của lưới). Lưu ở Setting `home_pins` dạng
 *  JSON — cùng họ với home_banners, không cần migration.
 *  Mặc định khi CHƯA từng lưu: 2 thẻ Boost + Decor ghim sẵn
 *  (đúng trạng thái lưới trước đây), sản phẩm chưa ghim cái
 *  nào — chủ shop vào /tinklh/sanpham ghim thêm. */
export type HomePins = {
  /** id sản phẩm catalog bot (puni_store) đã ghim. */
  products: number[];
  /** Thẻ ghim "Boost Discord" của lưới. */
  boost: boolean;
  /** Thẻ ghim "Trang trí Discord" của lưới. */
  decor: boolean;
};

export const HOME_PINS_KEY = "home_pins";

export const DEFAULT_HOME_PINS: HomePins = { products: [], boost: true, decor: true };

export function parseHomePins(raw: string | null | undefined): HomePins {
  if (!raw) return { ...DEFAULT_HOME_PINS };
  try {
    const v = JSON.parse(raw) as Partial<HomePins>;
    const products = Array.isArray(v.products)
      ? [...new Set(v.products.map((n) => Math.floor(Number(n))).filter((n) => Number.isFinite(n) && n > 0))].slice(0, 60)
      : [];
    return {
      products,
      boost: v.boost !== false,
      decor: v.decor !== false,
    };
  } catch {
    return { ...DEFAULT_HOME_PINS };
  }
}

export async function getHomePins(): Promise<HomePins> {
  const s = await getSettings().catch(() => null);
  return parseHomePins(s?.[HOME_PINS_KEY]);
}

/** Có ít nhất 1 thứ được ghim (để trang chủ quyết định hiện
 *  hay ẩn hẳn mục Nổi bật). */
export function hasAnyPin(p: HomePins): boolean {
  return p.products.length > 0 || p.boost || p.decor;
}
