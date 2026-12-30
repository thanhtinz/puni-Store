# Puni Store UI RC2 · 29/12/2026

Đây là gói thử cho web tại nhánh `design/puni-studio-ux`, so với `main` ở `7b0be12`. Bản đang chạy tại [Puni Store](https://punistore.com) vẫn là V2. Chưa xác định đúng revision và schema VPS. Không chép bản Lab lên service thật.

## Dùng thử trên máy

1. Giải nén `Puni-Lab.zip`. Trong thư mục `release`, chạy `Mo-Puni-Thu.cmd` trên Windows có Node.js. Mở địa chỉ 127.0.0.1 được in trong cửa sổ. Thêm `/admin` để thử trang quản trị. Chỉ chạy trên máy cá nhân vì người cùng máy có thể vào quản trị thử.
2. Chọn sản phẩm hoặc hai Decor ngẫu nhiên, xem giỏ và tạo đơn thử. Có thể xem lại lịch sử khi tải lại trang trong cùng phiên. Tắt máy chủ sẽ xóa đơn Lab. Mở thẳng `Puni.html` chỉ phù hợp xem giao diện. Ảnh CDN có thể cần mạng.
3. Xem `So-sanh-Puni.html` cạnh thư mục ảnh trước và sau, `Puni-390.mp4` và `Thu-vien-Lucian.html` trong thư mục kết quả. Ảnh so sánh dùng hai bản trên máy. Ảnh tên live ghi nhận trang công khai riêng. Hai ảnh đăng nhập được chụp trong phiên giới hạn tài nguyên ngoài trang.

## Những thay đổi sau vòng đầu

- Đã phân loại 480 mục trong [Lucian Labs](https://lucianlabs.dev/en/uxui-prompt/), phiên bản chỉ mục b3be7826ba. Áp dụng thêm 33 mục ngoài 38 mục trước. Nổi bật là tìm nhanh, biểu đồ khoảng giá, căn ảnh đại diện, xem giỏ khi nhấn giữ, hoàn tác xóa, đổi giao diện và thao tác quản trị kho. Hiệu ứng có chế độ giảm chuyển động.
- Lab khóa thao tác và xóa dữ liệu cũ khi tab mất quyền. Đổi từ khóa sẽ bỏ lựa chọn lô cũ. Kết quả tìm về trễ không ghi đè truy vấn mới. Giỏ Next giới hạn theo tồn, giữ quy tắc Boost và ngăn hoàn tác cũ sau khi mua một phần giỏ.
- Trong phiên khách mới trên V2, cả `/account` và `/account/support` đều dẫn đến đăng nhập Discord. Bổ sung đường dẫn email công khai support@punistore.com trên bản thử và hộp đăng nhập khách trong mã web. Không thay xác thực. Phiên thử còn hiệu lực vẫn xem được đơn của mình khi mô phỏng Discord gián đoạn. Bot thử hỗ trợ đơn, giao hàng và kho. Không gửi DM thật.

## Bằng chứng và giới hạn

- Edge đã chạy lệnh mở bản giải nén, đặt thử, xem lịch sử và quản trị. Kiểm tra 720 bố cục, 38 cặp ảnh, bàn phím, màn hình nhỏ, VI/EN/RU và các trường hợp sáng/tối. Đây là giả lập kích thước trên máy tính.
- Giá fixture Lab 1,28 USD hiển thị 1,15 EUR, 102,40 RUB hoặc 33.233 VND. Chỉ 128 cent USD khớp sự kiện thanh toán thử. Giỏ Next vẫn cộng theo VND gốc. Đã thử thiếu tỷ giá, gửi lại sự kiện giao hàng, sai chủ đơn và luồng giữ chỗ đến giao hàng. Không gọi thanh toán thật.
- [Unslop Anything](https://github.com/erkamyaman/unslop-anything) báo 12 cảnh báo đáng chú ý và 85 cảnh báo nhỏ trên 42 tệp, so với 12 và 82 trên 38 tệp tại `aedf86b`. Phạm vi tăng. Chưa loại hết cảnh báo. Xem `unslop-summary.json` và [ghi nhận vòng đầu](../.unslop-anything/visits/2026-12-29-puni.md).
- Kiểm tra 777 tệp TS/TSX về cú pháp và thuộc tính JSX lặp. Lệnh build Next dừng tại Prisma, typecheck thiếu tsc, chưa có bộ dependency để chạy lint toàn web. Chưa xác minh OAuth, dữ liệu thật từ VPS, bot thật hay thiết bị thật. ZIP chứa snapshot và ảnh phục vụ kiểm thử nội bộ, không dùng làm bản phát hành công khai.

## Chạy lại các kiểm tra chính

Dùng Node, Playwright và Edge có sẵn. Chạy từ thư mục gốc, thay đường dẫn release nếu cần.

```text
node preview/release-test.cjs outputs/release
node preview/offline-orders-test.cjs outputs/release/Puni.html
node preview/design-audit.cjs outputs/release/Puni.html
node preview/operations-test.cjs outputs/release/Puni.html outputs --pricing --images
node web/scripts/check-store-access.cjs
node web/scripts/check-store-surface.cjs
```

Trước phát hành cần đúng checkout V2, môi trường build đầy đủ và staging tách dữ liệu. Kiểm tra lại cấu hình dịch vụ, quyền, tồn và đơn vị thanh toán, sao lưu và thử khôi phục. Chưa có thay đổi production cần hoàn tác. Muốn so sánh lại, mở bản gốc tại `7b0be12` trong thư mục riêng.
