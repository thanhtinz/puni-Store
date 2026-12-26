# Puni Store · Bản thử riêng

Mở **Puni-Boost.html** để vào thẳng Server Boost hoặc **Puni.html** để đi từ trang chủ. Chọn kỳ hạn, gõ số chẵn từ 2 đến 200 hoặc dùng nút − và +. Dán link mời dạng discord.gg hoặc discord.com/invite, rồi bấm **Kiểm tra máy chủ**. Đối chiếu tên, ID, số lượng, kỳ hạn và tổng tiền trước khi xác nhận. Đổi thông tin sẽ yêu cầu kiểm tra lại. Khi mở tệp, có thể lưu bản nháp, xem giao diện và thử giỏ. Nút thanh toán thật luôn khóa.

## Dùng trên máy với Node.js 24

Trong gói Puni-Lab đã giải nén, mở **Mo-Puni-Thu.cmd** trên Windows. Để chạy từ mã nguồn, vào thư mục preview, chạy `node build.cjs` rồi `node lab-server.cjs Puni.html --admin --simulate-boost`. Mở hai địa chỉ máy in ra cho cửa hàng và trang quản trị. Chỉ chạy trên máy cá nhân vì mọi người dùng cục bộ có thể vào phần quản trị thử khi bật `--admin`. Không mở cổng ra ngoài.

- Bỏ `--admin` để tắt trang quản trị. Không bật `--simulate-boost` thì nguồn thử mặc định không cung cấp gói nào. Khi bật, bộ mô phỏng có 100 cặp mỗi kỳ hạn để kiểm tra. Đây là giới hạn thử, không phải tồn kho Puni.
- Để kiểm tra mã giảm giá, tạo một mã trên trang quản trị thử. Thêm Boost đã xác nhận, mở giỏ, chọn riêng Boost, vào **Kiểm tra đơn**, nhập mã rồi bấm **Áp dụng**. Không thể đặt món cần báo giá, món thiếu xác nhận hoặc nhà cung cấp không nhận.
- Bấm **Giữ hàng thử**. Trong quản trị, chọn **Cập nhật** rồi **Tự giao thử**. Tại Tài khoản, bấm **Làm mới** để xem kết quả. Mua lại cần kiểm tra máy chủ đích một lần nữa. Trong Tài khoản có thể thử liên kết, xác nhận và tra đơn trên Discord mô phỏng.
- Dừng bằng Ctrl+C. Đơn, mã, quyền liên kết thử, lịch sử và khoản giữ thử biến mất khi dừng. Không nhập dữ liệu khách hàng, mã giao hàng hoặc thông tin đăng nhập thật.

## Phạm vi và dữ liệu

Ảnh sản phẩm và tỷ giá cần kết nối Internet. Danh mục gồm 12 dịch vụ với 14 gói cùng 1.729 mã Decor, dựa trên bản chụp công khai của cửa hàng. Nhãn giá và trạng thái khi mở tệp phản ánh thời điểm chụp. Các biến thể Discord dùng nguồn API, không có chức năng nhập kho tay, tự đặt giá vốn hoặc đánh dấu giao hàng tùy ý.

Bước tra cứu dùng [Get Invite của Discord](https://docs.discord.com/developers/resources/invite#get-invite). Chỉ gửi mã mời đến đường dẫn Discord cố định sau thao tác kiểm tra. Không tham gia máy chủ, không đi theo chuyển hướng và không đọc URL ngoài danh sách cho phép. Link mời không được lưu vào giỏ, URL trang, nhật ký hoặc cơ sở dữ liệu. Bản duyệt đơn thử giữ ID cùng tên máy chủ để đối chiếu, mã phê duyệt ràng buộc với phiên, gói, số lượng và giá, có hiệu lực tối đa 5 phút và chỉ áp dụng một lần. Không dùng avatar làm căn cứ xác thực.

`lab-provider.cjs` mô phỏng API nhà cung cấp riêng trong bộ nhớ SQLite của máy thử. Vòng đời gồm kiểm tra khả dụng, giữ 15 phút, xác nhận đã thanh toán thử và đối chiếu kết quả giao cho từng dòng. Chỉ khi tất cả dòng có kết quả khớp mới chuyển sang đã giao. Không có yêu cầu mua hàng ra ngoài, không thu tiền, không đăng ký lệnh, không gửi thông báo hay tin Discord thật. Chữ ký sự kiện chỉ thuộc bài thử.

## Kiểm tra và phát hành

Trong preview với Node.js 24 và Playwright có Edge, chạy `node boost-test.cjs Puni.html`, `node journey-test.cjs Puni.html`, `node lab-http-test.cjs Puni.html` và `node lab-test.cjs`. Trong bản nguồn cài phụ thuộc của repo để chạy `node lab-discord.cjs`. Các lệnh này kiểm tra duyệt đích, tính giá, tranh chấp, thử lại, đối soát, phân quyền và trả lời riêng. Các bài thử Boost dùng phản hồi Discord mô phỏng. Việc tra cứu máy chủ công khai được kiểm tra riêng.

Không triển khai các trang thử hoặc máy chủ cục bộ lên VPS. Cần xác minh mã và cấu hình của V2, ghép nhà cung cấp đang dùng cho từng loại dịch vụ, kiểm thử giá và tình trạng giao lại với API thử của họ, xử lý sự kiện thanh toán đúng chuẩn của cổng hiện hành, liên kết tài khoản thực và xác minh quyền của nhân viên. Giữ khóa phía máy chủ. Sao lưu dữ liệu, thử khôi phục, triển khai có khả năng quay lại phiên bản cũ và kiểm tra trang thật sau phát hành. Đợt này chỉ đổi thư mục preview, có thể hoàn tác các commit liên quan theo thứ tự mới đến cũ.
