# ĐẶC TẢ DI TRÚ — ĐA TIỀN TỆ + ĐA NGÔN NGỮ GỐC (v1)

- **Ngày:** 2026-11-21
- **Trạng thái:** BẢN THẢO chờ Tín duyệt — CHƯA code, CHƯA di trú dữ liệu.
- **Phạm vi:** BNT Shop (`~/workspace/smmv2`, live bntshop.com) + BNT SMM (`~/workspace/bntsmm`, live bntsmm.com).
- **Lệnh gốc:** Tín chốt 2026-11-21 — BỎ mô hình hiện tại (tiền lưu gốc USD cent; VNĐ chỉ là lớp quy đổi lúc nạp/hiển thị qua SePay với tỉ giá admin đặt) ở CẢ HAI web, quay về mô hình gốc như SMMv2 ban đầu: tiền tệ là mục quản lý thật trong admin (danh sách tiền tệ + tỉ giá tay/tự động + bật/tắt + mặc định), khách chọn tiền tệ + ngôn ngữ, quản lý ngôn ngữ đầy đủ.
- **Cách đọc bằng chứng:** mọi khẳng định về hiện trạng/mô hình gốc đều kèm đường dẫn file hoặc commit. Chỗ ghi "chưa có bằng chứng" là chỗ đợt khảo sát này KHÔNG tìm thấy căn cứ — không đoán thay.

---

## 1. HIỆN TRẠNG — BNT SHOP

### 1.1 Đơn vị tiền lõi: USD cent (nguyên) ở mọi bề mặt lõi

- `src/lib/format.ts` (dòng 1–3): "Tiền của hệ thống = USD, lưu dạng CENT nguyên (lệnh Tín 2026-11-15)". Bộ hàm trung tâm: `usd(cents)` → `"$1,234.56"`, `parseUsd()` (đô → cent), `parseUsdSigned()`, `usdInput()` (cent → chuỗi đô cho ô nhập admin).
- Prisma (`prisma/schema.prisma`) — các trường tiền chính đều là `Int` và theo đơn vị **cent** (một số comment còn ghi "// VND" là comment cũ chưa dọn, KHÔNG phản ánh đơn vị thật — căn cứ đơn vị thật là `format.ts` + `scripts/migrate-usd.cjs`, xem mục 3.4):
  - `User`: `balance`, `totalDeposited`, `totalSpent`, `affiliateBalance`, `cashbackBalance` (dòng 59–76), `points` (điểm tích luỹ, quy đổi theo setting `points_value_vnd`).
  - `Deposit` (dòng 630): `amount` (cent), `bonus`, `usdCents` (số USD đã thu với cổng quốc tế), `providerData` (JSON cổng — chứa `rateVndPerUsd` khoá của phiên BNT Pay/SePay).
  - `PremiumOrder` (dòng 531): `total`, `cost`, `commission`, `promoDiscount`, `passDiscount`, `refundedAmount` — cent.
  - `Transaction` (dòng 788) + `AffiliateTxn` (dòng 806): `amount` (+ cộng / − trừ), `balanceAfter` — cent.
  - `CashbackTxn` (dòng 1516): `amount`, `balanceAfter` — comment ghi rõ "(cent)".
  - `PremiumVariant.price` (dòng 362), `PremiumProduct` và các bảng giá panel còn sót trong schema (`PanelServicePrice`, `PanelPremiumPrice`) — cent.
  - **Ngoại lệ đang lưu VNĐ thật:** `CashbackShopItem.priceVnd` (dòng 1554 — giá một suất tính bằng VNĐ); giá Pass Discord `discord_pass_price_*` (xem 1.2); `Provider.exchangeRate` (số VNĐ trên 1 đơn vị tiền gốc của nhà cung cấp).
  - **Ngoại lệ theo thiết kế phiên:** `PurchasePayment` (dòng 741, thanh toán trực tiếp ở giỏ): `amount`, `receivedVnd`, `excessCreditedVnd` đều là **VNĐ** — vì phiên SePay trực tiếp thu VNĐ; chỉ khi settle mới quy đổi phần thừa vào ví (cent).

### 1.2 Settings keys liên quan tiền tệ / tỉ giá (src/lib/settings.ts — DEFAULT_SETTINGS)

| Key | Dòng | Ý nghĩa hiện tại |
|---|---|---|
| `sepay_usd_vnd_rate` | 488 | VNĐ trên 1 USD của cổng SePay web; trống/0 = webhook KHÔNG cộng tiền (fail-closed). Đây là "tỉ giá" duy nhất của web hiện nay. |
| `discord_pay_usd_vnd_rate` | 505 | Tỉ giá VNĐ/USD RIÊNG của cổng Discord (hiển thị + chốt khoá phiên Discord) — luật tách kênh 2026-11-20. |
| `telegram_pay_usd_vnd_rate` | 523 | Tương tự cho cổng Telegram (bot Telegram đã gỡ 2026-11-20 — key còn trong defaults, bề mặt không còn chạy). |
| `discord_pay_*` (enabled/secret/auth_type/api_token/bank_*/notify_channel) | ~490–520 | Bộ cấu hình cổng SePay riêng của Discord. |
| `deposit_min` | 37 | `"500"` = 500 cent ($5) — nạp tối thiểu. |
| `pass_price_1m/3m/12m` | 59–61 | Giá Pass WEB — lưu **cent**. |
| `discord_pass_price_1m/3m/12m` | 549–551 | Giá Pass DISCORD — lưu **VNĐ** (commit `1e12f5d`, luật Tín 2026-11-20 "discord dùng vnđ"); lúc mua quy đổi ra cent theo tỉ giá cổng Discord khoá tại thời điểm mua, chưa có tỉ giá thì chặn mua. |
| `risk_big_deposit_vnd` | 152 | `"20000"` — tên key còn chữ `vnd` nhưng giá trị là **cent USD** ($200) sau đợt chuyển USD (commit `723958e`). |
| `points_value_vnd` | 641 | `"100"` — giá trị quy đổi 1 điểm tích luỹ (VNĐ). |
| `provider_low_balance_default` | (commit `723958e`) | Ngưỡng số dư NCC mặc định — cent. |

Giá trị tỉ giá trên **production** tại thời điểm khảo sát: chưa kiểm chứng (đợt này không truy cập DB production) — phải kiểm kê ở Giai đoạn 0.

### 1.3 Luồng nạp tiền hiện tại

- **SePay (web):** `src/lib/sepay.ts` — `createSepayIntent(userId, usdCents, …)` tính `vndAmount = ceil(usdCents/100 × rate)` và **khoá cứng** `rateVndPerUsd` + `vndAmount` vào `Deposit.providerData` (JSON `sepayIntent`); `createSepayIntentFromVnd()` (dòng 179) đi chiều ngược: khách nhập VNĐ → `usdCents = round(vnd × 100 / rate)` theo tỉ giá của cổng (surface web/discord/telegram có bộ key riêng). Webhook chỉ cộng đúng số cent đã khoá.
- **BNT Pay (USDT):** cộng 1:1 (USDT = USD), `rateVndPerUsd = 100` đóng dấu trong `providerData` (theo commit `85bc766`).
- **Cổng Discord riêng:** bộ `discord_pay_*` + webhook `/api/webhooks/sepay/discord`, đối soát riêng trong cron; phiên Discord đóng dấu `gw=discord`, chỉ chốt bằng tỉ giá cổng Discord.

### 1.4 Bề mặt khách: bộ chọn tiền tệ + ngôn ngữ

