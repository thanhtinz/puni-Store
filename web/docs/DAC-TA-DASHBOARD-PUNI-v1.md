# ĐẶC TẢ — Dashboard quản lý bot Puni Shop tại discord.bntshop.com (v1)

Lệnh Tín 2026-11-22 00:06–00:11 EST. Dashboard quản trị bot Discord của BNT Shop
(Puni#6121) chuyển về host riêng `discord.bntshop.com`, xây NGAY TRONG app
Next.js hiện tại (chung Prisma/DB/settings/lib nghiệp vụ) — không service riêng,
không gọi API vòng ngoài.

## 1. Định tuyến theo host

- Middleware (`src/middleware.ts`) đọc host:
  - `discord.bntshop.com`: rewrite mọi path `P` → `/d<P>` (route group nội bộ
    `src/app/d/**`). `/` của host này = trang Thống kê của dashboard.
    Các path `/api/*` giữ nguyên (không rewrite) để không phá webhook/cron.
  - Host chính (bntshop.com): path bắt đầu `/d` hoặc `/d/*` → 404 (dashboard
    không lộ trên host chính).
- CSP nonce hiện hữu giữ nguyên cho cả hai nhánh.

## 2. Đăng nhập + phân quyền (lớp bảo mật nhiều tầng)

1. **Discord OAuth2**: app Puni, client_id = app id bot `1505026090534568027`;
   client_secret lưu ở setting `discord_dash_oauth_secret` (secret-box tự mã
   hoá vì khoá chứa "secret"). Redirect URI phải thêm vào Discord Developer
   Portal: `https://discord.bntshop.com/auth/discord/callback`. Scope:
   `identify`. Có `state` ngẫu nhiên lưu cookie ngắn hạn chống CSRF.
   Chưa cấu hình secret → trang đăng nhập hiện rõ "Dashboard chưa được cấu
   hình OAuth" (không lỗi 500, không nút đăng nhập chết).
2. **Allowlist**: sau OAuth, Discord ID phải nằm trong setting
   `discord_dash_admins` (JSON mảng `{id, addedBy, addedAt, lastLoginAt}`)
   hoặc là **super-admin cố định trong code** `847746890808164383` (Tín —
   không xoá được, luôn có quyền). Ngoài danh sách → trang "Không có quyền
   truy cập" + ghi AuditLog `dash.login.denied`. Mỗi lần đăng nhập thành công
   cập nhật `lastLoginAt` + ghi AuditLog `dash.login`.
3. **Session riêng**: cookie `ddash_session`, httpOnly, secure, sameSite=lax,
   hạn 7 ngày. Nội dung là token ký HMAC-SHA256 (khoá dẫn xuất từ APP_ENC_KEY)
   chứa `{discordId, username, exp}`. Mọi request vào dashboard đều verify
   chữ ký + hạn + **đối chiếu lại allowlist từ DB** (thu hồi quyền = mất
   hiệu lực ngay, không chờ hết hạn cookie). Có nút Đăng xuất (xoá cookie).
4. **Mọi thao tác ghi** (server action của dashboard) đều: verify session ở
   server → kiểm tra dashboard đang bật → thực thi qua lib nghiệp vụ sẵn có →
   ghi AuditLog với `actorName = "discord:<id>"`, `role = "DASH_ADMIN"`
   (super-admin: `"DASH_SUPER"`), `actorId` = id của user bóng `dc_<id>` nếu
   tồn tại. Trang Quyền truy cập chỉ super-admin thấy và dùng được (kiểm tra
   ở cả UI lẫn server action — hai lớp).
5. **Công tắc tổng**: setting `discord_dash_enabled` ("1"/"0", mặc định "0").
   Tắt = mọi trang dashboard (trừ trang thông báo) trả về trang "Dashboard
   đang tắt". Bootstrap bật lần đầu từ Admin Shop (mục 3).

## 3. Bootstrap trong Admin Shop

Admin → Discord Bot thêm MỘT mục nhỏ "Dashboard discord.bntshop.com":
ô secret OAuth (chỉ ghi, không hiện lại) + công tắc `discord_dash_enabled` +
ghi chú redirect URI cần thêm ở Discord Developer Portal. Sau khi dashboard
vào được, quản lý hạ tầng chuyển hẳn sang dashboard (mục 6); Admin Shop chỉ
còn giữ mục bootstrap này + thẻ trạng thái + link sang dashboard.

## 4. Bố cục UI (luật Tín 00:11 EST — bắt buộc)

- Mọi trang dashboard: **HEADER + MENU BURGER (ngăn kéo trượt như BNT Shop) +
  FOOTER**. Điều hướng chính nằm trong ngăn kéo burger, KHÔNG dùng thanh tab
  ngang chứa nhiều tính năng.
- **Mỗi tính năng một trang riêng**, một mục menu riêng. Nhóm Hạ tầng tách
  trang con: Bot & Token / Cổng thanh toán / Kênh & Board.
- **Tab chỉ dùng BÊN TRONG một tính năng** khi nó có nhiều phần phụ (vd Pass:
  "Đang có Pass / Cấp thủ công / Lịch sử mua tự động"; Board: "Nội dung / Xem
  trước"). Tuyệt đối không gộp nhiều tính năng vào một trang bằng tab.
- Responsive đều điện thoại + máy tính; ngăn kéo hoạt động mọi cỡ màn; không
  tràn ngang.

## 5. Route map (path trên host discord.bntshop.com → thư mục `src/app/d/`)

| Path | Trang | Ghi chú |
|---|---|---|
| `/login` | Đăng nhập Discord | hiện trạng thái cấu hình OAuth |
| `/auth/discord/callback` | OAuth callback (route handler) | đổi code → user → kiểm allowlist → set cookie |
| `/logout` | Đăng xuất (route handler) | xoá cookie → /login |
| `/denied` | Không có quyền | tĩnh |
| `/` | **Thống kê** | doanh thu Discord, số đơn, số khách dc_, nạp qua cổng Discord, Pass đang hoạt động, Cashback phát/tiêu; chọn kỳ 7/30 ngày/tháng này + so kỳ trước |
| `/users` | User Discord | user `dc_` đã mua hàng; tìm theo tên/ID; sắp xếp tổng chi tiêu / mua gần nhất |
| `/users/[id]` | Chi tiết user | ví chính + ví Cashback, Pass hiện tại, lịch sử đơn, lịch sử nạp, giao dịch ví |
| `/orders` | Đơn hàng Discord | `PremiumOrder.source = "DISCORD"`; lọc trạng thái/thời gian, tìm mã đơn |
| `/orders/[code]` | Chi tiết đơn | chỉ xem + link sang admin web để xử lý (không viết đường tiền mới) |
| `/pass` | Pass Discord | tab nội bộ: Đang có Pass / Cấp thủ công / Lịch sử mua tự động |
| `/giveaway` | Giveaway | danh sách đang chạy/đã kết thúc; tạo (qua hàng đợi bot đăng), kết thúc sớm, reroll, xem người tham gia (REST) + người thắng |
| `/sticky` | Sticky | danh sách theo kênh từ `discord_stickies`; tạo/sửa/xoá cả 2 thể loại (message / embed) |
| `/boards` | Embed / Board | danh sách board cố định + trạng thái + Gửi lại (sửa tại chỗ) |
| `/boards/[key]` | Sửa nội dung board | tab nội bộ: Nội dung / Xem trước — lớp mẫu ghi đè (mục 7) |
| `/payments` | Thanh toán | Deposit qua cổng Discord (`providerData.gw = "discord"`): trạng thái, VNĐ/USD, mã nạp |
| `/infra/bot` | Hạ tầng — Bot & Token | token (chỉ ghi), bật/tắt bot, khởi động lại bot, trạng thái bot |
| `/infra/gateway` | Hạ tầng — Cổng thanh toán | toàn bộ `discord_pay_*` |
| `/infra/channels` | Hạ tầng — Kênh & Board | `discord_ch_*`, role, guild, cấu hình Pass hiển thị, Cashback Shop (sự kiện), kênh thống kê |
| `/access` | Quyền truy cập | CHỈ super-admin: thêm/xoá Discord ID quản lý, lần đăng nhập gần nhất |

## 6. Dữ kiện + cơ chế theo khu

- **Thống kê**: `PremiumOrder` với `source="DISCORD"` (doanh thu = tổng
  `total` của đơn không thuộc CANCELED/REFUNDED — theo đúng quy ước hiển thị
  hiện hành của Shop là USD cent; hiển thị qua helper tiền hiện có), khách
  `dc_` = User.username bắt đầu `dc_`; nạp Discord = Deposit có
  `providerData` chứa `"gw":"discord"` và status hoàn tất; Pass đang hoạt
  động = `discordPassExpiresAt > now`; Cashback phát/tiêu = `CashbackTxn`
  EARN/SPEND trong kỳ. Kỳ so sánh: kỳ liền trước cùng độ dài.
- **Pass — nguồn sự thật**: hạn nằm ở `User.discordPassExpiresAt` +
  `discordPassTermMonths`. Cấp tay dùng `grantDiscordPass(userId, months)`
  (lib/pass.ts — nối hạn `max(now, hạn cũ) + tháng`, đúng luật xếp chồng);
  thu hồi dùng `revokeDiscordPass(userId)` (xoá hạn + kỳ). Bot tự đồng bộ
  role Pass theo DB (sweep trong poller) nên dashboard không gọi Discord
  trực tiếp cho role. **Lịch sử mua tự động** = `Transaction` loại
  `PASS_PURCHASE` của user `dc_` (ghi chú chứa số tháng + VNĐ). User có Pass
  đang hoạt động mà không có giao dịch mua tương ứng trong lịch sử = nguồn
  cấp tay (trình bày đúng như vậy, không suy diễn thêm).
- **Giveaway — dùng chung lib `discord-giveaway.ts` với /giveaway**:
  - Tạo từ dashboard: ghi yêu cầu vào setting `discord_giveaway_requests`
    (JSON hàng đợi) → bot (poller) lấy yêu cầu, đăng tin embed + react 🎉 +
    `createGiveawayRecord` đúng như luồng lệnh. Dashboard hiện trạng thái
    "chờ bot đăng" tới khi record xuất hiện.
  - Kết thúc sớm: `updateGiveaway(id, { endsAt: now })` → poller của bot
    thấy đến hạn thì `concludeGiveaway` như thường. (Ghi chú kỹ thuật:
    `pollDueGiveaways()` trong bot/index.ts hiện bị định nghĩa mà không
    được gọi — đợt này nối nó vào poller, đây là điều kiện để kết thúc
    đúng hạn/sớm chạy thật.)
  - Reroll: ghi yêu cầu vào `discord_giveaway_rerolls` → bot gọi đúng
    `concludeGiveaway(g, "reroll", count)` của nó.
  - Người tham gia: đọc reaction 🎉 qua Discord REST bằng token bot
    (GET /channels/{channelId}/messages/{messageId}/reactions/🎉) — chỉ
    đọc, phía web.
- **Sticky**: nguồn là setting `discord_stickies` JSON
  `{channelId: {kind: "message"|"embed", content?, embed?: {title,
  description, color?, image?, footer?}, msgId}}` — ghi đúng định dạng bot
  đang đọc (`getStickies` trong bot/index.ts); bot tự ghim lại ở cuối kênh
  theo cơ chế sẵn có (nhịp 5 giây/kênh). Xoá sticky = bot sẽ gỡ ở lần ghim
  kế tiếp? — nói đúng sự thật: bản ghi bị xoá thì bot ngừng ghim lại; tin
  sticky cũ trong kênh không tự biến mất (UI ghi chú rõ).
- **Thanh toán**: Deposit lọc theo `providerData` chứa `"gw":"discord"`;
  hiển thị code, user, amount (cent) + `vndAmount` trong providerData,
  status, auto, createdAt. Cấu hình cổng nằm ở `/infra/gateway`.
- **Hạ tầng**:
  - Bật/tắt bot = ghi `discord_bot_enabled` — cơ chế CÓ SẴN trong vòng lặp
    chính của bot (mỗi ~20 giây: tắt → `client.destroy()`, tiến trình sống,
    poller nghiệp vụ vẫn chạy phần không cần gateway; bật → `client.login()`
    lại). Dashboard hiển thị trạng thái thật từ `discord_bot_status_json`
    do bot tự báo. Khởi động lại = tăng `discord_bot_restart_nonce` (cơ chế
    sẵn có).
  - Token: ô chỉ-ghi vào `discord_bot_token` (mã hoá khi lưu); không bao
    giờ hiển thị lại giá trị (chỉ hiện "đã cấu hình / chưa cấu hình").
  - Kênh & Board: các `discord_ch_*`, `discord_role_*`, `discord_guild_id`,
    cấu hình Pass Discord (`discord_pass_*`), Cashback Shop events (tái dùng
    lib cashback + action logic tương đương admin), cấu hình kênh thống kê
    (`discord_stat_*`). Gửi lại board dùng đúng cơ chế admin hiện tại (đóng
    dấu `discord_board_resend_*` / xoá hash trong `discord_price_channels` —
    sửa tại chỗ theo luật gửi lại).
  - Sau khi chuyển: Admin → Discord Bot rút còn: thẻ trạng thái bot + link
    sang dashboard + mục bootstrap OAuth (mục 3). Các server action cũ trong
    `src/app/actions/discord.ts` giữ nguyên file (trang admin khác có thể
    còn tham chiếu), chỉ gỡ phần hiển thị khỏi trang.

## 7. Lớp mẫu ghi đè cho board (template override)

- Setting `discord_board_tpl_<boardKey>` = JSON `{title?, description?,
  color?, image?, footer?}` (chỉ lưu trường admin đã sửa; trống = dùng mẫu
  gốc trong code).
- Các hàm dựng board đọc override khi sinh embed. Điểm áp dụng DUY NHẤT:
  helper `applyBoardOverride(embed, tpl)` trong `src/lib/discord-board-tpl.ts`,
  được gọi tại nơi bot dựng payload cho từng board (bot/index.ts + các lib
  board) TRƯỚC khi gửi/sửa tin — để cả đồng bộ thường lẫn Gửi lại đều ăn
  override, và tin đang có được sửa tại chỗ ở lần đồng bộ kế tiếp (hash nội
  dung phải gồm cả override để bot nhận ra thay đổi — nối override vào khoá
  hash của từng board).
- **Ranh giới trung thực** (ghi cả trong UI):
  - Board TĨNH (FAQ Pass): sửa được toàn bộ các trường trên.
  - Board DỮ LIỆU TỰ SINH (bảng giá theo danh mục, board Pass — phần dòng
    giá; board Cashback — danh sách vật phẩm; board coupon; board BXH):
    phần DỮ LIỆU vẫn tự sinh từ catalog/cấu hình nghiệp vụ; chỉnh được
    KHUNG bao quanh: tiêu đề, màu, ảnh/banner, footer và đoạn mô tả tĩnh
    mở đầu (nếu board có — lưu ở trường `description` của override và được
    builder chèn thay đoạn mở đầu mặc định, phần dữ liệu nối tiếp sau).
    Trường nào board không hỗ trợ thì UI không hiển thị ô đó.
  - Nội dung lấy từ cấu hình nghiệp vụ (giá Pass, vật phẩm Cashback...)
    KHÔNG sửa ở đây — trang board liên kết sang đúng trang cấu hình đó
    (một chức năng một nhà).
- **Xem trước**: trang `/boards/[key]` dựng preview bằng CHÍNH builder của
  board + override đang soạn (server-side, cùng tiến trình web) và vẽ thẻ
  embed HTML giống hệt nội dung sẽ đăng (màu, tiêu đề, mô tả, ảnh, footer).
- Mỗi lần lưu override ghi AuditLog `dash.board_tpl` với chi tiết board +
  các trường đã đổi. Xoá override (về mẫu gốc) cũng ghi log.

## 8. Lộ trình thi công (mỗi giai đoạn: tsc + test + commit riêng)

1. Khung + auth + quyền truy cập + bootstrap Admin Shop + middleware host.
2. Thống kê + User + Đơn hàng.
3. Pass.
4. Thanh toán + Hạ tầng (3 trang con) + Sticky + Boards (+ override) +
   Giveaway (+ nối poller bot) + rút gọn Admin Shop.
5. Test mới + CI (đọc job log) + deploy + Caddy + kiểm chứng live.

Test mới `scripts/test-discord-dash.ts`: allowlist (super-admin luôn qua,
trong danh sách qua, ngoài danh sách chặn), verify session (đúng chữ ký qua,
sai/hết hạn chặn, bị thu hồi quyền chặn), cấp Pass thủ công nối đúng hạn
(dùng grantDiscordPass trên DB test), thu hồi xoá hạn, cờ bật/tắt bot
(moduleOn("discord") theo discord_bot_enabled), parse sticky hai thể loại,
áp override lên embed mẫu (trường tĩnh đổi, dữ liệu giữ nguyên).

## 9. Việc ngoài code (chờ Tín / agent có trình duyệt)

- Namecheap: thêm A record `discord` → 180.93.194.31 (KHÔNG đụng record
  khác, giữ nguyên MX/Private Email). Agent nền không thao tác được trình
  duyệt — phần này bàn giao riêng.
- Discord Developer Portal: Tín thêm Redirect URI
  `https://discord.bntshop.com/auth/discord/callback` vào OAuth2 của app
  Puni + dán Client Secret vào Admin Shop → Discord Bot → mục Dashboard
  (bootstrap) hoặc Hạ tầng của dashboard sau khi vào được bằng... (lần đầu
  bắt buộc qua Admin Shop).
- Caddy trên VPS: thêm block `discord.bntshop.com` reverse proxy 127.0.0.1:3000
  + `/api/tls-ask` cho phép thêm host này (phòng khi đi qua catch-all).
