# Puni Store · đánh giá 26/12/2026 UTC

main 5fa71eb có web/src/app/gio-hang, allproduct. Trang công khai dùng /cart, /products, /decor và CSS 2c54ac21ccd9f2c4. Không thấy nhánh codex-puni-intl-dev trên origin. DNS khớp máy SSH nhưng phiên không tương tác bị từ chối. Chưa xác minh checkout, service, schema, backup hay tình trạng bot V2. Không dùng DB production hoặc triển khai main. Kiểm thử PostgreSQL riêng được mô tả trong PUNI-QA.md.

Bản thử độc lập cho giao diện V2. 694 mẫu thuộc 93 bộ sưu tập lấy từ 24 trang /decor?type=AVATAR_DECORATION ngày 26/12/2026 UTC, chỉ lấy avatar một biến thể chưa cho bán. Ảnh từ Discord CDN. Không suy diễn stock null thành tồn bằng 0. Chỉ lưu tùy chọn, mã sản phẩm và tỷ giá ở trình duyệt. Xóa dữ liệu puni-preview-v1 để đặt lại. Tổng quy đổi một lần trên tổng USD cent nên có thể lệch phần làm tròn từng dòng. Tỷ giá open.er-api.com cập nhật sau 24 giờ, về USD nếu quá 48 giờ hoặc thiếu dữ liệu hợp lệ. Không dùng tỷ giá trình duyệt để thu tiền.

Trong preview chạy node build.cjs rồi mở Puni.html. Cài Playwright riêng và dùng Edge với node test.cjs Puni.html. Kiểm thử mock FX, 3 ngôn ngữ, 4 đơn vị, lọc tên, yêu thích, giỏ hàng và xóa. Phân trang 24 mẫu, lưu 6 sản phẩm đã xem. Kiểm lại dữ liệu bằng node verify.cjs <thư-mục-HTML> với avatars.html và avatars2.html đến avatars24.html từ phiên thu thập. Không kiểm thử giao dịch. Không đưa tệp preview lên máy chủ.

## Trước phát hành

1. Khôi phục SSH hợp lệ, đọc WorkingDirectory của puni-v2-web.service, đối chiếu /opt/puni-store-v2 và revision thực, lưu backup DB và release có thể phục hồi. Dựng staging V2 trên DB tách biệt. Chuyển giao diện sang component V2, kiểm đủ loại hàng, variant, đơn hàng, lịch sử giao, SEO, hiệu năng và tỷ giá phía server. Giữ payment USD và chính sách hiện hành.
2. Kiểm tra phân quyền khách và staff, CSRF, XSS, giới hạn tần suất, log ẩn dữ liệu nhạy cảm. Test hai người mua món cuối, webhook sai chữ ký và lặp, khóa tồn trong transaction, giao đúng một lần. Kiểm nhập kho, đối soát, giảm giá và báo cáo. Bot chỉ liên kết một lần, tra đơn theo chủ sở hữu, trả riêng tư, mock gửi tin.
3. Khi staging đạt, kiểm thử khôi phục backup, phát hành theo service đã xác nhận, kiểm HTTP, hash asset mới và ảnh desktop/mobile trên domain thật. Nếu lỗi trả lại release trước cùng cấu hình, kiểm tra đơn phát sinh. Không phục hồi đè DB đang nhận đơn.


## Thử khung trên máy

Chọn sản phẩm rồi bấm Thử ảnh của bạn. Ảnh JPG, PNG hay WebP tối đa 5 MB được cắt vuông ở giữa và thu về 480 px trong bộ nhớ. Bỏ ảnh hoặc tải lại để xóa. Khung là bản xem gần đúng, chưa đối chiếu cách Discord hiển thị. Dùng phím / tại danh sách để tìm theo tên và bộ sưu tập. Trong preview chạy node fit-test.cjs Puni.html sau khi build. Test dùng ảnh kiểm thử, chặn mạng và kiểm tra đổi khung, lỗi ảnh, bỏ ảnh, lưu yêu thích. Chạy menu-test.cjs từ thư mục preview trong checkout với thư mục outputs theo cấu trúc dự án để ghi ảnh.

## So sánh khung và bảng giá nháp

