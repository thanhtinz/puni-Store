import SavedRedirect from "./saved-client";
import { sanitizeFlashText } from "../flash-guard";

/** Trang cầu nối sau khi một server action của dashboard lưu xong.
 *
 *  Mọi action kết thúc bằng dashBack() (xem ui.tsx): redirect thẳng về
 *  trang đích công khai thì phần render trang đích trong payload của
 *  action không qua middleware rewrite nên Next render nhầm cây
 *  /_not-found — cả trang thành 404 và thông báo "Đã lưu" không hiện.
 *  Trang này là route nội bộ có thật (/d/saved) nên action render
 *  được; nó chỉ làm một việc: chuyển MỀM (router.replace) về path
 *  công khai trong tham số `to`, mang theo nguyên ?msg=/?err= — request
 *  đó qua middleware rewrite nên trang đích render đúng kèm thông báo.
 *
 *  `to` do chính các action trong code đặt, nhưng vẫn kiểm chặt tại
 *  đây (lớp bảo vệ thứ hai): chỉ chấp nhận path nội bộ của dashboard
 *  dạng công khai; sai dạng thì về trang chủ "/". */
function safeTarget(raw: string | string[] | undefined): string {
  const to = Array.isArray(raw) ? raw[0] : raw;
  if (
    typeof to === "string" &&
    to.length <= 300 &&
    /^\/[A-Za-z0-9\-._~/?=&%+]*$/.test(to) &&
    !to.startsWith("//") &&
    !to.includes("://") &&
    !to.includes("\\") &&
    to !== "/d" &&
    !to.startsWith("/d/")
  ) {
    return to;
  }
  return "/";
}

function firstParam(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.length > 0 && s.length <= 500 ? s : null;
}

export default async function SavedPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const to = safeTarget(sp.to);
  // Chuỗi tín hiệu kỹ thuật của Next lọt vào msg/err thì bỏ hẳn ở cầu
  // nối này — không chuyển tiếp xuống trang đích (xem flash-guard.ts).
  const msg = sanitizeFlashText(firstParam(sp.msg));
  const err = sanitizeFlashText(firstParam(sp.err));
  const key = msg ? "msg" : err ? "err" : null;
  const text = msg ?? err;
  const target =
    key && text
      ? `${to}${to.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(text)}`
      : to;
  return <SavedRedirect target={target} />;
}
