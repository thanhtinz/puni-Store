"use client";
import { type ChangeEvent, type MouseEvent, type ReactNode } from "react";

/**
 * Khung thu/mở dùng chung cho các trang dash cần panel ẩn
 * (Danh mục, Gói — chuẩn ShopKey: danh sách luôn GỌN, bấm nút
 * mới mở form). Hàng/panel do SERVER render nguyên (mọi form/
 * action giữ nguyên hành vi) — component này chỉ:
 *  - Uỷ quyền click cho nút [data-panel-btn="<key>"]: mở/đóng
 *    phần tử [data-panel="<key>"] trong cùng khung. Cách hiện
 *    khi mở lấy từ [data-panel-as] trên nút (mặc định "block";
 *    hàng bảng dùng "table-row").
 *  - Uỷ quyền change cho switch [data-autosubmit]: gạt là nộp
 *    luôn form chứa nó (bật/tắt ngay trên hàng).
 */
export function CollapseTools({ children }: { children: ReactNode }) {
  function onClick(e: MouseEvent) {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-panel-btn]");
    if (!btn) return;
    const root = btn.closest<HTMLElement>("[data-collapse-root]");
    if (!root) return;
    const panel = root.querySelector<HTMLElement>(`[data-panel="${btn.dataset.panelBtn}"]`);
    if (!panel) return;
    const openAs = btn.dataset.panelAs || "block";
    panel.style.display = panel.style.display === openAs ? "none" : openAs;
  }

  function onChange(e: ChangeEvent) {
    const t = e.target as HTMLInputElement;
    if (t.matches("[data-autosubmit]") && t.form) t.form.requestSubmit();
  }

  return (
    <div data-collapse-root onClick={onClick} onChange={onChange}>
      {children}
    </div>
  );
}
