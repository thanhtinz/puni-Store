import { getSettings } from "@/lib/settings";
import { requireDashSession } from "@/lib/discord-dash";
import { HOME_BANNERS_KEY, parseHomeBanners } from "@/lib/home-banners";
import { DashFlash, DashHead, cardCls } from "../ui";
import { BannerDashForm } from "./banner-form";

export const dynamic = "force-dynamic";

/** Quản trị BANNER TRANG CHỦ (Tín lệnh 2026-12-04 14:06): hero
 *  trang chủ là banner TẢI LÊN được từ đây — mỗi banner gồm ảnh
 *  (tải lên qua /api/dash/upload, lưu bền /media/<id>), link
 *  đích tuỳ chọn, thứ tự và bật/tắt. Dữ liệu ở Setting
 *  home_banners; trang chủ đọc qua lib/home-banners. Chưa có
 *  banner nào bật -> hero giữ hình Boost vẽ sẵn làm dự phòng. */
export default async function DashBanner({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const settings = await getSettings().catch(() => null);
  const banners = parseHomeBanners(settings?.[HOME_BANNERS_KEY]);

  return (
    <div>
      <DashHead title="Banner trang chủ" desc="Banner hiện ở hero đầu trang chủ punistore.com. Ảnh hiện trọn theo tỉ lệ gốc (không cắt), nhiều banner đang bật sẽ tự xoay vòng; bấm vào banner đi tới link đích đã đặt." />
      <DashFlash msg={sp.msg} err={sp.err} />
      <div className={`${cardCls} mb-4`}>
        <BannerDashForm initial={banners} />
      </div>
      <p className="text-[13px] leading-6 text-slate-500">
        Cách dùng: bấm <b>Thêm banner</b> → <b>Tải ảnh lên</b> (ảnh tối đa 6MB) → đặt link đích nếu muốn khách bấm banner đi tới
        trang nào (để trống = banner chỉ hiện, không bấm được) → đặt thứ tự → tick <b>Đang bật</b> → <b>Lưu danh sách</b>.
        Muốn tắt nhanh một banner mà không xoá: bỏ tick “Đang bật” rồi lưu. Khi không còn banner nào bật, trang chủ tự quay về hero Boost mặc định.
      </p>
    </div>
  );
}
