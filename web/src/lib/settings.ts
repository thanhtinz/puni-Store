import { prisma } from "./db";
import { encryptSecret, decryptSecret, isSecretSettingKey } from "./secret-box";

export const DEFAULT_SETTINGS: Record<string, string> = {
  // Thiết lập lần đầu (lệnh Tín 2026-11-11): "1" = đã tạo tài khoản quản trị
  // đầu tiên qua trang /setup. Bản cài mới KHÔNG có tài khoản mẫu/mặc định nào;
  // chừng nào users còn trống và cờ này chưa bật thì mọi trang khách bị dẫn về
  // /setup. Cờ chỉ lật một lần (xem lib/setup.ts).
  setup_completed: "",
  site_name: "Puni Store",
  // Liên kết web (URL/domain CHÍNH THỨC — luật cấu hình Tín ban hành
  // 2026-11-13, đợt 120): admin cấu hình tại Cấu hình → Chung → Thương hiệu.
  // Đã cấu hình (hợp lệ) thì giá trị này THẮNG biến môi trường
  // NEXT_PUBLIC_SITE_URL ở mọi điểm đọc qua siteUrlFromSettings/getSiteUrl/
  // siteOrigin; để trống thì rơi về env/host của request như trước.
  site_url: "",
  site_tagline: "Tài khoản Premium & Sản phẩm số — tự động 24/7",
  site_logo_text: "B",
  support_widget_enabled: "1",
  livechat_enabled: "1",
  support_telegram: "",
  support_facebook: "",
  support_zalo: "",
  support_hotline: "",
  // Giao diện mặc định cho khách mới (khách tự đổi được, lưu trên máy họ)
  default_accent: "blue",
  default_mode: "light",
  // Nạp ngân hàng
  bank_name: "",
  bank_account: "",
  bank_holder: "",
  bank_branch: "",
  // MoMo
  momo_phone: "",
  momo_name: "",
  // Nạp tiền
  deposit_min: "130000", // VNĐ nguyên (GĐ3; bản cũ 500 = $5 dạng cent)
  // Bảo vệ lợi nhuận: "1" = chặn đặt đơn khi giá bán sau chiết khấu thấp hơn giá vốn
  profit_protection: "1",
  // Tỉ giá USD (khoá legacy — tỉ giá hiệu lực do hệ FX ở lib/rates đồng bộ vào đây)
  cron_secret: "",
  // Ngày (YYYY-MM-DD) đã chạy đồng bộ catalog tự động gần nhất — cron đóng
  // dấu TRƯỚC khi chạy để mỗi ngày chỉ đồng bộ 1 lần (lệnh Tín 2026-11-17).
  catalog_autosync_day: "",
  premium_max_qty: "50",
  order_max_links: "50",
  session_days: "7",
  // Hoa hồng giới thiệu (% trên giao dịch MUA của người được giới thiệu) — trang Giới thiệu bạn bè.
  // Hoa hồng cộng vào SỐ DƯ HOA HỒNG riêng; rút về ví chính khi đạt mức tối thiểu dưới đây.
  affiliate_percent: "0", // mặc định 0% (dọn hardcode 2026-11-23): % hoa hồng CHỈ do admin đặt — code không tự bịa (production đã có dòng DB riêng)
  affiliate_withdraw_min: "130000", // VNĐ nguyên (GĐ3; bản cũ 500 = $5 dạng cent)
  // Gói thành viên PASS (lib/pass.ts, trang bán /pass — mẫu ldshop Pass, lệnh Tín
  // 2026-11-12): MỌI giá trị thương mại đều do admin đặt tại Cấu hình → tab Pass,
  // không hardcode. pass_enabled "0" = tắt hẳn (ẩn menu + trang). Giá kỳ = 0đ =
  // không bán kỳ đó. Phạm vi pass_scope: ALL | PREMIUM. Quà tháng: cặp
  // product/variant id của sản phẩm Premium admin chọn sẵn (trống = không có quà).
  pass_enabled: "0",
  pass_name: "",
  pass_price_1m: "0",
  pass_price_3m: "0",
  pass_price_12m: "0",
  pass_cashback_percent: "0",
  pass_discount_percent: "0",
  pass_scope: "ALL",
  pass_gift_product_id: "",
  pass_gift_variant_id: "",
  // Thưởng nạp dạng JSON: [{"from":500000,"percent":2},{"from":2000000,"percent":5}]
  // Mặc định RỖNG = không thưởng (dọn hardcode 2026-11-23): mốc thưởng là quyết
  // định thương mại, CHỈ do admin đặt tại Cấu hình nạp tiền — code không tự bịa
  // mốc/% thay admin. (Production đã có sẵn dòng DB "[]" nên không đổi hành vi.)
  deposit_bonus_tiers: "[]",
  maintenance: "0",
  announcement_bar: "",
  // Trang trí mùa lễ hội (Tín duyệt thiết kế 2026-11-11): "1" = bật trang trí
  // toàn site theo seasonal_theme — 9 theme trong lib/seasonal (tet | noel |
  // halloween | trungthu | phucsinh | blackfriday | valentine | nammoi | quockhanh).
  seasonal_decor_enabled: "0",
  seasonal_theme: "tet",
  sys_announce_enabled: "1",
  sys_announce_content: "",
  // Landing + thương hiệu mở rộng + SEO (Cài đặt → Landing Page / Chung)
  logo_url: "",
  logo_menu_url: "",
  favicon_url: "",
  // Link mời vào server Discord của shop — trang Cấu hình website
  // & SEO ở /tinklh (/tinklh/cauhinhweb) sửa; trang chủ công khai
  // dùng cho nút "Vào server" + icon Discord ở footer. Trống =
  // rơi về "/user" như trước (không bịa link mời).
  discord_invite_url: "",
  /* Email HỖ TRỢ chính thức của shop (Tín lệnh 2026-12-01 20:49):
   * hiện ở footer trang chủ, bề mặt Hỗ trợ/FAQ phía khách và
   * trang chính sách — chủ shop sửa ở /tinklh/cauhinhweb. */
  support_email: "support@punistore.com",
  /* Giao diện THEO MÙA LỄ cho bề mặt WEB MỚI (Tín lệnh
   * 2026-12-01 22:03): "off" | "christmas" — chủ shop chọn ở
   * /tinklh/cauhinhweb; áp dụng CHỈ ở trang chủ + khu /user
   * cửa web (tuyết rơi nhẹ + dây đèn header). Khoá RIÊNG
   * "web_seasonal_theme" — KHÔNG dùng chung seasonal_theme
   * của hệ trang trí cũ (lib/seasonal, 9 theme) để hai hệ
   * không giẫm nhau. Dash và Mini App KHÔNG áp. */
  web_seasonal_theme: "off",
  /* TRẠNG THÁI CỬA HÀNG của web công khai (Tín lệnh 2026-12-04
   * 22:29): BẢO TRÌ (site_maintenance_*) + NGHỈ LỄ (site_holiday_*)
   * — chủ shop bật/tắt + soạn nội dung ở /tinklh/cauhinhweb; khi
   * bật, middleware chặn mọi trang khách bằng trang trạng thái 503
   * tương ứng (lib/site-status + api/dash/site-status). Ưu tiên:
   * BẢO TRÌ thắng NGHỈ LỄ khi cả hai cùng bật. Khu /tinklh, /staff,
   * /admin, Mini App và /api KHÔNG bị chặn; chủ shop (phiên dash
   * super-admin hoặc phiên web quyền admin) được miễn để xem trước.
   * Khoá RIÊNG "site_*" — KHÔNG dùng chung khoá "maintenance" cũ
   * của web shop mẹ (dashboard/layout cũ đọc khoá đó). */
  site_maintenance_enabled: "0",
  site_maintenance_message: "",
  site_maintenance_eta: "",
  site_holiday_enabled: "0",
  site_holiday_name: "",
  site_holiday_message: "",
  site_holiday_reopen: "",
  // Snapshot tỉ giá đa tiền tệ (lib/fx.ts tự ghi — JSON {base,
  // rates, fetchedAt}; KHÔNG sửa tay).
  fx_snapshot_json: "",
  // PayMeGate (cổng thẻ/crypto của WEB — lib/paymegate.ts): key +
  // signing secret do chủ shop dán; khoá chứa "api_key"/"secret"
  // nên tự mã hoá khi lưu. Chưa bật/chưa key -> ẩn khỏi checkout.
  paymegate_enabled: "0",
  paymegate_api_key: "",
  paymegate_signing_secret: "",
  paymegate_methods: "*",
  /* Liên hệ NHÀ PHÁT TRIỂN (dòng "Lập trình bởi thanhtinz" ở
   * footer cửa web + trang chủ — Tín lệnh 2026-12-01 21:18):
   * bấm tên mở card nhỏ chứa các dòng liên hệ ĐÃ CÓ link; sửa ở
   * /tinklh/cauhinhweb, không phải sửa code. Discord điền sẵn
   * hồ sơ của Tín; Facebook để trống tới khi Tín điền. */
  dev_discord_url: "https://discord.com/users/847746890808164383",
  dev_facebook_url: "https://www.facebook.com/thanhtinzz",
  meta_description: "",
  meta_keywords: "",
  og_image_url: "",
  contact_email: "",
  footer_text: "",
  // Thông báo & điều khoản (Cài đặt → Thông báo)
  home_modal_enabled: "0",
  home_modal_content: "",
  terms_enabled: "0",
  terms_title: "Quy định & Điều khoản sử dụng hệ thống",
  terms_content: "",
  terms_version: "1",
  terms_checkbox_text: "Tôi đã đọc và đồng ý với điều khoản sử dụng",
  terms_button_text: "Xác nhận & Tiếp tục",
  // Bot Telegram theo dịch vụ (JSON [{id,name,token,chatId}]) — Cài đặt → Telegram
  telegram_bots: "[]",
  // Chính sách mật khẩu (Cài đặt → Bảo mật / Bảo mật nâng cao)
  pw_require_upper: "0",
  pw_require_number: "0",
  pw_require_special: "0",
  // reCAPTCHA v2 (Cài đặt → Bảo mật)
  recaptcha_enabled: "0",
  recaptcha_site_key: "",
  recaptcha_secret: "",
  recaptcha_login: "0",
  recaptcha_register: "0",
  recaptcha_forgot: "0", // bổ sung cùng đợt Turnstile 2026-11-15: trước đây trang quên mật khẩu chưa hề áp captcha dù chữ trong admin có nhắc
  // Cloudflare Turnstile (bổ sung 2026-11-15, mẫu Boltcoin — Cài đặt → Bảo
  // mật): chạy song song với reCAPTCHA, form nào bật cả hai thì phải qua
  // cả hai. turnstile_secret khớp regex khoá bí mật nên tự mã hoá khi lưu.
  turnstile_enabled: "0",
  turnstile_site_key: "",
  turnstile_secret: "",
  turnstile_login: "0",
  turnstile_register: "0",
  turnstile_forgot: "0",
  // Đăng nhập MẠNG XÃ HỘI qua OAuth (2026-11-20, lệnh Tín: gom cấu hình
  // vào MỘT chỗ ở Admin → Bảo mật, cùng nhà với cấu hình đăng nhập
  // Google): mỗi nhà cung cấp một bộ enabled/client_id/client_secret
  // riêng, cấu hình ở ứng dụng OAuth RIÊNG của nhà cung cấp đó (Discord
  // dùng app riêng, KHÔNG dùng bot bán hàng). Client Secret khớp regex
  // khoá bí mật nên tự mã hoá khi lưu. Bật + đủ 2 khoá mới hiện nút
  // đăng nhập trên web.
  social_google_enabled: "0",
  social_google_client_id: "",
  social_google_client_secret: "",
  social_facebook_enabled: "0",
  social_facebook_client_id: "",
  social_facebook_client_secret: "",
  // Bảo mật Enterprise GĐ1: bắt buộc tài khoản quản trị bật 2FA + whitelist IP vào khu quản trị
  admin_2fa_required: "1", // "1" = ADMIN/STAFF web mẹ + chủ/Admin panel con chưa bật 2FA thì bị dẫn đi thiết lập, chưa vào được khu quản trị
  stepup_required: "1", // "1" = thao tác nhạy cảm (API key, duyệt tiền, cấu hình…) phải xác thực lại (step-up, hiệu lực 30 phút); "0" = tắt hẳn — chỉnh ở Admin → Bảo mật → Chính sách (lệnh Tín 2026-11-17)
  admin_ip_whitelist: "", // mỗi IP 1 dòng; để trống = tắt (không chặn ai)
  emergency_lockdown: "0", // "1" = khoá khẩn cấp: khách không đăng nhập mới / đặt đơn / nạp / mua premium được (GĐ2)
  lockdown_reason: "", // lý do khoá khẩn cấp, hiện cho khách khi bị chặn
  stepup_amount_threshold: "2600000", // duyệt nạp từ số tiền này (VNĐ nguyên, GĐ3; bản cũ 10000 = $100 dạng cent) phải xác thực lại (step-up); 0 = mọi lần duyệt
  // Bảo mật Enterprise GĐ3: Fraud Detection + Risk Score 0-100 (lib/risk.ts) — ngưỡng hành động
  risk_watch: "40", // >= ngưỡng này: gắn cờ theo dõi, hiện ở Trung tâm bảo mật
  risk_restrict: "70", // >= ngưỡng này: chặn tạo đơn + tạo lệnh nạp mới cho tới khi admin duyệt
  risk_critical: "90", // >= ngưỡng này: cấp CRITICAL chờ admin duyệt (không tự khoá tiền/khoá tài khoản)
  // GĐ3: trọng số từng tín hiệu rủi ro (điểm tối đa mỗi tín hiệu bị chặn bởi trần trong code)
  risk_w_shared: "10", // điểm cho MỖI tài khoản khác dùng chung IP/thiết bị đăng nhập gần nhất
  risk_w_faillogin: "3", // điểm cho mỗi lần đăng nhập thất bại trong 7 ngày
  risk_w_login_locked: "15", // điểm cộng thêm khi tài khoản đang bị khoá tạm vì đăng nhập sai nhiều lần
  risk_w_ipban: "25", // điểm nếu IP đăng nhập gần đây của tài khoản nằm trong danh sách cấm IP
  risk_w_deposit_reject: "30", // điểm tối đa theo tỉ lệ lệnh nạp bị từ chối (cần tối thiểu 3 lệnh nạp)
  risk_w_deposit_velocity: "20", // điểm khi số lệnh nạp trong 24 giờ vượt ngưỡng dưới
  risk_deposit_velocity_count: "8", // ngưỡng số lệnh nạp trong 24 giờ bị coi là bất thường
  risk_w_young_big: "15", // điểm khi tài khoản mới nạp 1 lần lớn bất thường
  risk_young_days: "7", // tuổi tài khoản (ngày) bị coi là "mới"
  risk_big_deposit_vnd: "5200000", // số tiền 1 lần nạp (VNĐ nguyên, GĐ3) bị coi là "lớn" với tài khoản mới
  risk_w_order_burst: "20", // điểm khi số đơn tạo trong 1 giờ vượt ngưỡng dưới
  risk_order_burst_count: "20", // ngưỡng số đơn trong 1 giờ bị coi là spam
  risk_w_cancel_ratio: "20", // điểm khi tỉ lệ đơn huỷ/hoàn cao (tối thiểu 10 đơn)
  risk_w_api_errors: "20", // điểm khi số lỗi gọi API reseller trong 24 giờ vượt ngưỡng dưới
  risk_api_error_count: "50", // ngưỡng lỗi API trong 24 giờ bị coi là lạm dụng
  risk_w_refunds: "20", // điểm khi số lần hoàn tiền/bảo hành trong 30 ngày từ 3 lần trở lên
  // GĐ3: Passkey (WebAuthn) — "1" = cho phép đăng ký + đăng nhập bằng Face ID/Touch ID/Windows Hello
  passkeys_enabled: "1",
  // GĐ3: xoay vòng khoá phiên — khoá ký JWT lưu trong DB (mã hoá bằng secret-box khi có
  // APP_ENC_KEY); trống = dùng AUTH_SECRET ở env như trước. Khoá cũ (prev) còn hiệu lực 7 ngày.
  session_secret: "",
  session_secret_prev: "",
  session_secret_rotated_at: "",
  // Chống brute-force đăng nhập (Cài đặt → Bảo mật)
  bf_enabled: "1",
  bf_max_attempts: "10",
  bf_lock_seconds: "300",
  // Bảo mật đăng ký (Bảo mật nâng cao)
  reg_honeypot: "1",
  reg_block_disposable: "0",
  reg_max_per_ip_hour: "5",
  reg_banned_domains: "mailinator.com\nyopmail.com\ntemp-mail.com\nthrowawaymail.com\nguerrillamail.com",
  smtp_enabled: "1",
  smtp_from_name: "",
  // (% giảm theo cấp bậc level_discount_* ĐÃ XOÁ 2026-11-23: giảm giá theo cấp
  // đã bỏ hẳn khỏi đường tính giá từ lâu — không còn code nào đọc 4 khoá này,
  // không có dòng DB trên production, không có UI admin. Giảm giá nay chỉ còn
  // flash sale + mã giảm + Pass.)
  // Email SMTP (Email Marketing + mail hệ thống)
  smtp_host: "",
  smtp_port: "587",
  smtp_user: "",
  smtp_pass: "",
  smtp_from: "",
  smtp_secure: "0",
  // Telegram báo tin cho admin (đơn mới / nạp thành công / ticket mới)
  telegram_bot_token: "",
  telegram_chat_id: "",
  telegram_notify: "0",
  // Báo tin & báo cáo đa kênh cho admin (Email / Discord + sự kiện + báo cáo ngày)
  alert_email_enabled: "0",
  alert_email_to: "",
  // Email nhận RIÊNG theo sự kiện (đợt 111, Tín chốt 2026-11-12): điền thì sự
  // kiện đó gửi tới danh sách này; để trống thì dùng danh sách chung
  // alert_email_to như hành vi cũ. Khoá động alert_email_to_<event> theo
  // ALERT_EVENTS trong lib/alerts.ts.
  alert_email_to_premium_order: "",
  alert_email_to_deposit_pending: "",
  alert_email_to_deposit_success: "",
  alert_email_to_ticket: "",
  alert_email_to_new_user: "",
  alert_email_to_risk: "",
  alert_email_to_low_balance: "",
  alert_email_to_stock: "",
  // Ngưỡng "sắp hết kho" cho sự kiện stock: tồn còn lại rơi xuống bằng/dưới
  // số này thì cảnh báo 1 lần khi vừa vượt mốc. 0 = tắt cảnh báo sắp hết,
  // chỉ báo khi hết kho hẳn (tồn chạm 0).
  alert_stock_low_threshold: "5",
  alert_discord_enabled: "0",
  alert_discord_webhook: "",
  alert_events: "",
  // EMAIL TỰ ĐỘNG CHO KHÁCH (đợt 119 — lib/customer-mail.ts): công tắc tổng
  // MẶC ĐỊNH TẮT — chỉ gửi khi admin bật tại Báo cáo & Thông báo VÀ SMTP đã
  // cấu hình. Công tắc riêng từng sự kiện customer_mail_ev_<event> mặc định
  // bật (chỉ có tác dụng khi công tắc tổng bật). Mẫu thư mailtpl_<event>_*
  // (tiêu đề + thân, VI/EN) admin sửa cùng chỗ; biến dạng {{ten_bien}}.
  customer_mail_enabled: "0",
  customer_mail_ev_order_created: "1",
  customer_mail_ev_order_delivered: "1",
  customer_mail_ev_order_refunded: "1",
  customer_mail_ev_deposit_success: "1",
  customer_mail_ev_ticket_replied: "1",
  customer_mail_ev_pass_purchased: "1",
  customer_mail_ev_pass_auto_renew: "1",
  customer_mail_ev_pass_auto_renew_failed: "1",
  customer_mail_ev_login_alert: "1",
  customer_mail_ev_announcement: "1",
  customer_mail_ev_price_changed: "1",
  mailtpl_price_changed_subject_vi: "Giá {{product_name}} vừa thay đổi — {{site_name}}",
  mailtpl_price_changed_body_vi: `Chào {{username}},

Sản phẩm bạn đã bật chuông báo giá vừa thay đổi giá:

{{product_name}}
Giá cũ: {{old_price}} → Giá mới: {{new_price}}

Xem sản phẩm tại: {{product_url}}

Nếu không còn muốn nhận báo giá của sản phẩm này, hãy tắt chuông báo giá ngay trên trang sản phẩm.`,
  mailtpl_price_changed_subject_en: "{{product_name}} price update — {{site_name}}",
  mailtpl_price_changed_body_en: `Hi {{username}},

A product you are price-watching has changed price:

{{product_name}}
Old price: {{old_price}} → New price: {{new_price}}

View the product: {{product_url}}

If you no longer want price alerts for this product, turn off the price bell on its product page.`,
  mailtpl_order_created_subject_vi: "Đã nhận đơn {{order_code}} — {{site_name}}",
  mailtpl_order_created_body_vi: `Chào {{username}},

Đơn hàng {{order_code}} của bạn đã được tạo thành công.

Sản phẩm: {{product_name}} — {{variant_name}}
Số lượng: {{quantity}}
Tổng tiền: {{total}}

Xem chi tiết đơn tại: {{order_url}}

Cảm ơn bạn đã mua hàng tại {{site_name}}.`,
  mailtpl_order_created_subject_en: "Order {{order_code}} received — {{site_name}}",
  mailtpl_order_created_body_en: `Hi {{username}},

Your order {{order_code}} has been created successfully.

Product: {{product_name}} — {{variant_name}}
Quantity: {{quantity}}
Total: {{total}}

View your order: {{order_url}}

Thank you for shopping at {{site_name}}.`,
  mailtpl_order_delivered_subject_vi: "Đơn {{order_code}} đã giao — {{site_name}}",
  mailtpl_order_delivered_body_vi: `Chào {{username}},

Đơn hàng {{order_code}} ({{product_name}} — {{variant_name}}) đã được giao.

Nội dung đã giao:
{{delivery_content}}

Bạn cũng có thể xem lại bất cứ lúc nào tại: {{order_url}}

Cảm ơn bạn đã mua hàng tại {{site_name}}.`,
  mailtpl_order_delivered_subject_en: "Order {{order_code}} delivered — {{site_name}}",
  mailtpl_order_delivered_body_en: `Hi {{username}},

Your order {{order_code}} ({{product_name}} — {{variant_name}}) has been delivered.

Delivered content:
{{delivery_content}}

You can also view it any time at: {{order_url}}

Thank you for shopping at {{site_name}}.`,
  mailtpl_order_refunded_subject_vi: "Hoàn tiền đơn {{order_code}} — {{site_name}}",
  mailtpl_order_refunded_body_vi: `Chào {{username}},

Đơn hàng {{order_code}} ({{product_name}}) đã được xử lý hoàn tiền.

Số tiền hoàn về ví: {{refund_amount}}
Số dư ví hiện tại: {{balance}}

Xem chi tiết đơn tại: {{order_url}}

Nếu bạn cần hỗ trợ thêm, hãy tạo ticket trên website để được giúp.`,
  mailtpl_order_refunded_subject_en: "Refund for order {{order_code}} — {{site_name}}",
  mailtpl_order_refunded_body_en: `Hi {{username}},

Your order {{order_code}} ({{product_name}}) has been refunded.

Amount returned to your wallet: {{refund_amount}}
Current wallet balance: {{balance}}

View your order: {{order_url}}

If you need more help, please open a support ticket on the website.`,
  mailtpl_deposit_success_subject_vi: "Nạp tiền thành công +{{amount}} — {{site_name}}",
  mailtpl_deposit_success_body_vi: `Chào {{username}},

Ví của bạn vừa được cộng tiền thành công.

Mã nạp: {{deposit_code}}
Số tiền cộng: {{amount}}
Thưởng nạp: {{bonus}}
Số dư ví hiện tại: {{balance}}

Xem lịch sử nạp tiền tại: {{deposit_url}}`,
  mailtpl_deposit_success_subject_en: "Deposit successful +{{amount}} — {{site_name}}",
  mailtpl_deposit_success_body_en: `Hi {{username}},

Your wallet has just been credited successfully.

Deposit code: {{deposit_code}}
Amount credited: {{amount}}
Deposit bonus: {{bonus}}
Current wallet balance: {{balance}}

View your deposit history: {{deposit_url}}`,
  mailtpl_ticket_replied_subject_vi: "Hỗ trợ đã trả lời ticket #{{ticket_id}} — {{site_name}}",
  mailtpl_ticket_replied_body_vi: `Chào {{username}},

Ticket "{{ticket_subject}}" của bạn vừa được đội hỗ trợ trả lời.

Xem và trả lời tiếp tại: {{ticket_url}}`,
  mailtpl_ticket_replied_subject_en: "Support replied to ticket #{{ticket_id}} — {{site_name}}",
  mailtpl_ticket_replied_body_en: `Hi {{username}},

Your ticket "{{ticket_subject}}" has just been answered by our support team.

View and reply here: {{ticket_url}}`,
  mailtpl_pass_purchased_subject_vi: "{{pass_name}} đã kích hoạt — hạn dùng tới {{expiry_date}}",
  mailtpl_pass_purchased_body_vi: `Chào {{username}},

Bạn đã mua / gia hạn thành công gói {{pass_name}} kỳ {{months}} tháng.

Số tiền đã trừ ví: {{price}}
Hạn dùng mới: {{expiry_date}}

Xem gói của bạn tại: {{pass_url}}`,
  mailtpl_pass_purchased_subject_en: "{{pass_name}} activated — valid until {{expiry_date}}",
  mailtpl_pass_purchased_body_en: `Hi {{username}},

You have successfully purchased / renewed the {{pass_name}} plan ({{months}}-month term).

Amount charged to your wallet: {{price}}
New expiry date: {{expiry_date}}

View your plan: {{pass_url}}`,
  mailtpl_pass_auto_renew_subject_vi: "{{pass_name}} đã tự gia hạn — hạn dùng tới {{expiry_date}}",
  mailtpl_pass_auto_renew_body_vi: `Chào {{username}},

Gói {{pass_name}} kỳ {{months}} tháng của bạn vừa được TỰ GIA HẠN bằng số dư ví.

Số tiền đã trừ ví: {{price}}
Hạn dùng mới: {{expiry_date}}

Xem gói của bạn tại: {{pass_url}}`,
  mailtpl_pass_auto_renew_subject_en: "{{pass_name}} auto-renewed — valid until {{expiry_date}}",
  mailtpl_pass_auto_renew_body_en: `Hi {{username}},

Your {{pass_name}} plan ({{months}}-month term) has just been AUTO-RENEWED using your wallet balance.

Amount charged: {{price}}
New expiry date: {{expiry_date}}

View your plan: {{pass_url}}`,
  mailtpl_pass_auto_renew_failed_subject_vi: "Không tự gia hạn được {{pass_name}} — {{site_name}}",
  mailtpl_pass_auto_renew_failed_body_vi: `Chào {{username}},

Hệ thống không thể tự gia hạn gói {{pass_name}} kỳ {{months}} tháng (giá {{price}}) cho bạn. Nguyên nhân thường gặp: số dư ví không đủ, hoặc kỳ gói này đã ngừng bán.

Gói hiện tại hết hạn vào: {{expiry_date}}

Hãy nạp thêm tiền và mua / gia hạn lại tại: {{pass_url}}`,
  mailtpl_pass_auto_renew_failed_subject_en: "Could not auto-renew {{pass_name}} — {{site_name}}",
  mailtpl_pass_auto_renew_failed_body_en: `Hi {{username}},

We could not auto-renew your {{pass_name}} plan ({{months}}-month term, price {{price}}). Common reasons: insufficient wallet balance, or this term is no longer on sale.

Your current plan expires on: {{expiry_date}}

Please top up and purchase / renew again at: {{pass_url}}`,
  mailtpl_login_alert_subject_vi: "Cảnh báo bảo mật: đăng nhập từ thiết bị mới — {{site_name}}",
  mailtpl_login_alert_body_vi: `Chào {{username}},

Tài khoản của bạn vừa đăng nhập thành công từ một thiết bị / địa chỉ IP chưa từng thấy trước đây.

Thời gian: {{time}}
Địa chỉ IP: {{ip}}
Thiết bị: {{device}}

Nếu đây không phải bạn, hãy đổi mật khẩu ngay và bật xác thực hai lớp (2FA) tại: {{password_url}}`,
  mailtpl_login_alert_subject_en: "Security alert: sign-in from a new device — {{site_name}}",
  mailtpl_login_alert_body_en: `Hi {{username}},

Your account has just been signed in successfully from a device / IP address never seen before.

Time: {{time}}
IP address: {{ip}}
Device: {{device}}

If this wasn't you, change your password immediately and enable two-factor authentication (2FA) at: {{password_url}}`,
  // Mẫu THÔNG BÁO HỆ THỐNG: chỉ là nội dung ĐIỀN SẴN cho form soạn đợt phát
  // trong admin — nội dung thật của từng đợt nằm ở bản ghi MailCampaign.
  mailtpl_announcement_subject_vi: "Thông báo từ {{site_name}}",
  mailtpl_announcement_body_vi: `Chào {{username}},

(Nội dung thông báo — admin thay đoạn này bằng nội dung thật khi soạn đợt phát.)

— Đội ngũ {{site_name}}`,
  mailtpl_announcement_subject_en: "Announcement from {{site_name}}",
  mailtpl_announcement_body_en: `Hi {{username}},

(Announcement content — the admin replaces this line with the real message when composing a broadcast.)

— The {{site_name}} team`,
  report_daily_enabled: "0",
  report_time: "21:00",
  report_channels: "telegram",
  report_email_to: "",
  report_last_sent: "",
  // Script tuỳ chỉnh chèn vào trang (kiểu panel mẫu)
  custom_head_html: "",
  custom_body_html: "",
  // Bảo mật mật khẩu
  password_min_length: "6",
  module_register: "1",
  module_affiliate: "1",
  module_promo: "1",
  module_tickets: "1",
  module_api: "1",
  module_blog: "1",
  module_premium: "1",
  // Đợt 126 (luật module 2026-11-13): công tắc các mảng trước đây chưa có
  // khoá riêng — mặc định "1" = giữ nguyên hành vi hiện tại. hero_banner:
  // hero banner admin ở trang chủ; module_flashsale: toàn bộ cơ chế flash
  // sale (khung trang chủ + áp giá); area_*: công tắc khu riêng (menu +
  // dải icon + trang + đặt hàng của khu bị chặn ở máy chủ khi tắt). Các
  // khu Game Key / Gift Card / Manual / Steam / Telegram đã GỠ HẲN
  // 2026-11-24 — khoá area_* của chúng chỉ còn là công tắc trơ trong
  // trang Mô-đun, không bề mặt bán nào đọc nữa.
  hero_banner_enabled: "1",
  module_flashsale: "1",
  area_steam_enabled: "1",
  area_gamekey_enabled: "1",
  area_giftcard_enabled: "1",
  area_topup_enabled: "1",
  area_manual_enabled: "1",
  area_discord_enabled: "1",
  telegram_enabled: "1", // công tắc trơ (khu Telegram đã gỡ hẳn)
  // SubSavr (nguồn Trang trí Discord duy nhất còn lại — Phase B2
  // 2026-11-28; nguồn decor đời đầu đã gỡ hẳn cùng ngày): công tắc
  // bán + markup. API key/URL nằm ở dòng Provider driver SUBSAVR
  // (MỘT nơi duy nhất cho khoá nguồn); webhook secret nằm ở
  // subsavr_webhook_secret (khoá chứa "secret" nên setSetting tự mã hoá
  // secret-box, theo tiền lệ khoá ký webhook của dự án top-up).
  // Tool Boost bản gọn qua API Veyra (dash → Boost Discord, lib
  // veyra-boost): key dạng vb_live_... tạo ở trang API trong portal
  // Veyra; khoá chứa "api_key" nên setSetting tự mã hoá qua secret-box.
  veyra_api_key: "", // trống = tool Boost ở trạng thái chưa cấu hình (mặc định đúng)
  subsavr_enabled: "0", // "1" = bật bán/đồng bộ SubSavr; mặc định TẮT cho tới khi Tín dán key + duyệt catalog
  subsavr_markup_percent: "", // % markup CHUNG SubSavr; markup riêng theo loại ở subsavr_markup_<type-slug> (có riêng thì thắng chung); trống = 0
  subsavr_webhook_secret: "", // khoá ký webhook SubSavr (lấy ở Manage Reseller khi lưu endpoint) — secret-box tự mã hoá
  ai_enabled: "0",
  // AI Kiểm tra: quét link đơn hàng bằng AI, gắn cờ rủi ro nếu vi phạm (tab AI Kiểm tra)
  // SMM Tool API: key cho tool ngoài lấy đơn thủ công chờ xử lý + cập nhật trạng thái (tab SMM Tool API)
  tool_api_key: "",
  ai_provider: "openai",
  ai_base_url: "",
  ai_api_key: "",
  ai_model: "",
  // Meta Model API (Muse): key + model RIÊNG cho nhà Meta để không lẫn với key
  // OpenAI/Gemini; ai_meta_api_key khớp regex khoá bí mật nên tự mã hoá khi lưu.
  // Model mặc định là Muse Wonder theo tài liệu dev.meta.ai (muse-wonder-1.0).
  ai_meta_api_key: "",
  ai_meta_model: "muse-wonder-1.0",
  // (Đăng nhập Google/Facebook đã BỎ HẲN theo lệnh Tín 2026-11-16 — route,
  // nút ở trang login và tab cấu hình đều đã gỡ; các dòng setting cũ trong
  // DB nếu còn cũng vô hiệu.)
  // Log lần kiểm tra kết nối gần nhất của từng cổng nạp (JSON {at, ok, detail})
  gateway_test_boltcoin: "",
  // Boltcoin thay nạp USDT thủ công (2026-11-07): cổng stablecoin không giữ tiền,
  // tiền về thẳng ví nhận của shop cấu hình trong dashboard Boltcoin.
  boltcoin_enabled: "0",
  // SePay — nạp VNĐ qua QR ngân hàng (khôi phục 2026-11-15 theo lệnh Tín:
  // web vẫn tính bằng USD, khách chuyển VNĐ theo tỉ giá này, webhook cộng
  // USD = floor(VNĐ × 100 / tỉ giá)). secret để trống = webhook khoá cứng.
  sepay_secret: "",
  sepay_enabled: "1", // tick mục đích "Nạp vào ví" của SePay
  sepay_usd_vnd_rate: "", // KHOÁ CŨ (dữ liệu giữ nguyên, KHÔNG còn code nào đọc từ 2026-11-22): tỉ giá đã gom về Quản lý tiền tệ (lib/rates.ts)
  deposit_prefix: "SMM", // tiền tố nội dung chuyển khoản nạp tiền "<PREFIX> <mã 6 ký tự>" — cấu hình ở Cấu hình nạp tiền (tab SePay), thêm 2026-11-19 giống BNT SMM
  sepay_auth_type: "apikey", // cách xác thực webhook SePay: "apikey" | "hmac" (HMAC-SHA256 — cách SePay khuyến nghị, nâng cấp 2026-11-19); PHẢI trùng cách đã chọn khi tạo webhook bên SePay; sepay_secret giữ API Key hoặc Secret Key ký HMAC tuỳ cách này
  sepay_api_token: "", // API Token (SePay → API Access) cho ĐỐI SOÁT TỰ ĐỘNG qua API giao dịch v2 (lib/sepay-recon.ts); trống = tắt đối soát. Khoá chứa "token" nên tự được mã hoá khi lưu (secret-box)
  sepay_recon_since_id: "", // con trỏ đối soát SePay: id (UUID) của giao dịch cuối cùng đã kéo về — nội bộ hệ thống tự ghi, KHÔNG có ô sửa trong admin
  // CỔNG THANH TOÁN RIÊNG CỦA DISCORD (tách riêng 2026-11-20, lệnh Tín):
  // web + Telegram dùng bộ sepay_* ở trên; bot Discord dùng bộ
  // discord_pay_* này — SePay riêng, ngân hàng nhận riêng, tỉ giá riêng,
  // webhook riêng (/api/webhooks/sepay/discord), đối soát riêng. Discord
  // CHỈ dùng VNĐ. Chưa bật (discord_pay_enabled != "1") = cổng Discord
  // đóng, bot không bán/nạp qua cổng này. Khoá chứa "secret"/"token" tự
  // được mã hoá khi lưu (secret-box).
  discord_pay_enabled: "0", // công tắc cổng thanh toán Discord
  discord_pay_secret: "", // khoá xác thực webhook của SePay-cổng-Discord (API Key hoặc Secret Key ký HMAC tuỳ discord_pay_auth_type)
  discord_pay_auth_type: "apikey", // "apikey" | "hmac" — phải trùng cách đã chọn khi tạo webhook bên SePay của cổng Discord
  discord_pay_api_token: "", // API Token đối soát tự động của SePay-cổng-Discord; trống = tắt đối soát cổng này
  discord_pay_recon_since_id: "", // con trỏ đối soát riêng của cổng Discord — hệ thống tự ghi, KHÔNG có ô sửa trong admin
  discord_pay_usd_vnd_rate: "", // KHOÁ CŨ (dữ liệu giữ nguyên, KHÔNG còn code nào đọc từ 2026-11-22): tỉ giá Discord đã gom về Quản lý tiền tệ (lib/rates.ts)
  discord_pay_bank_name: "", // ngân hàng nhận tiền của cổng Discord (tên/mã ngân hàng như VietQR dùng)
  discord_pay_bank_account: "", // số tài khoản nhận tiền của cổng Discord
  discord_pay_bank_holder: "", // chủ tài khoản nhận tiền của cổng Discord
  discord_pay_bank_qr: "", // URL ảnh QR admin tự tải lên cho tài khoản Discord (có thì dùng thay VietQR sinh tự động)
  discord_pay_notify_channel: "", // kênh Discord nhận thông báo thanh toán của cổng Discord; trống = dùng kênh đơn hàng (discord_ch_orders)
  discord_pay_prefix: "", // tiền tố MÃ NẠP (nội dung chuyển khoản) RIÊNG của cổng Discord — nội dung khách ghi là "<TIỀN TỐ> <mã>"; trống = dùng tiền tố chung deposit_prefix như trước (bổ sung 2026-11-28: trước đây thẻ SePay trên web không có ô này, cổng Discord âm thầm mượn tiền tố chung)
  // BOLTCOIN RIÊNG CỦA KÊNH DISCORD (Phase B1 — 2026-11-28, chỉ CẤU
  // HÌNH, luồng tiền làm ở Phase C): bộ khoá discord_boltcoin_* tách
  // hẳn bộ boltcoin_* của web — KHÔNG dùng chung, KHÔNG sửa hành vi
  // web (lib/boltcoin.ts getBoltcoinConfig vẫn đọc boltcoin_*). Khoá chứa
  // "api_key"/"secret" tự được mã hoá khi lưu (secret-box). Cấu hình
  // ở Mini App admin (khu Cấu hình → Cổng thanh toán, chỉ super-admin)
  // và dashboard Discord.
  discord_boltcoin_enabled: "0", // công tắc cổng Boltcoin của kênh Discord
  discord_boltcoin_api_key: "", // X-Boltcoin-Key của kênh Discord (mã hoá secret-box qua setSetting)
  discord_boltcoin_webhook_secret: "", // khoá ký HMAC webhook + gọi API của kênh Discord (mã hoá secret-box)
  discord_boltcoin_api_url: "", // để trống = BOLTCOIN_DEFAULT_API_URL trong src/lib/boltcoin.ts (chỉ đổi khi test mock)
  discord_boltcoin_network: "TRON", // mạng mặc định của kênh Discord (mã nội bộ: TRON/BSC/ETHEREUM/POLYGON/SOLANA/BASE) — KHOÁ ĐƠN CŨ: giữ đồng bộ = phần tử đầu của discord_boltcoin_networks mỗi lần lưu
  discord_boltcoin_networks: "", // các mạng Boltcoin đang bật của kênh Discord (phẩy ngăn cách, thứ tự = ưu tiên; Tín lệnh 2026-11-28 chọn NHIỀU mạng). Trống = chưa đặt -> lùi về khoá đơn discord_boltcoin_network. Intent dùng mạng ĐẦU danh sách (API mỗi đơn chỉ nhận 1 mạng)
  // CỔNG THANH TOÁN RIÊNG CỦA TELEGRAM (tách kênh 2026-11-20, lệnh
  // Tín — đợt 2 sau cổng Discord): bot Telegram dùng bộ telegram_pay_*
  // này cho SePay — tài khoản nhận riêng, tỉ giá riêng, webhook riêng
  // (/api/webhooks/sepay/telegram), đối soát riêng. USDT (Boltcoin) và
  // Telegram Stars là đường riêng của nền tảng, không qua bộ này. Chưa
  // bật (telegram_pay_enabled != "1") = bot Telegram không bán qua
  // SePay. Khoá chứa "secret"/"token" tự được mã hoá khi lưu.
  telegram_pay_enabled: "0", // công tắc cổng thanh toán Telegram
  telegram_pay_secret: "", // khoá xác thực webhook của SePay-cổng-Telegram (API Key hoặc Secret Key ký HMAC tuỳ telegram_pay_auth_type)
  telegram_pay_auth_type: "apikey", // "apikey" | "hmac" — phải trùng cách đã chọn khi tạo webhook bên SePay của cổng Telegram
  telegram_pay_api_token: "", // API Token đối soát tự động của SePay-cổng-Telegram; trống = tắt đối soát cổng này
  telegram_pay_recon_since_id: "", // con trỏ đối soát riêng của cổng Telegram — hệ thống tự ghi, KHÔNG có ô sửa trong admin
  telegram_pay_usd_vnd_rate: "", // KHOÁ CŨ (dữ liệu giữ nguyên, KHÔNG còn code nào đọc từ 2026-11-22): tỉ giá đã gom về Quản lý tiền tệ (lib/rates.ts)
  telegram_pay_bank_name: "", // ngân hàng nhận tiền của cổng Telegram (tên/mã ngân hàng như VietQR dùng)
  telegram_pay_bank_account: "", // số tài khoản nhận tiền của cổng Telegram
  telegram_pay_bank_holder: "", // chủ tài khoản nhận tiền của cổng Telegram
  telegram_pay_bank_qr: "", // URL ảnh QR admin tự tải lên cho tài khoản Telegram (có thì dùng thay VietQR sinh tự động)
  // Thanh toán trực tiếp khi mua giỏ hàng (2026-11-08): tick riêng từng cổng —
  // chỉ cổng đang BẬT + có tick mới hiện ở bước xác nhận của giỏ.
  direct_sepay_enabled: "0", // tick "Thanh toán trực tiếp" của SePay (khôi phục 2026-11-15 cùng mô hình chốt khoá)
  update_check_json: "", // kết quả kiểm tra bản mới gần nhất của tab Cập nhật (lib/self-update ghi, JSON)
  // --- Bot Discord bán hàng (2026-11-16): cấu hình MỘT NHÀ ở /admin/discord.
  discord_bot_enabled: "0", // công tắc module (Mô-đun ghi cùng khoá này)
  discord_login_enabled: "1", // ĐÃ BỎ: đăng nhập Discord đã gỡ hẳn 2026-11-20 (chỉ còn Google/Facebook) — khoá này không còn nơi nào đọc, giữ mặc định để tương thích dữ liệu cũ
  discord_bot_token: "", // token bot — khoá chứa "token" nên tự mã hoá khi lưu
  discord_guild_id: "", // server (guild) chính của bot
  discord_reaction_prefix: "p", // tiền tố lệnh tương tác GIF (lib/discord-reactions): "p" → pkiss @user; đổi được 1–3 ký tự
  // --- Chat AI khi @Puni (lib/discord-chat; lệnh Tín 2026-11-28): khách
  // mention bot kèm câu hỏi -> AI trả lời theo persona Puni + ngữ cảnh
  // shop thật. Cấu hình RIÊNG ở web Vận hành bot (thẻ "Chat AI khi
  // @Puni"), KHÔNG dùng chung khoá ai_* của web. Mặc định TẮT; tắt/chưa
  // có key thì mention kèm câu hỏi = bot im lặng (mention trống vẫn chào).
  discord_chat_ai_enabled: "0", // công tắc chat AI khi @Puni
  discord_chat_ai_base_url: "", // base URL API tương thích OpenAI (trống = mặc định OpenAI)
  discord_chat_ai_model: "", // model (trống = mặc định theo nhà cung cấp trong lib/ai.ts)
  discord_chat_ai_api_key: "", // API key chat AI — khoá chứa "api_key" nên tự mã hoá secret-box khi lưu, chỉ ghi
  discord_ch_flash: "", // kênh đăng flash sale + mã giảm giá
  discord_ch_orders: "", // kênh quản lý đơn (chỉ admin xem)
  discord_ch_modlog: "", // kênh log moderation
  discord_role_admin: "", // role Discord được dùng lệnh quản trị/bán hàng
  discord_role_mod: "", // role Discord được dùng lệnh moderation
  // (Pass Discord + ví hoàn/Cashback Shop ĐÃ GỠ HOÀN TOÀN — Tín lệnh
  // 2026-11-28: các khoá discord_pass_*, discord_role_pass,
  // discord_ch_pass, discord_ch_cashback đã xoá khỏi defaults; hàng
  // Setting cũ trong DB được dọn ở đợt deploy gỡ hệ thống.)
  discord_bot_status_json: "", // tiến trình bot tự báo về (online/uptime/guild/member)
  puni_bot_bridge_secret: "", // khoá bí mật cầu nối bot puni-Store -> web (POST /api/bot/bridge: heartbeat + mở Mini App cho /admin); rỗng = cầu nối khoá
  discord_bot_restart_nonce: "0", // admin bấm Reset -> tăng số này, bot thấy đổi thì tự thoát để systemd khởi động lại
  discord_flash_posted_id: "",
  discord_ch_catalog: "", // (cũ) kênh bảng giá gộp — bảng giá khách đã gỡ hẳn 2026-11-28; giữ khoá để dữ liệu cũ không lỗi
  discord_ch_vouch: "", // kênh đăng đánh giá (vouch) của khách công khai
  discord_ch_delivery: "", // kênh thông báo đơn Discord giao thành công (công khai, KHÔNG kèm nội dung giao)
  discord_ch_rank: "", // kênh đăng bảng xếp hạng chi tiêu + thông báo lên rank
  discord_ch_ticket: "", // kênh ticket để khách mở ticket order — nút link ở màn chi tiết sản phẩm trong bot + dòng tư vấn trên bảng giá (lệnh Tín 2026-11-21)
  discord_rank_msg_id: "", // message id của bảng BXH trong kênh rank (bot sửa tại chỗ)
  discord_rank_hash: "", // hash nội dung BXH đã đăng (đổi mới sửa message)
  discord_catalog_msg_id: "", // (cũ) message id của bảng giá gộp — không còn dùng từ 2026-11-21
  discord_catalog_hash: "", // (cũ) hash bảng giá gộp — không còn dùng từ 2026-11-21
  discord_board_resend_rank: "", // admin bấm "Gửi lại bảng xếp hạng" -> như trên cho board BXH
  // Kênh thống kê shop (lệnh Tín 2026-11-21): nhóm kênh voice khoá chỉ
  // để HIỂN THỊ số liệu — cấu hình ngay trên bot bằng /statsetup +
  // /statconfig (giờ mở/đóng cửa theo giờ VN + role nhân viên trực ca).
  discord_stat_open: "08:00", // giờ mở cửa (HH:mm, giờ VN)
  discord_stat_close: "00:00", // giờ đóng cửa (HH:mm, giờ VN)
  discord_stat_role: "", // role nhân viên — có người giữ role này đang online = đang trực ca
  discord_stat_category: "", // category chứa các kênh thống kê (bot tự ghi)
  discord_stat_channels: "", // JSON {customers|open|status|sold|reviews|staff: channelId} (bot tự ghi)
  discord_stat_labels: "", // JSON nhãn/tiền tố tên 6 kênh thống kê (sửa ở dashboard; trống = nhãn mặc định)
  discord_stickies: "{}", // sticky theo kênh (JSON {channelId: {content, msgId}}) — lệnh /sticky của bot
  discord_rank_tiers: "[]", // rank chi tiêu Discord (JSON [{name, minSpendVnd, roleId}] — rank chỉ là danh hiệu + role, không giảm giá) — cấu hình ở /admin/discord, lib/discord-rank.ts đọc
  discord_raid_join_limit: "10", // chống raid: số lượt join tối đa trong cửa sổ
  discord_raid_join_window_sec: "60", // chống raid: cửa sổ tính join (giây)
  // --- Dashboard quản lý bot tại store.puni.bot (2026-11-22,
  // docs/DAC-TA-DASHBOARD-PUNI-v1.md): đăng nhập Discord OAuth + allowlist
  // theo Discord ID. Secret chứa "secret" nên secret-box tự mã hoá khi lưu.
  discord_dash_enabled: "0", // công tắc tổng của dashboard (bootstrap ở Admin → Discord Bot)
  discord_dash_oauth_secret: "", // Client Secret OAuth2 của app Puni — chỉ ghi, không bao giờ hiện lại
  discord_dash_admins: "[]", // JSON [{id, addedBy, addedAt, lastLoginAt}] — super-admin cố định trong code (lib/discord-dash.ts), không nằm ở đây
  // --- Bot Ticket riêng (PRD 2026-11-29, lệnh Tín 00:32): process
  // puni-store-ticket-bot với TOKEN RIÊNG, chung DB với Shop. Token chứa
  // "token" nên secret-box tự mã hoá khi lưu; chỉ ghi, không hiện lại.
  ticket_bot_token: "", // token bot ticket — chỉ ghi
  ticket_bot_app_id: "", // client_id (Application ID) của app bot ticket — để trống tới khi Tín tạo app
  ticket_bot_status_json: "", // nhịp tim của process bot ticket {botTag, username, at}
  ticket_bot_enabled: "1", // công tắc vận hành bot ticket (trang Vận hành bot, dashboard ticket): bot chỉ đăng nhập khi = "1"; CHƯA set = mặc định bật
  ticket_oauth_client_id: "", // app dùng cho OAuth dashboard ticket; trống = dùng app Puni của dashboard chính
  ticket_oauth_secret: "", // secret OAuth của app trên; trống = dùng discord_dash_oauth_secret
  // --- Mini App Discord (Activities): công tắc lệnh /admin mở
  // Mini App QUẢN TRỊ (chỉ admin, từ 2026-11-28). Mặc định TẮT:
  // bật ở Dashboard → Bot & Token (và Tín đã bật Activities +
  // URL Mapping ở Developer Portal).
  discord_activity_enabled: "0",
  discord_giveaway_requests: "[]", // hàng đợi tạo giveaway từ dashboard: bot poller lấy ra đăng tin + tạo record (JSON [{prize, winnerCount, requiredRoleId, channelId, durationMs, hostId, hostName, at}])
  discord_giveaway_rerolls: "[]", // hàng đợi reroll từ dashboard: bot poller quay thêm người trúng (JSON [{id, count, by, at}])
  // --- Bot Telegram bán hàng: ĐÃ GỠ HOÀN TOÀN 2026-11-20 (lệnh Tín).
  // Các khoá tgbot_* dưới đây chỉ còn là dữ liệu cũ trong DB, không
  // còn code nào đọc — giữ mặc định để getSettings không vỡ khoá lạ.
  tgbot_enabled: "0", // công tắc module (Mô-đun ghi cùng khoá này)
  tgbot_token: "", // token bot lấy từ @BotFather (tự mã hoá khi lưu vì khớp mẫu secret)
  tgbot_ch_orders: "", // chat/kênh quản lý đơn (chỉ admin xem)
  tgbot_admin_ids: "", // danh sách Telegram user ID được bấm nút quản lý đơn, cách nhau dấu phẩy
  tgbot_stars_usd: "0.013", // giá trị thực nhận của 1 Star (USD) — giá Stars tự tính ngược để shop nhận đúng giá web
  tgbot_pay_sepay: "1", // cho khách trả bằng QR ngân hàng SePay trong bot
  tgbot_pay_usdt: "1", // cho khách trả bằng USDT (Boltcoin) trong bot
  tgbot_pay_stars: "1", // cho khách trả bằng Telegram Stars trong bot
  tgbot_bot_status_json: "", // tiến trình bot tự báo về (online/uptime/tên bot)
  tgbot_restart_nonce: "0", // admin bấm Reset -> tăng số này, bot thấy đổi thì tự thoát để systemd khởi động lại
  tgbot_login_enabled: "1", // GĐ2: cho phép đăng nhập web bằng mã qua bot Telegram (toggle ở trang cấu hình bot; tắt là trang login ẩn nút + route 404 + bot từ chối /login)
  // (tgbot_ch_flash đã bỏ 2026-11-16: flash sale đăng thẳng vào nhóm quản lý
  // đơn tgbot_ch_orders — Telegram chỉ có 1 nhóm chung, không kênh riêng.)
  tgbot_flash_posted_id: "", // GĐ2: id flash sale đã đăng lên kênh (chống đăng trùng)
  direct_boltcoin_enabled: "0",
  purchase_payment_expires_minutes: "30", // hạn chờ của 1 phiên thanh toán trực tiếp ở giỏ (phút)
  // Phân trang danh sách (rà soát hardcode 2026-11-08): cỡ trang của các danh
  // mục/lịch sử phía khách + trang sản phẩm phía admin — sửa ở Cấu hình → Chung/Bảo mật.
  catalog_page_size: "24", // số sản phẩm mỗi trang ở các danh mục khu riêng (Game Key / Gift Card / Top-Up / Manual)
  // Watermark ảnh tải lên (đợt 2026-11-08): đóng dấu mờ tên site lên ảnh
  // sản phẩm/banner tải qua pipeline /api/admin/upload. watermark_text để
  // trống = dùng site_name. opacity = % độ đậm của dấu (5..80).
  watermark_enabled: "1",
  watermark_text: "",
  watermark_opacity: "35",
  history_page_size: "15", // số đơn mỗi trang ở các trang lịch sử đơn của khách
  admin_product_page_size: "10", // số sản phẩm mỗi trang ở các trang quản trị sản phẩm
  admin_list_page_size: "20", // số dòng mỗi trang ở các danh sách vận hành trong quản trị (nạp tiền, bảo mật, đơn Telegram)
  password_reset_ttl_minutes: "60", // link đặt lại mật khẩu sống bao nhiêu phút
  email_verify_ttl_hours: "24", // link xác thực email sống bao nhiêu giờ
  email_code_ttl_minutes: "10", // mã xác thực email khi đăng ký sống bao nhiêu phút (đợt auth 2026-11-15)
  flash_max_percent: "90", // trần % giảm của một đợt flash sale (áp ở getActiveFlashSale)
  boltcoin_api_key: "", // X-Boltcoin-Key (mã hoá secret-box qua setSetting)
  boltcoin_webhook_secret: "", // khoá ký HMAC webhook + gọi API (mã hoá secret-box)
  boltcoin_api_url: "", // để trống = https://api.boltcoin.co (chỉ đổi khi test mock)
  boltcoin_default_network: "TRON",
  boltcoin_networks: "TRON", // các mạng được phép chọn khi nạp (phẩy ngăn cách)
  boltcoin_expires_minutes: "30",
  boltcoin_payment_method: "MANUAL_TRANSFER", // MANUAL_TRANSFER = phí 0% vĩnh viễn, hợp thói quen chuyển tay của khách
  usdt_min: "5", // số USDT tối thiểu mỗi lần khai nạp
  provider_low_balance_default: "260000", // ngưỡng cảnh báo số dư nhà cung cấp (VNĐ nguyên, GĐ3) khi nhà cung cấp chưa đặt riêng
  subscription_max_active: "10", // tối đa gói định kỳ đang chạy của mỗi khách
  auto_refill_window_days: "7", // auto-refill: chỉ xử lý đơn hoàn thành trong số ngày này
  auto_refill_settle_minutes: "30", // auto-refill: chờ sau khi đơn hoàn thành bao nhiêu phút
  cleanup_retention_days: "30", // dọn dẹp hệ thống: xoá nhật ký/thông báo cũ hơn số ngày này
  // SEO & đo lường: Google Analytics (GA4 measurement id) + mã xác minh Google Search Console
  ga_id: "",
  gsc_verification: "",
  // CẤU HÌNH SEO CHUYÊN NGHIỆP (đợt 121 — luật Tín 2026-11-13): mọi trường
  // quản tại Admin → Cấu hình → tab SEO, layout/robots đọc 100% từ đây —
  // KHÔNG hardcode thẻ meta trong code. Trống = rơi về hành vi mặc định cũ:
  // tiêu đề mặc định seo_default_title trống -> "<Tên web> — <tagline>";
  // (mục "Mẫu tiêu đề trang con" đã gỡ khỏi tab SEO theo lệnh Tín 2026-11-15 — tiêu đề trang con dùng nguyên tiêu đề riêng của từng trang);
  // og_title/og_description trống -> lần lượt dùng tên web / mô tả mặc định;
  // seo_indexing "1" = lập chỉ mục bình thường, "0" = chặn toàn bộ (robots
  // Disallow: / + meta robots noindex — giai đoạn chưa mở web).
  seo_default_title: "",
  og_title: "",
  og_description: "",
  twitter_card: "summary_large_image", // summary | summary_large_image
  seo_indexing: "1",
  // Ghi đè SEO riêng cho TRANG CHỦ (trống = theo mặc định toàn web ở trên).
  seo_home_title: "",
  seo_home_description: "",
  // QUẢN LÝ TIỀN TỆ (Admin → Quản lý tiền tệ — nhà DUY NHẤT sửa tỉ giá,
  // gom 2026-11-22 theo lệnh Tín): tỉ giá hiệu lực do src/lib/rates.ts đồng
  // bộ từ fx_manual_/fx_auto_/fx_lock_; TRỐNG = chưa cấu hình → mọi đường
  // quy đổi fail-closed, TUYỆT ĐỐI không tự đặt số thay admin.
  usd_rate: "", // tỉ giá hiệu lực VNĐ/1 USD (rates.ts ghi)
  usdt_rate: "", // tỉ giá hiệu lực VNĐ/1 USDT (rates.ts ghi; trống = theo USD)
  rates_auto_enabled: "0", // công tắc tự cập nhật tỉ giá thị trường
  rates_auto_updated_at: "", // mốc cập nhật auto gần nhất (ISO)
  rates_auto_source: "", // nguồn auto gần nhất (Frankfurter / er-api)
  rates_auto_error: "", // lỗi kéo tỉ giá gần nhất (trống = không lỗi)
  fx_safety_margin_percent: "1", // biên an toàn % chỉ áp cho NẠP bằng tỉ giá auto
  // Quản lý ngôn ngữ (Admin → Ngôn ngữ): ngôn ngữ đang bật (JSON mảng mã), ngôn ngữ mặc định
  // cho khách mới, và bản dịch tuỳ chỉnh đè lên từ điển gốc (JSON {lang: {chuỗi Việt: bản dịch}})
  langs_enabled: JSON.stringify(["vi", "en", "zh", "th", "ja", "ko"]),
  default_lang: "vi",
  lang_overrides: "{}",
};