- Panel **Cài đặt** ở header (`src/components/display.tsx`): mục **Tiền tệ** nằm dưới mục Ngôn ngữ (thêm lại ở commit `428c2fe`, lệnh Tín 2026-11-15). Lựa chọn lưu localStorage `smmv2-cur` + cookie `smmv2-cur`.
- `src/lib/i18n.ts` dòng 4593: `CURRENCIES` chỉ còn 2 mục — `USD` (rate 1) và `VND` (rate 0, tỉ giá thật lấy lúc chạy từ `sepay_usd_vnd_rate`; thiếu tỉ giá thì ẩn lựa chọn VNĐ và rơi về USD — fail-closed, xem `display.tsx` dòng 126–129).
- `formatMoney(cents, cur, lang, rates)` (`src/lib/i18n.ts` dòng 4608): cur=VND → `round(cent/100 × rate)` format vi-VN + "₫"; ngược lại USD. `src/lib/lang-server.ts`: `loadRates()` (dòng 53) đọc đúng một nguồn `sepay_usd_vnd_rate`; hàm `M()` là điểm vào hiển thị tiền phía server.
- **Ngôn ngữ:** `LANGS` (`i18n.ts` dòng 8) chỉ còn `en` + `vi` (thu hẹp ở commit `ad23197`, lệnh Tín 2026-11-08 21:46). Từ điển `DICT` vẫn chứa sẵn bản dịch zh/th/ja/ko cho ~toàn bộ chuỗi nhưng **không còn đường nào chọn tới được** (comment đầu file `i18n.ts` ghi rõ điều này).
- **Trang quản lý ngôn ngữ ĐÃ CÓ và đang chạy:** `/admin/ngon-ngu` (`src/app/admin/ngon-ngu/page.tsx`) — bật/tắt ngôn ngữ (`langs_enabled`), ngôn ngữ mặc định (`default_lang`), sửa bản dịch trực tiếp lưu DB (`lang_overrides`), qua `src/lib/lang-config.ts` + `src/components/lang-admin.tsx`. Vì `LANG_KEYS` suy từ `LANGS` nên hiện chỉ quản được en/vi.

### 1.5 Bot Discord (bot/index.ts + src/lib/discord-money.ts)

- Luật hiện hành (Tín 2026-11-20): bot Discord hiện tiền bằng **VNĐ**. `src/lib/discord-money.ts`: `vndRateOf()` ưu tiên `discord_pay_usd_vnd_rate`, lùi về `sepay_usd_vnd_rate`; `discordMoneyText(cents, settings)` quy đổi cent → VNĐ (có tỉ giá) hoặc lùi về `usd()`; `formatVnd()` format "1.350.000đ".
- Trong `bot/index.ts` còn họ hàm riêng `dcUsd(cents)` (dòng 94) dùng cho các embed cũ (đơn hàng, nút thanh toán ví…).
- Pass Discord: giá VNĐ (1.2), mua bằng ví Discord (số dư ví vẫn là cent) — quy đổi tại thời điểm mua.
- Cashback Shop: giá món `priceVnd` (VNĐ) nhưng số dư ví hoàn `cashbackBalance` lại lưu **cent** — hai đơn vị sống chung trong cùng một tính năng (điểm phải rà kỹ khi di trú, xem mục 5).

### 1.6 MCP + API đại lý

- **MCP** (`src/lib/mcp-server.ts`): catalog trả `price_usd_cents` + `price` (chuỗi `usd()`); `get_balance` trả `balance_usd_cents` + `balance` và kèm `balance_vnd` khi có tỉ giá SePay; tool nạp `create_deposit` nhận `amount_usd` (USDT cộng 1:1; SePay quy đổi ra số VNĐ chính xác tại tỉ giá cấu hình).
- **API v2 đại lý** (`src/app/api/v2/route.ts`): API sản phẩm số (actions `products | category | buy | premium_status | history`), tiền xử lý qua họ `usd()`/cent; **không có trường `currency` trong phản hồi** (grep toàn file: 0 lần xuất hiện) — đại lý đang ngầm hiểu đơn vị là USD cent qua tài liệu API.
- Tài liệu API (doc.bntshop.com) + dữ liệu API hiện ghi đơn vị USD cent (commit `723958e` đã sửa tài liệu/MCP sang "USD cents").

### 1.7 Nguồn hàng (Provider)

- `Provider.currency` (`VND | USD`) + `Provider.exchangeRate` (Int — "1 đơn vị tiền gốc = ? VNĐ", mặc định 1; FZR dùng tỉ giá USD, Eris dùng tỉ giá VNĐ→giá bán) + `balanceCache` (số dư quy đổi), `minBalanceAlert`. Đồng bộ catalog quy đổi giá vốn → giá bán (cent) qua `exchangeRate` + `markupPercent` (luật: tỉ giá chỉ lưu một chỗ ở hồ sơ nhà cung cấp — commit `5a9b885`).

---

## 2. HIỆN TRẠNG — BNT SMM (~/workspace/bntsmm)

### 2.1 Đơn vị tiền lõi: USD cent sau "Đợt 41" (2026-11-15/16)

Đợt 41 là đợt chuyển đổi có cấu trúc 8 phần (git log repo bntsmm) — đây cũng là **tiền lệ quy trình** cho đợt di trú ngược lần này:

| Phần | Commit | Nội dung |
|---|---|---|
| 2/8 | `6ea1374` | Lõi nạp tiền — intent SePay khoá tỉ giá, USDT cộng 1:1, polling theo mã lệnh |
| 3/8 | `8c514ae` | Bề mặt nạp tiền — panel lệnh khoá tỉ giá, duyệt tay lệnh chưa khớp, ô tỉ giá VNĐ ở Cấu hình nạp tiền |
| 4/8 | `366a4f2` | **Gỡ hệ đa tiền tệ** — xoá `lib/rates` + trang Tiền tệ + tab FX, hiển thị chỉ còn USD |
| 5/8 | `9454c1b` | API v2 currency USD + tài liệu ghi đơn vị cent; MCP bỏ `*_vnd`, `create_deposit` nhận `amount_usd` |
| 6/8 | `5dc6045` | Quét hiển thị — mọi bề mặt tiền ví sang `usd()` |
| 7/8 | `4a735ca` | Script `scripts/migrate-usd.cjs` (marker idempotent, `--dry-run`) + diễn tập 21 ca |
| 8/8 | `fb3847c` | Kiểm chứng — test SePay khoá tỉ giá 14 ca + shots 12 ca |

- Schema (`prisma/schema.prisma`): `User.balance` (dòng 54), `Deposit.amount/bonus/usdCents` (dòng 318), `SmmOrder.charge/cost` (dòng 242–243), `SmmService.rate/costRate` (giá /1000), `Transaction`/`AffiliateTxn` (`amount`, `balanceAfter`), `PanelServicePrice.price` (giá panel con /1000) — tất cả là **cent** sau Đợt 41 (comment "// VND" trong schema là tàn dư chưa dọn, giống Shop).
- Settings (`src/lib/settings.ts`): `sepay_usd_vnd_rate` (dòng 51, mặc định trống), `deposit_min: "39"` (cent — chính là 10.000đ quy đổi ở tỉ giá 25.739, xem mục 5.3 về lệch làm tròn), `affiliate_withdraw_min: "39"`, `points_value_vnd: "100"`.
- **Tàn dư của hệ tỉ giá gốc còn nằm trong defaults:** `rates_auto_enabled`, `rates_auto_updated_at`, `rates_auto_source` vẫn còn ở `src/lib/settings.ts` dòng 280–282 dù `lib/rates` đã bị xoá — bằng chứng hệ FX gốc từng chạy trên chính repo này.

### 2.2 Bề mặt khách SMM

- **Bộ chọn tiền tệ:** Đợt 58 (commit `edbda79`) bê nguyên khuôn Shop `428c2fe` sang: mục **Tiền tệ** trong panel Cài đặt ở header khách (dưới Ngôn ngữ), lựa chọn lưu cookie `smmv2-cur` + localStorage; VNĐ **chỉ là lớp hiển thị** — `formatMoney` quy đổi cent theo đúng một tỉ giá `sepay_usd_vnd_rate` (hàm `loadRates` ở `src/lib/lang-server.ts` dòng 50–54), làm tròn tới đồng; tỉ giá trống → ẩn lựa chọn VNĐ, lùi về USD.
- **Ngôn ngữ:** `/admin/ngon-ngu` có sẵn (`src/app/admin/ngon-ngu/page.tsx`), cùng khuôn `lang-config.ts`/`langs_enabled`/`default_lang`/`lang_overrides` như Shop; `LANGS` cũng chỉ còn en + vi, DICT còn dữ liệu zh/th/ja/ko không chọn tới được.
- **Panel con:** SMM còn hệ panel con đang chạy (`ChildPanel`, `PanelServicePrice`, nhân viên panel) — giá panel + số dư khách panel đều là cent; đây là bề mặt tiền riêng phải tính trong di trú (khác Shop: schema Shop còn model panel nhưng tính năng panel con ở Shop đã bị Tín lệnh bỏ — trạng thái chạy thật của panel Shop cần xác nhận ở Giai đoạn 0).
- **API đại lý v2** (`src/app/api/v2/route.ts`): `balance` trả `String(user.balance)` + `currency: "USD"` (dòng 90, 158, 176) — đơn vị cent công khai cho đại lý.
- **MCP** (`src/lib/mcp-server.ts`): `create_deposit` nhận `amount_usd`, bank → quy đổi ra số VNĐ khoá vào lệnh; USDT qua BNT Pay cộng 1:1 (dòng 138–146, 401).
- SMM không có bot Discord bán hàng riêng trong repo; bề mặt ngoài web là API v2 + MCP + panel con (+ thông báo admin qua Telegram ở `src/lib/telegram.ts`, không phải kênh bán).

