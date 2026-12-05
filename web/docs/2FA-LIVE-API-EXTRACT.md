# 2fa.live — trích lục giao diện máy (đọc + kiểm chứng 2026-11-29)

Nguồn: trang chủ https://2fa.live/ (đọc trực tiếp) + kiểm chứng
endpoint bằng secret TỰ TẠO đối chiếu thuật toán TOTP độc lập.

## Kết luận nhanh
- 2fa.live là web tool cho NGƯỜI dùng: dán 2FA secret → hiện mã
  6 số hiện tại. Trang chủ KHÔNG có tài liệu API, KHÔNG có trang
  /api, /docs hay /faq (cả ba đều 404 tại thời điểm đọc), KHÔNG có
  hệ thống API key, KHÔNG công bố giới hạn tần suất.
- Có MỘT giao diện máy dạng JSON (không tài liệu chính thức — phát
  hiện + kiểm chứng thực nghiệm, xem dưới): GET /tok/<secret>.
- Vì endpoint này không có tài liệu/giới hạn công bố, hệ Boost dùng
  nó làm đường CHÍNH theo lệnh của Tín nhưng LUÔN có đường dự
  phòng nội bộ RFC 6238 (cùng thuật toán → cùng mã) khi endpoint
  lỗi/chậm — 2fa.live sập không được làm kẹt pipeline.

## Endpoint lấy mã — GET https://2fa.live/tok/<BASE32_SECRET>
- Không cần key/auth. Secret để ngay trên path (base32, không cần
  URL-encode với bộ ký tự base32 chuẩn A–Z2–7).
- Trả 200, Content-Type: application/json, thân đúng một trường:
  { "token": "644954" } — mã TOTP 6 số của cửa sổ 30 giây hiện tại.
- KIỂM CHỨNG 2026-11-29: tự sinh secret base32 ngẫu nhiên, gọi
  endpoint được mã 644954; tính độc lập bằng RFC 6238 (HMAC-SHA1,
  cửa sổ 30s, 6 chữ số) ở cùng mốc thời gian → 644954. KHỚP TUYỆT
  ĐỐI. Gọi lặp 3 lần nhanh liên tiếp: 200 cả ba (không thấy chặn
  tần suất ở mức thăm dò này — nhưng KHÔNG có con số chính thức).
- BẪY: secret SAI định dạng vẫn trả 200 + một mã (họ giải mã lỏng,
  không báo lỗi) → mã đó vô nghĩa. Mọi nơi dùng PHẢI tự kiểm tra
  định dạng secret ở phía mình trước (base32 hợp lệ) — hệ Boost
  kiểm ở lúc nhập kho (normalizeTotpSecret) và không tin endpoint
  để kết luận secret đúng/sai.

## Thuật toán (để tự tính dự phòng — RFC 6238)
- TOTP = HOTP(secret, floor(unix/30)); HOTP: HMAC-SHA1(secret,
  counter 8 byte big-endian) → dynamic truncation → mod 10^6,
  đệm 0 thành 6 chữ số. Secret là base32 (RFC 4648, không padding
  cũng chấp nhận được khi giải mã đúng).
- Discord dùng đúng chuẩn này cho MFA TOTP (ứng dụng Authenticator
  của tài khoản) nên mã từ 2fa.live, từ lib nội bộ và từ app
  Authenticator của cùng một secret là MỘT.

## Cách hệ Boost dùng (lib/boost-2fa.ts)
- getTotpCode(secret): thử 2fa.live trước (timeout ngắn, kiểm
  thân trả về đúng dạng 6 số); mọi lỗi → tính nội bộ RFC 6238.
  Kết quả kèm nguồn ("2fa.live" | "local") để ghi sự kiện/UI.
- Lượt gọi 2fa.live đi từ IP VPS (không qua proxy của token):
  dịch vụ này chỉ nhận secret TOTP, không nhận token Discord —
  chấp nhận được theo thiết kế của tính năng; secret TOTP trong
  kho vẫn luôn MÃ HOÁ AES như token.
