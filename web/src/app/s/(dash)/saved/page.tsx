import SavedRedirect from "./saved-client";

/** Trang cầu nối sau khi server action lưu xong (cùng cơ chế với
 *  dashboard Ticket): action redirect về route nội bộ có thật này,
 *  trang chuyển mềm về path công khai kèm ?msg=/?err=. */
function safeTarget(raw: string | string[] | undefined): string {
  const to = Array.isArray(raw) ? raw[0] : raw;
  if (
    typeof to === "string" && to.length <= 300 &&
    /^\/[A-Za-z0-9\-._~/?=&%+]*$/.test(to) && !to.startsWith("//") &&
    !to.includes("://") && !to.includes("\\") && to !== "/s" && !to.startsWith("/s/")
  ) return to;
  return "/";
}
function firstParam(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.length > 0 && s.length <= 500 ? s : null;
}

export default async function SavedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const to = safeTarget(sp.to);
  const msg = firstParam(sp.msg);
  const err = firstParam(sp.err);
  const qs = new URLSearchParams();
  if (msg) qs.set("msg", msg);
  if (err) qs.set("err", err);
  const target = qs.toString() ? `${to}${to.includes("?") ? "&" : "?"}${qs.toString()}` : to;
  return <SavedRedirect target={target} />;
}
