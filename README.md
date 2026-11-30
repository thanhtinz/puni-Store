# Puni Store — Bot Discord độc lập

Bot store Discord **độc lập hoàn toàn**: repo riêng, **database Postgres riêng**, cấu hình
riêng qua `.env`. Không dùng chung code, schema hay dữ liệu với `bntshop` — dữ liệu bắt
đầu từ 0 trong DB của chính nó.

> Trạng thái: **Đợt 3 — lõi bán hàng đã LIVE.** Đợt 1: nền + `/ping`. Đợt 2: deploy VPS,
> DB riêng. Đợt 3: mặt khách bán hàng (`/shop`, mua bằng số dư, `/balance`, `/orders`)
> + ảnh hoá đơn đúng mẫu đã duyệt giao qua DM. Quản trị (sản phẩm/kho/số dư) KHÔNG làm
> trong Discord — làm ở Mini App quản trị trực tiếp trên DB này (đợt riêng).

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

## Mặt khách bán hàng (đợt 3)

- `/shop`: embed danh mục (tên sản phẩm/gói, giá VNĐ, số kho còn) + select chọn sản phẩm
  -> chi tiết -> chọn gói -> chọn số lượng -> nút Mua.
- Mua bằng số dư: trừ tiền + chiếm kho + tạo đơn trong MỘT transaction Serializable
  (fail-closed: thiếu dư -> `INSUFFICIENT_BALANCE`, thiếu kho -> `OUT_OF_STOCK`, rollback
  toàn bộ; chiếm kho bằng điều kiện `status = AVAILABLE` nên không bao giờ giao trùng;
  lỗi tranh chấp P2034 tự thử lại 3 lần). Mã đơn `PUNI<100000 + seq>`.
- Giao hàng qua DM: nội dung StockItem (giải mã) + **ảnh hoá đơn** đúng mẫu đã duyệt
  (`src/lib/invoice.ts`, 6 trạng thái success/processing/failed/awaiting/canceled/refunded,
  dòng giảm giá chỉ khi giảm > 0). MessageId tin DM lưu ở `Order.dmMessageId` — luật gửi:
  mỗi đơn đúng 1 tin DM + 1 tin kênh ticket (`Order.ticketChannelId/ticketMessageId`,
  đợt ticket sẽ dùng), đổi trạng thái thì SỬA tin đã lưu, không đăng mới.
- `/balance`: xem số dư. `/orders`: 10 đơn gần nhất (mã, mặt hàng, trạng thái, tổng, giờ VN).
- Mọi biến động tiền ghi `BalanceLog` (kind PURCHASE/ADMIN_ADJUST/REFUND, delta, số dư sau,
  actor, mã đơn) để đối soát.

## Dữ liệu Mini App quản trị sẽ dùng (đợt riêng)

Mini App (repo bntshop) sẽ CRUD trực tiếp trên DB `puni_store`:
`Category/Product/Variant` (giá `priceVnd` BigInt VNĐ, `active`), `StockItem`
(`dataEnc` = nội dung giao MÃ HOÁ AES-256-GCM bằng APP_ENC_KEY — nạp kho phải mã hoá
bằng cùng khoá, xem `src/lib/secret-box.ts`), `DiscordUser.balanceVnd` (cộng/trừ phải
ghi kèm 1 dòng `BalanceLog` kind ADMIN_ADJUST + chặn âm số dư), `Order/OrderItem`
(trạng thái `OrderStatus`, `dmMessageId/ticketMessageId` để sửa tin hoá đơn).

## Font cho ảnh hoá đơn

`assets/fonts/` (Be Vietnam Pro + Baloo 2 + fonts.conf) là asset nhị phân — GitHub
connector không đẩy được file nhị phân nên font được đồng bộ thẳng lên VPS
(`/opt/puni-store/assets/fonts/`) khi deploy, không qua Git. Thiếu font, ảnh hoá đơn
vẫn render nhưng chữ sẽ rơi về font hệ thống (sai mẫu).

## Test

- `npm test` — smoke nền (chạy ở bản copy không có .env thật).
- `npm run test:shop` — test lõi mua hàng trên Postgres local (DB `puni_test` cổng 5433):
  mua đủ/thiếu dư/thiếu kho/tranh kho song song + render hoá đơn 6 trạng thái.