---

## 3. MÔ HÌNH GỐC SMMv2 — KHÔI PHỤC ĐƯỢC GÌ (kèm bằng chứng)

### 3.1 Đơn vị tiền gốc: VNĐ nguyên (đồng)

- Trang `/admin/tien-te` trước khi bị xoá (commit `85bc766^:src/app/admin/tien-te/page.tsx`) ghi thẳng trong comment: **"Tiền thật trong hệ thống luôn là VNĐ; tỉ giá ở đây chỉ đổi cách khách nhìn thấy giá."**
- Cả hai repo đều còn `scripts/migrate-usd.cjs` với lời dẫn "chuyển toàn bộ dữ liệu tiền từ VNĐ sang USD cent theo tỉ giá hệ thống 25.739đ = $1" — tức trước 2026-11-15, ví/đơn/giá đều là VNĐ nguyên.
- Hệ quả thiết kế: giá, ví, đơn, sổ cái đều là số nguyên đồng (không có phần lẻ); ngoại tệ chỉ xuất hiện ở (a) hiển thị cho khách chọn, (b) nạp qua cổng quốc tế (PayPal/Stripe thời đó — nay đã gỡ; USDT qua BoltUtil → BNT Pay).

### 3.2 Hệ tỉ giá: Settings-based, KHÔNG có model Currency

Toàn bộ hệ tỉ giá gốc nằm trong **`src/lib/rates.ts`** (246 dòng — khôi phục nguyên văn được từ `git show 85bc766^:src/lib/rates.ts` trong repo Shop; repo SMM cũng có cùng file trước commit `366a4f2`). **Không tìm thấy `model Currency` trong schema hiện tại của cả hai repo** và `rates.ts` vận hành hoàn toàn bằng Setting keys — kết luận đợt khảo sát: tiền tệ gốc được quản bằng **Settings + trang admin**, không phải bảng DB riêng. (Chưa rà soát toàn bộ lịch sử schema của từng commit — nếu cần khẳng định tuyệt đối "chưa từng có model Currency" thì rà thêm ở Giai đoạn 0.)

Thiết kế của `rates.ts` (bằng chứng trực tiếp từ mã nguồn khôi phục):

- Mỗi tiền tệ có 3 giá trị lưu DB (Setting): `fx_manual_<code>` (tỉ giá tay), `fx_auto_<code>` (tỉ giá auto gần nhất), `fx_lock_<code>` (`"1"` = khoá tay, auto không ghi đè). USDT để trống tỉ giá tay = theo USD.
- Tỉ giá **đang dùng** (effective) được đồng bộ vào đúng key hiệu lực mà mọi nơi tiêu thụ đang đọc: `usd_rate` (mặc định `"25000"`), `rate_eur` (mặc định `"27500"`), `rate_cny/thb/jpy/krw`, `usdt_rate` — xem `DEFAULT_SETTINGS` tại `85bc766^:src/lib/settings.ts` dòng 41, 449–463.
- **Công tắc auto toàn cục** `rates_auto_enabled` + khoá tay **từng tiền tệ**; `fxMode()`: auto chỉ khi công tắc bật + không khoá + đã có số auto.
- **Nguồn auto:** chính **Frankfurter v2** (`https://api.frankfurter.dev/v2/rates?base=USD&quotes=…`), dự phòng **open.er-api.com** (`/v6/latest/USD`). Cả hai là giá **tham chiếu theo ngày**, không phải giá theo phút (ghi rõ trong đặc tả đợt thanh toán 2026-11-08, file `~/workspace/smmv2-dot-thanh-toan-2026-11-08.md`).
- **Cập nhật:** nút **"Cập nhật ngay"** (action `adminFetchRatesNowAction`) + cron trong `/api/cron/sync`; `applyMarketRates()` có throttle 55 phút khi không ép (force); lỗi nguồn → giữ tỉ giá cũ, ghi `rates_auto_error`, **không bao giờ để tỉ giá 0/trống**. Mốc cập nhật gần nhất: `rates_auto_updated_at` + `rates_auto_source`.
- **Biên an toàn:** `fx_safety_margin_percent` mặc định **1%** (Tín chốt qua thẻ chọn 2026-11-08 11:53, memory `~/memory/2026-11-08.md`): chỉ áp khi cộng tiền NẠP bằng tỉ giá auto không khoá tay — `số VNĐ được cộng = số tiền × tỉ giá × (1 − biên%)`; tỉ giá khoá tay dùng đúng số nhập. Hàm `fxDepositRate()` trong `rates.ts` là nơi tính duy nhất.
- **Trang admin:** (1) `/admin/tien-te` — "Quản lý tiền tệ": tỉ giá quy đổi **hiển thị**; (2) **tab Tỉ giá trong Cấu hình nạp tiền**: bảng FX đầy đủ (tay/auto/khoá/biên/công tắc/nút cập nhật ngay) qua `saveRatesAction`/`saveFxSettingsForm()`. Cả hai bị xoá ở commit `85bc766` (Shop) / `366a4f2` (SMM).
- **Danh sách tiền tệ:** đặc tả 2026-11-08 cho phép **thêm tiền tệ từ admin** (USD trước; EUR, GBP… thêm được); bản triển khai về sau tự thu hẹp: hiển thị còn 6 ngoại tệ (commit `c8c2a5f` "Quản lý tiền tệ (tỉ giá hiển thị 6 ngoại tệ)"), rồi lệnh Tín 2026-11-08 21:46 thu còn **VNĐ + USD** (commit `ad23197`), và `FX_BASE_CODES` trong `rates.ts` chốt còn `["USD", "USDT"]` (USDT neo USD cho cổng BNT Pay). Tức "bản gốc cuối cùng trước khi bỏ" = USD + USDT trong bảng FX; bản gốc đầy đủ theo đặc tả = danh sách mở, thêm được từ admin.

### 3.3 Ngôn ngữ gốc: 6 ngôn ngữ + trang quản lý

- Nút Cài đặt gốc có đổi ngôn ngữ qua **6 ngôn ngữ: Anh, Việt, Trung, Thái, Nhật, Hàn** (memory `~/memory/2026-11-04.md`, commit `6faa44e` — DisplaySettings gộp sáng/tối + ngôn ngữ + tiền tệ vào một panel, prefs lưu localStorage `smmv2-*`).
- Trang `/admin/ngon-ngu` (bật/tắt từng ngôn ngữ, mặc định cho khách mới, sửa bản dịch lưu DB) — **vẫn còn nguyên và đang chạy ở cả hai web hôm nay** (mục 1.4, 2.2); chỉ có danh sách `LANGS` bị rút còn 2. Dữ liệu dịch zh/th/ja/ko vẫn nằm trong `DICT` của cả hai repo → việc khôi phục 6 ngôn ngữ chủ yếu là **mở lại danh sách chọn**, không phải dịch lại.

### 3.4 Tiền lệ di trú (đợt VNĐ → USD) — khuôn cho đợt ngược lại

