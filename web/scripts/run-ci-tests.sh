#!/usr/bin/env bash
# Bộ test CI chính thức của Puni Store (audit 2026-11-20, P3): danh sách
# test ổn định chạy trên PostgreSQL thật. CI gọi qua `npm run test:ci`.
# Thêm test mới vào danh sách dưới đây — KHÔNG thêm thẳng vào workflow.
#
# ⚠️ CÁCH LY DB PRODUCTION (Tín duyệt 2026-12-01 — bắt buộc, xem
# docs/TESTING.md): runner này TỰ trỏ mọi suite + server test vào DB
# TEST, không bao giờ vào production:
#   1. Đọc TEST_DATABASE_URL từ .env.test (gitignore) / biến môi trường.
#   2. Kiểm dấu marker DB test (scripts/test-db-check.ts).
#   3. Nạp .env lấy khoá app (APP_ENC_KEY/AUTH_SECRET...) rồi GHI ĐÈ
#      DATABASE_URL = TEST_DATABASE_URL.
#   4. Dựng một server test riêng (cổng TEST_PORT, mặc định 3100) chạy
#      bằng DB test cho các suite HTTP (TEST_BASE/MCP_BASE/SEPAY_BASE
#      đều trỏ vào server này — KHÔNG dùng server production :3000).
#   5. Mỗi suite còn tự chặn ở scripts/test-bootstrap.ts: DATABASE_URL
#      trỏ vào production là tiến trình chết ngay từ dòng import đầu.
# Chạy tay một suite cũng phải qua môi trường này — KHÔNG chạy
# `npx tsx scripts/test-*.ts` trần trong thư mục có .env production.
set -e
cd "$(dirname "$0")/.."

# --- 1+3: môi trường ---
if [ -f .env.test ]; then set -a; . ./.env.test; set +a; fi
if [ -z "${TEST_DATABASE_URL:-}" ]; then
  echo "⛔ Thiếu TEST_DATABASE_URL — tạo .env.test theo .env.test.example (xem docs/TESTING.md)." >&2
  exit 1
fi
if [ -f .env ]; then set -a; . ./.env; set +a; fi
export DATABASE_URL="$TEST_DATABASE_URL"

# --- 1b: reset DB test về trạng thái seed sạch (mặc định BẬT) ---
# Nhiều suite khẳng định trên tập dữ liệu sạch (vd bảng chi tiêu không
# được có khách lạ) nên mỗi lượt chạy phải bắt đầu từ DB trắng + seed,
# không ăn dữ liệu dư của lượt trước. Chỉ áp cho DB test: URL không
# chứa "test" thì dừng ngay (bootstrap là lớp chặn thứ hai).
if [ "${RESET_TEST_DB:-1}" = "1" ]; then
  case "$DATABASE_URL" in
    *test*) : ;;
    *) echo "⛔ DATABASE_URL không phải DB test — từ chối reset." >&2; exit 1 ;;
  esac
  echo "== reset DB test (db push --force-reset + seed + marker) =="
  npx prisma db push --force-reset --skip-generate
  NODE_ENV=development npx tsx prisma/seed.ts > /tmp/puni-test-seed.log 2>&1
  npx tsx scripts/test-db-fixture.ts
  npx tsx scripts/test-db-check.ts --mark
fi

# --- 2: marker DB test ---
npx tsx scripts/test-db-check.ts

# --- 4: server test riêng cho suite HTTP ---
TEST_PORT="${TEST_PORT:-3100}"
export TEST_BASE="http://127.0.0.1:${TEST_PORT}"
export MCP_BASE="$TEST_BASE"
export SEPAY_BASE="$TEST_BASE"
SERVER_PID=""
if [ -d .next ]; then
  echo "== server test ở :${TEST_PORT} (DB test) =="
  setsid env DATABASE_URL="$TEST_DATABASE_URL" PORT="$TEST_PORT" npx next start -p "$TEST_PORT" > /tmp/puni-test-server.log 2>&1 &
  SERVER_PID=$!
  # Kill theo NHÓM tiến trình: kill mỗi npx thì tiến trình next-server
  # con sống sót và giữ cổng (đã rò 1 lần ở lượt chạy 2026-12-01).
  trap 'kill -9 -"$SERVER_PID" 2>/dev/null || true' EXIT
  for i in $(seq 1 60); do
    if curl -s -o /dev/null "http://127.0.0.1:${TEST_PORT}/"; then break; fi
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then
      echo "⛔ Server test không khởi động được — xem /tmp/puni-test-server.log" >&2; exit 1
    fi
    sleep 1
  done
else
  echo "⚠️  Không có .next build — bỏ qua server test; các suite HTTP sẽ tự báo thiếu server." >&2
fi

for t in \
  test-ai-auth \
  test-auth-otp \
  test-auth-popup \
  test-totp \
  test-ai-knowledge \
  test-mcp \
  test-sepay \
  test-sepay-purchase \
  test-sepay-hmac \
  test-sepay-recon \
  test-sepay-gateway \
  test-rates \
  test-purchase-price \
  test-purchase-recovery2 \
  test-purchase-adoption \
  test-purchase-pricecap \
  test-purchase-fulfillment-resume \
  test-std-buy-logfail \
  test-std-sync-multichild \
  test-std-sync-terminal \
  test-purchase-refund-failclosed \
  test-purchase-refund-concurrent \
  test-passkey-challenge \
  test-rate-limit-shared \
  test-rate-limit-failclosed \
  test-rate-source \
  test-purchase-payment \
  test-purchase-concurrent \
  test-purchase-overpay \
  test-refund-ledger \
  test-admin-order-cas \
  test-stock-import-dedupe \
  test-bntpay \
  test-discord-shop \
  test-discord-pay-choice \
  test-discord-direct-pay \
  test-discord-rank \
  test-discord-reactions \
  test-discord-chat \
  test-discord-profile \
  test-discord-giveaway \
  test-discord-order-embed \
  test-discord-board \
  test-member-card \
  test-invoice \
  test-invoice-success \
  test-invoice-status \
  test-coupon-ticket \
  test-promo-channel \
  test-bot-vnd \
  test-spend-board \
  test-catalog-search \
  test-wallet-stock \
  test-discord-stats \
  test-discord-dash \
  test-discord-directory \
  test-tickets \
  test-webhook-studio \
  test-gateway-test \
  test-veyra-boost \
  test-puni-boost-web \
  test-boost-base-prices \
  test-price-watch \
  test-puni-boost-dual-source \
  test-boost-paymegate \
  test-decor-paymegate \
  test-coupon-boost-decor \
  test-puni-qty-web \
  test-pay-at-payment-step \
  test-flash-sale \
  test-discord-activity \
  test-web-routes \
  test-web-reviews-nav \
  test-activity-admin \
  test-reseller-discount \
  test-activity-phaseg \
  test-collection-groups \
  test-subsavr \
  test-provider-stepup \
  test-stepup-toggle \
  test-social-login \
  test-discord-mod \
  test-discord-catalog \
  test-perf-cache \
  test-premium-scope \
  test-autoresponder \
  test-dash-jobs
do
  echo "=== $t ==="
  npx tsx "scripts/$t.ts"
done
