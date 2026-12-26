# Puni Store · Đợt 4 · 26/12/2026 UTC

## Phạm vi

Nhánh local puni-redesign tiếp nối bản e0af44d. GitHub chỉ trả main 5fa71eb. HTTP trang chủ trả 200. SSH theo cấu hình có sẵn bị từ chối. Chưa đọc được checkout, dịch vụ hay schema V2. Chưa push, đăng ký lệnh Discord, phát tin, tạo đơn thật, đổi thanh toán hay triển khai. Không lấy mã bot này thay cho /opt/puni-store-v2.

## Giao diện

- Mở Puni.html, chọn So sánh khung ở trang chủ, menu ☰ hoặc trang chi tiết. Mặc định gợi ý hai mẫu, ưu tiên mẫu đang xem, yêu thích và đã xem. Có thể chọn tối đa bốn mẫu, đổi ảnh tại chỗ, chỉnh tiền hiển thị và xem chi tiết. Ảnh và lựa chọn so sánh chỉ giữ trong bộ nhớ. Ảnh lấy từ CDN, tỷ giá tải qua mạng. Đây là bản thử, chưa xác minh mức khớp với Discord.
- Puni-pricing.html dùng dữ liệu công khai của 694 mẫu avatar, 93 bộ sưu tập, 8 mức giá. Lọc theo tên, biến thể, bộ hoặc giá. Chạm vào ô giá nháp, sửa rồi Enter. Có thể giảm 1–90% từ giá gốc cho mọi trang khớp, phục hồi từng dòng, hoàn tác tối đa 30 bước và xuất tất cả dòng đã sửa. Hai cột giá trong CSV là **cent USD**. Tải lại tab sẽ mất bản nháp. File CSV phục vụ xem xét, chưa có chức năng nhập vào V2.
- Biến thể Gift trong bản chụp có sellable=false, stock=null. Không suy ra số tồn thực tế. Không thay giá ở giỏ khách.
- Edge kiểm thử menu, ảnh thử, so sánh, giá, tiếng Việt/Anh/Nga, bộ lọc, giỏ dự toán. Kiểm tra 320, 390, 760 và 1366 px cho so sánh, 320, 390 và 1366 px cho menu và bảng giá. Bài thử giảm 10% cho 541 mẫu từ 128 xuống 115 cent, áp lại không cộng dồn. Kiểm tra phục hồi, nhập số thập phân, xuất CSV ngay cả khi dòng bị ẩn. Chưa kiểm chứng thiết bị thật hoặc Core Web Vitals production.

## Kho và Discord trong repo main

- Bot riêng tính VND trên PostgreSQL theo prisma/schema.prisma. Chưa nối với tài khoản, kho và giá USD của V2. Không chuyển đổi giữa hai hệ thống.
- /tracuu không mã trả tối đa 5 đơn mới nhất của chính chủ. Có mã thì kiểm tra người sở hữu trước. /tonkho tìm biến thể đang mở theo tên và chỉ báo còn/hết. /doisoat dành cho staff xem số đơn lệch kho, hàng giữ không có đơn hoạt động, hàng khả dụng vẫn gắn đơn. Không sửa kho bằng lệnh này.
- Chỉ phản hồi riêng, tắt mention, không lấy nội dung giao hàng cho phản hồi. Giới hạn chung 8 lần trong 30 giây cho một tài khoản trên mỗi tiến trình. Log của luồng mới chỉ ghi loại sự kiện, chưa có nhật ký đối soát bền vững cho từng thao tác.
- Thay đổi phân quyền cần kiểm trước khi bật. Yêu cầu DISCORD_GUILD_ID khớp máy chủ shop cho quyền staff, cấu hình role và xem kho. Chỉ admin, Manage Server hoặc role shop tường minh, không kế thừa role ticket. Không cấp quyền cho @everyone. /doisoat mặc định ẩn, cần cấp quyền dùng lệnh cho role phù hợp khi đăng ký. Quy tắc này cũng ảnh hưởng tạo và hủy đơn thay khách.
- Chỉ giao tự động đơn đã thanh toán có một dòng hợp lệ. Kiểm kho theo đơn, biến thể, số lượng và trạng thái, không ghi đè nội dung đã giao. Thiếu thông tin bắt buộc thì chờ. Đơn bất thường cần nhân viên xem xét. Hàng trống, trùng trong cùng đơn hoặc lỗi giải mã sẽ hoàn tác giao dịch. Không bảo đảm phát hiện khóa trùng giữa các đơn khác nhau. Xoay vòng lô đơn chờ giao. Khi gửi DM lỗi, không báo đã gửi thành công.
- Phạm vi chống lặp là giao dịch DB. Chưa bảo đảm gửi DM đúng một lần khi tiến trình dừng giữa ghi DB và gửi tin. Chưa kiểm thử Discord thật, webhook, liên kết tài khoản web, nhập kho, chiết khấu thật hay thanh toán.