- `scripts/migrate-usd.cjs` ở **cả hai repo** (Shop: lệnh Tín 2026-11-15; SMM: Đợt 41 phần 7/8): tỉ giá chốt cứng `RATE = 25739` (đúng tỉ giá hệ thống tại thời điểm đó); `conv(v) = round(v × 100 / RATE)` cho tiền ví/đơn/sổ cái; giá dịch vụ /1000 dùng `convRate = max(1, ceil(…))` chống làm tròn về 0 (bản SMM); guard idempotent theo từng bảng (`usd_mig_<bảng>` ở Shop; marker tương tự ở SMM) + guard tổng — chạy lại an toàn; `--dry-run`; diễn tập 21 ca (SMM) trước khi chạy thật.
- Xử lý phiên đang bay theo tiền lệ: lệnh BANK PENDING → **hết hạn** thay vì quy đổi; lệnh USDT PENDING → giữ hiệu lực, đóng dấu `rateVndPerUsd = 100`; phiên `PurchasePayment` PENDING (Shop) → EXPIRE.
- Provider tiền VNĐ: `exchangeRate` đặt = 25739 để đồng bộ sau đó quy đổi đúng (cả hai bản script).

---

## 4. MÔ HÌNH ĐÍCH ĐỀ XUẤT — MỘT KHUÔN DÙNG CHUNG CHO CẢ HAI WEB

### 4.1 Nguyên tắc

1. **Tiền gốc = VNĐ nguyên (đồng)** ở cả hai web — khôi phục đúng mô hình gốc (mục 3.1). Mọi trường tiền lõi (`balance`, `amount`, `total`, `charge`, `rate`…) quay về đơn vị đồng; USD/USDT trở thành tiền tệ **được quản lý trong bảng tỉ giá**, không còn là đơn vị lõi.
2. **Một khuôn, hai bản triển khai riêng** theo đúng luật tách bề mặt hiện hành: cùng thiết kế dữ liệu + cùng bộ hàm (`rates.ts`, `formatMoney`), nhưng cấu hình tỉ giá/cổng của web nào nằm ở web đó (giữ luật tách kênh 2026-11-20 cho cổng Discord).
3. **Khôi phục từ git, không chế lại:** `rates.ts`, trang `/admin/tien-te`, tab Tỉ giá, actions và cron đều lấy lại từ commit `85bc766^` (Shop) / trạng thái trước `366a4f2` (SMM) rồi thích ứng — đúng cách Đợt 58 từng bê khuôn Shop sang SMM.

### 4.2 Thực thể tiền tệ + trường (đề xuất: Settings-based như gốc)

Không tạo bảng DB mới ở đợt này (gốc chưa từng có — mục 3.2). Một "tiền tệ" = một mã trong danh sách quản lý, với các Setting keys:

| Trường | Key | Ghi chú |
|---|---|---|
| Mã + bật/tắt khỏi danh sách hiển thị | `fx_codes` (JSON mảng mã đang quản) + quy ước mã gốc `VND` luôn bật | Bản gốc cuối chốt USD+USDT; đặc tả gốc cho phép thêm mã — đề xuất khôi phục cả khả năng thêm mã (xem Câu hỏi 2). |
| Tỉ giá tay (VNĐ / 1 đơn vị) | `fx_manual_<code>` | USDT trống = theo USD (như gốc). |
| Tỉ giá auto gần nhất | `fx_auto_<code>`, `fx_auto_at_<code>` | Chỉ để đối chiếu + dùng khi auto bật. |
| Khoá tay | `fx_lock_<code>` | `"1"` = auto không ghi đè, nạp dùng đúng số tay. |
| Tỉ giá hiệu lực (key tiêu thụ chung) | `usd_rate`, `usdt_rate`, `rate_<code>` | Mọi nơi đọc tiền tệ chỉ đọc key hiệu lực — giữ nguyên giao diện tiêu thụ của gốc để giảm bề mặt sửa. |
| Công tắc auto toàn cục | `rates_auto_enabled` | Mặc định tắt như gốc. |
| Biên an toàn | `fx_safety_margin_percent` | Mặc định 1% như Tín chốt 2026-11-08 (Câu hỏi 4). |
| Trạng thái cập nhật | `rates_auto_updated_at`, `rates_auto_source`, `rates_auto_error` | Hiện ở admin: mốc cập nhật gần nhất + nguồn + lỗi gần nhất. |
| Tiền tệ hiển thị mặc định cho khách mới | (mới) `default_currency` | Gốc chưa có key này — khách mới mặc định VNĐ (tiền gốc); đề xuất thêm để admin đổi được. Cần Tín duyệt vì là phần thêm mới so với gốc. |

Trang admin khôi phục: **Admin → Quản lý tiền tệ** (`/admin/tien-te`) cho tỉ giá hiển thị + **tab Tỉ giá trong Cấu hình nạp tiền** cho bảng FX đầy đủ (tay/auto/khoá/biên/công tắc/nút Cập nhật ngay) — đúng hai nhà như gốc, không tạo thêm trang mới (luật một chức năng một nhà).

### 4.3 Tỉ giá: tay / tự động

- Nguồn: Frankfurter v2 (chính) → open.er-api (dự phòng), gốc quy đổi USD, suy ra VNĐ/đơn vị như `vndPerUnit()` của gốc. Ghi rõ ở admin: giá tham chiếu theo ngày.
- Cập nhật: nút Cập nhật ngay (force) + cron `/api/cron/sync` (throttle 55 phút); lỗi → giữ giá cũ + ghi lỗi, không để 0.
- Tỉ giá **cộng tiền nạp** (`fxDepositRate`): đang dùng auto & không khoá → trừ biên an toàn; khoá tay/tay thuần → dùng đúng số nhập. Khách luôn được hiển thị đúng tỉ giá sẽ áp trước khi nạp (như gốc).

### 4.4 Quy tắc làm tròn (đề xuất)

- Tiền gốc VNĐ: **số nguyên đồng** ở mọi trường lưu trữ; mọi phép quy đổi vào tiền gốc làm tròn `round()` tới đồng tại điểm ghi sổ (một điểm duy nhất trong lib, không rải).
- Giá dịch vụ SMM (/1000) và giá vốn quy đổi từ nguồn USD: làm tròn **lên** (`ceil`, tối thiểu 1) — theo tiền lệ `convRate` của migrate-usd và luật làm tròn giá FZR hiện hành của Shop (làm tròn lên cent → tương ứng làm tròn lên đồng).
- Hiển thị quy đổi cho khách (formatMoney chiều hiển thị): làm tròn tới đồng, format theo locale của tiền tệ đích.
- Nạp ngoại tệ: số VNĐ cộng = `round(số ngoại tệ × tỉ giá nạp hiệu lực)`; phần lẻ của cổng (USDT thập phân) giữ nguyên ở phía cổng, chỉ số cộng vào ví mới làm tròn.

### 4.5 Nạp tiền theo từng cổng (mô hình đích)

- **SePay VNĐ (web):** nạp thẳng bằng tiền gốc — khách nhập VNĐ, cộng đúng VNĐ, **bỏ lớp quy đổi**; `sepay_usd_vnd_rate` thôi vai trò tỉ giá nạp (chuyển thành một dòng trong bảng FX nếu còn cần cho hiển thị USD). Lệnh nạp không cần khoá tỉ giá nữa (cùng đơn vị hai đầu); giữ nguyên cơ chế webhook HMAC + đối soát + mã nội dung CK.
- **BNT Pay (USDT):** quay về khuôn gốc — khách nạp USDT, số VNĐ cộng tính theo **tỉ giá USDT hiệu lực tại thời điểm tạo lệnh và khoá vào `providerData.rateVndPerUsd`** (như trước Đợt 41), bỏ quy ước cộng 1:1. Settle chỉ cộng theo tỉ giá đã khoá; lệnh chờ quá hạn xử lý như tiền lệ di trú.
- **Cổng Discord riêng (discord_pay_*):** giữ nguyên bộ key + webhook + đối soát riêng (luật tách kênh). Vì bot Discord vốn VNĐ-first và tiền gốc là VNĐ, nạp Discord thành nạp VNĐ trực tiếp như SePay web; `discord_pay_usd_vnd_rate` đề xuất **giữ làm tỉ giá riêng của cổng** cho các quy đổi còn lại trên bề mặt Discord (Pass Discord mua bằng ví — ví đã là VNĐ nên hết quy đổi; hiển thị giá cho khách Discord dùng tỉ giá cổng khi khách chọn USD) — mặc định trống = theo bảng FX chung (Câu hỏi 9).
- **Cổng Telegram (telegram_pay_*):** key còn trong defaults nhưng bot Telegram đã gỡ — không khôi phục bề mặt; key giữ trơ như dữ liệu cũ (như cách Đợt 45 của SMM xử lý khoá chết: gỡ khỏi whitelist lưu, giữ dữ liệu DB).
- **Pass:** Pass web `pass_price_*` quay về VNĐ (di trú quy đổi, mục 5); Pass Discord vốn đã VNĐ — giữ nguyên, bỏ bước quy đổi lúc mua.
- **Cashback Shop:** giá món vốn VNĐ (`priceVnd`) — giữ; ví hoàn `cashbackBalance` di trú về đồng như mọi số dư (mục 5.2 lưu ý điểm lệch đơn vị hiện tại).

