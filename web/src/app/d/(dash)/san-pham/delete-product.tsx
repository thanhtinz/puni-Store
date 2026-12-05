"use client";

import { useState, type CSSProperties } from "react";
import { deleteWebProductAction } from "./actions";

/**
 * Nút XOÁ SẢN PHẨM + HỘP XÁC NHẬN (Tín lệnh 2026-12-05
 * 13:22) — dùng ở 2 nơi: dòng sản phẩm trong bảng
 * /tinklh/sanpham và vùng nguy hiểm của trang sửa riêng
 * /tinklh/sanpham/<id>. Bấm Xoá KHÔNG chạy ngay: mở hộp
 * xác nhận nêu rõ TÊN sản phẩm + HỆ QUẢ theo đúng cơ chế
 * xoá hiện hành của hệ (đã có đơn → chỉ tắt bán giữ lịch
 * sử; chưa có đơn → xoá hẳn kèm gói + kho). Nút trong hộp
 * mới là nút nộp form (form luôn gửi confirm=1; máy chủ
 * vẫn tự kiểm lại số đơn — không tin phía khách).
 */
export function DeleteProductButton({
  productId,
  productName,
  orderCount,
  variantCount,
  ret,
  big,
}: {
  productId: number;
  productName: string;
  orderCount: number;
  variantCount: number;
  /** Trang quay lại khi có lỗi (trang sửa riêng hoặc danh sách). */
  ret: string;
  /** Hiện nút lớn (vùng nguy hiểm ở trang sửa) thay vì nút sm ở dòng bảng. */
  big?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const hasOrders = orderCount > 0;

  const overlay: CSSProperties = {
    position: "fixed", inset: 0, zIndex: 90,
    background: "rgba(10, 18, 32, .55)",
    display: "flex", alignItems: "center", justifyContent: "center",
    padding: 16,
  };
  const panel: CSSProperties = {
    background: "#fff", borderRadius: 14, maxWidth: 460, width: "100%",
    padding: "20px 22px", boxShadow: "0 18px 50px rgba(3, 16, 28, .35)",
  };

  return (
    <>
      <button type="button" className={big ? "btn red" : "btn red sm"} onClick={() => setOpen(true)}>
        Xoá
      </button>
      {open && (
        <div style={overlay} onClick={() => setOpen(false)} role="presentation">
          <div style={panel} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`Xoá sản phẩm ${productName}`}>
            <h4 style={{ margin: "0 0 8px", fontSize: 16.5, color: "var(--ink)" }}>
              {hasOrders ? "Tắt bán sản phẩm?" : "Xoá hẳn sản phẩm?"}
            </h4>
            <p style={{ margin: "0 0 8px", fontSize: 13.5, lineHeight: 1.55, color: "var(--ink)" }}>
              Sản phẩm <b>“{productName}”</b>
            </p>
            {hasOrders ? (
              <p style={{ margin: "0 0 16px", fontSize: 13.5, lineHeight: 1.55, color: "var(--muted)" }}>
                Sản phẩm này đã có <b>{orderCount} đơn hàng</b> nên hệ thống <b>không xoá cứng</b> —
                chỉ <b>tắt bán</b> (khách không mua được nữa, bỏ ghim trang chủ) để giữ nguyên
                lịch sử đơn hàng. Dữ liệu sản phẩm và các gói vẫn còn, mở bán lại được bất cứ lúc nào.
              </p>
            ) : (
              <p style={{ margin: "0 0 16px", fontSize: 13.5, lineHeight: 1.55, color: "var(--muted)" }}>
                Sản phẩm này <b>chưa có đơn hàng nào</b> — xoá là xoá <b>hẳn và không khôi phục được</b>,
                kèm toàn bộ <b>{variantCount} gói</b> và dòng kho của gói. Trang chi tiết của sản phẩm
                cũng biến mất khỏi web.
              </p>
            )}
            <form action={deleteWebProductAction} style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <input type="hidden" name="id" value={productId} />
              <input type="hidden" name="confirm" value="1" />
              <input type="hidden" name="ret" value={ret} />
              <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
                Huỷ
              </button>
              <button className="btn red">
                {hasOrders ? "Tắt bán sản phẩm" : "Xoá hẳn sản phẩm"}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