/* Cache settings TRONG BỘ NHỚ (Phase E tối ưu 2026-11-28): getSettings
 * vốn đọc TOÀN BỘ bảng Setting (~370 dòng) + giải mã khoá bí mật ở MỖI
 * lần gọi, mà bot gọi hàng chục lần mỗi vòng poller/tương tác. Cache
 * CHỈ bật khi tiến trình tự gọi enableSettingsCache (tiến trình bot) —
 * mặc định TẮT nên web/test giữ nguyên hành vi đọc tươi 100%. Khi bật:
 * hạn dùng TTL ngắn (bot tự làm mới theo vòng poller 20s nên độ trễ
 * lan truyền cấu hình từ tiến trình khác bị chặn ở TTL + 1 vòng);
 * setSetting trong CÙNG tiến trình tự xoá cache để ghi là thấy ngay.
 * Mỗi lần trả về BẢN SAO nông để caller sửa object không làm bẩn cache. */
let settingsCacheTtlMs = 0;
let settingsCache: { at: number; data: Record<string, string> } | null = null;

export function enableSettingsCache(ttlMs: number): void {
  settingsCacheTtlMs = Math.max(0, ttlMs);
  settingsCache = null;
}

export function invalidateSettingsCache(): void {
  settingsCache = null;
}

