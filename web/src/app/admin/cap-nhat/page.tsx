import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Trang cũ — nội dung Cập nhật đã gộp vào tab "Cập nhật" của trang Hệ thống
 *  duy nhất (/admin/he-thong, luật gộp trang của Tín 2026-11-15). URL này
 *  chỉ còn chuyển hướng để link cũ không gãy. */
export default async function AdminUpdateMoved({ searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const sp = await searchParamsPromise;
  const q = new URLSearchParams({ tab: "cap-nhat" });
  if (sp.msg) q.set("msg", sp.msg);
  if (sp.err) q.set("err", sp.err);
  redirect(`/admin/he-thong?${q.toString()}`);
}
