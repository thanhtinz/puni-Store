#!/usr/bin/env bash
# DỰNG / LÀM MỚI DB TEST (cách ly production — Tín duyệt 2026-12-01).
#
# Việc làm: prisma db push -> seed dev (admin/demo + catalog mẫu) ->
# đóng dấu marker __test_db_marker__ mà runner kiểm trước khi chạy.
#
# Đích lấy từ TEST_DATABASE_URL (biến môi trường hoặc file .env.test ở
# gốc repo — file này chứa mật khẩu DB nên ĐÃ gitignore, không commit).
# Tên DB trong URL bắt buộc chứa "test" (bootstrap cũng chặn lớp nữa).
#
# Trên VPS: DB smmv2_test đã được tạo sẵn (CREATE DATABASE smmv2_test
# OWNER smmv2). Ở máy khác: tự tạo database trống trước rồi chạy script.
set -e
cd "$(dirname "$0")/.."
if [ -f .env.test ]; then set -a; . ./.env.test; set +a; fi
if [ -z "${TEST_DATABASE_URL:-}" ]; then
  echo "⛔ Thiếu TEST_DATABASE_URL (đặt trong .env.test hoặc biến môi trường)." >&2
  exit 1
fi
case "$TEST_DATABASE_URL" in
  *"/smmv2?"*|*"/smmv2"|*"/puni_store"*)
    echo "⛔ TEST_DATABASE_URL trông như trỏ vào DB production — dừng." >&2; exit 1 ;;
esac
export DATABASE_URL="$TEST_DATABASE_URL"
echo "== db push -> DB test =="
npx prisma db push
echo "== seed fixture (admin/demo + catalog mẫu) =="
NODE_ENV=development npx tsx prisma/seed.ts
echo "== fixture cấu trúc (cờ activity + rank tiers + guild) =="
npx tsx scripts/test-db-fixture.ts
echo "== đóng dấu marker DB test =="
npx tsx scripts/test-db-check.ts --mark
echo "✔ DB test sẵn sàng."
