"use client";

import type { DashJobView } from "@/lib/dash-jobs";
import { JobButton } from "../job-button";
import { startAiCoverAction } from "./actions";

/**
 * Nút SINH BÌA AI trong form sửa sản phẩm (Tín lệnh
 * 2026-12-04 23:31) — bọc JobButton chuẩn của dash: bấm là
 * xếp DashJob riêng của sản phẩm (ai_cover_<id>), thanh tiến
 * trình + kết quả hiện ngay tại chỗ, trang tự refresh khi
 * xong để khối Ảnh bìa render lại (bìa mới gắn luôn nếu sản
 * phẩm chưa có bìa; nếu đã có bìa thì hiện bản nháp chờ
 * duyệt). Mở lại trang vẫn thấy phiên đang chạy/kết quả gần
 * nhất qua initialJob do server truyền xuống.
 */
export function AiCoverButton({
  productId,
  hasCover,
  initialJob,
}: {
  productId: number;
  hasCover: boolean;
  initialJob: DashJobView | null;
}) {
  return (
    <JobButton
      label={hasCover ? "Tạo lại bìa bằng AI" : "Tạo bìa bằng AI"}
      start={() => startAiCoverAction(productId)}
      initialJob={initialJob}
    />
  );
}
