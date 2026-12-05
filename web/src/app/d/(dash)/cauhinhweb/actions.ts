"use server";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { setSetting } from "@/lib/settings";
import { dashBack, dashStr, rethrowNextSignal } from "../ui";

const PAGE = "/tinklh/cauhinhweb";

/**
 * Lưu CẤU HÌNH WEBSITE + SEO (Tín lệnh 2026-12-01 20:04) — chủ
 * shop tự chỉnh: tên web, slogan, link Discord, chữ footer +
 * SEO (meta title/description mặc định, OG, từ khoá, index/
 * noindex, favicon). Giá trị lưu vào Settings (dữ liệu CÔNG
 * KHAI — không mã hoá) và ÁP DỤNG THẬT: layout gốc đọc các khoá
 * này trong generateMetadata (title/description/OG/keywords/
 * robots), trang chủ công khai đọc tên/slogan/link/footer.
 * Chỉ chủ shop (isSuper), có audit (chỉ ghi TÊN các trường đã
 * đổi, không ghi giá trị nhạy cảm — các giá trị này đều công
 * khai nhưng audit gọn vẫn đủ truy vết).
 */
const FIELDS = [
  "site_name", "site_tagline", "discord_invite_url", "support_email", "footer_text",
  "dev_facebook_url", "dev_discord_url",
  "seo_default_title", "meta_description", "og_title", "og_description",
  "og_image_url", "meta_keywords", "favicon_url",
] as const;

export async function saveSiteConfigAction(formData: FormData) {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Trang này chỉ dành cho chủ shop.");
  try {
    const changed: string[] = [];
    for (const key of FIELDS) {
      const v = dashStr(formData, key);
      await setSetting(key, v);
      changed.push(key);
    }
    // Công tắc lập chỉ mục: checkbox bật = cho index ("1"), tắt
    // = noindex toàn web ("0") — layout đọc seo_indexing === "0".
    await setSetting("seo_indexing", formData.get("seo_indexing") ? "1" : "0");
    changed.push("seo_indexing");
    // Giao diện theo mùa lễ (bề mặt web mới): CHỈ nhận giá trị
    // trong danh sách cho phép (off | christmas), giá trị lạ
    // rơi về "off" — trang chủ + khu /user cửa web đọc khoá
    // web_seasonal_theme để bật hiệu ứng (tuyết rơi + dây đèn
    // header). Khoá riêng, không đụng seasonal_theme của hệ
    // trang trí cũ (lib/seasonal).
    const seasonal = dashStr(formData, "web_seasonal_theme");
    await setSetting("web_seasonal_theme", seasonal === "christmas" ? "christmas" : "off");
    changed.push("web_seasonal_theme");
    // TRẠNG THÁI CỬA HÀNG (Tín lệnh 2026-12-04 22:29): công tắc
    // bảo trì / nghỉ lễ + nội dung trang trạng thái — middleware
    // đọc qua /api/dash/site-status (lib/site-status), ưu tiên
    // bảo trì > nghỉ lễ. Nội dung chủ shop tự soạn nên cắt độ dài
    // an toàn (chặn lạm dụng ô nhập) và trang trạng thái luôn
    // escape HTML khi hiển thị.
    await setSetting("site_maintenance_enabled", formData.get("site_maintenance_enabled") ? "1" : "0");
    await setSetting("site_maintenance_message", dashStr(formData, "site_maintenance_message").slice(0, 1000));
    await setSetting("site_maintenance_eta", dashStr(formData, "site_maintenance_eta").slice(0, 120));
    await setSetting("site_holiday_enabled", formData.get("site_holiday_enabled") ? "1" : "0");
    await setSetting("site_holiday_name", dashStr(formData, "site_holiday_name").slice(0, 120));
    await setSetting("site_holiday_message", dashStr(formData, "site_holiday_message").slice(0, 1000));
    await setSetting("site_holiday_reopen", dashStr(formData, "site_holiday_reopen").slice(0, 120));
    changed.push("site_maintenance_enabled", "site_holiday_enabled");
    await dashAudit(session, "dash.site_config.save", "settings", null,
      `Lưu cấu hình website + SEO (các trường: ${changed.join(", ")})`);
    dashBack(PAGE, "msg", "Đã lưu cấu hình website + SEO — áp dụng ngay cho trang chủ và thẻ meta của web.");
  } catch (e) {
    rethrowNextSignal(e);
    dashBack(PAGE, "err", e instanceof Error ? e.message : "Không lưu được cấu hình.");
  }
}
