# Puni Store · Bản thử cửa hàng

Xem [bản chốt UI RC2, cách mở và giới hạn kiểm thử](RELEASE.md) trước khi chạy Lab.

Xem [quy tắc thiết kế và kiểm tra giao diện Puni](../.unslop-anything/chart.md) và [đối chiếu bản mới](../.unslop-anything/visits/2026-12-29-puni.md). Bản thử dùng dữ liệu công khai và mô phỏng riêng. Cần xác thực đúng mã V2 và đơn vị thanh toán trước khi phát hành.

Xem [hướng dẫn Server Boost, giỏ chung, tài khoản và quản trị API](PUNI-LAB.md) để chạy bản mới. Dùng Puni-Boost.html để kiểm tra link máy chủ. Giao diện có chế độ tối, thanh điều hướng dưới cùng trên điện thoại, xem nhanh, lịch sử tìm kiếm trong phiên và trang bộ sưu tập. Thông báo hàng về chỉ hiển thị trong môi trường thử.

## Tặng qua Discord DM

Người mua chọn Decor, nhập ID Discord của người nhận và kiểm tra trước khi đặt đơn. Người nhận phải liên kết tài khoản và chủ động bật nhận quà. Có thể tắt quyền bất cứ lúc nào. Xem [hướng dẫn thử với hai phiên](PUNI-LAB.md) và [chính sách dành cho nhà phát triển Discord](https://support-dev.discord.com/hc/en-us/articles/8563934450327-Discord-Developer-Policy).

Trong `preview`, chạy `node build.cjs`, `node gift-test.cjs Puni.html` và `node gift-browser-test.cjs Puni.html`. Bài kiểm tra giao diện dùng Playwright và Edge. Thêm `--images` để tải ảnh sản phẩm công khai từ Discord. Để hoàn tác, dựng lại thư mục `preview` từ commit `869b01a`. Không thay đổi cơ sở dữ liệu V2.

### Ranh giới triển khai

- `lab-core.cjs` ràng buộc ID và chủ tài khoản khi giữ chỗ. Khi giao xong, hệ thống đưa đơn vào hàng đợi trong cùng giao dịch. Chỉ một tiến trình được nhận mỗi việc. Việc gửi bắt đầu sau khi giao dịch hoàn tất. Khi nhận phản hồi lỗi 50007, người mua có thể thử lại với đúng người nhận sau khi họ bật quyền. Khi không xác định được kết quả, chuyển sang kiểm tra, tránh gửi lặp.
- `gift-dm.cjs` có hàm `discordGiftSender(client, loadGifts)` cho bot Discord.js. Máy chủ phải truyền một hàm đọc liên kết quà từ kết quả giao đã xác minh theo mã đơn, đúng số lượng, thứ tự và SKU. Hàm kiểm tra quyền phải đối chiếu liên kết và đồng ý hiện tại. Không đưa liên kết vào API khách hàng hay nhật ký. Không dùng kênh công khai thay thế. Mã chống trùng của Discord chỉ bổ trợ cho trạng thái gửi được lưu ở máy chủ.
- Lab chỉ dùng Discord, đơn hàng và quà mô phỏng. Tuyệt đối không nối bot thật với máy chủ thử. Trước khi bật trên V2 cần đối chiếu schema, cơ chế xác thực, nơi lưu đồng ý, hàng đợi bền vững, cách đối soát việc gửi dở dang, dữ liệu giao thật và quyền bot. Giữ nguyên cơ chế thanh toán hiện hành.

## Bản thử Decor ngẫu nhiên

Chạy `node build.cjs`, mở **Puni-Random.html** hoặc vào **Decor ngẫu nhiên** từ trang chủ. Dùng **Mo-Puni-Thu.cmd** để thử đến bước giao quà. Xem [phạm vi hai nguồn, hướng dẫn kiểm tra và giới hạn dữ liệu thử](PUNI-LAB.md). Biểu tượng giỏ chỉ nằm trên thanh đầu trang. Nút thêm sản phẩm vẫn hoạt động ở các thẻ và trang chi tiết.

Toàn bộ thay đổi trong thư mục này dành cho bản thử độc lập. Không thay thế mã, schema hoặc dịch vụ V2. Muốn quay về bản trước, dựng lại thư mục `preview` từ commit `2556119` trên một checkout riêng và mở lại gói cũ. Đóng máy chủ thử sẽ mất các đơn mô phỏng trong bộ nhớ.

## Mốc đánh giá ban đầu

main 5fa71eb có web/src/app/gio-hang, allproduct. Trang công khai dùng /cart, /products, /decor và CSS 2c54ac21ccd9f2c4. Không thấy nhánh codex-puni-intl-dev trên origin. DNS khớp máy SSH nhưng phiên không tương tác bị từ chối. Chưa xác minh checkout, service, schema, backup hay tình trạng bot V2. Không dùng DB production hoặc triển khai main. Kiểm thử PostgreSQL riêng được mô tả trong PUNI-QA.md.

Bản thử độc lập cho giao diện V2. Danh mục có 12 sản phẩm dịch vụ với 14 gói và 1.747 mã Decor thuộc 100 bộ sưu tập, gồm 700 khung avatar, 312 bảng tên, 368 hiệu ứng hồ sơ, 89 khung hồ sơ và 278 gói. Bản định giá riêng vẫn giữ phạm vi 694 mẫu avatar. Ảnh lấy từ Discord CDN, riêng gói Custom dùng ảnh sản phẩm từ nhà cung cấp. Không suy diễn stock null thành tồn bằng 0. Bản mở từ tệp lưu tùy chọn, mã sản phẩm, kỳ hạn, số lượng, lựa chọn theo dõi và tỷ giá trong trình duyệt. Xóa dữ liệu puni-preview-v1 để đặt lại. Tổng quy đổi một lần trên tổng USD cent nên có thể lệch phần làm tròn từng dòng. Tỷ giá open.er-api.com cập nhật sau 24 giờ, về USD nếu quá 48 giờ hoặc thiếu dữ liệu hợp lệ. Không dùng tỷ giá trình duyệt để thu tiền.

Trong preview chạy node build.cjs rồi mở Puni.html. Cài Playwright riêng và dùng Edge với node test.cjs Puni.html. Kiểm thử mock FX, 3 ngôn ngữ, 4 đơn vị, lọc tên, yêu thích, giỏ hàng và xóa. Phân trang 24 mẫu, lưu 6 sản phẩm đã xem. Kiểm lại dữ liệu bằng node verify.cjs <thư-mục-HTML> với avatars.html và avatars2.html đến avatars24.html từ phiên thu thập. Không kiểm thử giao dịch. Không đưa tệp preview lên máy chủ.

## Bổ sung Decor

Mở **Puni-Decor-Moi.html** sau khi dựng trang hoặc chọn **Mới** từ danh mục. `decor-release.json` chứa 18 mã bổ sung với ảnh Discord. Dữ liệu cơ sở từ V2 vẫn nằm riêng trong `decor-feed.json` và `catalog.json`. Khi cập nhật bản chụp, bản ghi V2 có cùng mã được ưu tiên. Chạy lại kiểm thử ảnh và số lượng trước khi phát hành.

Mando Bundle và Grogu Bundle dùng giá bán và mã biến thể đã đối chiếu trên trang Puni. 16 mẫu còn lại có giá và mã biến thể trống. Không dùng giá nguồn để niêm yết, không cấp mã giả hoặc tự mở bán. Để gỡ đợt bổ sung trong bản thử, thay nội dung `decor-release.json` bằng `[]` và dựng lại. Để quay về phiên bản trước của cả giao diện, hoàn tác commit này và dựng lại bản thử. Không có thay đổi cơ sở dữ liệu.

Dùng `node decor-release-test.cjs Puni.html` với Playwright và Edge để kiểm tra ảnh, ghi nhớ bộ lọc, kiểu bảng tên, tiền tệ, giỏ hàng, giao diện và danh sách chờ. Chạy thêm `node decor-api-test.cjs Puni.html` để kiểm tra dữ liệu công khai và chặn yêu cầu kiểm tra giá giả.

## Trước phát hành

1. Khôi phục SSH hợp lệ, đọc WorkingDirectory của puni-v2-web.service, đối chiếu /opt/puni-store-v2 và revision thực, lưu backup DB và release có thể phục hồi. Dựng staging V2 trên DB tách biệt. Chuyển giao diện sang component V2, kiểm đủ loại hàng, variant, đơn hàng, lịch sử giao, SEO, hiệu năng và tỷ giá phía server. Giữ đơn vị thanh toán gốc đã xác minh trên V2 và chính sách hiện hành.
2. Kiểm tra phân quyền khách và staff, CSRF, XSS, giới hạn tần suất, log ẩn dữ liệu nhạy cảm. Test hai người mua món cuối, webhook sai chữ ký và lặp, khóa tồn trong transaction, giao đúng một lần. Kiểm nhập kho, đối soát, giảm giá và báo cáo. Bot chỉ liên kết một lần, tra đơn theo chủ sở hữu, trả riêng tư, mock gửi tin.
3. Khi staging đạt, kiểm thử khôi phục backup, phát hành theo service đã xác nhận, kiểm HTTP, hash asset mới và ảnh desktop/mobile trên domain thật. Nếu lỗi trả lại release trước cùng cấu hình, kiểm tra đơn phát sinh. Không phục hồi đè DB đang nhận đơn.


## Thử khung trên máy

Chọn khung avatar rồi bấm Thử ảnh của bạn. Ảnh JPG, PNG hay WebP tối đa 5 MB được cắt vuông ở giữa và thu về 480 px trong bộ nhớ. Bỏ ảnh hoặc tải lại để xóa. Khung là bản xem gần đúng, chưa đối chiếu cách Discord hiển thị. Dùng phím / tại danh sách để tìm theo tên và bộ sưu tập. Trong preview chạy node fit-test.cjs Puni.html sau khi build. Test dùng ảnh kiểm thử, chặn mạng và kiểm tra đổi khung, lỗi ảnh, bỏ ảnh, lưu yêu thích. Chạy menu-test.cjs từ thư mục preview trong checkout với thư mục outputs theo cấu trúc dự án để ghi ảnh.

## So sánh khung và bảng giá nháp

Từ preview chạy node build.cjs để tạo Puni.html và Puni-pricing.html. Dùng Playwright với Edge. Khi chạy các bài thử có chụp ảnh, đặt preview dưới work/store, tạo thư mục outputs cạnh work. Chạy node compare-test.cjs Puni.html và node pricing-test.cjs Puni-pricing.html. Ảnh so sánh cần kết nối tới Discord CDN. Bảng giá nháp chỉ có hiệu lực trong tab, xuất CSV theo cent USD. Xem thêm PUNI-QA.md.

## Trang chi tiết khung avatar

Lệnh node build.cjs tạo thêm Puni-detail.html. Đây là cùng bản thử cửa hàng mở sẵn mẫu Frost Bloom. Nút phóng to mở hộp thoại, dùng Esc để đóng. Chọn một trong bốn màu nền hoặc thử ảnh cá nhân. Khi chưa chọn ảnh, trang hiển thị linh vật mèo Puni được nhúng từ puni-cat.svg. Ảnh cá nhân và màu nền chỉ được giữ trong bộ nhớ khi mở tệp. Chạy node detail-test.cjs Puni-detail.html trong thư mục preview sau khi build để kiểm tra bằng Playwright và Edge. Bài thử cần mạng để tải ảnh khung và sử dụng tỷ giá cố định cho phần kiểm tra VND. Ảnh kiểm thử ghi cạnh tệp HTML.

## Avatar Discord có sẵn từ phiên V2

Trang thử công khai của V2 dùng viewerAvatarUrl. Khi tích hợp, truyền URL avatar đã có của người xem trong phiên bằng thuộc tính data-viewer-avatar-url trên phần tử html (để framework escape, không cache chung HTML cá nhân). Khi đổi tài khoản, cập nhật bằng window.PuniDecor.setViewer({viewerAvatarUrl}). Khi đăng xuất gọi window.PuniDecor.setViewer(null). Không truyền token, cookie hay đối tượng hồ sơ đầy đủ. Ảnh chỉ dùng để hiển thị, không dùng để xác nhận danh tính hoặc quyền.

Nếu trang chạy đúng origin https://punistore.com và không có thuộc tính trên, bản thử có thể đọc customer.avatarUrl hoặc customer.viewerAvatarUrl từ /api/auth/me lúc tải và khi trở lại cửa sổ. Chế độ khách xác nhận endpoint có customer, chưa xác nhận tên trường avatar của tài khoản đăng nhập. Ưu tiên truyền trực tiếp viewerAvatarUrl. Không mở thêm OAuth. File HTML mở trên máy không đọc được phiên của website.

Với URL ảnh Discord hợp lệ, avatar tài khoản thay cho linh vật và không cần tải ảnh thủ công. Khi không có URL hợp lệ hoặc tải ảnh thất bại, dùng linh vật và cho phép thử ảnh cục bộ. Không lưu URL avatar vào bộ nhớ trình duyệt lâu dài. Chạy node viewer-test.cjs Puni-detail.html để kiểm tra với dữ liệu mô phỏng và yêu cầu mạng đã chặn. Chưa triển khai vào ứng dụng V2.

## Đối chiếu ảnh decor

Bản này dùng dữ liệu sản phẩm đã được Puni công khai. Chưa nối trực tiếp vào API riêng của nhà cung cấp. Không đưa thông tin đăng nhập hay phản hồi đầy đủ của nhà cung cấp vào HTML. `media-source.cjs` đối chiếu loại, mã SKU dạng chuỗi, họ đường dẫn CDN và nhóm sản phẩm. Ảnh xem trước của gói ưu tiên ảnh tổng hợp đúng mã trên Discord. Tên sản phẩm có thể trùng giữa các loại. Bìa dựa trên mã đường dẫn của bộ trong /decor. Đã xác nhận 98 đường dẫn bìa Discord trả về ảnh. Bộ Custom chỉ dùng ký hiệu và tên trong danh sách bộ do chưa có bìa riêng.

Khung hồ sơ ghép từ 316 lớp tĩnh cho 89 mã theo thông tin Discord công bố, cùng phần minh họa hồ sơ trung tính. Hiệu ứng dùng ảnh xem trước. Hình tĩnh và tỉ lệ khung minh họa chưa được xác minh khớp từng điểm ảnh với ứng dụng Discord. Chỉ khung avatar mới hiển thị chức năng thử ảnh và so sánh.

Dùng `node import-media.cjs <thư-mục-bản-chụp>` để đối chiếu các tệp COLLECTION-1.html, AVATAR_DECORATION-1.html, NAMEPLATE-1.html, PROFILE_EFFECT-1.html, FRAME-1.html, BUNDLE-1.html và các trang tiếp theo. Thêm `--write` để tái tạo decor-feed.json từ ảnh chụp dữ liệu đã kiểm tra. Công cụ dừng nếu dữ liệu avatar khác catalog.json hoặc thay đổi tình trạng bán. Để đối chiếu khung hồ sơ, chạy `node frame-source.cjs <tệp-đệm.json>` với một tệp đệm riêng. Mã đọc các niêm yết công khai còn thiếu, giữ lại kích thước và mã lớp, dừng khi gặp giới hạn. Chỉ cập nhật frame-spec.json sau khi đối chiếu đủ mã. Dựng bản xem trước rồi chạy `node media-test.cjs Puni.html` và `node browse-test.cjs Puni.html` để kiểm tra.

## Trang chủ và danh mục

Chạy `node build.cjs` để tạo bản xem trước. Mở Puni.html để bắt đầu từ trang chủ, Puni-products.html để vào Tất cả sản phẩm hoặc Puni-catalog.html để vào danh sách decor. Dùng cùng một tệp để giữ giỏ và danh sách đã lưu trong phiên thử.

Trang chủ dùng banner minh họa riêng trong `puni-sky.webp`. Tệp được nhúng khi dựng HTML. Nhập từ khóa sẽ ẩn banner, xóa từ khóa sẽ hiển thị lại. Banner chỉ dùng cho trang chủ. Ảnh thẻ và chi tiết sản phẩm giữ nguyên nguồn của từng loại hàng. Với gói có giá, ô chọn kỳ hạn hiển thị tổng của số lượng tối thiểu theo đơn vị tiền đã chọn.

Trang chủ và menu có Server Boost, Nitro, Decor, Thành viên và Tương tác. Thông tin nhận hàng chỉ hiển thị trong chi tiết dịch vụ. Flash Sale và Mã giảm giá mở trang Puni thật. Tìm kiếm toàn cửa hàng theo tên, nhóm, gói hoặc bộ sưu tập, có thể nhập tiếng Việt không dấu. Yêu thích và Đã xem gần đây dùng chung cho cả dịch vụ và decor. Giỏ thử nhận cả dịch vụ và Decor. Món cần báo giá được tách khỏi tổng. Chỉ gói được API thử xác nhận mới có thể tạo đơn thử.

Mục Tất cả sản phẩm hiển thị 1.741 mặt hàng, mỗi lần tải 24 thẻ. Có thể sắp theo tên hoặc giá. Khi sắp theo giá, sản phẩm ghi Liên hệ luôn ở cuối. Tìm “nitro 12 thang” hoặc “boost 3 thang” để mở đúng thời hạn. Khi mở thẻ từ danh sách, nút Quay lại và nút lùi trên trình duyệt khôi phục từ khóa, cách sắp xếp, số thẻ đã tải và vị trí thẻ. Tối đa 20 lần mở được ghi nhớ trong bộ nhớ của trang. Tải lại trang sẽ xóa các từ khóa này.

Trong Tất cả sản phẩm và khi tìm kiếm toàn cửa hàng, dùng nút bên cạnh ô tìm để chọn dịch vụ hoặc decor, loại sản phẩm và mức giá. Chọn Có giá để đặt giá tối đa. Giá tính theo cent USD của gói khớp từ khóa hoặc giá khởi điểm. Liên hệ là một lựa chọn riêng. Số trên nút Áp dụng thay đổi theo lựa chọn. Escape, vuốt xuống hoặc nút đóng giữ bộ lọc cũ. Bấm từng điều kiện để bỏ riêng điều kiện đó. Nút cạnh phần sắp xếp chuyển giữa dạng lưới và danh sách. Khi quay lại từ chi tiết, cả bộ lọc và kiểu hiển thị được khôi phục.

Trong danh mục Server Boost hoặc Nitro, chọn một thời hạn để mở thẳng gói tương ứng. Nếu bấm tim trên chi tiết, Yêu thích ghi nhớ thời hạn lúc lưu. Bấm tim ở thời hạn khác sẽ cập nhật gói đã lưu, mỗi sản phẩm có một mục. Đã xem gần đây ghi nhớ lần xem cuối. Bản mở từ tệp lưu các mã gói trong trình duyệt. Khi nhúng trên web, các lựa chọn này chỉ ở bộ nhớ trang và bị xóa khi đổi tài khoản. Mã gói được đối chiếu theo sản phẩm trước khi mở. Chạy `node store-filters-test.cjs Puni.html` để thử bộ lọc, đổi tiền, đổi cách hiển thị và mở lại gói đã lưu. Bài thử cũng mở Puni-products.html ở địa chỉ web mô phỏng để kiểm tra bàn phím và việc xóa lựa chọn khi chuyển tài khoản.

Dữ liệu dịch vụ lấy từ bản chụp công khai của /products và các trang từng nhóm, sau đó đối chiếu từng đường dẫn /product với mã gói đã chọn. Ở thời điểm kiểm tra, 14 gói đều hết hàng. Tổng cho số lượng tối thiểu 2 Boost là 0,60 USD với gói 1 tháng và 1,40 USD với gói 3 tháng. Đổi thời hạn sẽ cập nhật tổng hiển thị và đường dẫn tới đúng gói trên Puni Store. 11 sản phẩm khác yêu cầu liên hệ. Đây là dữ liệu tĩnh, không dùng để báo giá hay xác nhận tồn kho khi thanh toán.

Chạy `node import-services.cjs <thư-mục-HTML>` với các tệp products.html, boost.html, nitro.html, members.html, engagement.html và từng tệp theo slug sản phẩm. Với các dịch vụ có nhiều gói, cần thêm `variant-1.html`, `variant-2.html`, `variant-6.html`, `variant-7.html` từ trang chi tiết với đúng tham số `?variant=`. Chỉ thêm `--write` khi đã kiểm tra nguồn. Công cụ dừng nếu gặp gói đã mở bán. Chạy `node storefront-test.cjs Puni.html` để kiểm tra điều hướng, tìm kiếm, 14 gói, 3 ngôn ngữ, tiền hiển thị và trạng thái khi không tải được ảnh. Chạy `node package-test.cjs Puni.html` để kiểm tra chọn thời hạn, giá 4 đơn vị, liên kết đúng gói, sắp xếp và quay lại danh sách trên điện thoại với tỷ giá mô phỏng.

Trong mục Decor, chọn chấm dưới ảnh để chuyển giữa ba mẫu. Nhấn vào ảnh để thử mẫu đang xem. Chọn Xem tất cả ở mục Bộ sưu tập để tìm bộ theo tên. Mục Gợi ý đưa một số khung được chọn thủ công lên đầu, không dựa vào doanh số. Có thể đổi thứ tự theo tên hoặc giá. Bộ lọc giá tối đa lưu mốc theo cent USD để giữ nguyên tập kết quả khi đổi tiền hiển thị.

Trên màn hình rộng tối đa 640 px, vuốt ngang bìa hoặc bấm các nút hai bên để chuyển giữa 5 bộ nổi bật. Sáu tab dùng biểu tượng và tên ngắn. Tab Bảng tên mở thẻ rộng để dễ xem họa tiết. Nút cạnh tim mở bảng lọc phía dưới. Chọn bộ, mức giá và thứ tự rồi nhấn Áp dụng. Kéo thanh trên cùng xuống, đóng hoặc bấm Escape để bỏ thay đổi. Đặt lại trong bảng chỉ xóa ba lựa chọn đó sau khi áp dụng.

Nút hình người bật hoặc tắt ảnh đại diện trên các thẻ. Khi có avatar Discord, trang mặc định dùng ảnh đó. Với khách, có thể dùng linh vật hoặc ảnh đã thử ở trang chi tiết. Chọn tim để lưu yêu thích, xe đẩy để thêm, dấu tích để xem giỏ hàng. Sản phẩm chưa mở bán vẫn không thể thanh toán.

Chạy `node browse-test.cjs Puni.html` với Edge và Playwright để kiểm tra từ trang chủ đến giỏ, bao gồm tìm bộ, lọc, sắp xếp, chuyển tiền tệ, đổi ngôn ngữ, bàn phím và tình huống lỗi ảnh. Bài kiểm tra dùng ảnh thật từ Discord CDN và tỷ giá cố định.

Chạy `node mobile-test.cjs Puni.html` để mô phỏng thao tác chạm ở 7 chiều rộng từ 320 đến 640 px. Bài thử kiểm tra 6 tab trong 3 ngôn ngữ, giá lớn theo VND, nút giỏ hàng, vuốt tắt bảng lọc và hủy thay đổi.

## Trang chi tiết và giỏ hàng

Mở Puni-detail.html để xem Frost Bloom. Chọn Avatar hoặc Chỉ khung. Có thể đổi mẫu trong cùng bộ sưu tập bằng nút hai bên ảnh, phím mũi tên trái và phải hoặc vuốt ngang trên ảnh. Chế độ xem hiện tại được giữ khi đổi khung hoặc phóng to. Avatar Discord được ưu tiên khi có phiên đăng nhập được ứng dụng cung cấp.

Biểu tượng xe đẩy trên thanh đầu trang có số lượng ở góc trên bên phải. Thanh này ghim khi màn hình cao từ 480 px. Nút xe đẩy ở các thẻ gợi ý thêm một mẫu, sau đó chuyển thành dấu tích để mở giỏ. Số lượng tính theo số mẫu khác nhau. Nếu giỏ có từ 3 mẫu, trên màn hình rộng tối đa 800 px có thể chạm số tiền cạnh ô chọn tất cả để đi thẳng đến phần tổng. Số trên biểu tượng giỏ luôn tính mọi mẫu, kể cả mẫu bỏ chọn.

Để kiểm tra từ trang chủ, chạy `node shopping-test.cjs Puni.html` sau khi dựng bản xem trước. Bài thử dùng Edge với thao tác chạm mô phỏng và tỷ giá cố định, kiểm tra chuyển khung, thêm nhanh, số lượng, bàn phím và hoàn tác. Chạy `node detail-test.cjs Puni-detail.html` để kiểm tra tên dài và chụp trang chi tiết ở nhiều kích thước.

Chạy node build.cjs trong preview để nhúng cart.css và cart.js vào các tệp HTML. Mở Puni-compare.html, chọn tối đa 4 mẫu rồi bấm "Thêm vào giỏ". Cũng có thể thêm từng khung từ trang chi tiết. Mỗi SKU Gift chỉ xuất hiện một lần. Các mẫu trong bản chụp chưa mở bán. Nút Thanh toán bị khóa vì toàn bộ mẫu chưa mở bán.

Tích từng mẫu hoặc chọn tất cả để tính tổng, lưu vào Yêu thích hoặc bỏ khỏi giỏ. Hoàn tác khôi phục vị trí và trạng thái lựa chọn của các mẫu vừa bỏ, giữ nguyên các mục đã yêu thích từ trước. Chọn riêng 2–4 khung avatar để so sánh, kể cả khi giỏ có các loại sản phẩm khác. Đổi tiền hiển thị ở phần tổng. Bản thử cộng giá của các mục đã chọn theo cent USD rồi quy đổi một lần. Dòng chênh lệch chỉ hiện khi tổng quy đổi khác tổng từng dòng đã làm tròn.

Khi đi từ danh sách sản phẩm hoặc lưới Decor vào chi tiết, có thể vuốt giữa các mẫu cùng loại trong bộ sưu tập. Số cạnh tên bộ sưu tập cho biết vị trí hiện tại. Quay lại từ trang chi tiết hoặc dùng liên kết đầu giỏ để trở về đúng kết quả, bộ lọc và vị trí ban đầu. Vị trí được giữ trong bộ nhớ của thẻ trình duyệt, tối đa 20 lần mở danh sách, không giữ sau khi tải lại trang.

Chạy `node basket-test.cjs Puni.html` để kiểm tra đường đi từ tìm kiếm đến chi tiết và giỏ, quay lại trang 2 của Decor, chọn một phần giỏ, so sánh, quy đổi tổng, lưu và hoàn tác nhiều mẫu, bàn phím và bố cục ở 9 độ rộng với 3 ngôn ngữ. Bài thử dùng tỷ giá cố định, không tạo đơn.

Trong tệp file://, giỏ, danh sách đã xem và yêu thích lưu cục bộ trong phạm vi trình duyệt cho phép. Các tệp khác nhau có thể không dùng chung dữ liệu. Khi nhúng trên web, các danh sách thử này chỉ nằm trong bộ nhớ trang và được xóa khi chuyển tài khoản, gọi setViewer hoặc rời trang. Chỉ gọi setViewer khi trạng thái đăng nhập thay đổi. Chưa đồng bộ với giỏ thật của V2. Không dùng URL avatar để xác nhận chủ tài khoản.

Chạy node cart-test.cjs Puni.html và node viewer-test.cjs Puni-detail.html. Bài thử giỏ cần ảnh công khai từ Discord CDN. Đã kiểm tra hiển thị nhiều sản phẩm, không nhân đôi mẫu, hoàn tác, thay đổi đơn vị tiền, cộng số lẻ, tài khoản khác nhau dùng chung avatar, giỏ trống và chặn thanh toán trong Edge. Chưa kết nối thanh toán thật.
