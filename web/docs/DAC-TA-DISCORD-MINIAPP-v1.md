# ĐẶC TẢ v1 — DISCORD MINI APP (ACTIVITIES) CHO BOT PUNI BÁN HÀNG

> Tín lệnh nghiên cứu 2026-11-22 20:26 EST: "dưới mỗi embed bảng giá lúc trc có nút mở ticket order thì giờ mình làm thêm mua hàng tự động mở lên miniapp — bạn nghiên cứu thử xem".
> Tài liệu này CHỈ là nghiên cứu + thiết kế. Chưa code tính năng. Mọi khẳng định về Discord đều đọc từ tài liệu chính thức discord.com/developers (crawl 2026-11-23) — nguồn liệt kê ở cuối mỗi mục.

---

## 1. Bối cảnh

- Bot Puni bán hàng (app id `1505026090534568027`, guild `1505404647924564091`) hiện cho khách xem hàng qua các bảng giá (embed + dropdown chọn sản phẩm/gói). Muốn mua, khách bấm nút LINK "Vui lòng mở ticket để order" ở màn chi tiết → qua kênh ticket `1505410533938172054` → nhân viên tạo đơn tay bằng lệnh `/taodon`.
- Ý tưởng: thêm nút **"Mua tự động"** ngay tại bảng giá / màn chi tiết; bấm vào là mở một **mini app ngay trong Discord** (Discord gọi là **Activity**) để khách tự chọn gói, tự trả bằng ví Discord, đơn tự giao — không qua ticket.
- Ticket vẫn giữ nguyên cho khách cần tư vấn. Mini app là đường tự phục vụ thêm vào, không thay thế ticket.

## 2. Kết luận khả thi (tóm tắt)

**KHẢ THI — cơ chế Tín mô tả là tính năng chính thức của Discord, không phải mẹo.**

- Discord cho phép trả lời một tương tác **nút bấm trên tin nhắn (message component)** bằng callback `LAUNCH_ACTIVITY` (type `12`) để mở Activity của app ngay cho người bấm. Tài liệu "How Activities Work" ghi rõ: *"Activities can be launched in response to command, message component, and modal submission interactions."*
- Thư viện bot đang dùng (discord.js **14.28.1**, đã kiểm trong `node_modules` của repo) có sẵn hàm `interaction.launchActivity()` — không cần nâng cấp thư viện hay viết REST tay.
- Activity chạy được trên desktop, web **và mobile (iOS/Android)** — các lệnh SDK cần cho shop (`ready`, `authorize`, `authenticate`, `openExternalLink`) đều ✅ trên cả 3 nền tảng theo bảng Supported Platforms của SDK Reference.
- App Puni **chưa verify vẫn dùng được**: giới hạn của app chưa verify là tối đa 100 server (luật chung của Discord); Puni đang ở đúng 1 server. Không có cổng duyệt riêng cho Activities khi mở trong server đã cài app, và không phụ thuộc khu vực/tài khoản trả phí.
- Lõi bán hàng hiện tại (tạo đơn, trừ ví, giao hàng, DM hoá đơn) **tái dùng gần như nguyên vẹn** — phần viết mới chủ yếu là: giao diện web trong iframe + một nhóm API `/api/activity/*` mỏng bọc lại các hàm lib sẵn có + cơ chế phiên đăng nhập từ OAuth của SDK.

Điều kiện bắt buộc duy nhất ở phía Discord: Tín (chủ app) bật **Enable Activities** + khai **URL Mapping** trong Developer Portal (mục 7). Phần còn lại là việc của đội code.

## 3. Kết quả nghiên cứu từ tài liệu Discord

### 3.1 Activities + Embedded App SDK là gì

- Activity = một **web app chạy trong iframe** bên trong client Discord, giao tiếp với client qua `postMessage`; **Embedded App SDK** (`@discord/embedded-app-sdk`, npm) đóng gói giao thức đó: `discordSdk.ready()` chờ bắt tay xong, sau đó gọi các *command* (`commands.authorize`, `commands.authenticate`, `commands.openExternalLink`, …) và nghe *event*.
- Vòng đời (How Activities Work): iframe nạp kèm tham số định danh trên URL → khởi tạo SDK → nhận `READY` → authorize + authenticate → dùng command/event trong phạm vi scope đã cấp → `CLOSE` khi lỗi/đóng.
- SDK được thiết kế cho **SPA (single-page app)**; framework không thuần SPA thì Discord khuyên lồng vào trong một SPA bao ngoài.

Nguồn: `developers/docs/activities/overview`, `developers/docs/activities/how-activities-work`, `developers/docs/developer-tools/embedded-app-sdk`.

### 3.2 Bật Activities cho app (Developer Portal)

Theo hướng dẫn chính thức "Building Your First Activity":