export async function getSettings(): Promise<Record<string, string>> {
  if (settingsCacheTtlMs > 0 && settingsCache && Date.now() - settingsCache.at < settingsCacheTtlMs) {
    return { ...settingsCache.data };
  }
  const rows = await prisma.setting.findMany();
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) out[r.key] = isSecretSettingKey(r.key) ? decryptSecret(r.value) : r.value;
  if (settingsCacheTtlMs > 0) {
    settingsCache = { at: Date.now(), data: out };
    return { ...out };
  }
  return out;
}

export async function setSetting(key: string, value: string) {
  const stored = isSecretSettingKey(key) ? encryptSecret(value) : value;
  await prisma.setting.upsert({ where: { key }, create: { key, value: stored }, update: { value: stored } });
  invalidateSettingsCache();
}

/** Chuẩn hoá tiền tố mã nạp (cấu hình ở Cấu hình nạp tiền → SePay):
 *  trim + viết hoa; rỗng hoặc không khớp ^[A-Z0-9]{1,10}$ thì lùi về
 *  "SMM" — chuẩn hoá ở TẦNG ĐỌC nên giá trị lưu sai cũng không làm
 *  hỏng nội dung chuyển khoản. Webhook khớp theo mã 6 ký tự của khách
 *  nên đổi tiền tố không ảnh hưởng lệnh nạp đang chờ. */
