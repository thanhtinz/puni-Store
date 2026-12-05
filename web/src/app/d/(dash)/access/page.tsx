import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Trang Admin phụ cũ — ĐÃ GỘP vào trang "Nhân sự & Admin phụ"
 *  (Tín lệnh 2026-12-01 20:11: hai mục là một). Route nội bộ này
 *  chỉ còn là điểm chuyển hướng về trang gộp (URL công khai
 *  /tinklh/nhansu); middleware cũng redirect /access về đó nên
 *  bình thường không tới được đây. Actions vẫn ở ./actions (trang
 *  gộp dùng chung, PAGE đã trỏ về /tinklh/nhansu). */
export default function DashAccessMerged() {
  redirect("/tinklh/nhansu");
}