1. **Activities → Settings → bật `Enable Activities`.** Ngay khi bật, Discord **tự tạo một Entry Point command mặc định tên "Launch"** (loại `PRIMARY_ENTRY_POINT`, type `4`).
2. **Activities → URL Mappings**: khai ánh xạ tiền tố đường dẫn → host đích, vd `/` → `bntshop.com`. Mọi traffic của Activity đi qua proxy của Discord tại `https://<client_id>.discordsays.com` rồi mới tới host đích (mục 3.5).
3. **OAuth2 → Redirects**: phải có ít nhất một Redirect URI (hướng dẫn dùng tạm `https://127.0.0.1` cũng được vì SDK tự xử lý chuyển hướng nội bộ khi gọi `authorize`). App Puni **đã có sẵn** redirect của dashboard (`https://discord.bntshop.com/auth/discord/callback`) → điều kiện này đã thoả, không cần thêm.
4. Installation contexts: giữ **Guild Install** như hiện tại là đủ (app đã ở trong guild của shop). User Install không cần cho phạm vi này.
5. Khi phát triển/thử nghiệm: tài khoản developer bật **Developer Mode** (User Settings → Advanced) mới chạy được Activity đang phát triển.

### 3.3 Nút bấm → mở Activity: `LAUNCH_ACTIVITY` vs Entry Point command

| | Nút "Mua tự động" trên bảng giá (đề xuất) | Entry Point command ("Launch") |
|---|---|---|
| Cách mở | Bot trả lời tương tác nút bấm bằng callback type `12` (`interaction.launchActivity()` trong discord.js) | Khách mở App Launcher trong kênh rồi chọn app, hoặc gõ lệnh Entry Point |
| Ngữ cảnh mang theo | Biết chính xác nút nào/sản phẩm nào được bấm (bot nhận interaction trước khi trả lời) | Không có ngữ cảnh sản phẩm — mở app từ đầu |
| Tin rác trong kênh | Không phát sinh tin mới | Handler mặc định `DISCORD_LAUNCH_ACTIVITY` (2): Discord tự mở app **và đăng một tin follow-up vào kênh** mỗi lần mở. Đổi handler sang `APP_HANDLER` (1) thì interaction về bot xử lý — bot tự trả `LAUNCH_ACTIVITY`, không có tin rác |
| Giới hạn | Chỉ áp được khi app đã Enable Activities | Mỗi app chỉ có **đúng 1** Entry Point command và nó là lệnh **global** (không tạo được dạng guild) |

Kết luận: **dùng nút bấm là đường chính** (đúng ý Tín, có ngữ cảnh, không rác kênh). Entry Point command vẫn tồn tại song song như đường mở app dự phòng từ App Launcher; nên chuyển handler của nó sang `APP_HANDLER` để bot kiểm soát (việc này làm bằng một lệnh gọi API một lần bằng bot token, không cần Tín thao tác Portal).

Một khác biệt kỹ thuật cần biết: nút LINK hiện tại ("mở ticket") chỉ là đường dẫn tĩnh, không qua bot. Nút "Mua tự động" phải là **nút custom** (có `custom_id`) để bot nhận interaction và trả `LAUNCH_ACTIVITY` — đổi loại nút, không đổi vị trí/trình bày.

Nguồn: `developers/docs/activities/how-activities-work` (mục Interaction Response), `developers/docs/interactions/receiving-and-responding` (bảng Interaction Callback Type: `LAUNCH_ACTIVITY = 12`, "Only available for apps with Activities enabled"), `developers/docs/interactions/application-commands` (PRIMARY_ENTRY_POINT, handler types 1/2, giới hạn 1 lệnh global).

### 3.4 Nhận diện user trong Activity (authorize → authenticate)

Luồng chuẩn theo tutorial chính thức:

1. Iframe: `await discordSdk.ready()` → `commands.authorize({ client_id, response_type: "code", state, scope: ["identify"] })` → Discord hiện hộp xin quyền (lần đầu) → trả về **code** dùng một lần.
2. Iframe gửi `code` về server của shop (POST qua proxy, cùng origin tương đối).
3. **Server** đổi code lấy `access_token` tại `POST https://discord.com/api/oauth2/token` bằng `client_secret` (chỉ nằm ở server — chính là Client Secret của app Puni mà Tín đã dán cho dashboard Discord, lưu mã hoá trong settings).
4. Server gọi `GET https://discord.com/api/users/@me` bằng access_token đó để lấy **discordId + username đã được Discord xác thực phía server**.
5. Iframe gọi `commands.authenticate({ access_token })` để gắn phiên SDK (phục vụ các command phía client như `openExternalLink`).

Cảnh báo bảo mật ngay trong tài liệu Networking của Discord: *"Do not trust data coming from the Discord client as truth… If you need this information in a trusted manner, contact Discord API directly from your application's server, with the user token you received from completing the OAuth2 flow."* — Tức là: **không tin** object user mà SDK đưa ở client; danh tính dùng cho tiền bạc bắt buộc lấy từ bước 4 ở server. Thiết kế ở mục 4.4 làm đúng như vậy.