export function normalizeDepositPrefix(raw: string | null | undefined): string {
  const p = String(raw ?? "").trim().toUpperCase();
  return /^[A-Z0-9]{1,10}$/.test(p) ? p : "SMM";
}

/** Chuẩn hoá cách xác thực webhook SePay ở TẦNG ĐỌC: chỉ "hmac" mới là
 *  HMAC-SHA256, mọi giá trị khác (kể cả rác) lùi về "apikey" như hành vi
 *  từ trước tới nay — giá trị lưu sai không làm webhook gãy bất ngờ. */
export function normalizeSepayAuthType(raw: string | null | undefined): "apikey" | "hmac" {
  return String(raw ?? "").trim().toLowerCase() === "hmac" ? "hmac" : "apikey";
}

/** Nội dung chuyển khoản chuẩn của 1 user: "<PREFIX> <depositCode>"
 *  (mặc định "SMM <code>" như từ trước tới nay). */
export function depositContent(code: string, prefix?: string | null) {
  return `${normalizeDepositPrefix(prefix)} ${code}`;
}

/** Mốc thưởng nạp của một khách — NẠP LÀ RIÊNG, KHÔNG TÍNH CHUNG (luật của Tín):
 *  khách thuộc panel nào thì CHỈ dùng % thưởng của panel đó do chủ panel tự set
 *  (panel chưa set mốc = khách của panel không có thưởng, KHÔNG mượn mốc của web mẹ);
 *  khách của web mẹ dùng mốc của web mẹ. */
