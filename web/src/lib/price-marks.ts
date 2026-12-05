import { getSettings, setSetting } from "./settings";

/** DẤU ĐỔI GIÁ SẢN PHẨM PREMIUM (Tín lệnh 2026-12-04 22:25 —
 *  mục "Sản phẩm nổi bật" trang chủ tự show thêm sản phẩm MỚI
 *  ĐIỀU CHỈNH GIÁ bên cạnh sản phẩm ghim): cần 1 mốc thời gian
 *  "lần cuối giá của sản phẩm này đổi" đáng tin cho MỌI sản
 *  phẩm Premium, mà dữ liệu hiện có không đáp ứng:
 *  - PremiumVariant không có cột createdAt/updatedAt;
 *  - hệ chuông giá (PriceWatch/UserPriceAlert) chỉ ghi dòng
 *    khi có khách theo dõi đúng sản phẩm đó — phủ không hết.
 *  Từ nay mọi đường ghi giá PremiumVariant mà giá THẬT SỰ đổi
 *  (admin lưu gói ở actions/admin + /tinklh/goi + Mini App,
 *  làm tròn giá, đồng bộ nguồn qua firePremiumVariantPriceChanged)
 *  đều đóng dấu thời điểm vào Setting `price_change_marks`
 *  (JSON {productId: epochMs}) — cùng khuôn Setting JSON với
 *  home_pins, không cần migration. Đổi giá TRƯỚC thời điểm có
 *  cơ chế này không có mốc tin cậy trong DB nên không suy
 *  diễn ngược; từ nay dấu tích luỹ dần theo từng lần đổi giá
 *  thật. Mọi hàm ở đây fail-soft: lỗi đọc/ghi dấu KHÔNG bao
 *  giờ được làm hỏng đường ghi giá hay trang chủ. */
export const PRICE_CHANGE_MARKS_KEY = "price_change_marks";

/** Số dấu giữ tối đa (mới nhất) để Setting không phình vô hạn. */
const MAX_MARKS = 300;

export function parsePriceChangeMarks(raw: string | null | undefined): Map<number, number> {
  const out = new Map<number, number>();
  if (!raw) return out;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    for (const [k, val] of Object.entries(v)) {
      const id = Math.floor(Number(k));
      const ts = Math.floor(Number(val));
      if (Number.isFinite(id) && id > 0 && Number.isFinite(ts) && ts > 0) out.set(id, ts);
    }
  } catch { /* JSON hỏng -> coi như chưa có dấu nào */ }
  return out;
}

export async function getPriceChangeMarks(): Promise<Map<number, number>> {
  const s = await getSettings().catch(() => null);
  return parsePriceChangeMarks(s?.[PRICE_CHANGE_MARKS_KEY]);
}

/** Đóng dấu "sản phẩm này vừa đổi giá" tại thời điểm hiện tại. */
export async function markProductPriceChanged(productId: number): Promise<void> {
  try {
    const id = Math.floor(Number(productId));
    if (!Number.isFinite(id) || id <= 0) return;
    const marks = await getPriceChangeMarks();
    marks.set(id, Date.now());
    const entries = [...marks.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_MARKS);
    await setSetting(PRICE_CHANGE_MARKS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* fail-soft tuyệt đối */ }
}