Scope cần xin: chỉ **`identify`** là đủ cho bán hàng (biết user là ai). Không xin `guilds`/`guilds.members.read` ở GĐ1 (giảm hộp xin quyền, đúng nguyên tắc tối thiểu).

Nguồn: `developers/docs/activities/building-an-activity` (Step 5 + sơ đồ OAuth2, route `/api/token`), `developers/docs/activities/development-guides/networking` (mục Security Considerations), SDK Reference (authorize/authenticate).

### 3.5 Ràng buộc kỹ thuật của web app trong Activity

- **Proxy + CSP**: toàn bộ traffic đi qua Discord Proxy (Cloudflare Workers) tại `<client_id>.discordsays.com`. Tài nguyên ngoài các tiền tố đã khai URL Mapping sẽ bị chặn với lỗi `blocked:csp` — gồm script/style/ảnh/fetch tới host lạ. Thư viện bên thứ ba mà tự gọi URL ngoài thì dùng `patchUrlMappings([{ prefix, target }])` của SDK (nó vá `fetch`/XHR/WebSocket) hoặc tự proxy qua server mình. Chỉ hỗ trợ websocket, **không WebRTC/WebTransport** — shop chỉ dùng HTTPS thường nên không ảnh hưởng.
- **Ảnh sản phẩm là điểm phải xử lý**: ảnh catalog hiện trỏ thẳng host của nhà cung cấp/CDN ngoài → trong Activity sẽ bị CSP chặn. GĐ1 cần **proxy ảnh qua host của shop** (route `/api/activity/img` kiểm tra host đích theo danh sách cho phép rồi stream về) hoặc tiền tố mapping cho từng host ảnh (không khả thi khi nhiều nhà cung cấp). Đề xuất proxy ảnh — xem mục 4.6.
- **Cookie trong iframe**: theo tài liệu Networking, cookie cho Activity phải đặt domain đúng `{clientId}.discordsays.com` và thuộc tính `SameSite=None; Partitioned`. Thiết kế phiên ở mục 4.4 tuân theo đúng chỉ dẫn này (phương án dự phòng: token Bearer giữ ở bộ nhớ SPA).
- **Mở link ngoài**: không dùng `window.open`/thẻ `<a target=_blank>` thường được — phải gọi `commands.openExternalLink({ url })` (✅ cả iOS/Android). Dùng cho: link ticket dự phòng, link hoá đơn/trang web khi cần.
- **Theme + layout**: SDK có event `ACTIVITY_LAYOUT_MODE_UPDATE` (đổi chế độ hiển thị: nổi PiP / tập trung / lưới) và `ORIENTATION_UPDATE`; lệnh `getPlatformBehaviors` cho biết năng lực nền tảng. Trên điện thoại Activity hiện dạng tập trung gần như toàn màn hình dọc → **giao diện mini app thiết kế mobile-first, khổ hẹp trước**, desktop co giãn theo.
- **Instance dùng chung theo kênh**: một Activity mở trong một kênh tạo một *instance* gắn với kênh đó; thành viên khác trong kênh **có thể vào cùng instance** (`commands.getActivityInstanceConnectedParticipants` + event `ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE`). Với shop điều này vô hại **nếu** mọi dữ liệu tiền bạc/đơn hàng đều khóa theo user đã xác thực ở server và trạng thái giao diện là của riêng từng client — thiết kế ở đây làm đúng vậy; tuyệt đối không để "giỏ hàng dùng chung theo instance".

Nguồn: `developers/docs/activities/development-guides/networking`, SDK Reference (bảng command + event).

### 3.6 Mang ngữ cảnh từ nút bấm vào trong app (mở đúng sản phẩm)

Nhu cầu: bấm "Mua tự động" ở màn chi tiết của sản phẩm X thì app mở thẳng trang của X, không bắt khách tìm lại.

- SDK có thuộc tính `discordSdk.customId` — "custom launch parameter (if provided)". Tài liệu chính thức gắn nó với luồng **shareLink/invite**; việc `custom_id` của nút bấm có truyền xuyên qua câu trả lời `LAUNCH_ACTIVITY` hay không **không được tài liệu chính thức khẳng định** (kinh nghiệm triển khai thực tế ngoài cộng đồng cũng ghi nhận là chưa chắc chắn, phải kiểm trên client thật).
- Vì vậy thiết kế **không phụ thuộc** vào `customId`: khi bot nhận interaction của nút, bot **ghi một "ý định mở" (launch intent)** vào DB trước khi trả `LAUNCH_ACTIVITY`: `{ discordId, đích đến (groupKey/productId), hết hạn 120 giây }`. Trong app, sau khi xác thực xong, SPA gọi `GET /api/activity/context` → server tra ý định mới nhất còn hạn **của chính user đã xác thực** → SPA điều hướng thẳng tới đích. Cơ chế này nằm hoàn toàn trong tầm kiểm soát của shop, đúng kể cả khi `customId` không truyền.
- GĐ0 (mục 5) sẽ kiểm chứng luôn `customId` trên client thật; nếu truyền được thì dùng làm đường tắt, launch intent vẫn là nền chắc chắn.