export function bonusTiersFor(panelTiers: string | null | undefined, isPanelMember: boolean, globalJson: string): string {
  if (isPanelMember) return panelTiers && panelTiers.trim() ? panelTiers : "[]";
  return globalJson;
}

/** Tính thưởng nạp theo mốc */
export function calcBonus(amount: number, tiersJson: string): number {
  try {
    const tiers = JSON.parse(tiersJson || "[]") as { from: number; percent: number }[];
    let pct = 0;
    for (const t of tiers) if (amount >= t.from && t.percent > pct) pct = t.percent;
    return Math.floor((amount * pct) / 100);
  } catch {
    return 0;
  }
}

/** Đọc 1 setting dạng số nguyên có kẹp khoảng — nguồn mặc định duy nhất là DEFAULT_SETTINGS. */
export function intSetting(s: Record<string, string>, key: string, min: number, max: number): number {
  const v = parseInt(s[key] || "");
  const d = parseInt(DEFAULT_SETTINGS[key] || "");
  const n = Number.isFinite(v) && v > 0 ? v : d;
  return Math.min(max, Math.max(min, Number.isFinite(n) && n > 0 ? n : min));
}

/** Cỡ trang các danh mục phía khách (Game Key / Gift Card / Top-Up / Manual Services). */
export async function catalogPageSize(): Promise<number> {
  return intSetting(await getSettings(), "catalog_page_size", 1, 100);
}

