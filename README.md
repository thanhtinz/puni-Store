# Puni Store — Bot Discord độc lập

Bot store Discord **độc lập hoàn toàn**: repo riêng, **database Postgres riêng**, cấu hình
riêng qua `.env`. Không dùng chung code, schema hay dữ liệu với `bntshop` — dữ liệu bắt
đầu từ 0 trong DB của chính nó.

> Trạng thái: **Đợt 3 — lõi bán hàng, THANH TOÁN TRỰC TIẾP.** Đợt 1: nền + `/ping`.
> Đợt 2: deploy VPS, DB riêng. Đợt 3: mặt khách bán hàng (`/shop`, `/orders`) + thanh
> toán chuyển khoản từng đơn qua cổng + ảnh hoá đơn đúng mẫu đã duyệt. Bot KHÔNG có
> số dư/ví khách. Quản trị (sản phẩm/kho/đơn/cổng thanh toán) KHÔNG làm trong
> Discord — làm ở Mini App quản trị trực tiếp trên DB này.

## Kiến trúc

```
puni-store/
├── prisma/schema.prisma   # Schema RIÊNG tối giản: Setting, DiscordUser,
│                          # Category/Product/Variant/StockItem, Order/OrderItem,
│                          # Ticket/TicketMessage, DiscordTicket, Giveaway(+Entry),
│                          # Autoresponder(+Log), BoostJob/BoostToken
├── src/
│   ├── bot/               # Bot bán hàng (index.ts = entry, client.ts = client + handler)
│   ├── ticket/            # Bot ticket — app Discord riêng, token riêng, process riêng
│   ├── worker/            # Boost worker (đợt 1: chế độ quan sát, chưa thực thi job)
│   └── lib/               # env (.env), db (Prisma), settings, secret-box (AES-256-GCM),
│                          # register-commands, ping, format (VNĐ, mã đơn PUNI...)
├── tests/smoke.ts         # Smoke test: env không-token, ping, mã hoá, format
├── deploy/                # Mẫu systemd unit cho 3 tiến trình
└── .env.example           # Mẫu cấu hình — copy thành .env rồi điền
```

Nguyên tắc khác bản cũ ở bntshop:

- **Token đọc từ `.env`** (`DISCORD_BOT_TOKEN`, `TICKET_BOT_TOKEN`) — không đọc token từ DB.
- Dữ liệu nhạy cảm trong DB (stock, token boost) **mã hoá AES-256-GCM** bằng `APP_ENC_KEY`.
- Thiếu token: tiến trình **báo rõ và thoát 0**, không crash-loop. Token sai: thoát 1.
- Tên server hiển thị lấy **động từ guild Discord thật**, không hardcode tên shop.

## Chạy local

```bash
npm install
cp .env.example .env        # điền token + DATABASE_URL (DB riêng) + APP_ENC_KEY
npx prisma generate
npx prisma migrate dev      # tạo bảng trong DB riêng (chỉ chạy với DB của Puni Store)
npm run typecheck
npm test                    # smoke test
npm run bot                 # bot bán hàng
npm run bot:ticket          # bot ticket
npm run worker:boost        # boost worker (cần BOOST_WORKER_ENABLED=true mới quan sát job)
```

Sinh `APP_ENC_KEY`: `openssl rand -hex 32`.

Kiểm chứng không-token: xoá trống 2 token trong `.env` rồi chạy `npm run bot` /
`npm run bot:ticket` / `npm run worker:boost` — cả 3 phải in lý do và thoát êm (exit 0).

## Deploy (VPS, đợt sau)

1. Clone repo vào `/opt/puni-store`, tạo DB Postgres riêng + user riêng cho Puni Store.
2. Tạo `.env` production (token app mới, `DATABASE_URL` trỏ DB riêng, `APP_ENC_KEY` mới).
3. `npm ci && npx prisma generate && npx prisma migrate deploy`
4. Cài 3 unit từ `deploy/*.service.example` (đổi tên bỏ `.example`), `systemctl enable --now`
   từng tiến trình sau khi đã dừng hẳn bot cũ — **không chạy 2 bản cùng token song song**.

## An toàn

- Không commit `.env`. Không log token. Không chạy `prisma migrate`/`db push` vào DB của hệ khác.
- Boost worker đợt 1 không nhận job; bật executor là việc của đợt riêng có kiểm chứng riêng.