### 3.7 Giới hạn & điều kiện khác (đã kiểm)

- **Mobile**: hỗ trợ đầy đủ cho các lệnh cần dùng (bảng Supported Platforms trong SDK Reference: Web ✅ / iOS ✅ / Android ✅ cho `ready`, `authorize`, `authenticate`, `openExternalLink`, `getActivityInstanceConnectedParticipants`).
- **App chưa verify**: không bị chặn Activities; trần chung là 100 server cho app chưa verify (support-dev.discord.com — "Verification is required for your app to scale past 100 servers"). Puni ở 1 server → không liên quan. Không cần vào App Directory/danh sách công khai để mở Activity trong server đã cài app.
- **Khu vực/tài khoản**: tài liệu không nêu giới hạn khu vực hay yêu cầu Nitro cho việc mở/dùng Activity.
- **Không cần intent đặc quyền mới**: luồng nút bấm + Activity không đòi thêm Gateway intent nào ngoài những gì bot đang có (Message Content đã bật sẵn từ trước).

### 3.8 Lựa chọn nhẹ hơn: chỉ dùng Entry Point command

| | Chỉ Entry Point (không nút trên bảng giá) | Nút trên bảng giá + Entry Point (đề xuất) |
|---|---|---|
| Việc phải làm | Bật Activities + URL Mapping + dựng app; không sửa bot | Thêm: 1 nút custom + 1 handler `launchActivity()` + launch intent trong bot |
| Trải nghiệm khách | Phải tự nhớ mở App Launcher → tìm app → mở → tìm lại sản phẩm | Bấm một nút ngay tại sản phẩm đang xem → app mở đúng sản phẩm |
| Đúng ý Tín đã mô tả | Không ("dưới mỗi embed bảng giá… thêm nút") | Đúng |

Chênh lệch công việc giữa hai lựa chọn là rất nhỏ (phần nặng — dựng web app + API + phiên — phải làm ở cả hai). **Đề xuất làm luôn bản có nút.**

## 4. Đối chiếu code hiện tại

### 4.1 Các bề mặt đang có ticket — và vị trí gắn nút "Mua tự động"

| # | Bề mặt | Code | Ticket hiện diện thế nào | Vị trí gắn nút Mua tự động |
|---|---|---|---|---|
| 1 | **Bảng giá theo danh mục** (10 nhóm, mỗi nhóm 1 kênh riêng, `syncPriceBoards` + `categoryBoardPayload` trong `bot/index.ts`; nhóm Trang trí Discord qua `colpick`) | `bot/index.ts` ~1551–1650 | Chỉ là **dòng chữ** trong mô tả embed: "Nếu cần tư vấn trước khi mua thì tạo đơn ở <#kênh ticket>" (khi đã cấu hình `discord_ch_ticket`). Board có: dropdown chọn sản phẩm (`prodpick`), nút Trang trước/sau, nút Tìm kiếm | Thêm 1 nút custom `shopopen:<groupKey>` "Mua tự động" vào hàng nút của board → mở app tại danh mục đó |
| 2 | **Màn chi tiết sản phẩm** (tin ẩn theo người bấm, `productDetailPayload`) | `bot/index.ts` ~1641–1705 | **Nút LINK** "Vui lòng mở ticket để order" → `https://discord.com/channels/<guild>/<ticket>` (chỉ hiện khi đã cấu hình kênh ticket + guild) | Thêm nút custom `shopbuy:<productId>` "Mua tự động" **ngay cạnh nút ticket** — đúng bề mặt Tín mô tả |
| 3 | **Bảng Pass** (`passBoardPayload`/`syncPassBoard` trong `bot/index.ts`, dựng bởi `src/lib/discord-pass-board.ts`) | Đã có nút mua trực tiếp `passbuy:<kỳ>` + `passmine` + dropdown FAQ; chữ trong bảng nhắc "ưu tiên hỗ trợ qua ticket" | GĐ1 chưa cần; GĐ2 thêm nút mở app tới khu Pass |
| 4 | **Bảng Cashback Shop** (`syncCashbackBoard`, nút `cbbuy:<itemId>` từng món) | Đã mua trực tiếp bằng ví hoàn ngay trên bảng | GĐ2 cân nhắc đưa vào app; GĐ1 giữ nguyên |
| 5 | Bảng xếp hạng chi tiêu, bảng coupon, kênh thống kê | Không có mua bán | Không gắn |

### 4.2 Phát hiện quan trọng về luồng mua hiện tại

Rà code cho thấy **khách hiện KHÔNG có đường tự mua trực tiếp trên màn chi tiết**: chọn gói trong dropdown `pkgpick` chỉ hiện thông tin gói — không có nút chốt mua. Các đường tạo đơn hiện nay:

1. **Nhân viên** dùng `/taodon` (chỉ admin/mod) → chọn gói (`tdv:`) → khách điền form trường tuỳ chỉnh (modal `tdf:`) → `createDiscordOrder` → bot đăng **embed thanh toán** kèm nút `pay_wallet` (trừ ví), `pay_promo`, `pay_method` (đổi SePay QR/USDT), `pay_cancel`.
2. **Bảng Pass**: nút `passbuy:` → `buyDiscordPass` trừ ví ngay.
3. **Bảng Cashback**: nút `cbbuy:` → `buyCashbackShopItem` trừ ví hoàn ngay.

→ Mini app chính là **đường tự mua đầu tiên cho khách ở khu catalog**, dựng trên đúng lõi đơn/ví/giao hàng đang chạy cho đường nhân viên. Không phải làm lại máy bán hàng — chỉ mở cho khách tự bấm.

### 4.3 Luồng mua hiện tại — tái dùng gì, viết mới gì

| Khâu | Hàm/lib hiện có (tái dùng nguyên) | Ghi chú |
|---|---|---|
| Danh mục + sản phẩm + gói + tồn kho | `src/lib/discord-catalog.ts`: `buildCatalogGroups()`, `buildCollectionGroups()`, `getCatalogProduct()`, `searchCatalogProducts()`; tồn kho qua `stockInfoForProduct` (bot đang dùng) | API của app chỉ bọc lại, không sửa logic |
| Tài khoản bóng + ví | `getOrCreateDiscordUser(discordId, name)` trong `src/lib/discord-shop.ts` (tạo/tìm user `dc_<id>`, ví là `User.balance`); `src/lib/discord-money.ts` (định dạng/tỉ giá Discord) | App dùng đúng user này — số dư ví trong app = ví Discord hiện tại |
| Tạo đơn | `createDiscordOrder({ discordId, discordName, variantId, qty, method, custom })` — đã kiểm gói còn bán, số lượng min/max, tồn kho AUTO_STOCK, tính giá flash → Pass (rank không giảm — đúng luật) | Xem lưu ý cổng ở dưới |
| Áp mã giảm giá (kênh Discord) | `applyDiscordPromo(orderCode, code, discordId)`, `reissueDiscordSession(...)` | Mã kho DISCORD — đúng luật tách kênh |
| Trừ ví + giao hàng | `payDiscordOrderWithWallet(orderCode, discordId)` — tự kiểm chủ đơn, kiểm tồn kho lại, trừ tiền nguyên tử qua `applyBalance`, huỷ phiên thanh toán treo, rồi `fulfillDiscordOrder(order)` | `fulfillDiscordOrder` lo toàn bộ: AUTO_STOCK xuất kho, API đẩy nhà cung cấp, MANUAL chờ giao tay, ghi nhận mã giảm, cashback Pass |
| Mua Pass / Cashback Shop | `buyDiscordPass(userId, months)` (`src/lib/pass.ts`), `buyCashbackShopItem({...})` (`src/lib/cashback.ts`) | GĐ2 |
| Giao hàng qua DM + hoá đơn | Vòng quét deliver-watch trong `bot/index.ts` (~2890): đơn DISCORD chạm DELIVERED/PARTIAL là DM nội dung giao + gửi **ảnh hoá đơn đúng một lần** (`buildInvoiceForOrder`, `src/lib/invoice-send.ts`, cờ `discordMeta.dmDeliveredFor`/`invoiceSentFor`) | Đơn tạo từ app có `source = "DISCORD"` nên **được hưởng nguyên cơ chế này, không phải làm gì thêm** |
| Thẻ quản lý đơn (kênh quản trị) | `postMgmtCard` hiện nằm trong `bot/index.ts` (không phải lib) | Điểm tích hợp nhỏ của GĐ1: hoặc tách hàm này về lib cho API gọi chung, hoặc để bot quét bổ sung đơn DISCORD mới chưa có thẻ. Chọn khi code GĐ1, có test phủ |

**Lưu ý cổng thanh toán khi trả bằng ví**: `createDiscordOrder` hiện **bắt buộc** có `method` (SEPAY/BOLTCOIN) và tạo kèm một phiên thanh toán qua `createPurchasePayment(gateway: "discord")`; đường bot hiện tại vì thế cần cổng Discord đã cấu hình mới tạo được đơn (sau đó `payDiscordOrderWithWallet` huỷ phiên treo khi trừ ví). Với mini app trả ví là chính, GĐ1 nên thêm **một biến thể nhỏ trong lib**: tạo đơn ví (không tạo phiên cổng) — hoặc chấp nhận đi qua phiên rồi huỷ như bot. Đề xuất làm biến thể ví riêng cho sạch (vẫn dùng chung `fulfillDiscordOrder`), và đây là thay đổi lib duy nhất chạm vào lõi tiền ở GĐ1 — phải có test riêng theo luật thao tác tiền.

