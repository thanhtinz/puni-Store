"use client";
import Link from "next/link";
import { useLang } from "@/components/lang";
import { I } from "@/components/ui";
import { PImg } from "@/components/protected-img";

/** Dữ liệu thẻ sản phẩm Premium (đã tính sẵn phía server: khoảng giá, đã bán, kho). */
export type PremiumCardData = {
  productId: number;
  slug: string;
  name: string;
  image: string | null;
  imageIsLogo: boolean; // true = ảnh lấy từ logoUrl (banner/logo admin tải lên)
  color: string;
  minPrice: number;
  maxPrice: number;
  sold: number;
  instant: boolean; // AUTO_STOCK — giao ngay từ kho
  delivery: "FAST" | "SLOW"; // có gói Giao nhanh (resolver WS9) hay chỉ Giao chậm
  manual: boolean; // fulfillment = MANUAL -> thẻ "Thủ công" trên ảnh
  hasStock: boolean;
  rating: number; // điểm trung bình 0..5 (0 khi chưa có đánh giá)
  reviewCount: number;
  flashPct: number; // % giảm flash sale đang áp cho sản phẩm (0 = không có) — đã trừ sản phẩm HẾT LƯỢT (lib/flash)
  flashRemaining?: number | null; // lượt sale CÒN LẠI của sản phẩm trong đợt (null/không có = không giới hạn) — chỉ trang /flash-sale dùng để hiện "Còn X lượt"
  // Sản phẩm mua thẳng được ngay ở trang chi tiết khi có đúng 1 gói, không
  // trường bắt buộc và không phải nhóm Telegram. Nút thêm vào giỏ CHỈ có
  // trong trang chi tiết (lệnh Tín 2026-11-07 22:59); CTA trên thẻ chỉ là
  // "Xem sản phẩm" (lệnh Tín 2026-11-08 00:55) — field này không còn lái nhãn.
  cartVariant: { id: number; name: string; price: number; stock: number } | null;
};

/** Hàng 5 sao với phần tô theo điểm trung bình (dùng ở thẻ, hero chi tiết, mục đánh giá). */
export function Stars({ value, className = "h-4 w-4" }: { value: number; className?: string }) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  const row = (filled: boolean) => (
    <span className="flex w-max gap-0.5">
      {[0, 1, 2, 3, 4].map((i) => (
        <svg key={i} viewBox="0 0 24 24" className={`${className} shrink-0`} fill={filled ? "#f59e0b" : "#cbd5e1"}><path d="M12 3.5l2.55 5.37 5.9.72-4.34 4.06 1.1 5.83L12 16.9l-5.21 2.58 1.1-5.83L3.55 9.59l5.9-.72L12 3.5z" /></svg>
      ))}
    </span>
  );
  return (
    <span className="relative inline-flex align-middle">
      {row(false)}
      <span className="absolute inset-0 overflow-hidden" style={{ width: `${pct}%` }}>{row(true)}</span>
    </span>
  );
}

/** Thẻ sản phẩm Premium theo bố cục shopkey: ảnh 16:9, tên đậm, giá đỏ (một giá
 *  hoặc khoảng giá min ~ max, không có giá thì "Liên hệ"), dòng Đã bán + nhãn
 *  Giao ngay/Order ở đáy thẻ. Dùng cho lưới danh sách và sản phẩm liên quan. */