Từ preview chạy node build.cjs để tạo Puni.html và Puni-pricing.html. Dùng Playwright với Edge. Khi chạy các bài thử có chụp ảnh, đặt preview dưới work/store, tạo thư mục outputs cạnh work. Chạy node compare-test.cjs Puni.html và node pricing-test.cjs Puni-pricing.html. Ảnh so sánh cần kết nối tới Discord CDN. Bảng giá nháp chỉ có hiệu lực trong tab, xuất CSV theo cent USD. Xem thêm PUNI-QA.md.

## Trang chi tiết khung avatar

Lệnh node build.cjs tạo thêm Puni-detail.html. Đây là cùng bản thử cửa hàng mở sẵn mẫu Frost Bloom. Nút phóng to mở hộp thoại, dùng Esc để đóng. Chọn một trong bốn màu nền hoặc thử ảnh cá nhân. Khi chưa chọn ảnh, trang hiển thị linh vật mèo Puni được nhúng từ puni-cat.svg. Ảnh cá nhân và màu nền chỉ được giữ trong bộ nhớ khi mở tệp. Chạy node detail-test.cjs Puni-detail.html trong thư mục preview sau khi build để kiểm tra bằng Playwright và Edge. Bài thử cần mạng để tải ảnh khung và sử dụng tỷ giá cố định cho phần kiểm tra VND. Ảnh kiểm thử ghi cạnh tệp HTML.

## Avatar Discord có sẵn từ phiên V2

Trang thử công khai của V2 dùng viewerAvatarUrl. Khi tích hợp, truyền URL avatar đã có của người xem trong phiên bằng thuộc tính data-viewer-avatar-url trên phần tử html (để framework escape, không cache chung HTML cá nhân). Khi đổi tài khoản, cập nhật bằng window.PuniDecor.setViewer({viewerAvatarUrl}). Khi đăng xuất gọi window.PuniDecor.setViewer(null). Không truyền token, cookie hay đối tượng hồ sơ đầy đủ. Ảnh chỉ dùng để hiển thị, không dùng để xác nhận danh tính hoặc quyền.

Nếu trang chạy đúng origin https://punistore.com và không có thuộc tính trên, bản thử có thể đọc customer.avatarUrl hoặc customer.viewerAvatarUrl từ /api/auth/me lúc tải và khi trở lại cửa sổ. Chế độ khách xác nhận endpoint có customer, chưa xác nhận tên trường avatar của tài khoản đăng nhập. Ưu tiên truyền trực tiếp viewerAvatarUrl. Không mở thêm OAuth. File HTML mở trên máy không đọc được phiên của website.

Với URL ảnh Discord hợp lệ, avatar tài khoản thay cho linh vật và không cần tải ảnh thủ công. Khi không có URL hợp lệ hoặc tải ảnh thất bại, dùng linh vật và cho phép thử ảnh cục bộ. Không lưu URL avatar vào bộ nhớ trình duyệt lâu dài. Chạy node viewer-test.cjs Puni-detail.html để kiểm tra với dữ liệu mô phỏng và yêu cầu mạng đã chặn. Chưa triển khai vào ứng dụng V2.

## Trang chủ và danh mục

Chạy `node build.cjs` để nhúng giao diện từ browse.js và browse.css. Mở Puni.html từ trang chủ hoặc Puni-catalog.html để vào danh mục. Cả hai dùng cùng dữ liệu sản phẩm. Thao tác trong cùng tệp để giữ giỏ, bộ lọc và ảnh thử khi chuyển màn hình.

Trên trang chủ, chọn chấm dưới ảnh để chuyển giữa ba mẫu. Nhấn vào ảnh để thử mẫu đang xem. Chọn Xem tất cả ở mục Bộ sưu tập để tìm bộ theo tên. Mục Gợi ý đưa một số khung được chọn thủ công lên đầu, không dựa vào doanh số. Có thể đổi thứ tự theo tên hoặc giá. Bộ lọc giá tối đa lưu mốc theo cent USD để giữ nguyên tập kết quả khi đổi tiền hiển thị.

