import "./test-bootstrap";
/**
 * Kiểm (và với --mark: đóng dấu) DB test trước khi chạy suite.
 *  - Tên DB phải qua được test-bootstrap (import ở trên đã chặn production).
 *  - DB phải chứa Setting __test_db_marker__ = "puni-test-db-v1" — dấu
 *    đóng bởi scripts/test-db-setup.sh khi dựng DB test. Thiếu dấu →
 *    từ chối (DB này chưa được dựng làm DB test, hoặc nhầm đích).
 * Dùng:  npx tsx scripts/test-db-check.ts          (kiểm)
 *        npx tsx scripts/test-db-check.ts --mark   (đóng dấu — chỉ setup gọi)
 */
import { PrismaClient } from "@prisma/client";

export const TEST_DB_MARKER_KEY = "__test_db_marker__";
export const TEST_DB_MARKER_VALUE = "puni-test-db-v1";

async function main() {
  const mark = process.argv.includes("--mark");
  const prisma = new PrismaClient();
  try {
    if (mark) {
      await prisma.setting.upsert({
        where: { key: TEST_DB_MARKER_KEY },
        create: { key: TEST_DB_MARKER_KEY, value: TEST_DB_MARKER_VALUE },
        update: { value: TEST_DB_MARKER_VALUE },
      });
      console.log(`✔ Đã đóng dấu DB test (${TEST_DB_MARKER_KEY}).`);
      return;
    }
    const row = await prisma.setting.findUnique({ where: { key: TEST_DB_MARKER_KEY } });
    if (!row || row.value !== TEST_DB_MARKER_VALUE) {
      console.error(
        "⛔ DB đích KHÔNG có dấu DB test (__test_db_marker__). " +
          "Chạy scripts/test-db-setup.sh để dựng/đóng dấu DB test trước."
      );
      process.exit(1);
    }
    console.log("✔ DB test hợp lệ (đúng tên + có dấu marker).");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error("⛔ test-db-check lỗi:", e instanceof Error ? e.message : e);
  process.exit(1);
});