**Phần viết mới hoàn toàn**:
- Route group phục vụ SPA của Activity (mục 4.5) + gói `@discord/embedded-app-sdk` ở client.
- API `/api/activity/*`: `POST /token` (đổi code), `GET /me` (ví + Pass), `GET /catalog`, `GET /product/:id`, `GET /context` (launch intent), `POST /orders` (tạo đơn + trả ví trong một bước xác nhận), `GET /orders` (GĐ2), `GET /img` (proxy ảnh).
- Handler nút `shopopen:`/`shopbuy:` trong `bot/index.ts` (ghi launch intent → `interaction.launchActivity()`).
- Bảng/setting nhỏ cho launch intent (hoặc bảng riêng `ActivityLaunchIntent` — đề xuất bảng riêng, hết hạn tự dọn theo vòng quét sẵn có của bot).

### 4.4 Nhận diện user + phiên trong mini app (thiết kế bảo mật nhiều lớp)

1. **Lớp 1 — OAuth của SDK**: SPA lấy `code` qua `commands.authorize` (scope `identify`), gửi về `POST /api/activity/token`.
2. **Lớp 2 — Xác thực phía server**: server đổi code bằng `client_secret` (bí mật chỉ ở server, lấy từ setting mã hoá sẵn có của app Discord) rồi gọi `GET /users/@me` bằng access token → discordId/username **do Discord xác nhận**. Không bao giờ dùng user object phía client để quyết định tiền bạc (đúng cảnh báo trong tài liệu Networking).
3. **Lớp 3 — Ánh xạ tài khoản**: `getOrCreateDiscordUser(discordId, username)` → đúng tài khoản bóng `dc_<id>` và ví hiện tại của khách trên bot. Khách đã có ví/đơn trên bot thì vào app thấy đúng số dư đó.
4. **Lớp 4 — Phiên ngắn hạn**: server cấp cookie phiên ký HMAC (cùng họ cơ chế với `ddash_session` của dashboard) với `domain={clientId}.discordsays.com; SameSite=None; Partitioned; Secure; HttpOnly`, hạn **2 giờ**, chứa `discordId + userId + exp`. Mọi API `/api/activity/*` (trừ `/token`) bắt buộc có phiên hợp lệ; hết hạn thì SPA chạy lại authorize (thường im lặng vì quyền đã cấp).
5. **Lớp 5 — Kiểm chủ sở hữu ở lib**: các hàm tiền (`payDiscordOrderWithWallet`, `applyDiscordPromo`, `buyDiscordPass`…) vốn đã tự kiểm `order.discordUserId === discordId` — API chỉ truyền discordId **từ phiên đã xác thực**, không nhận discordId từ tham số client gửi lên.
6. **Lớp 6 — Chống lạm dụng**: rate-limit riêng cho `/api/activity/token` và `POST /orders` (dùng hạ tầng rate-limit sẵn có); thao tác tiền không có nhánh mặc định rơi xuống cộng/giao (luật tiền 2026-11-20); mọi lỗi lạ → từ chối an toàn, không tạo đơn nửa vời (đi qua transaction sẵn có của lib).

Access token của Discord **không** lưu lâu dài ở server và không gửi xuống client sau bước đổi phiên — client chỉ giữ cookie phiên của shop.

### 4.5 Nơi phục vụ web app của Activity (URL Mapping trỏ về đâu)

URL Mapping khai tiền tố `/` → **một host đích**. Ba lựa chọn:

| Lựa chọn | Đánh giá |
|---|---|
| **A. `bntshop.com` (app Next hiện tại)** — SPA ở route riêng, vd `/miniapp` | **Đề xuất.** Không cần DNS/Caddy mới (đúng bối cảnh Tín đã bỏ subdomain, chỉ giữ `discord.bntshop.com` cho dashboard). API `/api/activity/*` cùng nhà với lib bán hàng. Điểm phải kiểm ở GĐ0: trang Next (App Router có script nội tuyến RSC) có chạy sạch dưới CSP của Discord Proxy không — nếu vướng, phương án lùi là một **SPA tĩnh kiểu Vite** (đúng mẫu Discord) do chính Next phục vụ dạng file tĩnh, chỉ gọi API |
| B. Subdomain mới (vd `app.bntshop.com`) | Sạch và tách bạch nhất về kỹ thuật, nhưng cần Tín duyệt thêm subdomain + DNS + Caddy — trái với đợt dọn subdomain 2026-11-21 nên chỉ dùng khi A không qua được GĐ0 |
| C. Path trên `discord.bntshop.com` | **Không dùng**: host này đang là dashboard quản trị (rewrite mọi path về `/d`, cổng allowlist Discord ID) — trộn bề mặt khách công khai vào đây là sai lớp bảo mật |

### 4.6 Ảnh sản phẩm qua CSP

