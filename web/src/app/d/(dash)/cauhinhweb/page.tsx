import { requireDashSession } from "@/lib/discord-dash";
import { getSettings } from "@/lib/settings";
import { DashFlash, DashHead, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { saveSiteConfigAction } from "./actions";
import OgImageField from "./og-upload";
import DashImageField from "../image-field";

export const dynamic = "force-dynamic";

/**
 * CẤU HÌNH WEBSITE + SEO (Tín lệnh 2026-12-01 20:04) — chủ shop
 * tự chỉnh thông tin hiển thị + SEO của web công khai, lưu vào
 * Settings và ÁP DỤNG THẬT: layout gốc sinh thẻ meta từ các khoá
 * này (generateMetadata), trang chủ công khai hiển thị tên/
 * slogan/link Discord/chữ footer theo cấu hình. Chỉ chủ shop.
 */
export default async function CauHinhWebPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const session = await requireDashSession();
  const sp = await searchParams;
  if (!session.isSuper) {
    return (
      <div>
        <DashHead title="Cấu hình website & SEO" desc="Trang này chỉ dành cho chủ shop." />
        <DashFlash msg={sp.msg} err={sp.err} />
      </div>
    );
  }
  const s = await getSettings();
  const indexingOn = s.seo_indexing !== "0";

  return (
    <div className="stack">
      <DashHead
        title="Cấu hình website & SEO"
        desc="Tên web, slogan, thông tin hiển thị chung và SEO của trang công khai. Lưu xong áp dụng ngay — không cần khởi động lại."
      />
      <DashFlash msg={sp.msg} err={sp.err} />

      <form action={saveSiteConfigAction} className="space-y-4">
        <div className={cardCls}>
          <h2 className="mb-3 text-sm font-bold text-slate-900">Thông tin hiển thị chung</h2>
          <div className="grid gap-3">
            <div>
              <label className={labelCls} htmlFor="site_name">Tên website</label>
              <input id="site_name" name="site_name" className={inputCls} defaultValue={s.site_name} required />
            </div>
            <div>
              <label className={labelCls} htmlFor="site_tagline">Slogan / mô tả ngắn (hiện ở đầu trang chủ + chân trang)</label>
              <input id="site_tagline" name="site_tagline" className={inputCls} defaultValue={s.site_tagline} />
            </div>
            <div>
              <label className={labelCls} htmlFor="discord_invite_url">Link Discord (nút “Vào Discord” ở trang chủ — để trống = trỏ về trang tài khoản)</label>
              <input id="discord_invite_url" name="discord_invite_url" className={inputCls} defaultValue={s.discord_invite_url} placeholder="https://discord.gg/…" autoComplete="off" />
            </div>
            <div>
              <label className={labelCls} htmlFor="support_email">Email hỗ trợ chính thức (hiện ở footer trang chủ + bề mặt Hỗ trợ/FAQ phía khách)</label>
              <input id="support_email" name="support_email" className={inputCls} defaultValue={s.support_email} placeholder="support@punistore.com" autoComplete="off" />
            </div>
            <div>
              <label className={labelCls} htmlFor="footer_text">Chữ chân trang (dòng riêng ở cuối trang chủ — để trống = không hiện)</label>
              <input id="footer_text" name="footer_text" className={inputCls} defaultValue={s.footer_text} />
            </div>
            <div>
              <label className={labelCls} htmlFor="dev_facebook_url">Link Facebook nhà phát triển (card “Developed by thanhtinz” ở footer — để trống = ẩn dòng Facebook)</label>
              <input id="dev_facebook_url" name="dev_facebook_url" className={inputCls} defaultValue={s.dev_facebook_url} placeholder="https://www.facebook.com/…" autoComplete="off" />
            </div>
            <div>
              <label className={labelCls} htmlFor="dev_discord_url">Link Discord nhà phát triển (card “Developed by thanhtinz” ở footer — để trống = ẩn dòng Discord)</label>
              <input id="dev_discord_url" name="dev_discord_url" className={inputCls} defaultValue={s.dev_discord_url} placeholder="https://discord.com/users/…" autoComplete="off" />
            </div>
            <DashImageField id="favicon_url" name="favicon_url" label="Favicon — tải ảnh lên (để trống = dùng mặc định)" defaultValue={s.favicon_url} />
          </div>
        </div>

        <div className={cardCls}>
          <h2 className="mb-3 text-sm font-bold text-slate-900">Giao diện theo mùa lễ</h2>
          <div className="grid gap-3">
            <div>
              <label className={labelCls} htmlFor="web_seasonal_theme">Mùa lễ đang áp dụng (chỉ trang chủ + khu khách trên web — không áp vào trang quản trị và Mini App)</label>
              <select id="web_seasonal_theme" name="web_seasonal_theme" className={inputCls} defaultValue={s.web_seasonal_theme === "christmas" ? "christmas" : "off"}>
                <option value="off">Tắt — giao diện thường</option>
                <option value="christmas">Giáng sinh — tuyết rơi nhẹ + dây đèn ở header</option>
              </select>
              <p className="mt-1.5 text-xs text-slate-500">Hiệu ứng tôn trọng tuỳ chọn giảm chuyển động của người xem và không cản thao tác bấm.</p>
            </div>
          </div>
        </div>

        <div className={cardCls}>
          <h2 className="mb-3 text-sm font-bold text-slate-900">SEO — thẻ meta mặc định</h2>
          <div className="grid gap-3">
            <div>
              <label className={labelCls} htmlFor="seo_default_title">Meta title mặc định (để trống = “Tên web — Slogan”)</label>
              <input id="seo_default_title" name="seo_default_title" className={inputCls} defaultValue={s.seo_default_title} />
            </div>
            <div>
              <label className={labelCls} htmlFor="meta_description">Meta description mặc định</label>
              <textarea id="meta_description" name="meta_description" rows={2} className={inputCls} defaultValue={s.meta_description} />
            </div>
            <div>
              <label className={labelCls} htmlFor="og_title">OG title (để trống = dùng tên web)</label>
              <input id="og_title" name="og_title" className={inputCls} defaultValue={s.og_title} />
            </div>
            <div>
              <label className={labelCls} htmlFor="og_description">OG description (để trống = dùng meta description)</label>
              <textarea id="og_description" name="og_description" rows={2} className={inputCls} defaultValue={s.og_description} />
            </div>
            <OgImageField defaultValue={s.og_image_url} />
            <div>
              <label className={labelCls} htmlFor="meta_keywords">Từ khoá (cách nhau bằng dấu phẩy)</label>
              <input id="meta_keywords" name="meta_keywords" className={inputCls} defaultValue={s.meta_keywords} />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <span className="tk-sw"><input type="checkbox" name="seo_indexing" defaultChecked={indexingOn} /><i /></span>
              Cho phép Google lập chỉ mục (bỏ chọn = toàn web noindex)
            </label>
          </div>
        </div>

        <div className={cardCls}>
          <h2 className="mb-1 text-sm font-bold text-slate-900">Trạng thái cửa hàng — Bảo trì &amp; Nghỉ lễ</h2>
          <p className="mb-3 text-xs leading-relaxed text-slate-500">
            Khi bật, mọi trang khách trên web hiện trang trạng thái tương ứng (HTTP 503) thay cho cửa hàng.
            Khu quản trị này, khu nhân viên/quản trị và các API vẫn hoạt động bình thường; tài khoản chủ shop
            đang đăng nhập vẫn xem được web để kiểm tra. Nếu bật cả hai, <b>Bảo trì</b> được ưu tiên hiển thị hơn Nghỉ lễ.
          </p>
          <div className="grid gap-3">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <span className="tk-sw"><input type="checkbox" name="site_maintenance_enabled" defaultChecked={s.site_maintenance_enabled === "1"} /><i /></span>
              Bật chế độ BẢO TRÌ (đóng cửa tạm thời để bảo trì / nâng cấp)
            </label>
            <div>
              <label className={labelCls} htmlFor="site_maintenance_message">Thông báo bảo trì (để trống = dùng câu mặc định)</label>
              <textarea id="site_maintenance_message" name="site_maintenance_message" rows={2} className={inputCls} defaultValue={s.site_maintenance_message} placeholder="Shop đang tạm dừng để bảo trì và nâng cấp hệ thống…" />
            </div>
            <div>
              <label className={labelCls} htmlFor="site_maintenance_eta">Thời gian dự kiến mở lại (chữ tự do, vd: 23:00 hôm nay — để trống = không hiện)</label>
              <input id="site_maintenance_eta" name="site_maintenance_eta" className={inputCls} defaultValue={s.site_maintenance_eta} placeholder="vd: 23:00 hôm nay" autoComplete="off" />
            </div>
            <div className="border-t border-slate-100 pt-3">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <span className="tk-sw"><input type="checkbox" name="site_holiday_enabled" defaultChecked={s.site_holiday_enabled === "1"} /><i /></span>
                Bật chế độ NGHỈ LỄ (shop tạm nghỉ theo dịp lễ)
              </label>
            </div>
            <div>
              <label className={labelCls} htmlFor="site_holiday_name">Dịp lễ (vd: Tết Nguyên Đán 2027)</label>
              <input id="site_holiday_name" name="site_holiday_name" className={inputCls} defaultValue={s.site_holiday_name} placeholder="vd: Tết Nguyên Đán" autoComplete="off" />
            </div>
            <div>
              <label className={labelCls} htmlFor="site_holiday_message">Thông báo nghỉ lễ (để trống = dùng câu mặc định)</label>
              <textarea id="site_holiday_message" name="site_holiday_message" rows={2} className={inputCls} defaultValue={s.site_holiday_message} placeholder="Shop đang tạm nghỉ lễ…" />
            </div>
            <div>
              <label className={labelCls} htmlFor="site_holiday_reopen">Ngày mở lại (chữ tự do, vd: Mùng 4 Tết — để trống = không hiện)</label>
              <input id="site_holiday_reopen" name="site_holiday_reopen" className={inputCls} defaultValue={s.site_holiday_reopen} placeholder="vd: Mùng 4 Tết" autoComplete="off" />
            </div>
          </div>
        </div>

        <button type="submit" className={btnPrimary}>Lưu cấu hình</button>
      </form>
    </div>
  );
}
