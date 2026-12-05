import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Trang cũ — Mã giảm giá đã gộp vào tab "Mã giảm giá" của trang Khuyến mãi
 *  (/admin/khuyen-mai, luật gộp trang của Tín 2026-11-15). URL này chỉ còn
 *  chuyển hướng để link cũ không gãy. */
export default async function AdminDiscountCodesMoved({ searchParams: searchParamsPromise }: { searchParams: Promise<{ edit?: string; msg?: string; err?: string }> }) {
  const sp = await searchParamsPromise;
  const q = new URLSearchParams({ tab: "ma-giam-gia" });
  if (sp.edit) q.set("edit", sp.edit);
  if (sp.msg) q.set("msg", sp.msg);
  if (sp.err) q.set("err", sp.err);
  redirect(`/admin/khuyen-mai?${q.toString()}`);
}