Như mục 3.5: ảnh catalog đang là URL ngoài (nhiều host nhà cung cấp) → bị Discord Proxy chặn. Thiết kế GĐ1: API `GET /api/activity/img?u=<url>` — server kiểm `u` thuộc danh sách host ảnh đã biết của catalog (hoặc ít nhất https + không phải dải IP nội bộ — chống SSRF), tải về và stream lại qua host shop kèm cache. SPA chỉ dùng URL ảnh đã qua proxy này. Đây là việc bắt buộc, không phải tuỳ chọn.

## 5. Phạm vi đề xuất theo giai đoạn

### GĐ0 — Kiểm chứng (spike, chưa khách dùng)
- Tín bật Enable Activities + URL Mapping `/` → `bntshop.com` (mục 7).
- Dựng trang vỏ rỗng có SDK: bấm nút thử trên bảng giá (chỉ ở kênh test/kênh của Tín) → Activity mở → authorize → server đổi code → hiện đúng tên user + số dư ví đọc từ DB.
- Kiểm chứng bắt buộc: (a) mở từ nút trên **desktop và iOS**; (b) vỏ trang chạy sạch dưới CSP (quyết định Next page hay SPA tĩnh); (c) `discordSdk.customId` có truyền qua `LAUNCH_ACTIVITY` không (ghi kết quả, không phụ thuộc); (d) đăng ký lệnh guild của bot lúc khởi động không đụng Entry Point command global.
- Xong GĐ0 mới chốt thiết kế chi tiết GĐ1.

### GĐ1 — Bán được hàng trong Activity (tối thiểu)
- SPA: danh sách danh mục/sản phẩm (đúng 10 nhóm như bot, gồm Trang trí Discord theo bộ sưu tập) → trang sản phẩm: gói, giá, tồn kho, thông tin gói, trường tuỳ chỉnh dạng form (thay modal `tdf:` của bot — trong app điền form thoải mái hơn hẳn) → màn xác nhận: giá gốc, flash, mã giảm giá kênh Discord, Pass Discord, tổng → nút **Thanh toán bằng ví Discord**.
- Checkout một bước ở server: tạo đơn (biến thể ví) → trừ ví → giao hàng — tái dùng `payDiscordOrderWithWallet`/`fulfillDiscordOrder`; kết quả hiện ngay trong app (đã giao → nội dung giao cũng xem lại được trong app; chờ giao tay → trạng thái rõ).
- Số dư ví ở header app; ví không đủ → báo rõ + hướng dẫn nạp bằng `/deposit` (nạp trong app để GĐ2).
- Nút "Mua tự động" trên **bảng giá theo danh mục** + **màn chi tiết** (mục 4.1), kèm launch intent mở đúng danh mục/sản phẩm.
- Entry Point handler → `APP_HANDLER` (bot trả `LAUNCH_ACTIVITY`, không tin rác).
- Proxy ảnh; phiên OAuth như mục 4.4; test: bộ test riêng cho API activity (xác thực giả lập, chống dùng phiên của người khác mua đơn người khác, ví không đủ, hết hàng) + CI đọc từ job log như thường lệ.

### GĐ2 — Mở rộng (sau khi GĐ1 chạy ổn)
- **Nạp ví trong app**: hiện QR SePay của cổng Discord + tự quét trạng thái đã cộng (cơ chế webhook/đối soát sẵn có) — lưu ý cổng Discord hiện **chưa cấu hình** trên production, nạp trong app chỉ chạy khi Tín điền cổng.
- **Đơn của tôi** trong app: danh sách đơn Discord, trạng thái, nội dung đã giao, nút đánh giá (vouch) — thay cho `/myorders` dạng chữ.
- **Pass Discord**: xem hạn/mã MOCHI + mua/gia hạn (`buyDiscordPass`) trong app.
- **Cashback Shop**: mua bằng ví hoàn (`buyCashbackShopItem`) trong app.
- Mở app từ bảng Pass/bảng Cashback bằng nút tương tự.

## 6. Mini app KHÔNG làm được / không nên làm

- **Thanh toán tiền thật kiểu Discord (SKU/monetization)**: SDK có `getSkus`/`startPurchase` nhưng đó là chương trình monetization riêng của Discord — phải đăng ký duyệt monetization, app phải verify, Discord chia doanh thu, và theo bảng SDK thì `startPurchase` **chỉ hỗ trợ Web (iOS/Android ⛔)**. **Ngoài phạm vi** — chỉ ghi nhận, không đề xuất làm. Shop bán bằng ví Discord nội bộ như hiện tại.
- **Không tự gửi DM/tin nhắn được**: Activity là iframe thuần web; mọi thông báo phía Discord (DM giao hàng, hoá đơn, thẻ quản lý) vẫn do tiến trình bot làm — app chỉ tạo đơn qua API.
- **Không thay thế ticket**: đơn giao tay (MANUAL) vẫn cần người xử lý; app chỉ cho khách tự tạo đơn + theo dõi trạng thái, nút mở ticket giữ nguyên bên cạnh.
- **Không đọc được dữ liệu kênh/server ngoài scope đã xin**: app không biết khách đang ở kênh nào ngoài `channelId`/`guildId` ngữ cảnh mở; không cần và không xin thêm.
- **Không mở link ngoài tuỳ ý**: mọi link ra ngoài phải qua `openExternalLink`; trang thanh toán ngoài (nếu sau này có) mở bằng đường này, không nhúng iframe thanh toán vào trong Activity.