### 4.6 Bot Discord / MCP / API (mô hình đích)

- **Bot Discord:** hiển thị VNĐ = tiền gốc → `discordMoneyText` bỏ lớp quy đổi, dùng thẳng `formatVnd()`; `dcUsd()` đổi vai thành hàm format tiền gốc. Lệnh /nap, bảng giá, thẻ thành viên, hoá đơn: mọi số tiền là đồng; khách Discord chọn hiển thị USD (nếu còn giữ lựa chọn) mới quy đổi theo tỉ giá cổng.
- **MCP (cả hai web):** đơn vị chính đổi sang VNĐ — `price_vnd`, `balance_vnd`, `create_deposit` nhận `amount_vnd` (bank) / giữ `amount_usd` riêng cho đường USDT. Việc giữ tương thích ngược cho AI/đại lý đang dùng `*_usd_cents` là Câu hỏi 6.
- **API v2:** SMM thêm `currency: "VND"` + số tiền theo đồng (hiện đang `currency: "USD"` + cent); Shop bổ sung trường `currency` (hiện chưa có) và đổi đơn vị giá/số dư sang đồng. Tài liệu API ở cả hai web phải sửa cùng đợt với code (luật: tài liệu API là bề mặt khách, phải khớp đơn vị thật).

### 4.7 Ngôn ngữ (mô hình đích)

- Mở lại `LANGS` đủ **6 ngôn ngữ** (vi, en, zh, th, ja, ko) ở cả hai web — DICT đã có sẵn dữ liệu dịch; `/admin/ngon-ngu` tự quản được đủ 6 vì `LANG_KEYS` suy từ `LANGS`. Admin tự tắt bớt nếu không muốn dùng (mặc định bật những ngôn ngữ nào là Câu hỏi 5).
- Bộ chọn ngôn ngữ + tiền tệ của khách ở panel Cài đặt: tiền tệ chọn từ **danh sách tiền tệ đang bật** trong bảng FX (không còn hardcode USD/VND như hiện tại); lựa chọn hết hiệu lực (tiền tệ bị tắt) tự rơi về tiền gốc VNĐ.

---

## 5. DI TRÚ DỮ LIỆU

### 5.1 Công thức + tỉ giá di trú

- Script một lần `scripts/migrate-vnd.cjs` viết theo đúng khuôn `migrate-usd.cjs` hiện có ở cả hai repo (marker idempotent theo từng bảng + guard tổng, `--dry-run`, diễn tập trên DB copy trước khi chạy thật).
- Công thức đảo: `vnd = round(cents × RATE_MIGRATE / 100)` cho ví/đơn/sổ cái/giá bán; giá /1000 của SMM và giá vốn dùng biến thể `ceil` chống về 0 (như `convRate`).
- `RATE_MIGRATE`: tỉ giá chốt tại thời điểm cắt — đề xuất lấy đúng tỉ giá admin đang đặt có hiệu lực lúc cắt (`sepay_usd_vnd_rate` production của từng web; nếu trống thì Tín đặt trước ngày cắt). Giá trị này phải được ghi vào báo cáo di trú + lưu Setting `vnd_migration_rate` làm dấu vết vĩnh viễn (Câu hỏi 3).

### 5.2 Phạm vi bảng/trường phải quy đổi (theo kiểm kê mục 1–2)

- **Số dư:** `User.balance/totalDeposited/totalSpent/affiliateBalance/cashbackBalance` (cả hai web). ⚠️ Điểm lệch sẵn có: `cashbackBalance` đang lưu cent trong khi giá Cashback Shop lưu VNĐ — script phải xử lý theo đơn vị **thật đang lưu** (cent), không theo tên gọi.
- **Sổ cái:** `Transaction`, `AffiliateTxn`, `CashbackTxn` (`amount`, `balanceAfter`) — quy đổi cả lịch sử như tiền lệ Đợt 41 (để `balanceAfter` liên tục, đối soát được).
- **Đơn:** Shop `PremiumOrder` (total/cost/commission/promoDiscount/passDiscount/refundedAmount) + `PurchasePayment` (**đang là VNĐ — KHÔNG quy đổi**, chỉ xử lý trạng thái); SMM `SmmOrder` (charge/cost + các trường hoàn), `DripfeedRun` nếu có trường tiền (rà ở GĐ0).
- **Nạp:** `Deposit` (amount/bonus; `usdCents` giữ nguyên như dấu vết cổng quốc tế).
- **Giá:** Shop `PremiumVariant.price/compareAtPrice`, giá panel nếu còn chạy; SMM `SmmService.rate/costRate`, `PanelServicePrice.price`, giá panel con.
- **Settings tiền:** `deposit_min`, `pass_price_*`, `affiliate_withdraw_min`, ngưỡng rủi ro (`risk_big_deposit_vnd` — đổi cả tên key về nghĩa VNĐ hoặc giữ tên, chốt ở GĐ1), mốc thưởng nạp, mã giảm giá (`DiscountCode` value/minOrder/maxDiscount), FlashSale/Campaign/Subscription nếu có trường tiền (rà ở GĐ0 theo schema từng web), `Provider.minBalanceAlert/balanceCache` (số hiển thị quy đổi — quy đổi để ngưỡng không nhảy 25.739 lần).
- **Không quy đổi:** `Provider.exchangeRate` (đơn vị của nó vốn là "VNĐ trên 1 đơn vị gốc" — sau di trú nó quay về đúng nghĩa gốc; giá trị hiện tại của provider USD đang là tỉ giá kiểu 26.000 — giữ nguyên và rà từng provider ở GĐ0), `CashbackShopItem.priceVnd`, `discord_pass_price_*`, `points_value_vnd` (vốn đã VNĐ), `Deposit.usdCents`, `PurchasePayment.*Vnd`.

### 5.3 Rủi ro + cách chặn

1. **Lệch làm tròn hai chiều (rủi ro lớn nhất về số học).** Đợt VNĐ→USD đã làm tròn một lần; đợt ngược lại làm tròn lần nữa → giá trị quay về **không khớp** số gốc. Bằng chứng cụ thể: SMM `deposit_min` gốc 10.000đ → Đợt 41 thành **39 cent** → quay lại ở tỉ giá 25.739 được **10.038đ** (lệch +38đ); giá dịch vụ /1000 nhỏ (vài chục đồng) có thể lệch % lớn. *Chặn:* giá /1000 dùng `ceil` như tiền lệ; sau di trú xuất **báo cáo đối chiếu từng bảng** (tổng trước/sau theo cả hai đơn vị + độ lệch %) để Tín duyệt trước khi mở bán lại; các ngưỡng cấu hình (deposit_min…) cho phép admin sửa tay ngay sau cắt — ghi rõ trong checklist cắt.
2. **Giao dịch đang bay tại thời điểm cắt.** Webhook SePay/BNT Pay về sau khi đơn vị đã đổi có thể cộng sai hệ số ~25.739 lần; phiên nạp khoá tỉ giá cũ (providerData) nếu settle sau cắt sẽ lẫn đơn vị. *Chặn:* cửa sổ cắt có **đóng băng nạp + mua** (bật module maintenance sẵn có), EXPIRE toàn bộ lệnh BANK PENDING và phiên PurchasePayment PENDING như tiền lệ, lệnh USDT PENDING hoặc expire hoặc đóng dấu đơn vị rõ ràng; webhook vào trong cửa sổ đóng băng bị từ chối có ghi log; mở lại theo từng cổng sau khi kiểm chứng.
3. **Sót bề mặt tiền.** Bề mặt tiền trải khắp: web khách, admin (mọi ô nhập tiền dùng `parseUsd/usdInput`), bot Discord, MCP, API v2 + tài liệu API, panel con (SMM), cron đối soát, email khách, CSV xuất, ngưỡng rủi ro, AI finder. Sót một chỗ = hiển thị sai hoặc **tính tiền sai thật**. *Chặn:* Giai đoạn 0 lập **bản đồ bề mặt tiền** bằng grep có hệ thống (`usd(`, `parseUsd`, `usdCents`, `amount_usd`, `*_vnd`…) trên từng repo và đóng dấu từng điểm; bộ test hồi quy tiền (theo tiền lệ test migrate 21 ca + test SePay khoá tỉ giá 14 ca của Đợt 41) chạy trước/sau mỗi giai đoạn; tiêu chí nghiệm thu mỗi giai đoạn ghi rõ ở mục 6.
4. **Đại lý/AI đang dùng API/MCP theo USD cent** đổi đơn vị đột ngột sẽ tính sai ở phía họ. *Chặn:* xem Câu hỏi 6 (chuyển tiếp hai đơn vị hay cắt thẳng) + thông báo trong tài liệu API.
5. **Tỉ giá production trống/khác nhau giữa hai web** tại ngày cắt làm `RATE_MIGRATE` không xác định. *Chặn:* Giai đoạn 0 kiểm kê giá trị thật trên production của từng web; điều kiện tiên quyết của ngày cắt là tỉ giá đã được Tín đặt/chốt.

