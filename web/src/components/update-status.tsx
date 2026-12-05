"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Khi một lượt cập nhật đang chờ/đang chạy, tự làm mới trang Hệ thống mỗi
 *  4 giây để admin thấy tiến trình và trạng thái cuối mà không phải bấm gì. */
export function UpdateAutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [active, router]);
  return null;
}
