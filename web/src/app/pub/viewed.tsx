"use client";
import { useEffect } from "react";

/** SẢN PHẨM ĐÃ XEM (Tín lệnh 2026-12-04 14:18): ghi nhận
 *  phía khách bằng localStorage — khách xem trang chi tiết
 *  nào thì trang chủ hiện lại ở mục "Sản phẩm đã xem". Chỉ
 *  lưu thông tin HIỂN THỊ của thẻ (tên/giá/bìa/đường dẫn),
 *  không có dữ kiện riêng tư; tối đa 12 mục, mới nhất trước,
 *  trùng khoá thì đẩy lên đầu. Chưa có dữ kiện -> mục ẩn. */
export type ViewedItem = {
  vkey: string;
  title: string;
  href: string;
  priceFrom: number | null;
  cover: string;
  image?: string | null;
  rating?: number | null;
  reviewCount?: number;
  sold?: number;
  /* Tag bìa như thẻ chuẩn (Tín lệnh 2026-12-05 15:28 — thẻ
   * Đã xem phải gắn đủ tag): kiểu giao (chỉ khi sản phẩm có
   * gói; chưa gói -> null, không gắn pill) + cờ hết hàng tại
   * thời điểm xem. Mục cũ đã lưu trước đó thiếu 2 trường này
   * thì thẻ tạm không có tag, xem lại trang chi tiết là cập
   * nhật đủ. */
  delivery?: "auto" | "manual" | null;
  outOfStock?: boolean;
};

const VIEWED_KEY = "puni_viewed_v1";
export const VIEWED_MAX = 12;

export function readViewed(): ViewedItem[] {
  try {
    const raw = window.localStorage.getItem(VIEWED_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as ViewedItem[];
    if (!Array.isArray(arr)) return [];
    return arr.filter((x) => x && typeof x.title === "string" && typeof x.href === "string").slice(0, VIEWED_MAX);
  } catch {
    return [];
  }
}

export function RecordView(item: ViewedItem) {
  const { vkey, title, href, priceFrom, cover, image, rating, reviewCount, sold, delivery, outOfStock } = item;
  useEffect(() => {
    try {
      const cur = readViewed().filter((x) => x.vkey !== vkey);
      cur.unshift({ vkey, title, href, priceFrom, cover, image: image ?? null, rating: rating ?? null, reviewCount: reviewCount ?? 0, sold: sold ?? 0, delivery: delivery ?? null, outOfStock: outOfStock ?? false });
      window.localStorage.setItem(VIEWED_KEY, JSON.stringify(cur.slice(0, VIEWED_MAX)));
    } catch { /* localStorage bị chặn: bỏ qua, không lỗi trang */ }
    // Chỉ ghi 1 lần khi mở trang chi tiết.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vkey]);
  return null;
}