## 7. Các bước Tín phải làm ở Developer Portal (app Puni `1505026090534568027`)

Chỉ 2 bước bắt buộc, còn lại đội code lo:

1. **Bật Activities**: Developer Portal → app Puni → mục **Activities → Settings** → bật **Enable Activities**. (Discord sẽ tự tạo Entry Point command "Launch".)
2. **Khai URL Mapping**: cùng khu **Activities → URL Mappings** → thêm dòng: Prefix `/` → Target `bntshop.com`.
3. (Cho lúc thử nghiệm) Bật **Developer Mode** trong client Discord của Tín: User Settings → Advanced → Developer Mode.

Không cần làm: thêm Redirect URI (đã có của dashboard), xin scope mới ở Portal (scope xin lúc runtime qua SDK), verify app, cài thêm intent.

## 8. Rủi ro chính + cách chặn

| Rủi ro | Mức | Cách chặn |
|---|---|---|
| `custom_id` của nút không truyền vào Activity | Trung | Launch intent phía server theo user đã xác thực (mục 3.6) — thiết kế không phụ thuộc `customId` |
| CSP của Discord Proxy chặn script/ảnh của trang | Trung | GĐ0 kiểm chứng vỏ trang trước; SPA tĩnh là phương án nền; proxy ảnh qua host shop (mục 4.6) |
| Instance dùng chung theo kênh — người khác vào cùng app đang mở | Thấp (nếu làm đúng) | Mọi dữ liệu theo phiên user đã xác thực ở server; không trạng thái dùng chung; API không nhận discordId từ client |
| Giả mạo danh tính để mua bằng ví người khác | Cao nếu sai | Danh tính chỉ từ `GET /users/@me` phía server bằng access token đổi từ code một lần; cookie phiên ký HMAC + hạn 2 giờ; lib tự kiểm chủ đơn (mục 4.4) |
| Cổng Discord chưa cấu hình làm kẹt tạo đơn ví | Thấp | Biến thể tạo đơn ví không qua phiên cổng (mục 4.3) + test riêng |
| Discord đổi chính sách/SDK (Activities còn tương đối mới) | Thấp | Bám SDK chính thức + tài liệu; tính năng bot cũ (bảng giá/dropdown/ticket) không bị đụng — app hỏng thì đường cũ vẫn bán bình thường |

## 9. Câu hỏi chờ Tín chốt (kèm đề xuất mặc định)

1. **Host phục vụ app**: `bntshop.com` route riêng (đề xuất) — hay duyệt subdomain mới? → Mặc định: `bntshop.com`.
2. **Tên nút**: "Mua tự động" (theo đúng chữ Tín dùng) — giữ nguyên mặc định này.
3. **GĐ1 có gồm áp mã giảm giá trong app không**: lib đã có sẵn `applyDiscordPromo` → đề xuất **có**, khách khỏi quay ra bot nhập mã.
4. **Entry Point handler**: chuyển sang `APP_HANDLER` để mở app từ App Launcher không phát tin rác → đề xuất **chuyển** (làm ở GĐ1).

---

### Nguồn tài liệu chính thức đã đọc (discord.com/developers, crawl 2026-11-23)
- Activities Overview — `/developers/docs/activities/overview`
- Building Your First Activity — `/developers/docs/activities/building-an-activity` (Enable Activities, URL Mappings, Entry Point mặc định, OAuth flow, `/api/token`)
- How Activities Work — `/developers/docs/activities/how-activities-work` (LAUNCH_ACTIVITY từ command/message component/modal, vòng đời, SPA)
- Networking (Development Guides) — `/developers/docs/activities/development-guides/networking` (proxy/CSP, patchUrlMappings, cookie `SameSite=None; Partitioned`, cảnh báo không tin dữ liệu client)
- Embedded App SDK Reference — `/developers/docs/developer-tools/embedded-app-sdk` (authorize/authenticate/openExternalLink/getActivityInstanceConnectedParticipants, bảng hỗ trợ Web/iOS/Android, events layout/orientation)
- Receiving and Responding to Interactions — `/developers/docs/interactions/receiving-and-responding` (callback type 12 LAUNCH_ACTIVITY)
- Application Commands — `/developers/docs/interactions/application-commands` (PRIMARY_ENTRY_POINT type 4, handler APP_HANDLER=1 / DISCORD_LAUNCH_ACTIVITY=2, tối đa 1 Entry Point global)
- Discord Support — App Verification (app chưa verify tối đa 100 server)
