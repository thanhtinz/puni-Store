/**
 * HTML của TRANG TRẠNG THÁI cửa hàng (bảo trì / nghỉ lễ) — file này
 * PHẢI thuần string, KHÔNG import gì (middleware edge import trực
 * tiếp để trả 503 mà không cần render React). Thiết kế khớp ngôn
 * ngữ web công khai: nền #F5F7FA, thẻ trắng bo 24px viền #E4E9F2,
 * nút gradient xanh tươi #3B82F6 -> #2563EB chữ trắng, icon SVG vẽ
 * tay (không emoji). Mọi chuỗi cấu hình đều qua escapeHtml vì đây
 * là nội dung chủ shop tự soạn (chống XSS ở bề mặt công khai).
 */
export interface SiteStatusPayload {
  mode: "maintenance" | "holiday";
  siteName: string;
  supportEmail: string;
  discordUrl: string;
  maintenance: { message: string; eta: string };
  holiday: { name: string; message: string; reopen: string };
}

function esc(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const ICON_WRENCH = `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/></svg>`;
const ICON_SUN = `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`;
const ICON_DISCORD = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.32 4.37a19.8 19.8 0 0 0-4.93-1.51 13.78 13.78 0 0 0-.64 1.28 18.27 18.27 0 0 0-5.5 0 13.78 13.78 0 0 0-.64-1.28h-.05A19.74 19.74 0 0 0 3.64 4.37C.51 9.05-.32 13.58.1 18.06a19.9 19.9 0 0 0 6.04 3.03c.24-.33.47-.68.66-1.04a12.9 12.9 0 0 1-1.04-.5c.09-.07.17-.14.25-.21a14.2 14.2 0 0 0 12.02 0c.08.07.17.14.25.21-.33.2-.68.36-1.04.5.19.36.42.71.66 1.04a19.84 19.84 0 0 0 6.04-3.03c.5-5.18-.84-9.68-3.62-13.69ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42s.95-2.42 2.16-2.42 2.18 1.09 2.16 2.42c0 1.34-.95 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.15-1.08-2.15-2.42s.95-2.42 2.15-2.42 2.18 1.09 2.16 2.42c0 1.34-.95 2.42-2.16 2.42Z"/></svg>`;
const ICON_CLOCK = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;

export function renderSiteStatusHtml(p: SiteStatusPayload): string {
  const isMaint = p.mode === "maintenance";
  const title = isMaint
    ? "Shop đang bảo trì"
    : p.holiday.name
      ? `Shop tạm nghỉ — ${p.holiday.name}`
      : "Shop đang tạm nghỉ lễ";
  const message = isMaint
    ? p.maintenance.message ||
      "Shop đang tạm dừng để bảo trì và nâng cấp hệ thống. Bạn quay lại sau ít phút nhé — đơn hàng đã đặt vẫn được xử lý bình thường."
    : p.holiday.message ||
      "Shop đang tạm nghỉ lễ. Bạn quay lại sau kỳ nghỉ nhé — chúc bạn và gia đình một kỳ nghỉ vui vẻ!";
  const when = isMaint ? p.maintenance.eta : p.holiday.reopen;
  const whenLabel = isMaint ? "Dự kiến mở lại" : "Ngày mở lại";
  const discordBtn = /^https:\/\//i.test(p.discordUrl)
    ? `<a class="btn" href="${esc(p.discordUrl)}" target="_blank" rel="noopener noreferrer">${ICON_DISCORD}<span>Vào Discord của shop</span></a>`
    : "";
  const supportLine = p.supportEmail
    ? `<p class="support">Cần hỗ trợ gấp? Gửi email tới <a href="mailto:${esc(p.supportEmail)}">${esc(p.supportEmail)}</a></p>`
    : "";
  const whenPill = when
    ? `<div class="when">${ICON_CLOCK}<span>${esc(whenLabel)}: <b>${esc(when)}</b></span></div>`
    : "";
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta http-equiv="refresh" content="180">
<title>${esc(title)} — ${esc(p.siteName)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: "Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #F5F7FA; color: #0F172A; min-height: 100dvh; display: flex; align-items: center; justify-content: center; padding: 20px 16px; background-image: radial-gradient(600px 300px at 15% -5%, rgba(59,130,246,.14), transparent 60%), radial-gradient(700px 340px at 90% 0%, rgba(37,99,235,.10), transparent 60%); }
  .card { width: 100%; max-width: 460px; background: #fff; border: 1px solid #E4E9F2; border-radius: 24px; box-shadow: 0 18px 44px -18px rgba(15,42,107,.22); padding: 36px 28px 28px; text-align: center; }
  .icon { width: 76px; height: 76px; margin: 0 auto 18px; border-radius: 999px; background: #EEF4FF; display: flex; align-items: center; justify-content: center; }
  .brand { font-size: 12px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #2563EB; margin-bottom: 8px; }
  h1 { font-size: 25px; font-weight: 800; line-height: 1.25; color: #0F2A6B; }
  .msg { margin-top: 12px; font-size: 14.5px; line-height: 1.65; color: #475569; white-space: pre-line; }
  .when { margin: 20px auto 0; display: inline-flex; align-items: center; gap: 7px; background: #EEF4FF; color: #1D4ED8; border: 1px solid #D7E5FF; border-radius: 999px; padding: 7px 14px; font-size: 13px; }
  .when b { font-weight: 700; }
  .btn { margin-top: 24px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; background-image: linear-gradient(120deg, #3B82F6, #2563EB); color: #fff; font-weight: 700; font-size: 14.5px; text-decoration: none; border-radius: 14px; padding: 12px 22px; box-shadow: 0 10px 22px -10px rgba(37,99,235,.55); }
  .btn:hover { filter: brightness(1.07); }
  .support { margin-top: 18px; font-size: 13px; color: #64748B; }
  .support a { color: #2563EB; font-weight: 600; text-decoration: none; }
  .foot { margin-top: 22px; padding-top: 16px; border-top: 1px solid #EEF2F7; font-size: 12px; color: #94A3B8; }
</style>
</head>
<body>
  <main class="card">
    <div class="icon">${isMaint ? ICON_WRENCH : ICON_SUN}</div>
    <div class="brand">${esc(p.siteName)}</div>
    <h1>${esc(title)}</h1>
    <p class="msg">${esc(message)}</p>
    ${whenPill}
    ${discordBtn ? `<div>${discordBtn}</div>` : ""}
    ${supportLine}
    <div class="foot">Trang tự tải lại sau ít phút — shop mở lại là bạn vào được ngay.</div>
  </main>
</body>
</html>`;
}
