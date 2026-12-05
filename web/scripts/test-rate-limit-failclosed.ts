import "./test-bootstrap";
/**
 * Audit 4b4d556 P3-01 — shared rate limiter khi DB lỗi: các điểm bảo
 * mật (failClosed: true) phải CHẶN request thay vì âm thầm fail-open,
 * và phải để lại dấu vết rate_limit_shared_error. Mô phỏng DB lỗi
 * bằng cách đổi tên bảng RateLimitBucket trong lúc test.
 *
 * !!! TEST PHÁ HUỶ TẠM THỜI — ĐỌC TRƯỚC KHI CHẠY (re-audit 87a4592
 * P3-01): script ĐỔI TÊN BẢNG "RateLimitBucket" thật trong database
 * mà DATABASE_URL trỏ tới. Chỉ được chạy trên DB test/CI dùng một
 * lần. Guard dưới đây TỪ CHỐI chạy trừ khi: đang trong CI
 * (biến CI được đặt), hoặc tên database chứa "test"/"ci", hoặc
 * người chạy đặt ALLOW_DESTRUCTIVE_TEST=1 một cách tường minh.
 * Nếu tiến trình bị kill giữa chừng, lần chạy sau sẽ tự khôi phục
 * bảng từ bản _bak còn sót trước khi làm bất cứ việc gì khác.
 */
import { prisma } from "../src/lib/db";
import { rateLimitExceededShared } from "../src/lib/rate-limit";

let fails = 0;
function ok(cond: boolean, label: string) {
  console.log(`${cond ? "PASS" : "FAIL"} ${label}`);
  if (!cond) fails++;
}

function assertSafeToRunDestructive() {
  const url = process.env.DATABASE_URL || "";
  let dbName = "";
  try {
    dbName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  } catch {
    dbName = "";
  }
  const inCi = !!process.env.CI;
  const testNamed = /(^|[_-])(test|ci)([_-]|$)/i.test(dbName);
  const explicit = process.env.ALLOW_DESTRUCTIVE_TEST === "1";
  if (!inCi && !testNamed && !explicit) {
    console.error(
      `TỪ CHỐI CHẠY: test này đổi tên bảng RateLimitBucket trong database "${dbName || "?"}". ` +
        `Chỉ chạy trên DB test/CI, hoặc đặt ALLOW_DESTRUCTIVE_TEST=1 nếu chắc chắn đây là DB bỏ đi.`,
    );
    process.exit(2);
  }
}

async function tableExists(name: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ n: number }[]>`
    SELECT COUNT(*)::int AS n FROM pg_tables WHERE tablename = ${name}`;
  return (rows[0]?.n ?? 0) > 0;
}

async function restoreLeftover() {
  const hasMain = await tableExists("RateLimitBucket");
  const hasBak = await tableExists("RateLimitBucket_bak");
  if (!hasMain && hasBak) {
    await prisma.$executeRawUnsafe(`ALTER TABLE "RateLimitBucket_bak" RENAME TO "RateLimitBucket"`);
    console.log("Đã tự khôi phục bảng RateLimitBucket từ bản _bak còn sót của lần chạy bị ngắt.");
  }
}

async function main() {
  assertSafeToRunDestructive();
  await restoreLeftover();
  const key = `test-rlfc-${Date.now().toString(36)}`;
  await prisma.$executeRawUnsafe(`ALTER TABLE "RateLimitBucket" RENAME TO "RateLimitBucket_bak"`);
  let closed: boolean, open: boolean;
  try {
    closed = await rateLimitExceededShared(key, 5, 60000, { failClosed: true });
    open = await rateLimitExceededShared(key, 5, 60000);
  } finally {
    await prisma.$executeRawUnsafe(`ALTER TABLE "RateLimitBucket_bak" RENAME TO "RateLimitBucket"`);
  }
  const restored = await tableExists("RateLimitBucket");
  ok(restored, "F0: bảng RateLimitBucket đã được khôi phục sau mô phỏng");
  ok(closed === true, "F1: DB lỗi + failClosed -> chặn (true)");
  ok(open === false, "F2: DB lỗi + mặc định -> fail-open như cũ (false)");
  const logs = await prisma.apiLog.count({ where: { kind: "rate_limit_shared_error", ref: key } });
  ok(logs >= 1, `F3: có dấu vết rate_limit_shared_error (${logs})`);
  const normal = await rateLimitExceededShared(key, 5, 60000, { failClosed: true });
  ok(normal === false, "F4: DB khoẻ lại -> hoạt động bình thường");
  await prisma.apiLog.deleteMany({ where: { kind: "rate_limit_shared_error", ref: key } });
  await prisma.rateLimitBucket.deleteMany({ where: { key } });
  console.log(fails === 0 ? "ALL PASS" : `${fails} FAIL`);
  process.exit(fails === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
