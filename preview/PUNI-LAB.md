# Puni Store · Bản thử riêng

Mở **Puni-Boost.html** để vào thẳng Server Boost hoặc **Puni.html** để đi từ trang chủ. Chọn kỳ hạn, gõ số chẵn từ 2 đến 200 hoặc dùng nút − và +. Dán link mời dạng discord.gg hoặc discord.com/invite, rồi bấm **Kiểm tra máy chủ**. Đối chiếu tên, ID, số lượng, kỳ hạn và tổng tiền trước khi xác nhận. Đổi thông tin sẽ yêu cầu kiểm tra lại. Khi mở tệp, có thể lưu bản nháp, xem giao diện và thử giỏ. Nút thanh toán thật luôn khóa.

## Lối tắt và thử ảnh

- Chạm biểu tượng cạnh ô tìm kiếm hoặc nhấn Ctrl+K (⌘K trên Mac) để tìm nhanh. Gõ Frost, dùng phím mũi tên, Enter và Escape. Phím / vẫn mở ô lọc tại chỗ.
- Chọn Sản phẩm → Bộ lọc → Có giá để xem phân bố và đặt giá trần. Các cột cao theo căn bậc hai của số mặt hàng để dễ thấy khoảng có ít món. Có thể chọn số tiền chính xác bằng danh sách.
- Chọn một khung và thử ảnh của bạn khi chưa liên kết Discord. Có thể thả tệp vào vùng ảnh. Chọn nút căn ảnh, dùng thanh thu phóng và kéo ảnh hoặc nhấn phím mũi tên. Escape hủy thay đổi. Xóa ảnh huỷ cả ảnh gốc đang giữ trong bộ nhớ. Không tải ảnh riêng lên máy chủ.
- Khi biểu tượng giỏ được chọn, nhấn ↓ để xem nhanh. Trên điện thoại giữ khoảng nửa giây. Bấm thường mở giỏ đầy đủ. Trên máy tính, rê chuột lên giỏ để thấy nút xem nhanh.

## Thử chuyển động

Mở trang chủ, trỏ vào banner hoặc các thẻ ngẫu nhiên, bấm nút sáng tối, gõ Frost rồi chọn gợi ý. Thử lưu một món bằng nút tim, phóng to ảnh ở trang chi tiết và thêm vào giỏ. Ở bước kiểm tra đơn, chuyển giữa hai người nhận và thử màu thiệp. Trong Lab, thử tăng số lượng Boost hoặc áp mã giảm giá. Khi bật chế độ giảm chuyển động trên máy, mọi thao tác vẫn hoạt động tức thì.

