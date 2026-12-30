# Quy tắc giao diện Puni Store

Phạm vi gồm cửa hàng và khu vực quản trị trong `web`, bản thử độc lập trong `preview`. Luôn xác định màn hình thuộc mã nào trước khi sửa. Ba ảnh cần phân biệt là trang thật, bản thử ở revision gốc và bản thử sau sửa.

## Nguồn và giấy phép

- [Lucian UX/UI Prompt](https://lucianlabs.dev/en/uxui-prompt/) và [hướng dẫn chính chủ](https://github.com/Seokwoooo/lucian-uxui/tree/main/skills/lucian-uxui) của Seokwoooo. Đọc chỉ mục, chọn theo thao tác, tham khảo CSS và hành vi, dùng màu và dữ liệu của Puni. Giữ [bản quyền MIT](../preview/LICENSE-Lucian.txt) khi phân phối. Không có script từ xa, trình cài hay bộ asset Lucian đi kèm.
- [unslop-anything](https://github.com/erkamyaman/unslop-anything) của Erkam Yaman, [giấy phép MIT](https://github.com/erkamyaman/unslop-anything/blob/main/LICENSE). Tham khảo [hướng dẫn kiểm tra](https://github.com/erkamyaman/unslop-anything/blob/main/skills/unslop-anything/SKILL.md) và [tiêu chí web](https://github.com/erkamyaman/unslop-anything/blob/main/skills/unslop-anything/reference/web.md). Detector dùng riêng khi kiểm tra. Không nhúng detector vào ứng dụng.

## Chọn chuyển động theo việc khách đang làm

Ở đợt hai, 33 mã mới được dùng, nâng tổng lên 71 mã riêng biệt trên các giao diện. [Danh mục đối chiếu](../preview/lucian-review.cjs) ghi rõ từng thao tác, phạm vi và các lựa chọn thay thế. So khớp toàn bộ 480 ID từ chỉ mục b3be7826ba. Chỉ tải đoạn mã của các mẫu đã chọn để tham khảo. Mở `outputs/Thu-vien-Lucian.html` để xem ảnh chụp và tra cứu.

38 mẫu của đợt đầu dưới đây được tham khảo hoặc điều chỉnh trên hai phần mã. Từng màn hình dùng nhóm phù hợp. Những số này là mã mẫu của Lucian. Có thể đọc nguồn từ `https://lucianlabs.dev/uxui-prompt/api/v1/en/e/{id}.txt`. Giữ đủ ba chữ số.

| Thao tác | Mẫu | Điểm áp dụng |
|---|---|---|
| Mở trang và khám phá | 002, 216, 270, 373 | Banner mèo, mũi tên khi rê, chuyển động theo con trỏ, gạch chân điều hướng |
| Đổi khu vực, giao diện, ngôn ngữ | 039, 408, 412, 416, 417, 447, 448, 449, 450 | Menu, tab, thanh điều hướng, chọn ngôn ngữ, công tắc ngày đêm, phân trang, về đầu trang |
| Tìm và lọc | 079, 092, 292, 305, 429, 439 | Tải ảnh, tìm trống, gợi ý bàn phím, lọc và đổi vị trí thẻ |
| Xem và lưu | 022, 061, 288, 293, 441 | Thả tim, phóng ảnh, mở danh sách, so sánh, đổi gói và giá |
| Mua và tặng | 014, 018, 020, 342, 442, 443, 444, 445 | Chọn dòng, đổi số lượng, màu thiệp, hộp quà, giỏ, chọn người nhận hoặc phương thức có sẵn, bước đặt đơn, mã giảm |
| Theo dõi và quản trị | 035, 178, 227, 434, 435, 438 | Số thay đổi, chọn hàng loạt, đơn mới, lỗi nhập, phản hồi và trạng thái chờ xử lý |

## Các điều kiện giữ lại khi sửa

1. Ảnh của từng loại lấy từ đúng bản ghi. Banner bộ sưu tập phải giữ nội dung mép ảnh. Khi mất ảnh vẫn phải đọc được tên và bấm được nút chính. Màu tím dành cho nút ưu tiên và trạng thái chọn. Đồ họa ở banner tách khỏi ảnh thật của mặt hàng. Không suy ra doanh thu, đánh giá hay tồn từ mẫu thiết kế.
2. Menu, chọn ngôn ngữ không có mũi tên, giỏ dạng biểu tượng có số nổi và tài khoản được đặt trên đầu trang. Không lặp giỏ trong menu. Giữ avatar Discord đã xác thực. Xem nội dung tiếng Nga trên 320 và 390 px. Kiểm tra bằng Tab, Shift+Tab, Escape, phím mũi tên và chạm.
3. Chuyển động phải có tín hiệu thật. Thử cả rê chuột, nhấn, bàn phím, giao diện tối, chế độ giảm chuyển động, mạng lỗi, đơn trống và mã sai. Chữ trên nút vẫn phải đọc được giữa các trạng thái. CSS không được trì hoãn việc mua hay che vùng bấm.
4. Tổng gốc, tổng quy đổi và khoản thực thu có thể khác nhau. Dùng snapshot của luồng tương ứng, ghi nhận thời gian, kiểm tra số dương và quy tắc làm tròn. Không tự thay dữ liệu thanh toán. Từ chối lấy đơn khác chủ, không hiển thị nguồn và giá nhập cho khách. Chỉ dùng dữ liệu giả lập để thử bot, mã tặng và giao dịch.
5. Chụp cùng trang trước và sau, ghi revision, số lượng tệp và từng loại cảnh báo. Xác nhận cảnh báo bằng cách mở màn hình có thật. Giữ các chi tiết cần thiết cho nhận diện và chức năng. Xem [biên bản đợt này](visits/2026-12-29-puni.md).

## Cách lặp lại

Dùng Node 24 và Playwright cùng Edge sẵn có. Từ thư mục gốc, chuẩn bị thư mục đầu ra riêng cho bản gốc và bản mới. Chạy `node build.cjs` trong `preview` của đúng revision. Bản gốc đợt này là `7b0be12`. Tránh dùng cùng một thư mục đầu ra cho cả hai bản. Khi chụp ảnh quản trị trước sửa, dùng đúng bộ giao diện gốc và cùng dữ liệu kiểm thử. Các ảnh admin/review tạo bằng operations-test, ảnh pricing chụp từ Puni-pricing.html.

```powershell
New-Item -ItemType Directory -Force outputs/release | Out-Null
Set-Location preview
node build.cjs ../outputs/release/Puni.html
node design-audit.cjs ../outputs/release/Puni.html
node motion-test.cjs ../outputs/release/Puni.html
node purchase-test.cjs ../outputs/release/Puni.html
node design-tour.cjs ../outputs/release ../outputs/after
node operations-test.cjs ../outputs/release/Puni.html ../outputs --pricing --images
Set-Location ..
node web/scripts/check-store-surface.cjs
node preview/design-report.cjs outputs
```

`design-report.cjs` kiểm tra cả 38 cặp tệp trước khi tạo trang so sánh. Chỉ chạy bước này khi có đủ ảnh. `release-test.cjs` nhận đường dẫn tới thư mục release sau khi giải nén, mở đúng lệnh trong Mo-Puni-Thu.cmd và chặn mọi kết nối ngoài lúc kiểm thử.

Với bản đã kiểm tra của [detector](https://github.com/erkamyaman/unslop-anything/blob/main/skills/unslop-anything/scripts/detect.js), từ gốc chạy `node preview/audit-unslop.cjs <đường-dẫn-tới-detect.js> 7b0be12`. Trình kiểm tra xác nhận SHA-256, chỉ đưa các tệp UI đã chỉ định vào thư mục riêng, chạy Node với quyền đọc giới hạn và xuất `outputs/unslop-summary.json`. Rà mã nguồn mới trước khi cập nhật giá trị băm. Không cần cài skill toàn máy.
