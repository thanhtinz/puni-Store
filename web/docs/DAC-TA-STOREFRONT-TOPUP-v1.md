# ĐẶC TẢ STOREFRONT TOP-UP RIÊNG — v1 (2026-11-22)

Lệnh Tín 2026-11-22 22:47–22:54 EST: tách Top-Up thành MỘT STOREFRONT
RIÊNG với giao diện bám sát rinstore247.com (bố cục/trình bày ở 390px),
cùng hệ thống BNT Shop (cùng tài khoản khách, ví, đơn hàng, admin).
Trang top-up ở web chính GIỮ NGUYÊN — giữ hay chuyển hướng là quyết
định riêng của Tín sau này.

## 1. Tên miền — HOST-AGNOSTIC, MỘT CHỖ CẤU HÌNH DUY NHẤT

- Tín chốt: dùng DOMAIN RIÊNG anh ấy sẽ mua (không dùng subdomain).
- Host của storefront đặt ở đúng MỘT chỗ: biến môi trường
  `TOPUP_STOREFRONT_HOST` trong `.env` của app. Middleware
  (src/middleware.ts), tls-ask (src/app/api/tls-ask/route.ts) và
  src/lib/topup-store.ts (`topupStorefrontHost()`,
  `topupStorefrontOrigin()`) đều đọc từ đó. Chưa đặt env = storefront
  tắt hoàn toàn (không host nào vào được).
- Hệ quả domain riêng đã tính sẵn: cookie phiên `.bntshop.com` KHÔNG
  sang được domain khác — khách đăng nhập LẠI trên domain mới bằng
  cùng tài khoản (cùng DB user). KHÔNG chế cơ chế phiên xuyên domain.
  Đăng nhập trên domain mới chạy nguyên bản: `sharedCookieDomain()`
  (src/lib/auth.ts) tự suy miền cookie từ Host của request (bỏ tiền tố
  đã biết; host lạ = chính host đó là gốc) nên cookie đặt đúng
  `.<domain mới>`, action đăng nhập redirect về `/` = trang chủ
  storefront trên host đó.
- Giá trị chạy kiểm chứng nội bộ hiện tại: `topup.bntshop.com` (chỉ
  qua Host header / curl --resolve, KHÔNG tạo bản ghi DNS).

### Checklist gắn tên miền thật (khi Tín cung cấp)
1. DNS tại nhà đăng ký: A/AAAA cho apex trỏ VPS 180.93.194.31 +
   bản ghi www (CNAME về apex hoặc cùng A).
2. Đặt `TOPUP_STOREFRONT_HOST=<domain>` trong /opt/smmv2/.env,
   restart service smmv2.
3. Caddy: khối site cho apex → reverse_proxy 127.0.0.1:3000 +
   www → redirect về apex (kèm on-demand TLS qua tls-ask như các
   host hiện hữu; tls-ask đã tự chấp nhận host cấu hình + www của nó).
4. Kiểm: https://<domain>/ = trang chủ storefront 200;
   https://www.<domain>/ → apex; bntshop.com + discord.bntshop.com
   không đổi; host chính vào /t vẫn 404.

## 2. Định tuyến

- Route nội bộ: `src/app/t/**` — layout riêng (header gọn: logo →
  trang chủ storefront, nav Trang chủ / Đơn nạp của tôi, pill ví khi
  đã đăng nhập, Đăng nhập/Đăng ký khi chưa), footer riêng, cổng bảo
  trì dùng chung. KHÔNG dùng sidebar/topbar của web chính.
- Middleware trên host storefront: `/api/*` đi thẳng; path đã có
  tiền tố `/t` đi thẳng (idempotent như /d của dashboard); FILE TĨNH
  public/ (đuôi .xx–.xxxxx) đi thẳng — thiếu dòng này là ảnh bìa/logo
  bị rewrite sang /t/... và 404 (đã dính + đã sửa 2026-11-22); các
  trang tài khoản dùng chung (login, register, forgot-password,
  reset-password, verify-email, step-up, setup, locked,
  admin-blocked) đi thẳng không rewrite; mọi path còn lại rewrite
  sang `/t<path>` (nên /dashboard, /admin, /d trên host này → 404).
- Host chính (và mọi host khác): `/t` + `/t/*` → 404.

## 3. Bề mặt

