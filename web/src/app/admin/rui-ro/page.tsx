import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Trang cũ — nội dung Phát hiện rủi ro đã gộp vào tab "Rủi ro & gian lận"
 *  của trang Bảo mật duy nhất (/admin/bao-mat, luật gộp trang của Tín
 *  2026-11-15). URL này chỉ còn chuyển hướng để link cũ không gãy. */
export default async function AdminRiskMoved() {
  redirect("/admin/bao-mat?tab=rui-ro");
}