### 5.4 Dấu vết kiểm toán

- Setting marker: `vnd_migration_v1 = done` + `vnd_migration_rate` + `vnd_migration_at` (theo khuôn `usd_migration_v1` của đợt trước).
- Trước khi chạy: **dump toàn bộ các bảng tiền** (số cent) ra file đối chiếu lưu ngoài DB (theo thư mục hidden_files của goal tương ứng); script `--dry-run` in tổng theo bảng để duyệt trước.
- Sau khi chạy: báo cáo di trú (từng bảng: số dòng, tổng trước theo cent, tổng sau theo đồng, lệch làm tròn tuyệt đối + %) đính kèm vào chat dự án của từng web — không coi là xong nếu chưa có báo cáo này (luật báo cáo theo audit).

---

## 6. LỘ TRÌNH THEO GIAI ĐOẠN

Khuôn chung cho cả hai web (đảo ngược Đợt 41). Thứ tự đề xuất: **làm SMM trước hay Shop trước do Tín chốt** — hai web độc lập, không phụ thuộc nhau; phần ngôn ngữ (GĐ-NN) độc lập với lõi tiền, làm lúc nào cũng được.

### GĐ-NN — Ngôn ngữ (độc lập, cả hai web)
- Phạm vi: mở lại `LANGS` 6 ngôn ngữ; kiểm tra panel Cài đặt + `/admin/ngon-ngu` quản đủ 6; rà DICT thiếu khóa cho các màn hình mới thêm sau 2026-11-08 (màn hình thời USD có thể chưa có bản dịch zh/th/ja/ko).
- Kiểm chứng: đổi ngôn ngữ trên header → toàn trang đổi; admin tắt 1 ngôn ngữ → bộ chọn khách mất ngôn ngữ đó; ngôn ngữ mặc định áp cho khách mới; không lỗi render ở 6 ngôn ngữ trên các trang chính.

### GĐ0 — Kiểm kê + đóng băng thiết kế (từng web)
- Phạm vi: bản đồ bề mặt tiền đầy đủ của repo (grep có hệ thống); kiểm kê giá trị production: tỉ giá đang đặt, số dư tổng, số lệnh PENDING, provider đang chạy + `exchangeRate` từng provider, trạng thái panel con (Shop); chốt `RATE_MIGRATE` dự kiến.
- Kiểm chứng: danh sách bề mặt có chữ ký duyệt của người làm đặc tả vòng 2; không còn điểm tiền nào ngoài danh sách (grep lại độc lập).

### GĐ1 — Hạ tầng tỉ giá (chạy song song, chưa dùng)
- Phạm vi: khôi phục `src/lib/rates.ts` từ git + trang `/admin/tien-te` + tab Tỉ giá ở Cấu hình nạp tiền + actions + cron cập nhật; khôi phục defaults `fx_*`/`rates_auto_*` (SMM còn sẵn một phần); bộ chọn tiền tệ khách đọc danh sách từ bảng FX (vẫn hiển thị theo đơn vị cũ ở giai đoạn này).
- Kiểm chứng: admin nhập tỉ giá tay → key hiệu lực đổi đúng; bật auto + Cập nhật ngay → kéo được Frankfurter (hoặc báo lỗi đúng khi nguồn chết, giữ giá cũ); khoá tay không bị auto ghi đè; biên an toàn tính đúng công thức ở `fxDepositRate` (test đơn vị theo ca mẫu của đặc tả 2026-11-08).

### GĐ2 — Script di trú + diễn tập
- Phạm vi: viết `scripts/migrate-vnd.cjs` theo mục 5; chạy `--dry-run` + chạy thật trên **bản sao DB**; bộ ca kiểm chứng (theo tiền lệ 21 ca): số dư mẫu, đơn mẫu, giá /1000 nhỏ nhất, lệnh PENDING các loại, panel, điểm/cashback.
- Kiểm chứng: báo cáo đối chiếu trước/sau khớp công thức; chạy script lần 2 không đổi gì thêm (idempotent); tổng lệch làm tròn trong ngưỡng đã duyệt ở GĐ0.

### GĐ3 — Lõi tiền về VNĐ
- Phạm vi: nạp (SePay thẳng VNĐ; BNT Pay khoá tỉ giá vào lệnh), ví, giỏ/mua, hoàn tiền, sổ cái ghi theo đồng; admin: mọi ô nhập tiền về VNĐ (bỏ `parseUsd/usdInput` → họ hàm VNĐ), ngưỡng/cấu hình tiền theo đồng.
- Kiểm chứng (trên staging/local với cổng giả lập): nạp VNĐ cộng đúng 1:1; nạp USDT cộng theo tỉ giá khoá (sai tỉ giá ở webhook không đổi được số cộng); mua trừ ví đúng; hoàn đúng; sổ cái `balanceAfter` liên tục.

### GĐ4 — Bề mặt khách + bot + MCP/API + panel
- Phạm vi: hiển thị khách theo tiền gốc + bộ chọn tiền tệ từ bảng FX; bot Discord về `formatVnd` thuần; MCP/API v2 đổi đơn vị + tài liệu API; panel con (SMM) giá + ví panel; email/CSV/báo cáo.
- Kiểm chứng: ma trận bề mặt ở GĐ0 đánh dấu đủ từng điểm; giá khách thấy = giá trừ ví = giá trong đơn (ba nơi khớp nhau) ở cả VNĐ và khi khách chọn USD; bot /nap + bảng giá đúng đồng; MCP/API trả đúng đơn vị đã công bố.

### GĐ5 — Cắt production + dọn dẹp
- Phạm vi: đóng băng nạp/mua → chạy script thật → mở từng cổng theo checklist → theo dõi webhook/đối soát 24h; gỡ khoá chết (`sepay_usd_vnd_rate` khỏi vai trò tỉ giá nạp — giữ hay xoá theo quyết định GĐ1; `telegram_pay_*` khỏi whitelist lưu), dọn comment đơn vị sai trong schema.
- Kiểm chứng: báo cáo di trú production (mục 5.4); nạp thật nhỏ từng cổng cộng đúng; số dư của tài khoản kiểm chứng khớp báo cáo; không lỗi tỉ giá 0 ở bất kỳ bề mặt nào.

---

## 7. CÂU HỎI MỞ CẦN TÍN CHỐT