- `/` — trang chủ storefront (kiểu rinstore ở 390px, số đo thật từ
  site mẫu ngày 2026-11-22):
  - Hero carousel: bìa game phủ kín, tỉ lệ 3:1 ở mobile (mẫu đo
    358×121; bản dựng 358×119), sm: 21:9; tự chạy 5s, chấm điều
    hướng, nút lùi/tiến ở desktop; dưới-trái chồng: ô icon vuông bo
    góc 44px (sm 64px) + tên trắng đậm + khoảng giá gói (min – max)
    màu hồng nhạt #ffd0d6 trên dải gradient đen; bấm → trang game.
    Game lên hero: top 5 theo lượt bán, CHỈ game có ảnh bìa.
  - Hàng ô vuông trượt ngang: top 10 game (theo lượt bán), ô vuông
    76px (sm 88px) là ảnh bìa thật, NHÃN ĐẬM DƯỚI Ô; ở 390px thấy
    ~4,7 ô. Bấm ô → trang game. (Danh mục thật của shop không dùng
    được làm ô: 286/310 game nằm chung 1 danh mục "Top-Up", game
    Eris mỗi game 1 danh mục riêng — ô = game là đúng dữ liệu thật.)
  - Ô tìm kiếm game (lọc tại chỗ theo tên, GET ?q=).
  - Lưới game: 3 cột mobile (thẻ 114px như mẫu) → 6 cột xl; thẻ =
    bìa vuông + huy hiệu "N khu vực" khi game có nhiều khu vực +
    tên + sao đánh giá (chỉ khi có đánh giá thật) + "Đã bán N" +
    "Từ <giá min>". Phân trang server 24/trang.
- `/game/<repId>` — trang game: thẻ chọn KHU VỰC ở trên (mỗi khu vực
  là sản phẩm thành viên của nhóm gộp; chọn = mở trang của sản phẩm
  đó; nhãn "Cách nạp" khi mọi nhãn đều là UID/Login), gói nạp theo
  khu vực đã chọn, trường tuỳ chỉnh của game, mua bằng lõi web hiện
  có qua action riêng `placeTopupStoreAction` (src/app/actions/
  top-up.ts — cùng createPremiumOrder/effectivePremiumFields/
  topupQuantityFor như action web, chỉ khác đường redirect về
  storefront). Đánh giá sản phẩm ở CUỐI trang (luật trang sản phẩm).
  Chưa đăng nhập → /login (trang tài khoản dùng chung trên cùng
  host).
- `/orders` — đơn nạp của khách (cùng dữ liệu/truy vấn như
  /dashboard/top-up/don-hang, đường dẫn storefront).

## 4. Dữ liệu — KHÔNG chế đường riêng

- Catalog dùng đúng lib gộp hiện hành: `groupTopupEntries` +
  `topupOfferSig` + `getTopupPriorityMap` (src/lib/topup-store.ts
  chỉ bọc lại cho storefront: bìa qua `storeCover()`, khoảng giá qua
  `storeEntryPriceRange()`, lượt bán/điểm qua `storeEntryStats()` —
  cùng định nghĩa với thẻ top-up ở web chính).
- Luật giá 0đ (Tín): sản phẩm không có gói nào giá > 0 thì ẩn khỏi
  catalog storefront; gói giá 0 không bán được.
- Nguồn FZR + Eris theo luật ưu tiên nguồn hiện hành
  (topup_priority + tự lùi nguồn còn lại khi hết hàng) — do lib gộp
  xử lý, storefront không can thiệp.

## 5. Kiểm chứng đã làm (local, fixture giống dữ liệu thật)

- test-topup-store 26 PASS (S1 host một chỗ, S2 bìa, S3 middleware
  gồm S3g khoá hồi quy file tĩnh, S4 tls-ask, S5 action storefront);
  tsc sạch; test-topup-merge + test-discord-catalog PASS.
- Chụp 390px đặt cạnh ảnh chụp THẬT rinstore247.com cùng khổ: hero
  358×119 vs mẫu 358×121; ô vuông 76px + nhãn đậm dưới; lưới 3 cột
  thẻ 114px; scrollWidth = 390 ở mọi trang.
- Vòng mua trọn trên local: điền UID + chọn máy chủ → đơn tạo đúng
  (tổng, buyerInfo chứa trường tuỳ chỉnh), ví trừ đúng số, đơn hiện
  ở /orders của storefront; provider fixture chết nên đơn PENDING
  (đúng luật Eris — production dùng provider thật).
