// Boost worker Puni Store: `npm run worker:boost`
// ĐỢT 1 (nền): worker chỉ khởi động + kiểm tra an toàn, CHƯA nhận/thực thi BoostJob.
// - Thiếu DATABASE_URL -> báo rõ, thoát 0.
// - BOOST_WORKER_ENABLED != true -> báo rõ, thoát 0.
// - Bật thật: vòng lặp chỉ ĐẾM job QUEUED và ghi log (không đổi trạng thái job),
//   để kiểm chứng kết nối DB trước khi viết executor boost ở đợt sau.
import "../lib/tz";
import { getConfig } from "../lib/env";
import { disconnectPrisma, requirePrisma } from "../lib/db";
import { error, log } from "../lib/logger";

const POLL_MS = 15_000;

async function main(): Promise<void> {
  const cfg = getConfig();

  if (!cfg.databaseUrl) {
    log("boost-worker", "DATABASE_URL chưa cấu hình trong .env — worker chưa chạy.");
    return;
  }
  if (!cfg.boostWorkerEnabled) {
    log("boost-worker", "BOOST_WORKER_ENABLED chưa bật (đợt nền) — worker không nhận job. Đặt BOOST_WORKER_ENABLED=true trong .env khi executor boost sẵn sàng.");
    return;
  }

  const db = requirePrisma();
  log("boost-worker", "Đã bật ở chế độ quan sát: chỉ đếm BoostJob QUEUED, chưa thực thi job nào.");

  let stopping = false;
  const stop = (sig: string) => {
    log("boost-worker", `Nhận ${sig} — dừng worker.`);
    stopping = true;
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  while (!stopping) {
    try {
      const queued = await db.boostJob.count({ where: { status: "QUEUED" } });
      log("boost-worker", `BoostJob đang chờ: ${queued}`);
    } catch (err) {
      error("boost-worker", "Không đọc được BoostJob — kiểm tra DATABASE_URL/DB riêng của Puni Store", err);
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }

  await disconnectPrisma();
}

void main();
