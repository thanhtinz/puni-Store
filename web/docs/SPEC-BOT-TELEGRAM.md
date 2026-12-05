# SPEC — Bot Telegram bán hàng BNT Shop (Tín duyệt hướng 2026-11-16: DÙNG CẢ 2 ĐƯỜNG THANH TOÁN)

## Bối cảnh + quyết định
- Nghiên cứu: ~/workspace/research_notes/telegram-shop-bot-research-20261117-0124/report.md
- Điều khoản Telegram §6.2: hàng số trong bot phải bán bằng Telegram Stars; QR/USDT là "alternative payment systems" bị cấm trên giấy, thang xử lý: nhắc -> ẩn khỏi bản store -> xoá bot. Thực tế các shop Việt (GramShop, VersenAutoBot) đều chạy VietQR/USDT công khai, chưa thấy truy quét.
- TÍN CHỐT 2026-11-16 20:29 EST: DÙNG CẢ 2 — QR SePay + USDT (BNT Pay) làm đường chính như bot Discord, THÊM Telegram Stars làm đường tuân thủ. Chấp nhận rủi ro §6.2 ở đường ngoài; giảm thiểu: bot dự phòng + kênh dự phòng, không nhúng link thanh toán ngoài vào Mini App.

## Kiến trúc (gương bot Discord)
- Cùng codebase + DB Shop, tiến trình RIÊNG `bntshop-tgbot` (systemd, tsx, thư viện grammY), long polling.
- Module riêng `tgbot` (setting tgbot_enabled, mặc định TẮT) trong Mô-đun; cấu hình MỘT NHÀ tại /admin/telegram-bot (token mã hoá, kênh bảng giá/đơn/modlog, group, ID admin/mod, tỉ giá Stars, nút Reset + trạng thái heartbeat) — gương /admin/discord.
- Đơn thật trong Shop: PremiumOrder.source = "TELEGRAM", cột telegramUserId/telegramName/telegramMeta (gương Discord); khách bóng tg_<telegramId>; trạng thái AWAITING_PAYMENT + PurchasePayment + settle adoption như Discord; activator poller riêng activateSettledTelegramOrders().
- Giao hàng CHỈ khi tiền được xác nhận thật: SePay webhook / BNT Pay webhook / successful_payment của Stars. Không bao giờ giao theo ảnh chụp/TXID.

## Luồng bán (DM với bot) — KHÁCH TỰ PHỤC VỤ TOÀN TRÌNH (Tín chốt 2026-11-16 20:31 EST)
Khác bot Discord (admin tạo đơn hộ): ở Telegram KHÁCH TỰ LÀM MỌI BƯỚC, bot auto 100%:
- /start -> menu inline keyboard: Mua hàng / Đơn của tôi / Hỗ trợ.
- ẨN DỊCH VỤ TELEGRAM TRÊN BOT TELEGRAM (Tín chốt 2026-11-16 20:33 EST): danh mục bot TỰ ĐỘNG ẨN 2 nhóm telegram_stars + telegram_premium (bán Stars/Premium ngay trong Telegram là vòng lặp vô nghĩa + đụng luồng mua native của Telegram). Web và bot Discord vẫn bán 2 nhóm này bình thường — chỉ ẩn riêng trên bot Telegram.
- Khách tự chọn: Danh mục -> sản phẩm -> gói (phân trang, dữ liệu giá từ DB Shop như bảng giá Discord) -> CHỌN SỐ LƯỢNG (nút 1/2/3/5/10 + nhập số tuỳ ý, tôn trọng min/max của gói) -> nếu gói có trường tuỳ chỉnh (ID game...) bot hỏi lần lượt từng trường -> CHỌN PHƯƠNG THỨC THANH TOÁN -> bot tạo đơn + gửi tin thanh toán.
- Thanh toán xong (webhook Stars/SePay/BNT Pay xác nhận) -> BOT TỰ GIAO HÀNG NGAY TRONG CHAT (API + kho tự động); hàng thủ công -> đơn sang PAID + thẻ ở kênh quản lý, admin giao trên thẻ, bot chuyển tiếp cho khách.
- KHÔNG có lệnh admin tạo đơn hộ ở Telegram; admin chỉ xử lý thẻ đơn thủ công + hỗ trợ.
- 3 đường thanh toán (bật/tắt từng đường trong admin):
  1. QR ngân hàng SePay: gửi ảnh VietQR + số tiền VNĐ khoá tỉ giá + nội dung; webhook SePay settle như đơn Discord.
  2. USDT BNT Pay: địa chỉ + số USDT + link checkout; webhook BNT Pay settle.
  3. Telegram Stars: sendInvoice XTR (provider_token rỗng), giá Stars TỰ TÍNH NGƯỢC TỪ GIÁ WEB (Tín chốt 2026-11-16 20:32 EST): hệ thống cộng phần Telegram ăn vào giá Stars để shop THỰC NHẬN ĐÚNG GIÁ WEB — stars = ceil(giá_cent / (100 x tỉ giá net)), tỉ giá net mặc định $0.013/Star, sửa được trong admin (setting tgbot_stars_usd). Luôn làm tròn LÊN nên thực nhận không bao giờ thiếu: ví dụ gói $10 -> 770 Stars -> thực nhận 770 x $0.013 = $10.01. Khách trả bao nhiêu cho Telegram (mua Stars lẻ ~$0.02/Star) là việc của khách; giá web và số shop nhận không đổi theo đường thanh toán. pre_checkout_query: kiểm kho + mã giảm giá trong 10 giây. successful_payment -> kích hoạt đơn; huỷ đơn đã trả Stars -> refundStarPayment.
- Mã giảm giá: nhập khi chưa trả -> kiểm bằng đúng logic web, huỷ phiên cũ, xoá tin thanh toán cũ, gửi tin mới tính lại từ giá gốc (gương Discord).
- Lệnh bắt buộc cho bot bán Stars: /terms, /support, /paysupport. KHÔNG bật topics/streaming trong chat riêng (phí 15% - §6.2.6).
- /doncuatoi, huỷ đơn, hết hạn tự huỷ như Discord.

## Giai đoạn
- GĐ1: lõi bot + admin cấu hình/trạng thái + vòng bán đủ 3 đường thanh toán + thẻ đơn ở kênh quản lý (nút đổi trạng thái hàng thủ công) + hết hạn/huỷ.
- GĐ2: đăng nhập web bằng mã qua bot (User.telegramId, gương discord-login: mã chỉ tạo ở trang đăng nhập, /login <mã> tự liên kết) + vouch (nút chấm sao sau giao hàng -> PremiumReview web, tính vào đã bán).
- GĐ3: kênh bảng giá (tin ghim sửa tự động + nút mở catalog) + đăng flash sale tự động + moderation group cơ bản (warn/mute/ban/kick + nhật ký) + chống raid (mưa join -> khoá group + báo admin).

## Việc của Tín khi go-live
- Tạo bot ở @BotFather (/newbot), lấy token dán vào Admin -> Bot Telegram; bật module.
- Thử rút 1.000 Stars qua Fragment từ tài khoản VN (kiểm chứng đường rút tiền thật trước khi đẩy mạnh Stars).
- Tạo kênh bảng giá + kênh quản lý đơn + group cộng đồng (nếu dùng GĐ3), cấp quyền admin cho bot.
