import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Trang cũ — toàn bộ nội dung đã gộp về trang Bảo mật duy nhất
 *  (/admin/bao-mat, luật gộp trang của Tín 2026-11-15). URL này chỉ còn
 *  chuyển hướng về đúng tab tương ứng để link cũ/thông báo cũ không gãy. */
const TAB_MAP: Record<string, string> = {
  control: "rui-ro",
  secrets: "khoa-bi-mat",
  logins: "nhat-ky",
  audit: "nhat-ky",
};

export default async function SecurityCenterMoved({ searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string; tab?: string; action?: string; actor?: string; page?: string }> }) {
  const sp = await searchParamsPromise;
  const tab = sp.action || sp.actor || sp.page ? "nhat-ky" : TAB_MAP[sp.tab || ""] || "tong-quan";
  const q = new URLSearchParams({ tab });
  if (sp.msg) q.set("msg", sp.msg);
  if (sp.err) q.set("err", sp.err);
  if (sp.action) q.set("action", sp.action);
  if (sp.actor) q.set("actor", sp.actor);
  if (sp.page) q.set("page", sp.page);
  redirect(`/admin/bao-mat?${q.toString()}`);
}
