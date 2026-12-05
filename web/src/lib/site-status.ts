import { getSettings } from "./settings";

/**
 * TRẠNG THÁI CỬA HÀNG của web công khai (Tín lệnh 2026-12-04 22:29):
 * hai chế độ đóng cửa tạm thời do chủ shop bật ở /tinklh/cauhinhweb —
 *   - BẢO TRÌ (site_maintenance_*): shop tạm đóng để bảo trì/nâng cấp.
 *   - NGHỈ LỄ (site_holiday_*): shop tạm nghỉ theo dịp lễ, có ngày mở lại.
 * ƯU TIÊN: BẢO TRÌ > NGHỈ LỄ (cả hai cùng bật -> hiện trang bảo trì,
 * vì bảo trì là tình trạng kỹ thuật cấp bách hơn thông báo nghỉ lễ).
 *
 * Đường chảy: middleware (edge, không đọc được DB) hỏi API nội bộ
 * /api/dash/site-status — API này đọc trạng thái ở đây + kiểm quyền
 * miễn chặn cho phiên đang đăng nhập. Trang trạng thái do
 * lib/site-status-page dựng HTML tĩnh (503 + Retry-After).
 */
export type SiteMode = "open" | "maintenance" | "holiday";

export interface SiteStatusData {
  mode: SiteMode;
  siteName: string;
  supportEmail: string;
  discordUrl: string;
  maintenance: { message: string; eta: string };
  holiday: { name: string; message: string; reopen: string };
}

export const MAINTENANCE_DEFAULT_MESSAGE =
  "Shop đang tạm dừng để bảo trì và nâng cấp hệ thống. Bạn quay lại sau ít phút nhé — đơn hàng đã đặt vẫn được xử lý bình thường.";
export const HOLIDAY_DEFAULT_MESSAGE =
  "Shop đang tạm nghỉ lễ. Bạn quay lại sau kỳ nghỉ nhé — chúc bạn và gia đình một kỳ nghỉ vui vẻ!";

export async function getSiteStatusData(): Promise<SiteStatusData> {
  const s = await getSettings();
  const maintenanceOn = s.site_maintenance_enabled === "1";
  const holidayOn = s.site_holiday_enabled === "1";
  return {
    mode: maintenanceOn ? "maintenance" : holidayOn ? "holiday" : "open",
    siteName: (s.site_name || "Puni Store").trim() || "Puni Store",
    supportEmail: (s.support_email || "").trim(),
    discordUrl: (s.discord_invite_url || "").trim(),
    maintenance: {
      message: (s.site_maintenance_message || "").trim(),
      eta: (s.site_maintenance_eta || "").trim(),
    },
    holiday: {
      name: (s.site_holiday_name || "").trim(),
      message: (s.site_holiday_message || "").trim(),
      reopen: (s.site_holiday_reopen || "").trim(),
    },
  };
}
