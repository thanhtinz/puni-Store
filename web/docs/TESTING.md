# TESTING — Quy ước chạy test (CÁCH LY DB PRODUCTION)

> Ban hành 2026-12-01 sau 2 sự cố: suite test chạy thẳng trên DB
> production của VPS, ghi secret/token GIẢ tạm thời rồi crash giữa
> chừng → production kẹt giá trị giả (một lần kẹt `discord_bot_token`,
> một lần kẹt `discord_dash_oauth_secret` = "test-secret-not-real" làm
> Mini App + đăng nhập dash gãy 401 invalid_client).

## Luật cứng

1. **KHÔNG BAO GIỜ chạy test với DATABASE_URL trỏ vào DB production**
   (`smmv2`). Kể cả chạy tay một suite. Kể cả "chạy nhanh một cái".
2. Mọi suite `scripts/test-*.ts` đều import `scripts/test-bootstrap.ts`
   ở dòng đầu: nó đọc DATABASE_URL hiệu lực (env, hoặc `.env` như
   Prisma sẽ đọc) và **chết ngay (exit 1) trước khi mở kết nối** nếu
   đích là production, hoặc không phải DB test được phép. Đích hợp lệ:
   tên DB chứa `test` (vd `smmv2_test`), hoặc PG sandbox local
   `127.0.0.1:5433/postgres` (scripts/pg-local.sh, dữ liệu ở /tmp).
3. Chạy cả bộ qua runner chính thức: `npm run test:ci`
   (= `scripts/run-ci-tests.sh`). Runner tự:
   - đọc `TEST_DATABASE_URL` từ `.env.test` (file chứa mật khẩu DB —
     **gitignore, không commit**; mẫu ở `.env.test.example`),
   - **reset DB test về trạng thái seed sạch** (`db push --force-reset`
     + seed + đóng dấu lại; tắt bằng `RESET_TEST_DB=0` khi cần gỡ lỗi —
     nhiều suite khẳng định trên tập dữ liệu sạch nên lượt chạy phải
     bắt đầu từ DB trắng, không ăn dữ liệu dư của lượt trước),
   - kiểm dấu marker `__test_db_marker__` trong DB test
     (`scripts/test-db-check.ts`) — DB chưa đóng dấu thì không chạy,
   - nạp `.env` lấy khoá app rồi **ghi đè** `DATABASE_URL` bằng URL test,
   - dựng **server test riêng ở cổng 3100** chạy bằng DB test và trỏ
     `TEST_BASE`/`MCP_BASE`/`SEPAY_BASE` vào đó — các suite HTTP
     **không** được gọi server production ở :3000 nữa.
4. Chạy lẻ một suite: vẫn phải qua môi trường test, ví dụ trên VPS:
   ```bash
   cd /opt/smmv2
   set -a; . ./.env; . ./.env.test; set +a
   export DATABASE_URL="$TEST_DATABASE_URL"
   npx tsx scripts/test-db-check.ts        # kiểm marker
   npx tsx scripts/test-activity-admin.ts  # suite cần chạy
   ```
   (Suite HTTP còn cần server test: runner đã dựng sẵn khi chạy cả bộ;
   chạy lẻ thì tự dựng `DATABASE_URL=$TEST_DATABASE_URL PORT=3100 npx next start -p 3100`
   và đặt `TEST_BASE=http://127.0.0.1:3100`.)

## DB test trên VPS

- Database `smmv2_test` trong cùng cụm PostgreSQL với production
  (owner `smmv2`), tạo bằng:
  `sudo -u postgres psql -c "CREATE DATABASE smmv2_test OWNER smmv2"`
- `/opt/smmv2/.env.test` chứa `TEST_DATABASE_URL` trỏ vào DB này
  (quyền 600, không commit).
- Dựng/làm mới schema + fixture + marker: `bash scripts/test-db-setup.sh`
  (prisma db push → seed dev `prisma/seed.ts` → đóng dấu marker).
  Seed dev tạo admin/demo + catalog mẫu mà nhiều suite dựa vào —
  seed này vốn đã tự chặn NODE_ENV=production.
- DB test là đồ bỏ đi được: suite được phép ghi/xoá thoải mái trong đó,
  crash/kill giữa chừng cũng không sao — chạy lại setup là sạch.

## Phân loại suite sau cách ly (đo 2026-12-01)

- **Xanh hoàn toàn trên DB test:** toàn bộ 74 suite trong
  `run-ci-tests.sh` (2.879 PASS / 0 FAIL ở lượt chạy đầy đủ sau reset)
  + test-activity-coupon, test-activity-recruitment,
  test-discord-giveaway, test-tickets.
- **Cần fixture cấu trúc** (đã có ở `scripts/test-db-fixture.ts`, chạy
  trong setup + mỗi lần runner reset): `discord_activity_enabled=1`,
  `discord_guild_id`, bộ bậc rank khởi điểm — nhờ đó
  test-activity-user đạt 164/165.
- **Phụ thuộc Discord LIVE — không thể xanh trong DB test** (cố ý:
  không chép token bot production vào DB test):
  - test-activity-user §8b: đối chiếu role thật của bot trong guild
    1-1 với Discord API (cần token bot thật).
  - test-activity-staff: guard nhân viên kiểm role guild thật qua
    Discord REST (`not_staff` khi không có token/guild thật).
  - test-activity-staff-rating: lấy danh sách nhân viên từ Discord
    bằng token bot trên web — thiếu token là dừng ngay.
  Các suite này vẫn bị bootstrap chặn tuyệt đối khỏi production; muốn
  kiểm các check live đó thì chạy tay trong môi trường có token thật
  và chấp nhận đích là DB test (kết quả live sẽ fail ở các check cần
  guild thật nếu token không khớp).
- **Lệch cấu hình/sản phẩm đã biết:**
  - test-activity-feedback §4b: kỳ vọng "bật AI chưa có key → 400" —
    kết quả phụ thuộc key Gemini có mặt ở env/settings của server
    đang chạy, không phụ thuộc DB.
  - test-activity-support: 4 check quanh tính năng Trạng thái dịch vụ
    — tính năng đã bị gỡ theo lệnh Tín (2026-11-30) kèm seed trên
    production cũ; suite chưa dọn theo, fail ở đúng các check đó.

## Viết suite mới

- Dòng đầu tiên của file: `import "./test-bootstrap";`
- Cần ghi Setting/secret giả: cứ ghi — nhưng chỉ còn ghi được vào DB
  test nhờ các chốt trên. Vẫn nên khôi phục trong `finally` để các
  suite sau trong cùng lượt chạy không ăn dữ liệu rác của nhau.
- Thêm tên suite vào danh sách trong `scripts/run-ci-tests.sh`
  (không thêm thẳng vào workflow CI).
