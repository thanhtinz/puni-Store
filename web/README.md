# Puni Store — Cửa hàng sản phẩm số

Website bán sản phẩm số của Puni Store. Bản chạy thật: https://punistore.com

- Mặt hàng: tài khoản Premium (gói theo sản phẩm) và trang trí Discord
  (avatar decoration, nameplate, profile effect, frame, bundle) đồng bộ từ
  nhà cung cấp; Boost Discord bán theo gói trên web.
- Mua trực tiếp trên web, thanh toán theo từng đơn (không ví, không số dư):
  QR ngân hàng (SePay), Crypto (BNT Pay), Visa/Mastercard (PayMeGate).
- Một lõi hai cửa: trình duyệt web (punistore.com) và Mini App trong Discord
  (store.puni.bot giữ tương thích Mini App/API/webhook).
- Quản trị hợp nhất tại `/tinklh` (cả web và bot Discord bán hàng).

Phát triển bởi thanhtinz.

## Kỹ thuật

- Next.js + Prisma + PostgreSQL. Trên VPS chạy bằng systemd service `smmv2`
  ở thư mục `/opt/smmv2` (tên kỹ thuật `smmv2` giữ nguyên để tương thích
  đường nâng cấp của các bản đã cài).
- Bot Discord bán hàng nằm cùng repo `thanhtinz/puni-Store` (bot ở gốc repo, web ở thư mục `web/`).
- Bộ cài VPS một lệnh: xem `deploy/README.md`.