1. **Tiền tệ gốc chung cho cả hai web là VNĐ?** Đề xuất mặc định: **VNĐ** — đúng mô hình gốc, khớp cổng nội địa + nguồn hàng + khách chính. (Nếu chọn khác, toàn bộ đặc tả phải viết lại theo hướng đó.)
2. **Danh sách tiền tệ quản lý lúc khôi phục:** Đề xuất mặc định: **USD + USDT trước** (đúng bản gốc cuối cùng trước khi bỏ — `FX_BASE_CODES`), cấu trúc để sẵn thêm mã từ admin như đặc tả gốc; EUR/GBP/CNY… thêm sau khi có nhu cầu thật.
3. **Tỉ giá di trú dữ liệu (`RATE_MIGRATE`):** Đề xuất mặc định: **tỉ giá admin đang đặt có hiệu lực tại thời điểm cắt của từng web** (Shop và SMM có thể khác nhau), ghi vào báo cáo di trú + Setting `vnd_migration_rate`. Nếu tỉ giá production đang trống, Tín đặt trước ngày cắt.
4. **Biên an toàn tỉ giá auto:** Đề xuất mặc định: **giữ 1%** như Tín chốt 2026-11-08, chỉ áp khi cộng nạp bằng tỉ giá auto không khoá tay.
5. **Ngôn ngữ bật mặc định:** Đề xuất mặc định: **bật đủ 6** (vi, en, zh, th, ja, ko) như gốc — dữ liệu dịch còn nguyên; admin tắt bớt sau nếu muốn. (Phương án thay thế: chỉ bật vi + en, mở dần từng ngôn ngữ sau khi rà DICT.)
6. **Tương thích API/MCP cho đại lý:** Đề xuất mặc định: **chuyển tiếp một giai đoạn** — thêm trường/đơn vị VNĐ mới, giữ `*_usd_cents`/`amount_usd` chạy song song kèm ghi chú deprecated trong tài liệu, bỏ hẳn ở đợt dọn dẹp sau khi cắt ổn định. (Phương án thay thế: cắt thẳng sang VNĐ, đơn giản hơn nhưng đại lý đang tích hợp sẽ sai số ngay.)
7. **Giá bán lẻ đang là số cent lẻ (vd Pass web, gói Premium) sau quy đổi:** Đề xuất mặc định: quy đổi theo `RATE_MIGRATE` rồi **làm tròn tới nghìn đồng** cho các giá admin đặt tay (Pass, giá gói đặt tay) để bảng giá sạch; giá đồng bộ từ nguồn giữ nguyên công thức làm tròn lên tới đồng.
8. **USDT qua BNT Pay:** Đề xuất mặc định: **quay về khuôn gốc** — cộng VNĐ theo tỉ giá USDT hiệu lực khoá vào lệnh lúc tạo (bỏ cộng 1:1). 
9. **Tỉ giá riêng cổng Discord (`discord_pay_usd_vnd_rate`):** Đề xuất mặc định: **giữ riêng** theo luật tách kênh 2026-11-20; trống = theo bảng FX chung. (Phương án thay thế: gộp hẳn về FX chung, xoá key riêng.)
10. **Thứ tự hai web + cửa sổ cắt:** Đề xuất mặc định: **SMM trước** (đã có tiền lệ Đợt 41 đầy đủ trong chính repo đó, đội ngũ quen quy trình), Shop nối tiếp ngay sau với cùng khuôn; mỗi web cắt trong cửa sổ đóng băng ngắn riêng, không cắt hai web cùng lúc.
11. **Panel con của Shop:** schema còn model panel nhưng tính năng đã bị lệnh bỏ ở SMM và Shop là shop thuần — Đề xuất mặc định: **xác nhận ở GĐ0 là đã tắt hẳn** thì loại khỏi phạm vi di trú (chỉ quy đổi dữ liệu nếu còn số dư panel thật), không khôi phục tính năng panel.

---

## PHỤ LỤC GĐ0 — BẢN ĐỒ BỀ MẶT + KIỂM CHỨNG + KIỂM KÊ PANEL CON

*Bổ sung 2026-11-21 (đợt 1 sau khi Tín duyệt toàn bộ đề xuất mặc định ở mục 7 và lệnh xoá panel con hoàn toàn). Số liệu lấy bằng grep có hệ thống trên working tree của hai repo tại thời điểm bổ sung; "hits" = số dòng khớp, "files" = số file chứa ít nhất một điểm chạm. Phụ lục này không sửa nội dung các mục 1–7.*

### G0.1 Bản đồ bề mặt tiền — BNT Shop (`~/workspace/smmv2`)

| Họ điểm chạm | Files | Hits | Nơi chính |
|---|---|---|---|
| `usd(` (định dạng lõi) | 33 | 97 | `src/lib/format.ts` (định nghĩa) + actions/admin, admin pages, `src/lib/{orders,purchase,promo,pass,boltcoin,sepay-process,report,realtime,finder,ai-knowledge}.ts`, `src/app/api/{cron/sync,v2,deposits/sepay-intent}`, `src/components/export-csv.tsx` |
| `parseUsd` / `usdInput` (ô nhập admin) | 6 / 9 | 21 / 24 | actions + form admin (giá, ngưỡng, cấu hình tiền) |
| `usdCents` (trường/luồng cent) | 12 | 34 | `Deposit.usdCents`, luồng BNT Pay/SePay, MCP |
| `sepay_usd_vnd_rate` | 22 | 38 | `src/lib/settings.ts:488`, `sepay.ts`, `lang-server.ts` (`loadRates`), webhook + cron đối soát, admin Cấu hình nạp tiền |
| `discord_pay_usd_vnd_rate` | 11 | 17 | cổng Discord riêng: `discord-money.ts`, bot, webhook `/api/webhooks/sepay/discord` |
| `rateVndPerUsd` (khoá vào providerData) | 12 | 23 | `sepay.ts`, `boltcoin.ts`, `sepay-process.ts`, cron |
| `createSepayIntent*` | 8 | 31 | web + bot + MCP cùng gọi |
| `exchangeRate` (Provider) | 33 | 57 | `fzr-sync.ts`, `eris*.ts`, `cheapcord*.ts`, admin nhà cung cấp — bề mặt đồng bộ giá lớn nhất |
| `formatMoney` / `CURRENCIES` | 4 / 3 | 10 / 8 | `src/lib/i18n.ts` (định nghĩa), `src/components/display.tsx` (bộ chọn khách), `lang-server.ts` |
| `formatVnd` | 5 | 23 | bot Discord + Cashback Shop + Pass Discord |
| `dcUsd(` (bot) | 1 | 26 | `bot/index.ts` — họ format riêng của bot |
| `amount_usd` / `price_usd_cents` / `balance_vnd` (MCP/API) | 4 / 2 / 2 | 15 / 3 / 3 | `src/lib/mcp-server.ts`, `src/app/api/v2/route.ts` |
| Webhook tiền | — | — | `src/app/api/webhooks/{sepay,boltcoin,fzr}` (+ bản discord của sepay) |
| Cron | — | — | `src/app/api/cron/sync/route.ts` (đối soát SePay/BNT Pay, hạn panel cũ — xem G0.5) |
| Mail/CSV/báo cáo | — | — | `src/components/export-csv.tsx`, `src/lib/report.ts`, mail khách qua `src/lib/customer-mail.ts` (chuỗi tĩnh, số tiền qua `M()`/`usd()`) |

### G0.2 Bản đồ bề mặt tiền — BNT SMM (`~/workspace/bntsmm`)

| Họ điểm chạm | Files | Hits | Nơi chính |
|---|---|---|---|
| `usd(` | 20 | 60 | `src/lib/format.ts`, `deposits.ts`, `orders.ts`, `subscriptions.ts`, `levels.ts`, `report.ts`, `mail-notify.ts` |
| `usdCents` | 21 | 56 | `Deposit`, luồng nạp, API/MCP |
| `sepay_usd_vnd_rate` | 19 | 38 | `src/lib/settings.ts:51`, webhook `src/app/api/webhooks/sepay/route.ts`, cron |
| `rateVndPerUsd` | 20 | 34 | intent khoá tỉ giá + đối soát |
| `createSepayIntent*` | 7 | 22 | web + MCP |
| `currency: "USD"` (API công khai) | 7 | 13 | `src/app/api/v2/route.ts` + tài liệu API |
| `amount_usd` (MCP) | 2 | 16 | `src/lib/mcp-server.ts` |
| `exchangeRate` (Provider SMM) | 7 | 15 | đồng bộ dịch vụ từ nhà cung cấp |
| `usdInput` | 4 | 12 | form admin |
| `formatMoney` / `CURRENCIES` | 4 / 3 | 9 / 8 | cùng khuôn Shop (`i18n.ts`, `lang-server.ts`, panel Cài đặt) |
| `rates_auto*` (tàn dư FX gốc) | 1 | 4 | `src/lib/settings.ts:280–282` — defaults còn, code đọc đã bị xoá ở Đợt 41 |
| Mail/CSV | — | — | `src/lib/mail-notify.ts` (số tiền qua `usd()`), `src/app/admin/bien-dong/csv/route.ts` |