export function PremiumCard({ item, base, className = "" }: { item: PremiumCardData; base: string; className?: string }) {
  const { t, td, m } = useLang();
  const contact = item.minPrice <= 0;
  // Công thức flash phía client — khớp applyFlashAmount phía server (lib/flash).
  // flashPct đã qua trần flash_max_percent ở getActiveFlashSale — không kẹp lại.
  const flashPrice = (amount: number) =>
    item.flashPct > 0 && amount > 0 ? Math.max(1, Math.round(amount * (1 - item.flashPct / 100))) : amount;
  return (
    // HỢP ĐỒNG CAO ĐỀU (lệnh Tín 2026-11-08): thẻ KHÔNG đặt h-full (làm flex/
    // grid hết kéo giãn theo hàng) — cha (grid/rail) stretch thẻ theo ô cao
    // nhất; bên trong: tiêu đề giữ sẵn 2 dòng, hàng giá cũ giữ sẵn chiều cao
    // (ẩn khi không flash), hàng meta giữ sẵn 1 dòng (min-h-4) dù trống, CTA
    // ghim đáy bằng mt-auto -> mọi thẻ trong khu cao bằng nhau tuyệt đối.
    <Link href={`${base}/${item.slug}`} className={`card group flex flex-col overflow-hidden transition hover:shadow-lg ${className}`}>
      {/* Ảnh/logo thẻ = CHỮ NHẬT BO GÓC lùi vào trong thẻ (lệnh Tín
          2026-11-15). Ảnh từ logoUrl là banner ngang ~2.14:1 do admin tải
          lên (đo thật trên live: nội dung nằm gọn 10%..90% chiều ngang) nên
          cho LẤP ĐẦY khung (object-cover, khung 2:1 — chỉ gọt ~3% lề trống
          mỗi bên, không đụng nội dung) để ảnh ĐÚNG LÀ khối chữ nhật bo góc;
          bản contain cũ để ảnh nhỏ hơn khung, Tín bắt lỗi "chưa thấy bo
          góc / ảnh bị nhỏ hơn khung". Ảnh thư viện (không phải logo) giữ
          object-contain + đệm như cũ cho an toàn với ảnh vuông của NCC. */}
      <div className="px-3 pt-3 sm:px-4 sm:pt-4">
      <div className="relative aspect-[2/1] w-full overflow-hidden rounded-xl bg-white ring-1 ring-slate-200/70">
        {item.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <PImg src={item.image} alt={item.name} className={item.imageIsLogo ? "h-full w-full select-none object-cover transition duration-300 group-hover:scale-[1.03]" : "h-full w-full select-none object-contain p-3 transition duration-300 group-hover:scale-[1.03] sm:p-4"} loading="lazy" />
        ) : (
          <div className="flex h-full w-full items-center justify-center" style={{ background: `linear-gradient(135deg, ${item.color}, rgb(var(--b500)))` }}>
            <span className="text-4xl font-black text-white/90 sm:text-5xl">{item.name.charAt(0)}</span>
          </div>
        )}
        {item.flashPct > 0 && !contact && (
          <span className="absolute left-2 top-2 z-10 rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-extrabold text-white shadow">-{item.flashPct}%</span>
        )}
        {/* Tag giao hàng NẰM TRÊN ẢNH (lệnh Tín 2026-11-08 01:34): góc
            dưới-trái của ảnh — không đụng huy hiệu flash ở góc trên-trái.
            CHỈ còn Giao nhanh/Giao chậm — tag "Thủ công" đã bỏ theo lệnh
            Tín 2026-11-15 (khách không cần biết cách giao nội bộ). */}
        <div className="absolute bottom-2 left-2 z-10 flex flex-wrap gap-1.5">
          {item.delivery === "FAST" ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-bold text-white shadow [&>svg]:h-3 [&>svg]:w-3">
              {I.truck}
              {t("Giao nhanh")}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-600 px-2 py-0.5 text-[11px] font-bold text-white shadow">
              <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
              {t("Giao chậm")}
            </span>
          )}
        </div>
      </div>
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        {/* Giữ sẵn ĐÚNG 2 dòng: line-height thực tế 1.5em/dòng nên 2 dòng = 3em
            (bản 2.6em thiếu 0.4em — thẻ có tên dài 2 dòng cao hơn 6px, rà soát
            đồng nhất 2026-11-08 đo được 347 so với 353). */}
        <div className="line-clamp-2 min-h-[3em] text-[15px] font-bold leading-snug text-slate-900 group-hover:text-brand-700 sm:text-base">{item.name}</div>
        {/* Giá LUÔN 1 hàng (lệnh Tín 2026-11-08 01:34): chỉ giá bắt đầu
            "Từ ..." bọc nowrap — khoảng giá đầy đủ xem ở trang chi tiết. */}
        <div className="mt-2 whitespace-nowrap text-[15px] font-extrabold leading-tight text-rose-600 sm:text-base">
          {contact ? t("Liên hệ") : `${t("Từ")} ${m(flashPrice(item.minPrice))}`}
        </div>
        <div aria-hidden={!(item.flashPct > 0 && !contact)} className={`mt-0.5 h-4 whitespace-nowrap text-xs font-medium leading-4 text-slate-400 line-through ${item.flashPct > 0 && !contact ? "" : "invisible"}`}>{`${t("Từ")} ${m(item.minPrice)}`}</div>
        {/* Dòng sao + đã bán GHIM NGAY TRÊN hàng nút Xem (lệnh Tín 2026-11-12,
            ảnh mẫu "★ 4.0 (2) | Đã bán 43" — dấu ngăn cách đổi "·" -> "|" theo
            đính chính của Tín 21:20 cùng ngày): 1 sao amber + điểm trung bình
            1 số lẻ + (số đánh giá) — CHỈ hiện khi có đánh giá thật (reviewCount
            > 0, không bịa 0.0); "Đã bán N" LUÔN hiện với số đơn thật (kể cả 0).
            Hàng cố định h-4 + nowrap trong khối đáy mt-auto cùng CTA -> thẻ
            cùng hàng giữ cao đều tuyệt đối, dòng không bao giờ quấn 2 hàng. */}
        <div className="mt-auto pt-3">
          <div className="flex h-4 items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs leading-4 text-slate-500">
            {item.reviewCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="#f59e0b"><path d="M12 3.5l2.55 5.37 5.9.72-4.34 4.06 1.1 5.83L12 16.9l-5.21 2.58 1.1-5.83L3.55 9.59l5.9-.72L12 3.5z" /></svg>
                <b className="font-bold text-amber-500">{item.rating.toFixed(1)}</b>
                <span>({item.reviewCount})</span>
              </span>
            )}
            {item.reviewCount > 0 && <span aria-hidden="true" className="shrink-0">|</span>}
            <span className="truncate">{t("Đã bán ")}{item.sold.toLocaleString("vi-VN")}</span>
          </div>
          <div className="flex items-center justify-between gap-2 pt-2.5">
            {/* CTA thẻ = "Xem sản phẩm" + mũi tên (lệnh Tín 2026-11-08 00:55):
                thẻ chỉ điều hướng sang trang chi tiết, mua ở đó (luật WS2).
                MỘT kiểu duy nhất cho mọi thẻ — trước đây thẻ "Liên hệ" (không
                giá) vẽ thành nút đặc, khác hẳn thẻ có giá (Tín bắt lỗi
                2026-11-14 "sao cái này lại có nút bấm vậy") nên đã bỏ. */}
            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-brand-700">{t("Xem sản phẩm")}<span className="[&_svg]:h-4 [&_svg]:w-4">{I.arrowRight}</span></span>
          </div>
        </div>
      </div>
    </Link>
  );
}
