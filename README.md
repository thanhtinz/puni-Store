# Puni Store — Bot Discord độc lập

Bot store Discord **độc lập hoàn toàn**: repo riêng, **database Postgres riêng**, cấu hình
riêng qua `.env`. Không dùng chung code, schema hay dữ liệu với `bntshop` — dữ liệu bắt
đầu từ 0 trong DB của chính nó.

> Trạng thái: **Đợt 1 — nền + khung.** Đã có entry points chạy an toàn, lệnh `/ping`,
> module settings/env/mã hoá. Các tính năng bán hàng đầy đủ (catalog, mua hàng, thanh
> toán, giveaway, autoresponder, executor boost) sẽ xây tiếp trên nền này ở các đợt sau.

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