### G0.3 Bề mặt ngôn ngữ — cả hai web

- Cùng một khuôn: `src/lib/i18n.ts` (`LANGS` hiện 2 mục en+vi; `DICT` còn dữ liệu zh/th/ja/ko), `src/lib/lang-config.ts` đọc `langs_enabled` / `default_lang` / `lang_overrides` từ Setting, trang `src/app/admin/ngon-ngu/page.tsx` đang chạy ở cả hai repo.
- Khác nhau ở default code: Shop `src/lib/settings.ts:664–666` — `langs_enabled: ["vi","en"]`, **`default_lang: "en"`**; SMM `src/lib/settings.ts:349–351` — `langs_enabled: ["vi","en"]`, **`default_lang: "vi"`**. (Giá trị production do DB quyết định; đây chỉ là default trong code.)
- Bộ chọn khách: panel Cài đặt ở header (`src/components/display.tsx`) — ngôn ngữ + tiền tệ cùng panel, prefs lưu localStorage/cookie `smmv2-*`.

### G0.4 Kiểm chứng hai điểm đặc tả để mở

**(a) "Chưa từng có model Currency" — KẾT LUẬN: ĐÚNG, ở mức bằng chứng git đầy đủ hiện có.**
- Schema hiện tại của cả hai repo: `grep "model Currency"` = 0.
- Toàn bộ lịch sử: `git log --all -S "model Currency" -- prisma/schema.prisma` = **0 commit** ở Shop (853 commits) và **0 commit** ở SMM (458 commits). Pickaxe `-G "Currency"` trên cùng file: SMM 0 kết quả; Shop chỉ khớp 2 commit thêm field **`tgCurrency`** của `User` (tiền tệ hiển thị bot Telegram) — không phải model Currency.
- Giới hạn của kết luận: rà trên đường dẫn `prisma/schema.prisma` (schema duy nhất hai repo dùng xuyên suốt lịch sử đã rà) và các ref có trong clone local. Trong phạm vi đó, hệ FX gốc là Settings + `src/lib/rates.ts` như mục 3.2 — không có bằng chứng nào về bảng Currency riêng.

**(b) Giá trị tỉ giá trên production — CHƯA KIỂM CHỨNG (theo đúng phạm vi đợt này: không truy cập DB production).**
- Giá trị thấy trong code (DEFAULT_SETTINGS): Shop — `sepay_usd_vnd_rate: ""`, `discord_pay_usd_vnd_rate: ""`, `telegram_pay_usd_vnd_rate: ""` (`src/lib/settings.ts:488,505,523`); SMM — `sepay_usd_vnd_rate` mặc định trống (`src/lib/settings.ts:51`). Tức **code không mang tỉ giá nào**; tỉ giá thật (nếu có) nằm hoàn toàn trong bảng Setting của DB production từng web.
- Default của hệ gốc (trước 2026-11-15, `85bc766^:src/lib/settings.ts:41,449`): `usd_rate: "25000"`, `rate_eur: "27500"` — là default code cũ, KHÔNG phải giá trị production.
- Cách kiểm chứng khi cắt (bắt buộc trước GĐ2/GĐ5): đọc trực tiếp Setting `sepay_usd_vnd_rate` (+ `discord_pay_usd_vnd_rate` ở Shop) trên production của từng web — qua Admin → Cấu hình nạp tiền hoặc truy vấn DB lúc cửa sổ cắt — rồi chốt `RATE_MIGRATE` và ghi vào báo cáo di trú + Setting `vnd_migration_rate` như mục 5.1/5.4. Nếu trống: Tín đặt trước ngày cắt (điều kiện tiên quyết, mục 5.3 rủi ro 5).

### G0.5 Kiểm kê tàn dư panel con — Shop

- **Tính năng:** đã gỡ từ đợt 2026-11-07 — KHÔNG còn route/trang panel nào: không thư mục `panel`/`cua-hang`/`panel-admin` trong `src/app`, `src/middleware.ts` chỉ còn định tuyến subdomain BNT (không còn nhận diện CNAME panel), không còn cron gia hạn panel, không còn setting panel trong `DEFAULT_SETTINGS` (chỉ còn comment nhắc panel).
- **Schema còn lại (trước đợt xoá GĐ0 này):** model `ChildPanel` (schema ~dòng 950–1100), `PanelStaff` (1105), `PanelServicePrice` (1120), `PanelPremiumPrice` (398), `PanelBankAccount` (1290); cột/quan hệ `panelId` trên `User` (119–122), `SmmService` (194), `SmmOrder` (256), `PremiumProduct` (350), `PremiumOrder` (553), `ContactWidget` (889), `DiscountCode` (1213), `Post` (1258), `IpBan` (1280), `FlashSale` (1358), `LoginEvent` (~1378), `AiCheckLog` (1408), `AuditLog` (1444).
- **Code còn lại:** 98 điểm `panelId` trong `src` + `bot` (đa số là filter `panelId: null` trong query web mẹ — Premium/DiscountCode/Post/ContactWidget/FlashSale/IpBan…; một số là `select`/guard `panelId != null`); `scripts/walk-aprime.ts` (script kiểm chứng cũ, tạo fixture ChildPanel/PanelStaff — tiền đề đã hết hiệu lực) + các fixture/test khác chứa `panelId: null` khi tạo dữ liệu; `bonusTiersFor(panelTiers, isPanelMember, …)` trong `src/lib/settings.ts:708` (nhánh panel đã chết — mọi caller truyền `(null, false, …)` — nhưng nằm trong đường nạp tiền đang sống `boltcoin.ts`/`sepay-process.ts`); enum `TransactionType` còn `PANEL_COMMISSION`/`PANEL_FEE` + nhãn hiển thị ở `cashflow.tsx`, trang biến động, aggregate ở `dashboard/ho-so`; cột `commission` trên `PremiumOrder`/`SmmOrder` (gốc panel, đang được `src/lib/stats.ts` cộng tổng ở admin); `AuditLog.panelId` nằm **trong công thức hash chain** (`src/lib/audit.ts` — `bodyOf()` + `verifyAuditChain()`), mọi caller `writeAudit` hiện đều truyền `panelId: null`.

### G0.6 Kiểm kê tàn dư panel con — SMM (đính chính mục 2.2)

- **Đính chính:** mục 2.2 của đặc tả v1 ghi "SMM còn hệ panel con đang chạy" — kiểm kê GĐ0 cho thấy **không đúng ở tầng code**: 0 file trong `src` của SMM còn dùng accessor `childPanel`/`panelStaff`/`panelServicePrice`; không còn route/trang/lib panel; tính năng đã gỡ cùng đợt 2026-11-07 như Shop. Cái còn lại là **schema trơ + cột** giống hệt Shop.
- **Schema còn lại:** `ChildPanel` (schema ~dòng 499), `PanelStaff`, `PanelServicePrice` (không có `PanelPremiumPrice` — 0 kết quả grep), quan hệ/cột `panelId` trên `User` (99–102) và các model tương tự Shop.
- **Code còn lại:** 108 điểm `panelId` trong `src` (cùng mẫu filter `panelId: null`), `scripts/walk-aprime.ts` bản SMM, `AuditLog.panelId` trong hash chain (cùng khuôn `audit.ts`), nhãn `PANEL_COMMISSION` ở các bề mặt dòng tiền.
- Hệ quả cho lộ trình: phần panel của SMM ở GĐ4 thu hẹp còn "dữ liệu + cột" (không còn bề mặt chạy) — nhưng đợt xoá hoàn toàn ở SMM là việc riêng, KHÔNG nằm trong đợt GĐ0 này (đợt này chỉ xoá ở repo Shop theo lệnh phân công).
