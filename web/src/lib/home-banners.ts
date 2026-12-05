/**
 * BANNER TRANG CHỦ (Tín lệnh 2026-12-04 14:06): hero trang chủ
 * là BANNER TẢI LÊN được từ /tinklh/banner — không vẽ cứng.
 * Dữ liệu lưu ở Setting `home_banners` (JSON array) của DB web:
 * [{ id, imageUrl, href, sort, active }]. Ảnh đi qua ĐÚNG đường
 * tải lên của khu chủ shop (/api/dash/upload -> /media/<id>).
 *
 * Luật hiển thị (trang chủ đọc qua getActiveHomeBanners):
 *  - Chỉ banner active, sắp theo `sort` tăng dần.
 *  - KHÔNG có banner active nào -> trang chủ giữ hero Boost vẽ
 *    sẵn làm dự phòng (trang chủ không bao giờ trống hero).
 *  - Ảnh hiện TRỌN theo tỉ lệ gốc (không crop) — phía render
 *    không được object-fit crop (đồng bộ lỗi bìa Tín bắt ở
 *    trang chi tiết cùng ngày).
 */

export type HomeBanner = {
  id: string;
  imageUrl: string;
  /** Link đích khi bấm banner; "" = không gắn link. */
  href: string;
  sort: number;
  active: boolean;
};

export const HOME_BANNERS_KEY = "home_banners";
export const MAX_HOME_BANNERS = 10;

/** Ảnh banner hợp lệ: ảnh đã tải lên hệ thống (/media/...),
 *  ảnh brand có sẵn (/brand/...) hoặc URL https ngoài. */
export function isValidBannerImage(u: string): boolean {
  return u.startsWith("/media/") || u.startsWith("/brand/") || /^https:\/\/\S+$/i.test(u);
}

/** Link đích hợp lệ: trống (không link), đường dẫn nội bộ (/...)
 *  hoặc URL https. Chặn javascript:/data: và scheme lạ. */
export function isValidBannerHref(u: string): boolean {
  return u === "" || u.startsWith("/") || /^https:\/\/\S+$/i.test(u);
}

function clampSort(n: unknown): number {
  const v = Math.floor(Number(n) || 0);
  return Math.min(999, Math.max(0, v));
}

/** Parse + LÀM SẠCH danh sách banner từ JSON thô (dùng chung cho
 *  trang chủ, trang quản trị và action lưu — một nguồn sự thật).
 *  Dòng hỏng (thiếu ảnh / ảnh không hợp lệ) bị loại; href không
 *  hợp lệ bị hạ về "" thay vì loại cả banner. */
export function parseHomeBanners(raw: string | null | undefined): HomeBanner[] {
  if (!raw) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  const out: HomeBanner[] = [];
  for (const it of arr) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const imageUrl = String(o.imageUrl ?? "").trim();
    if (!isValidBannerImage(imageUrl)) continue;
    const href = String(o.href ?? "").trim();
    out.push({
      id: String(o.id ?? "").trim() || `b${out.length + 1}`,
      imageUrl,
      href: isValidBannerHref(href) ? href : "",
      sort: clampSort(o.sort),
      active: o.active !== false,
    });
    if (out.length >= MAX_HOME_BANNERS) break;
  }
  return out.sort((x, y) => x.sort - y.sort);
}

/** Danh sách banner ĐANG BẬT cho hero trang chủ (server). */
export async function getActiveHomeBanners(): Promise<HomeBanner[]> {
  const { getSettings } = await import("./settings");
  const s = await getSettings().catch(() => null);
  return parseHomeBanners(s?.[HOME_BANNERS_KEY]).filter((b) => b.active);
}