## Kiểm thử và giới hạn

Trong clone sạch không có .env, dùng Node 24 và các phiên bản theo package-lock. Chạy npm ci --ignore-scripts, npm run prisma:generate, npm run test:shop-security. Từ gốc repo chạy node tests/local-shop-pg.cjs với đối số đường dẫn thư mục bin của PostgreSQL có initdb và pg_ctl. Đã dùng PostgreSQL 16.16 trên Windows, gói @embedded-postgres/windows-x64@16.16.0-beta.19 đặt trong thư mục work/node_modules riêng. Mỗi lần tạo cluster mới dưới thư mục cha của repo, chỉ lắng nghe 127.0.0.1 trên cổng tạm, tự dừng sau khi chạy. Các thư mục puni-pg-* chứa dữ liệu thử và được giữ cục bộ, không nằm trong gói giao.

- PostgreSQL thật, dữ liệu giả lập. 8 khách tranh một món chỉ 1 giữ thành công. 8 lần xử lý đơn đã thanh toán chỉ 1 giao và chỉ 1 bút toán tiết kiệm. Hủy và hết hạn đồng thời chỉ 1 thắng. Đã kiểm tra sai biến thể, thiếu kho, hàng đã gắn đơn, trùng trong cùng đơn, dữ liệu hỏng, nội dung đã ghi, thông tin bắt buộc và xoay hàng đợi.
- Discord dùng builder thật và interaction mô phỏng gọi handler của ba lệnh. Đã kiểm tra quyền, admin khác máy chủ, thiếu cấu hình, phản hồi riêng, ẩn thông tin và giới hạn tần suất. Chưa chạy được toàn bộ tiến trình bot.
- Build TypeScript riêng cho tests/shop-operations.test.ts và tests/shop-security.test.ts cùng các thư viện phụ thuộc đạt. Toàn repo còn 113 lỗi so với 114 lỗi ban đầu, không có lỗi mới khi so sánh thông báo bỏ số dòng. Thiếu order-info, feedback-command, sticky, bntpay, hàm requestCreateCatalogOrder và một số model của stock-sale. Không chạy script mua cũ vì trỏ đến DB cố định và có thao tác dọn dữ liệu.

## Triển khai và khôi phục

Chưa đủ điều kiện phát hành. Ưu tiên lấy đúng source và schema của V2, xác minh quyền Discord, dựng staging riêng cùng bản sao đã loại dữ liệu cá nhân. Kiểm chứng webhook lặp, đối soát, giao hàng và tài khoản trên staging. Chỉ sau khi có backup và thử khôi phục mới phát hành theo service đã xác minh. Kiểm tra lại trang thật, hash tài nguyên và các màn hình mobile. Bản local có thể hoàn tác theo từng commit bằng git revert trong bản sao riêng. Không có thay đổi production cần khôi phục.