Nút hình người bật hoặc tắt ảnh đại diện trên các thẻ. Khi có avatar Discord, trang mặc định dùng ảnh đó. Với khách, có thể dùng linh vật hoặc ảnh đã thử ở trang chi tiết. Chọn tim để lưu yêu thích, xe đẩy để thêm, dấu tích để xem giỏ hàng. Sản phẩm chưa mở bán vẫn không thể thanh toán.

Chạy `node browse-test.cjs Puni.html` với Edge và Playwright để kiểm tra từ trang chủ đến giỏ, bao gồm tìm bộ, lọc, sắp xếp, chuyển tiền tệ, đổi ngôn ngữ, bàn phím và tình huống lỗi ảnh. Bài kiểm tra dùng ảnh thật từ Discord CDN và tỷ giá cố định.

## Trang chi tiết và giỏ hàng

Mở Puni-detail.html để xem Frost Bloom. Chọn Avatar hoặc Chỉ khung. Có thể đổi mẫu trong cùng bộ sưu tập bằng nút hai bên ảnh, phím mũi tên trái và phải hoặc vuốt ngang trên ảnh. Chế độ xem hiện tại được giữ khi đổi khung hoặc phóng to. Avatar Discord được ưu tiên khi có phiên đăng nhập được ứng dụng cung cấp.

Biểu tượng xe đẩy trên thanh đầu trang có số lượng ở góc trên bên phải. Thanh này ghim khi màn hình cao từ 480 px. Nút xe đẩy ở các thẻ gợi ý thêm một mẫu, sau đó chuyển thành dấu tích để mở giỏ. Số lượng tính theo số mẫu khác nhau. Khi có ít nhất 3 mẫu trên màn hình rộng tối đa 800 px, dùng Xem tổng cộng để đến ngay phần tổng tiền.

Để kiểm tra từ trang chủ, chạy `node shopping-test.cjs Puni.html` sau khi dựng bản xem trước. Bài thử dùng Edge với thao tác chạm mô phỏng và tỷ giá cố định, kiểm tra chuyển khung, thêm nhanh, số lượng, bàn phím và hoàn tác. Chạy `node detail-test.cjs Puni-detail.html` để kiểm tra tên dài và chụp trang chi tiết ở nhiều kích thước.

Chạy node build.cjs trong preview để nhúng cart.css và cart.js vào các tệp HTML. Mở Puni-compare.html, chọn tối đa 4 mẫu rồi bấm "Thêm vào giỏ". Cũng có thể thêm từng khung từ trang chi tiết. Mỗi SKU Gift chỉ xuất hiện một lần. Các mẫu trong bản chụp chưa mở bán. Nút Thanh toán bị khóa vì toàn bộ mẫu chưa mở bán.

Giỏ có thể chuyển mẫu sang Yêu thích, thêm lại hoặc hoàn tác ngay lần xóa gần nhất. Từ giỏ chứa 2–4 mẫu, chọn So sánh khung để so đúng các mẫu đã thêm. Dùng biểu tượng sửa tiền hiển thị để đổi đơn vị. Tính tổng theo cent USD trước khi quy đổi. Dòng chênh lệch chỉ hiện khi tổng quy đổi khác tổng từng dòng đã làm tròn.

Trong tệp file://, giỏ, danh sách đã xem và yêu thích lưu cục bộ trong phạm vi trình duyệt cho phép. Các tệp khác nhau có thể không dùng chung dữ liệu. Khi nhúng trên web, các danh sách thử này chỉ nằm trong bộ nhớ trang và được xóa khi chuyển tài khoản, gọi setViewer hoặc rời trang. Chỉ gọi setViewer khi trạng thái đăng nhập thay đổi. Chưa đồng bộ với giỏ thật của V2. Không dùng URL avatar để xác nhận chủ tài khoản.

Chạy node cart-test.cjs Puni.html và node viewer-test.cjs Puni-detail.html. Bài thử giỏ cần ảnh công khai từ Discord CDN. Đã kiểm tra hiển thị nhiều sản phẩm, không nhân đôi mẫu, hoàn tác, thay đổi đơn vị tiền, cộng số lẻ, tài khoản khác nhau dùng chung avatar, giỏ trống và chặn thanh toán trong Edge. Chưa kết nối thanh toán thật.
