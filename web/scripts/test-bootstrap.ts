/**
 * TEST BOOTSTRAP — CÁCH LY TEST KHỎI DB PRODUCTION (Tín duyệt 2026-12-01).
 *
 * MỌI suite trong scripts/test-*.ts PHẢI import file này ở DÒNG ĐẦU TIÊN
 * (trước mọi import khác, đặc biệt trước ../src/lib/db) để bootstrap chạy
 * trước khi PrismaClient đầu tiên được tạo.
 *
 * Việc nó làm — đồng bộ, ngay khi import, fail-fast bằng process.exit(1):
 *  1. Xác định DATABASE_URL hiệu lực: biến môi trường DATABASE_URL; nếu
 *     chưa đặt thì đọc khoá DATABASE_URL trong file .env ở thư mục gốc
 *     repo (đúng thứ Prisma sẽ dùng). Không có cả hai → không có đích
 *     kết nối nào tồn tại → cho qua kèm cảnh báo (Prisma tự báo lỗi ở
 *     query đầu tiên nếu suite thật sự cần DB).
 *  2. Nếu tên database là DB production ("smmv2") → TỪ CHỐI CHẠY NGAY.
 *     Đây là chốt chặn chính: các sự cố 2026-11-30/12-01 (test ghi secret
 *     giả "test-secret-not-real" + token giả vào production rồi crash
 *     giữa chừng không khôi phục được) không thể tái diễn vì tiến trình
 *     test chết trước khi mở bất kỳ kết nối nào tới production.
 *  3. Chỉ cho phép: (a) tên DB chứa "test" (vd smmv2_test), hoặc
 *     (b) PG tạm của sandbox local: host 127.0.0.1/localhost, cổng 5433,
 *     DB "postgres" (dựng bởi scripts/pg-local.sh, dữ liệu ở /tmp, mất
 *     khi VM khởi động lại). Mọi đích khác → từ chối.
 *
 * Lớp bảo vệ thứ hai (marker trong DB test) do scripts/run-ci-tests.sh
 * kiểm qua scripts/test-db-check.ts trước khi chạy bất kỳ suite nào.
 *
 * KHÔNG import gì từ src/ ở đây — file này phải chạy được độc lập và
 * trước mọi thứ.
 */
import fs from "fs";
import path from "path";

const PROD_DB_NAMES = new Set(["smmv2", "puni_store", "puni", "bntsmm", "bnttopup"]);

function effectiveDatabaseUrl(): string | null {
  const fromEnv = (process.env.DATABASE_URL || "").trim();
  if (fromEnv) return fromEnv;
  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const m = fs.readFileSync(envPath, "utf8").match(/^DATABASE_URL\s*=\s*(.+)$/m);
      if (m) return m[1].trim().replace(/^["']|["']$/g, "");
    }
  } catch {
    /* không đọc được .env thì coi như chưa cấu hình */
  }
  return null;
}

function refuse(msg: string): never {
  console.error(`\n⛔ TEST BỊ CHẶN — CÁCH LY DB PRODUCTION\n${msg}\n`);
  process.exit(1);
}

const raw = effectiveDatabaseUrl();
if (!raw) {
  console.warn("⚠️  test-bootstrap: chưa có DATABASE_URL (env/.env) — suite nào cần DB sẽ lỗi ở query đầu tiên.");
} else {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    refuse(`DATABASE_URL không parse được — không xác minh được đích kết nối, dừng cho an toàn.`);
  }
  const dbName = decodeURIComponent((u! as URL).pathname.replace(/^\//, "")).split("?")[0];
  const host = (u! as URL).hostname;
  const port = (u! as URL).port || "5432";
  if (PROD_DB_NAMES.has(dbName)) {
    refuse(
      `DATABASE_URL đang trỏ vào DB PRODUCTION ("${dbName}").\n` +
        `Test tuyệt đối không chạy trên production (sự cố secret giả 2026-11-30/12-01).\n` +
        `Chạy qua runner:  npm run test:ci   (tự trỏ DATABASE_URL vào DB test)\n` +
        `Hoặc đặt tay:     TEST_DATABASE_URL trong .env.test rồi chạy scripts/run-ci-tests.sh`
    );
  }
  const isTestNamed = /test/i.test(dbName);
  const isSandboxPg = (host === "127.0.0.1" || host === "localhost") && port === "5433" && dbName === "postgres";
  if (!isTestNamed && !isSandboxPg) {
    refuse(
      `DATABASE_URL trỏ vào DB "${dbName}" (${host}:${port}) — không phải DB test được phép.\n` +
        `Đích hợp lệ: DB có tên chứa "test" (vd smmv2_test) hoặc PG sandbox 127.0.0.1:5433/postgres.`
    );
  }
}

export {};
