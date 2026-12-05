"use server";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { setSetting } from "@/lib/settings";
import {
  HOME_BANNERS_KEY, MAX_HOME_BANNERS, isValidBannerHref, isValidBannerImage,
  type HomeBanner,
} from "@/lib/home-banners";
import { dashBack, dashStr } from "../ui";

const PAGE = "/tinklh/banner";

/** Lưu TOÀN BỘ danh sách banner trang chủ (Tín lệnh 2026-12-04
 *  14:06) vào Setting home_banners. Form gửi payload JSON của
 *  cả danh sách; phía server KIỂM LẠI từng dòng (lớp 2 sau lớp
 *  kiểm ở form): ảnh bắt buộc + phải là ảnh đã tải lên hệ thống
 *  hoặc URL https; link đích chỉ nhận đường dẫn nội bộ / https
 *  (chặn javascript:/data:); tối đa MAX_HOME_BANNERS banner;
 *  thứ tự kẹp 0..999. Một dòng hỏng -> chặn cả lượt lưu kèm
 *  thông báo rõ, không lưu nửa vời. */
export async function saveHomeBannersAction(formData: FormData) {
  const session = await requireDashSession();
  const raw = dashStr(formData, "payload");
  let arr: unknown;
  try {
    arr = JSON.parse(raw);
  } catch {
    dashBack(PAGE, "err", "Dữ liệu banner không hợp lệ — tải lại trang rồi thử lại.");
  }
  if (!Array.isArray(arr)) dashBack(PAGE, "err", "Dữ liệu banner không hợp lệ — tải lại trang rồi thử lại.");
  if (arr.length > MAX_HOME_BANNERS) dashBack(PAGE, "err", `Tối đa ${MAX_HOME_BANNERS} banner.`);
  const clean: HomeBanner[] = [];
  for (let i = 0; i < arr.length; i++) {
    const o = (arr[i] ?? {}) as Record<string, unknown>;
    const imageUrl = String(o.imageUrl ?? "").trim();
    if (!imageUrl) dashBack(PAGE, "err", `Banner ${i + 1}: chưa có ảnh — tải ảnh lên hoặc xoá dòng này.`);
    if (!isValidBannerImage(imageUrl)) dashBack(PAGE, "err", `Banner ${i + 1}: ảnh phải là ảnh đã tải lên hệ thống (/media/...) hoặc URL https.`);
    const href = String(o.href ?? "").trim();
    if (!isValidBannerHref(href)) dashBack(PAGE, "err", `Banner ${i + 1}: link đích chỉ nhận đường dẫn bắt đầu bằng / hoặc URL https.`);
    const sort = Math.min(999, Math.max(0, Math.floor(Number(o.sort) || 0)));
    clean.push({
      id: String(o.id ?? "").trim() || `b${Date.now().toString(36)}${i}`,
      imageUrl,
      href,
      sort,
      active: o.active !== false,
    });
  }
  clean.sort((x, y) => x.sort - y.sort);
  await setSetting(HOME_BANNERS_KEY, JSON.stringify(clean));
  const on = clean.filter((b) => b.active).length;
  await dashAudit(session, "dash.banner.save", "setting", HOME_BANNERS_KEY, `Lưu ${clean.length} banner trang chủ (${on} đang bật)`);
  dashBack(PAGE, "msg", `Đã lưu ${clean.length} banner — ${on} banner đang bật ở hero trang chủ.`);
}