## Mặt khách bán hàng (đợt 3) — thanh toán trực tiếp

- `/shop`: embed danh mục (tên sản phẩm/gói, giá VNĐ, số kho còn) + select chọn sản phẩm
  -> chi tiết -> chọn gói -> chọn số lượng -> nút Mua = TẠO ĐƠN.
- Tạo đơn: kiểm cổng thanh toán đã bật (chưa cấu hình = chặn, `PAY_NOT_CONFIGURED`) ->
  tạo `Order` trạng thái `AWAITING_PAYMENT` + giữ kho `RESERVED` có hết hạn
  (`Order.expiresAt`, mặc định 15 phút theo cấu hình cổng) trong MỘT transaction
  Serializable (chiếm kho bằng điều kiện `status = AVAILABLE`, tranh kho thì đúng 1
  đơn giữ được; lỗi P2034 thử lại 3 lần). Mã đơn `PUNI<100000 + seq>`.
- Khách nhận ở DM + ngay tại phiên: thông tin chuyển khoản (ngân hàng/STK/chủ TK từ
  cấu hình cổng ở bảng `Setting`, nội dung = mã đơn) + QR VietQR + **ảnh hoá đơn**
  trạng thái `awaiting` (`src/lib/invoice.ts`, 6 trạng thái; dòng giảm giá chỉ khi
  giảm > 0). MessageId tin DM lưu ở `Order.dmMessageId`.
- Tiền về được xác nhận bằng ĐÚNG 2 đường: (1) webhook cổng ở web app
  (`/api/puni-store/webhooks/sepay` — khớp mã đơn + số tiền + secret), (2) admin bấm
  "Xác nhận đã thanh toán" trong Mini App. Cả hai đều chỉ đặt `status = PAID` +
  `paidAt` + `paymentRef`.
- Poller trong bot (30s): đơn `PAID` -> giao trong transaction (CAS PAID ->
  DELIVERED, kho RESERVED -> SOLD, `OrderItem.deliveryData` mã hoá) -> sửa tin DM
  hoá đơn sang `success` + gửi nội dung stock qua DM. Đơn quá hạn -> `CANCELED` +
  nhả kho về AVAILABLE + sửa ảnh hoá đơn sang `failed`. Không có đường nào khác
  để giao hàng.
- `/orders`: 10 đơn gần nhất (mã, mặt hàng, trạng thái, tổng, giờ VN).
- `DiscordUser.balanceVnd` + bảng `BalanceLog` trong schema là tàn dư đợt thử
  số dư đã bị gỡ: KHÔNG code nào đọc/ghi chúng nữa (inert), giữ lại để tránh
  migration phá dữ liệu — đừng dùng cho tính năng mới.

## Dữ liệu Mini App quản trị dùng

Mini App (repo bntshop) CRUD trực tiếp trên DB `puni_store`:
`Category/Product/Variant` (giá `priceVnd` BigInt VNĐ, `active`), `StockItem`
(`dataEnc` = nội dung giao MÃ HOÁ AES-256-GCM bằng APP_ENC_KEY — nạp kho phải mã hoá
bằng cùng khoá, xem `src/lib/secret-box.ts`), `Order/OrderItem` (trạng thái
`OrderStatus`, `dmMessageId/ticketMessageId` để sửa tin hoá đơn; xác nhận thanh toán
= đặt PAID + paidAt + paymentRef `ADMIN:<discordId>`), và cấu hình cổng ở bảng
`Setting` (khoá `pay_*`, secret webhook lưu mã hoá — xem `src/lib/pay-config.ts`).

## Font cho ảnh hoá đơn

`assets/fonts/` (Be Vietnam Pro + Baloo 2 + fonts.conf) là asset nhị phân — GitHub
connector không đẩy được file nhị phân nên font được đồng bộ thẳng lên VPS
(`/opt/puni-store/assets/fonts/`) khi deploy, không qua Git. Thiếu font, ảnh hoá đơn
vẫn render nhưng chữ sẽ rơi về font hệ thống (sai mẫu).

## Test

- `npm test` — smoke nền (chạy ở bản copy không có .env thật).
- `npm run test:shop` — test lõi mua hàng trên Postgres local (DB `puni_test` cổng 5433):
  mua đủ/thiếu dư/thiếu kho/tranh kho song song + render hoá đơn 6 trạng thái.