/** Cỡ trang các lịch sử đơn phía khách (cả 6 khu riêng + danh sách đơn Premium/SMM). */
export async function historyPageSize(): Promise<number> {
  return intSetting(await getSettings(), "history_page_size", 1, 100);
}

/** Cỡ trang các danh sách vận hành trong quản trị (nạp tiền / trung tâm bảo mật / đơn Telegram). */
export async function adminListPageSize(): Promise<number> {
  return intSetting(await getSettings(), "admin_list_page_size", 1, 200);
}

/** Cỡ trang các trang quản trị sản phẩm (Premium + Discord). */
export async function adminProductPageSize(): Promise<number> {
  return intSetting(await getSettings(), "admin_product_page_size", 1, 100);
}

/* ================= LIÊN KẾT WEB CHÍNH THỨC (đợt 120) =================
 * MỘT nguồn đọc duy nhất cho "địa chỉ gốc của web" — đợt 121 (SEO) dùng lại
 * đúng các helper này cho metadata/canonical/OG, không dựng nguồn thứ hai.
 * Thứ tự ưu tiên: (1) setting site_url trong DB (admin cấu hình — thắng mọi
 * nguồn khác), (2) biến môi trường NEXT_PUBLIC_SITE_URL. Mọi giá trị đều
 * phải qua normalizeSiteUrl: chỉ http/https + host hợp lệ mới được dùng để
 * dựng liên kết tuyệt đối; giá trị lạ -> coi như chưa cấu hình (""), KHÔNG
 * bao giờ để lọt vào href/link gửi khách. */

