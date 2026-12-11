import { headers } from "next/headers";
import { getSettings, normalizeSiteUrl, DEFAULT_SETTINGS } from "./settings";

/** Các helper về "địa chỉ gốc + tên web" dùng chung cho các cổng thanh
 *  toán còn lại (Boltcoin). Trước đây nằm trong lib/payments.ts (cổng quốc
 *  tế PayPal/Stripe) — tách ra đây khi gỡ hai cổng đó (lệnh Tín
 *  2026-11-14) để Boltcoin không phụ thuộc vào lib sắp xoá. */

/** Origin để dựng URL quay về sau thanh toán: admin đã cấu hình Liên kết
 *  web (setting site_url) thì ĐÓ là gốc chính thức, thắng mọi nguồn khác.
 *  Chưa cấu hình thì giữ logic cũ: CHỈ tin Host thuộc hệ thống (domain
 *  chính đã cấu hình) — không lấy thẳng header Host lạ (kẻ tấn công chèn
 *  Host để link quay về trỏ sang trang giả mạo). */
export async function siteOrigin(): Promise<string> {
  const s = await getSettings().catch(() => null);
  const configured = normalizeSiteUrl(s?.site_url);
  if (configured) return configured;
  const h = await headers();
  const rawHost = (h.get("x-forwarded-host") || h.get("host") || "").split(",")[0].trim();
  const host = rawHost.split(":")[0].toLowerCase();
  if (host === "localhost" || host.startsWith("127.")) return `http://${rawHost}`;
  const mainHost = (process.env.MAIN_HOST || "").toLowerCase();
  if (host && mainHost && host === mainHost) return `https://${host}`;
  const envUrl = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  return envUrl || "http://localhost:3000";
}

/** Tên web hiển thị PHÍA CỔNG (mô tả đơn Boltcoin): luôn đọc từ setting
 *  site_name — không hardcode tên web riêng ở tầng cổng (luật cấu hình
 *  đợt 120). */
export async function gatewaySiteName(): Promise<string> {
  const s = await getSettings().catch(() => null);
  return (s?.site_name || "").trim() || DEFAULT_SETTINGS.site_name;
}