Giao diện dùng các mẫu chuyển động của [Lucian UX/UI Prompt](https://lucianlabs.dev/en/uxui-prompt/) theo [giấy phép MIT](LICENSE-Lucian.txt). Không cần cài bộ hiệu ứng.

## Tài khoản và giao diện

Trên thanh đầu trang, bấm công tắc ngày và đêm để chuyển sáng và tối. Lựa chọn được ghi nhớ trên thiết bị. Nút tài khoản ở bên phải giỏ hàng. Nếu đã đăng nhập và trang có ảnh Discord hợp lệ, nút này hiển thị avatar.

## Tặng qua tin nhắn riêng Discord

Mở **Puni-detail.html** rồi chọn **Tặng bạn bè**. Cũng có thể tặng sau khi chọn ngẫu nhiên hoặc từ giỏ. Chọn tối đa 10 món Decor có giá và hỗ trợ tặng trong mỗi đơn. Nhập ID số của bạn bè, chọn màu thiệp, thêm tên và lời chúc nếu muốn. Khi mở HTML trực tiếp, bạn có thể kiểm tra định dạng ID và lưu nháp trong phiên.

### Thử cả hai phía trên máy

1. Mở **Mo-Puni-Thu.cmd** với Node.js 24. Mở địa chỉ cửa hàng trong cửa sổ thường và cửa sổ riêng tư để có hai phiên tách biệt.
2. Ở cửa sổ riêng tư, bấm **Tài khoản → Thử liên kết → Xác nhận tài khoản thử**. Trong **Hộp quà**, bật **Nhận quà từ bạn bè qua DM Discord**. Dùng Discord ID thử hiển thị ở đây.
3. Ở cửa sổ thường, chọn **Decor ngẫu nhiên**, chọn quà, bấm **Tặng bạn bè**, nhập ID thử rồi bấm **Kiểm tra**. Đổi ID sẽ cần kiểm tra lại. Chọn **Giữ hàng thử**.
4. Mở địa chỉ quản trị thử, chọn **Cập nhật → Tự giao thử**. Ở mỗi cửa sổ chọn **Tài khoản → Làm mới**. Người mua thấy trạng thái gửi riêng. Người nhận thấy thiệp và quà trong hộp DM mô phỏng.
5. Để thử lỗi, tắt nhận quà sau bước 3. Sau khi giao, người mua thấy **Chưa gửi được DM**. Bật nhận lại rồi bấm **Gửi lại DM** trong đơn. Nếu kết quả gửi chưa xác định, cần đối soát trước khi thao tác tiếp.

Không nhập ID thật, khóa, mật khẩu hoặc liên kết quà thật. Bản này sử dụng dữ liệu trong bộ nhớ, không gửi DM và không thanh toán thật. Dừng máy chủ sẽ xóa dữ liệu thử.

## Decor ngẫu nhiên

Mở **Puni-Random.html** hoặc chọn **Decor ngẫu nhiên** ở trang chủ, trang Decor hay menu. Biểu tượng giỏ và số lượng nằm trên thanh đầu trang. Chọn một hoặc nhiều khoảng giá, loại sản phẩm, số lượng và bộ sưu tập tùy thích. Mốc 2, 3, 4, 6 USD thuộc khoảng bắt đầu tại mốc đó. Các mức giá quy đổi chỉ dùng để hiển thị. Số mẫu trong bộ lọc tính theo danh mục đang xem. Tồn kho được kiểm tra riêng khi kết nối máy chủ.

- **Chọn quà ngẫu nhiên** hiển thị tổng tiền. **Thêm quà vào giỏ** giữ kín tên và ảnh khi xem giỏ, kiểm tra đơn và lưu nháp. Mỗi lần chọn có tối đa 10 mẫu khác nhau, bỏ qua các mẫu có sẵn trong giỏ, mã tùy chỉnh và sản phẩm sắp mở bán. Cần chọn lại nếu kết quả đã hết hạn sau tối đa 30 giây.
- Mở HTML trực tiếp chỉ để xem giao diện và giá trong bản chụp. Dùng **Mo-Puni-Thu.cmd** để thử một đơn từ đầu đến cuối. Mở địa chỉ cục bộ in ra, thêm quà, chọn **Kiểm tra đơn** rồi **Giữ hàng thử**. Mở đường dẫn quản trị và chọn **Tự giao thử**. Vào **Tài khoản** rồi **Làm mới** để xem sản phẩm. Hệ thống bỏ qua món thuộc đơn chưa hủy của chính phiên mua thử. Đóng máy chủ sẽ xóa dữ liệu thử.
- Trong bản thử, trình duyệt vẫn nhận mã và giá niêm yết từng món. Ẩn quà chỉ là hiệu ứng giao diện. Khi tích hợp V2 cần lưu lựa chọn trên máy chủ, trả về mã tham chiếu ngắn hạn gắn với khách, đối chiếu lịch sử mua thật và chỉ trả chi tiết quà sau khi giao. Chưa có kết nối lịch sử mua thật.
- **Mo-Puni-API.cmd** mở chế độ đối chiếu tại `/#random`. Để thử với hai nguồn, cấp riêng hai biến môi trường máy chủ đã nêu bên dưới bằng cơ chế quản lý bí mật. **Ket-noi-Decor.cmd** vẫn chỉ đọc một danh mục. Chưa có quyền đại lý hợp lệ hoặc Puni tạm ngưng bán có thể khiến bước kiểm tra thất bại.

### Cách đối chiếu nguồn Decor

Puni tự chọn trong danh mục đã duyệt, sau đó đối chiếu cùng mã Discord và loại quà. Máy chủ so sánh giá USD đã xác minh với báo giá EUR của cùng một món gồm phí. Dùng tỷ giá USD/EUR từ ExchangeRate-API, lưu đệm một giờ, bỏ qua dữ liệu từ 24 giờ trở lên. So sánh trước khi làm tròn lên cent USD. Giá bằng nhau ưu tiên nguồn USD. Bỏ qua báo giá lỗi, hết hàng, sai mã, sai loại, lệch tổng hoặc thiếu tỷ giá. Không thay đổi giá bán theo giá vốn. Kết quả chỉ có hiệu lực nếu Puni đang mở bán đúng giá và có ít nhất một nguồn phù hợp với giá vốn không vượt giá bán.

Mỗi yêu cầu kiểm tra tối đa 12 ứng viên, theo nhóm tối đa 3 mẫu. Nếu chưa đủ hàng thì không thêm một phần giỏ. Chế độ kết nối chỉ kiểm tra, không gọi API đặt mua ngẫu nhiên, giữ hàng hoặc trừ tiền. Trong mô phỏng, mỗi dòng đơn chọn một nguồn đủ số lượng có giá vốn thấp nhất. Giao lại cùng đơn không đổi nguồn đã giữ.

Đối chiếu [Surprise](https://cheapcord.com/surprise), [tài liệu CheapCord](https://cheapcord.com/docs) và [báo giá của Subsavr](https://subsavr.store/reseller-api-docs). Chưa xác nhận Subsavr có chức năng bốc quà riêng. Dùng `node decor-routing-test.cjs Puni.html` và `node surprise-test.cjs Puni.html` để kiểm tra bằng dữ liệu giả lập.

## Decor mới

Mở **Puni-Decor-Moi.html** hoặc chọn **Mới** trong trang Decor. Bản thử bổ sung 18 mẫu từ bốn bộ sưu tập. Chọn bảng tên Pandoran Seas để đổi qua lại giữa Squid và Ilu. Có thể lưu các mẫu sắp ra mắt vào Yêu thích hoặc theo dõi trong bản thử. Chưa gửi thông báo thật.

Hai gói Mando và Grogu đã có giá công khai của Puni, mỗi gói 5,27 USD và chưa mở bán khi đối chiếu. 16 mẫu còn lại hiển thị **Sắp ra mắt**. Các mẫu này chỉ cho xem trước và theo dõi, không được tính vào tổng hoặc đưa vào giỏ.

## Kết nối danh mục Decor trên Windows

Trong gói đã giải nén, mở **Ket-noi-Decor.cmd** với Node.js 24 và Windows PowerShell. Khi chạy từ mã nguồn, dựng `Puni.html` bằng `node build.cjs` trước. Nhập khóa đại lý có quyền đọc trong ô ẩn, bấm **Kết nối**, đợi kết quả rồi bấm **Mở Decor**. Giữ cửa sổ kết nối mở khi thử. Bấm **Đóng** để tắt máy chủ cục bộ và kết thúc phiên. Lần sau cần nhập lại khóa.

- Cửa sổ gửi khóa tới tiến trình Node cục bộ qua đường ống riêng, không truyền trong tham số lệnh, không ghi vào tệp cấu hình và không đưa vào giao diện khách. Chỉ nhập khóa trên máy tin cậy. Nếu dùng clipboard, tự xóa mục đã sao chép sau khi dùng.
- Chương trình kiểm tra danh mục đại lý, ghép SKU đúng loại, thử đọc chi tiết một mẫu cho mỗi nhóm khớp và báo số lượng. Chỉ cho phép GET danh mục và sản phẩm trên tên miền API chính thức. Không đọc số dư, tạo đơn, gửi thông báo hoặc nhận quà. Máy chủ chỉ nghe trên địa chỉ 127.0.0.1. Không mở cổng này ra ngoài.
- Nếu chỉ một số nhóm trả chi tiết thành công, số nhóm đã xác minh sẽ nhỏ hơn tổng số nhóm. Kiểm tra lại quyền đọc, giới hạn truy cập hoặc thời hạn khóa khi gặp lỗi. Không gửi khóa qua chat.
- Kết nối danh mục không tự mở bán. Puni vẫn quyết định sản phẩm, giá niêm yết và tình trạng bán. Mẫu chỉ có ở nguồn cần được duyệt riêng và gói tùy chỉnh không được ghép theo tên.
- `node decor-connect-test.cjs Puni.html` kiểm tra kết nối bằng phản hồi giả lập, lỗi xác thực, danh sách đường dẫn được phép, năm loại sản phẩm và giới hạn hiển thị thông tin nội bộ. Không cần khóa để chạy kiểm thử này.

### Đối chiếu mẫu mới trên máy

Trước khi kết nối, đánh dấu **Lưu bảng đối chiếu riêng bên cạnh Puni.html** nếu muốn tạo báo cáo. Khi mọi nhóm khớp đều qua kiểm tra chi tiết, bấm **Xem đối chiếu**. Mỗi lần lưu tạo một tệp HTML mới. Không có thêm yêu cầu API cho báo cáo. Phiên có lỗi một phần sẽ không tạo tệp.

- **Mẫu mới** gồm mã chưa có trong Puni. Lọc theo bộ sưu tập, loại, tên, kiểu hoặc mã. Hai kiểu cùng tên vẫn giữ hai mã riêng. Bộ lọc không xóa lựa chọn.
- **Khác loại**, **Thiếu trên API** và **Riêng Puni** tách riêng các mục cần kiểm tra. Không tự xóa sản phẩm hay đổi ảnh. Ảnh xem trước chỉ tải từ Discord khi mở báo cáo.
- **Tải danh sách** lưu JSON chứa thời điểm lập bảng, loại đối chiếu, phiên bản và các cặp mã, loại đã chọn. Đây là danh sách để duyệt, không nhập hàng hoặc mở bán. Cần kiểm tra lại mã và giá trước khi áp dụng.
- Tệp ở lại trên máy sau khi đóng phiên. Chỉ lưu trong thư mục riêng, không đưa lên máy chủ web. Máy chủ thử nghiệm Puni không có đường dẫn tải báo cáo.
- Chạy `node decor-review-test.cjs Puni.html` trong mã nguồn để thử nhiều trang danh mục, dữ liệu sai, cách ly báo cáo và lựa chọn ghi tệp bằng dữ liệu mô phỏng.

## Decor và tìm kiếm từ Discord Shop

Chạy **Mo-Puni-API.cmd** trên Windows với Node.js 24 và mở địa chỉ có đuôi `/#catalog`. Dán mã `1556807371660206281` hoặc `https://discord.com/shop#itemSkuId=1556807371660206281` vào ô tìm kiếm. Mở Bloodweb, bấm **Kiểm tra hàng**. Có thể kiểm tra trên cả ba ngôn ngữ. Tìm theo mã và link cũng hoạt động trên trang chủ, danh sách sản phẩm và phần so sánh khung. Puni đọc mã tại máy và không mở đường dẫn vừa dán.

Các trang HTML mở trực tiếp vẫn hỗ trợ tìm kiếm bằng mã và link. Để kiểm tra tình trạng bán mới nhất cần chạy máy chủ cục bộ. Bản thử không xử lý thanh toán.

### Giỏ hàng và kiểm tra đơn

Trong chế độ **Mo-Puni-API.cmd**, thêm mẫu vào giỏ và chọn **Kiểm tra hàng**. Chỉ các mẫu Decor đang được chọn được kiểm tra. Có thể bỏ chọn các mẫu chưa mở bán bằng một lần bấm mà vẫn giữ chúng trong giỏ. Các dịch vụ khác, mẫu đổi giá và mẫu chưa kiểm tra được vẫn giữ nguyên lựa chọn.

Khi giá công khai của Puni thay đổi, giá cũ vẫn được dùng để tính tổng cho đến khi khách bấm **Dùng giá…** ở đúng sản phẩm. Hệ thống tính lại tổng theo đơn vị tiền đang xem và xác minh lại tình trạng bán. Giá đã chấp nhận chỉ nằm trong bộ nhớ của trang đang mở. Tải lại trang sẽ dùng giá trong danh mục và cần kiểm tra lại.

**Kiểm tra đơn** tự tra các mẫu chưa kiểm tra, kết quả hết hạn hoặc lần tra trước thất bại. Một kết quả có hiệu lực tối đa 30 giây. Khách có thể thử lại khi dữ liệu bị gián đoạn. Bản thử vẫn khóa thanh toán, không giữ hàng hay gửi yêu cầu đặt mua.

Chạy `node decor-cart-test.cjs Puni.html` để thử đổi giá, đổi USD sang VND, bỏ chọn, lỗi dịch vụ và màn hình nhỏ với dữ liệu mô phỏng. Thêm `--public` để kiểm tra giỏ bằng hai trang sản phẩm công khai của Puni. Bài thử công khai không sử dụng tài khoản đại lý và dựa trên tình trạng chưa mở bán của Bloodweb và The Entity lúc kiểm tra.

### Đường dẫn dành cho giao diện

| Yêu cầu | Kết quả |
| --- | --- |
| `POST /api/decor/pick` | Nhận `bands`, `kinds`, `groups`, `quantity` và `skip`. Chỉ trả mã, giá Puni và thời điểm hết hạn. Yêu cầu cùng nguồn, JSON và tiêu đề `X-Puni-Review` bằng `1`. |
| `GET /api/decor/products?q=Bloodweb&type=avatar_decoration&limit=24&offset=0` | Mẫu Puni theo tên hoặc mã. Hỗ trợ `collection` theo slug, `limit` từ 1 đến 100. Nếu tìm bằng link, mã hóa toàn bộ giá trị `q`. |
| `GET /api/decor/products/1556807371660206281` | Tên, loại, bộ sưu tập, ảnh Puni và giá bán theo cent USD. |
| `GET /api/decor/products/1556807371660206281/availability` | Trạng thái bán và thời điểm hết hiệu lực tính bằng mili giây Unix. Sau khi hết hạn cần kiểm tra lại. |

Đường dẫn kiểm tra tình trạng bán nhận tùy chọn `?priceUsdCents=185` để so sánh giá khách đang thấy. Máy chủ chỉ dùng giá đối chiếu công khai của Puni để đánh giá khả năng bán. Khi hai giá khác nhau, kết quả `changed` kèm `priceUsdCents` là giá bán cập nhật. Sau khi khách xác nhận giá mới, giao diện kiểm tra lại bằng số tiền đó. Không dùng số tiền trình duyệt gửi để xác định giá bán hoặc tính tiền.

Giá hiển thị lấy từ danh mục Puni. Khi kiểm tra, máy chủ xác minh SKU, loại, mã biến thể và giá với trang Puni đang chạy. `paused` là chưa mở bán, `changed` là giá đã đổi và `available` là mẫu đã qua kiểm tra. Nếu không đủ dữ liệu, yêu cầu trả lỗi chung, giao diện hiện chưa thể kiểm tra. Không coi kết quả này là giữ hàng. Ảnh, mô tả, giá bán và chương trình giảm giá không bị thay bằng dữ liệu của đại lý.

### Ghi chú riêng cho người vận hành

Theo [tài liệu CheapCord](https://cheapcord.com/docs), kết nối cần tài khoản đại lý và khóa có quyền `read`. Khi dùng máy chủ không có cửa sổ nhập, có thể cấp `PUNI_CHEAPCORD_API_KEY` qua cấu hình bí mật của tiến trình `discord-server.cjs`. Không đưa khóa vào mã nguồn, trình duyệt, trình mở ứng dụng hoặc tin nhắn. Không dùng lại khóa của dịch vụ khác.

- `decor-source.cjs` đọc danh mục riêng theo từng trang 500 mẫu. Chỉ sử dụng kết quả khi đủ trang, không trùng SKU. Làm mới sau 5 phút theo nhu cầu. Đối chiếu từng mẫu theo mã Discord và loại sản phẩm, kiểm tra lại giá vốn USD khi Puni cho bán. Dừng khi giá không khớp hoặc vượt giá bán. Các mẫu ngoài danh mục Puni cần duyệt trước khi thêm. Không dùng giá đại lý làm giá bán.
- Máy chủ chỉ công bố thông tin mua sắm của Puni. Không đưa tên nguồn, giá vốn, tên miền nhà cung cấp, lỗi thô, khóa, số lượng nguồn hoặc link quà tặng vào giao diện. Đường dẫn công khai không nhận thao tác mua hàng.
- Hàm `testOrder` chỉ dành cho khóa thử, giới hạn một món, yêu cầu cùng mã tham chiếu cho cùng lần thử, đặt trần giá và đối chiếu kết quả thử. Giao diện và chương trình khởi động không gọi hàm này. Không gửi dữ liệu khách hàng. Chưa chạy bằng tài khoản đại lý thật.
- Chạy `node decor-api-test.cjs Puni.html` và `node decor-browser-test.cjs Puni.html` để thử cục bộ. Thêm `--public` vào bài trình duyệt để đọc đúng trang Bloodweb của Puni và ảnh công khai. Việc đọc danh mục và mẫu chi tiết bằng quyền đại lý đã được thử trên máy cục bộ. Còn phải triển khai riêng trên V2.

## Kết nối đọc dữ liệu Discord

Mở **Mo-Puni-API.cmd** trong gói đã giải nén trên máy có Node.js 24 hoặc chạy `node discord-server.cjs Puni.html` sau khi dựng trang. Mở địa chỉ cục bộ được in ra. Đây là chế độ xem riêng trên máy vận hành. Không có chức năng thu tiền, tạo đơn, giao hàng, quản trị, truy cập số dư hay gửi tin. Dừng bằng Ctrl+C. Tệp **Puni-API.html** là ảnh chụp dữ liệu vào lúc kiểm thử, không tự cập nhật giá.

- Máy chủ đọc 12 trang sản phẩm công khai trên Puni và chỉ nhận dữ liệu khớp mã gói, kỳ hạn và đơn vị tính. Nếu trang thay đổi cấu trúc, gói không còn giá đã xác minh. Giá bằng 0 chuyển thành “Liên hệ”. Nút **Cập nhật giá** giữ nội dung ô nhập và yêu cầu kiểm tra lại. Giá công khai được lưu tối đa hai phút. Việc kiểm tra link mời dùng Discord khi bấm nút. Gói tạm ngưng vẫn có thể lưu vào giỏ để xem sau.
- Theo [tài liệu dành cho đại lý](https://subsavr.store/reseller-api-docs), trạng thái hệ thống công khai có thể đọc mà không đăng nhập. Khi tiến trình máy chủ được cấp `PUNI_SUBSAVR_API_KEY` qua hệ thống quản lý bí mật, máy chủ có thể đọc danh mục Decor theo mã SKU chính xác và kiểm tra Boost theo kỳ hạn. Dùng quyền tối thiểu, không cho phép mua hàng. Không đặt khóa vào giao diện, tệp mở chương trình, Git hoặc nhật ký. Không chuyển khóa từ bản web cũ.
- Bộ nhớ đệm cho trạng thái và Boost là 30 giây, cho Decor là 5 phút. Thông tin nguồn chỉ dùng phía máy chủ. Trình duyệt khách nhận giá bán, tình trạng mở bán và thời điểm cập nhật giá của Puni. Ảnh Random Decorations được đóng gói nguyên bản và có địa chỉ nội bộ kèm phiên bản. Danh mục Decor trong giao diện giữ thông tin bán đã công bố của Puni, chưa tự mở bán theo kho bên ngoài.
- Khi Puni cho bán Boost và máy chủ đã kiểm tra tình trạng gói, khách có thể đồng ý gửi mã mời, số lượng và kỳ hạn cho bên xử lý để kiểm tra giá. Bước này dùng `/boosts/quote`, so khớp máy chủ Discord đích và giá vốn theo cặp. Không tự tạo đơn. Giá bán vẫn tính bằng USD theo Puni. Chưa xác minh quyền đại lý thực tế, chưa có cấu hình V2 cho Nitro, Members và các dịch vụ khác.
- Kiểm tra cục bộ bằng `node discord-test.cjs Puni.html` và `node discord-browser-test.cjs Puni.html`. Các phản hồi có quyền đại lý được mô phỏng. Chạy riêng `node discord-public-test.cjs Puni.html` để đọc các trang Puni, kiểm tra trạng thái công khai và link Discord Developers bằng Edge. Bài này không sử dụng khóa đại lý.
- Chỉ chia sẻ giao diện khách. Không phân phối gói vận hành, mã máy chủ, tài liệu hoặc dữ liệu đầu vào cho khách hàng. Không dùng máy chủ cục bộ làm dịch vụ production. Để hoàn tác bản thử, dừng chương trình và dùng gói trước đó. Không cần thay đổi dữ liệu của cửa hàng.

## Chế độ dữ liệu thử với Node.js 24

Trong gói Puni-Lab đã giải nén, mở **Mo-Puni-Thu.cmd** trên Windows. Để chạy từ mã nguồn, vào thư mục preview, chạy `node build.cjs` rồi `node lab-server.cjs Puni.html --admin --simulate-boost --simulate-decor`. Mở hai địa chỉ máy in ra cho cửa hàng và trang quản trị. Chỉ chạy trên máy cá nhân vì mọi người dùng cục bộ có thể vào phần quản trị thử khi bật `--admin`. Không mở cổng ra ngoài.

- Bỏ `--admin` để tắt trang quản trị. Cờ `--simulate-boost` tạo 100 cặp thử mỗi kỳ hạn. Cờ `--simulate-decor` mô phỏng hai nguồn trên một phần danh mục Puni với giá vốn và tồn kho giả lập. Bỏ cả hai cờ để chạy với kho trống.
- Để kiểm tra mã giảm giá, tạo một mã trên trang quản trị thử. Thêm Boost đã xác nhận, mở giỏ, chọn riêng Boost, vào **Kiểm tra đơn**, nhập mã rồi bấm **Áp dụng**. Không thể đặt món cần báo giá, món thiếu xác nhận hoặc nhà cung cấp không nhận.
- Bấm **Giữ hàng thử**. Trong quản trị, chọn **Cập nhật** rồi **Tự giao thử**. Tại Tài khoản, bấm **Làm mới** để xem kết quả. Mua lại cần kiểm tra máy chủ đích một lần nữa. Trong Tài khoản có thể thử liên kết, xác nhận và tra đơn trên Discord mô phỏng.
- Dừng bằng Ctrl+C. Đơn, mã, quyền liên kết thử, lịch sử và khoản giữ thử biến mất khi dừng. Không nhập dữ liệu khách hàng, mã giao hàng hoặc thông tin đăng nhập thật.

## Phạm vi và dữ liệu

Ảnh sản phẩm và tỷ giá cần kết nối Internet. Danh mục gồm 12 dịch vụ với 14 gói cùng 1.747 mã Decor trong 100 bộ sưu tập, gồm 1.729 mã từ bản chụp Puni và 18 mã bổ sung. Nhãn giá và trạng thái khi mở tệp phản ánh thời điểm chụp. Các biến thể Discord dùng nguồn API, không có chức năng nhập kho tay, tự đặt giá vốn hoặc đánh dấu giao hàng tùy ý.

Bước tra cứu dùng [Get Invite của Discord](https://docs.discord.com/developers/resources/invite#get-invite). Chỉ gửi mã mời đến đường dẫn Discord cố định sau thao tác kiểm tra. Không tham gia máy chủ, không đi theo chuyển hướng và không đọc URL ngoài danh sách cho phép. Link mời không được lưu vào giỏ, URL trang, nhật ký hoặc cơ sở dữ liệu. Bản duyệt đơn thử giữ ID cùng tên máy chủ để đối chiếu, mã phê duyệt ràng buộc với phiên, gói, số lượng và giá, có hiệu lực tối đa 5 phút và chỉ áp dụng một lần. Không dùng avatar làm căn cứ xác thực.

`lab-provider.cjs` mô phỏng API nhà cung cấp riêng trong bộ nhớ SQLite của máy thử. Vòng đời gồm kiểm tra khả dụng, giữ 15 phút, xác nhận đã thanh toán thử và đối chiếu kết quả giao cho từng dòng. Chỉ khi tất cả dòng có kết quả khớp mới chuyển sang đã giao. Không có yêu cầu mua hàng ra ngoài, không thu tiền, không đăng ký lệnh, không gửi thông báo hay tin Discord thật. Chữ ký sự kiện chỉ thuộc bài thử.

## Kiểm tra và phát hành

Trong preview với Node.js 24 và Playwright có Edge, chạy `node boost-test.cjs Puni.html`, `node journey-test.cjs Puni.html`, `node lab-http-test.cjs Puni.html` và `node lab-test.cjs`. Trong bản nguồn cài phụ thuộc của repo để chạy `node lab-discord.cjs`. Các lệnh này kiểm tra duyệt đích, tính giá, tranh chấp, thử lại, đối soát, phân quyền và trả lời riêng. Các bài thử Boost dùng phản hồi Discord mô phỏng. Việc tra cứu máy chủ công khai được kiểm tra riêng.

Không triển khai các trang thử hoặc máy chủ cục bộ lên VPS. Cần xác minh mã và cấu hình của V2, ghép nhà cung cấp đang dùng cho từng loại dịch vụ, kiểm thử giá và tình trạng giao lại với API thử của họ, xử lý sự kiện thanh toán đúng chuẩn của cổng hiện hành, liên kết tài khoản thực và xác minh quyền của nhân viên. Giữ khóa phía máy chủ. Sao lưu dữ liệu, thử khôi phục, triển khai có khả năng quay lại phiên bản cũ và kiểm tra trang thật sau phát hành. Gói này dựng từ thư mục `preview`. Mã giao diện Next.js trong `web` phải kiểm thử và phát hành riêng.