/** Chuẩn hoá một URL gốc: cắt khoảng trắng, bỏ query/hash, bỏ "/" cuối.
 *  Trả "" khi không phải URL http/https hợp lệ. */
export function normalizeSiteUrl(raw: string | null | undefined): string {
  const v = String(raw || "").trim();
  if (!v) return "";
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return "";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "";
  if (!u.hostname) return "";
  const path = u.pathname.replace(/\/+$/, "");
  return `${u.protocol}//${u.host}${path}`;
}

/** URL gốc chính thức từ một bộ settings ĐÃ đọc sẵn: site_url (DB) thắng,
 *  chưa cấu hình thì rơi về NEXT_PUBLIC_SITE_URL; "" khi cả hai đều trống/
 *  không hợp lệ (nơi gọi tự rơi tiếp về hành vi cũ của nó). */
export function siteUrlFromSettings(s: Record<string, string> | null | undefined): string {
  const fromDb = normalizeSiteUrl(s?.site_url);
  if (fromDb) return fromDb;
  return normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
}

/** Như siteUrlFromSettings nhưng tự đọc settings — dùng ở nơi chưa có sẵn
 *  bộ settings trong tay (sitemap, robots, action lẻ). */
export async function getSiteUrl(): Promise<string> {
  const s = await getSettings().catch(() => null);
  return siteUrlFromSettings(s);
}

/** Chuẩn tên miền con (api./admin./webhook./doc./dashboard. — ban hành
 *  2026-11-13, đợt 127) đã BỎ TOÀN BỘ theo lệnh Tín 2026-11-21: mọi bề
 *  mặt (API, MCP, webhook, admin) chạy ngay trên miền gốc, nên mọi URL
 *  bề mặt đều dựng từ siteUrlFromSettings — không còn helper subdomain. */
