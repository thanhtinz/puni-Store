"use client";
import { useRef, type ChangeEvent, type MouseEvent, type ReactNode } from "react";

/**
 * Khung uỷ quyền sự kiện cho BẢNG SẢN PHẨM /tinklh/sanpham.
 *
 * Hàng bảng do SERVER render nguyên (mọi form/action giữ
 * nguyên hành vi) — component này chỉ:
 *  - Uỷ quyền click cho nút [data-detail-btn="<key>"]: mở/
 *    đóng hàng chi tiết data-detail="<key>" (form sửa + nút
 *    Đăng Discord nằm trong đó để bảng chính luôn gọn).
 *  - Uỷ quyền change cho switch [data-autosubmit]: gạt là
 *    nộp luôn form chứa nó (bật/tắt bán ngay trên hàng).
 *
 * LỌC + PHÂN TRANG chạy ở SERVER theo query param
 * (?q=&type=&cat=&status=&page=) trên TOÀN BỘ dữ liệu rồi
 * mới cắt trang (Tín lệnh 2026-12-04 22:22) — không còn
 * lọc phía client như bản cũ, nên tìm kiếm khớp cả những
 * hàng nằm ở trang khác.
 */
export function ProductTableTools({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  function onClick(e: MouseEvent) {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-detail-btn]");
    if (!btn || !ref.current) return;
    const det = ref.current.querySelector<HTMLElement>(`tr[data-detail="${btn.dataset.detailBtn}"]`);
    if (det) det.style.display = det.style.display === "table-row" ? "none" : "table-row";
  }

  function onChange(e: ChangeEvent) {
    const t = e.target as HTMLInputElement;
    if (t.matches("[data-autosubmit]") && t.form) t.form.requestSubmit();
  }

  return (
    <div ref={ref} onClick={onClick} onChange={onChange}>
      {children}
    </div>
  );
}
