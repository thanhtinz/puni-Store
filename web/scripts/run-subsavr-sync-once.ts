/**
 * Chạy THẬT một phiên đồng bộ SubSavr CÓ TIẾN TRÌNH từ dòng lệnh
 * (đúng lõi beginActivitySubsavrSync/runActivitySubsavrSync mà
 * nút "Đồng bộ ngay" ở /tinklh/nguoncungcap dùng) và IN các mốc
 * tiến trình (giai đoạn + processed/total + %) mỗi 2 giây cho
 * tới khi xong/lỗi. Dùng kiểm chứng thanh tiến trình trên
 * production. Actor audit ghi rõ "ops-script".
 *   npx tsx scripts/run-subsavr-sync-once.ts
 */
import { beginActivitySubsavrSync, runActivitySubsavrSync, type ActivityAdmin } from "../src/lib/activity-admin";
import { getSyncProgress, syncPercent } from "../src/lib/subsavr-progress";
import { prisma } from "../src/lib/db";

async function main() {
  const admin: ActivityAdmin = { discordId: "ops-script", username: "ops-script", isSuper: true };
  const begin = await beginActivitySubsavrSync(admin);
  if (!begin.ok) {
    console.error(`Không bắt đầu được: ${begin.error}`);
    process.exit(1);
  }
  console.log(`SYNC started providerId=${begin.data.providerId}`);
  void runActivitySubsavrSync(admin, begin.data.providerId);
  let lastLine = "";
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    const p = await getSyncProgress();
    if (!p) {
      console.log("Không đọc được tiến trình — dừng.");
      break;
    }
    const pct = syncPercent(p);
    const line = `[${new Date().toLocaleTimeString("vi-VN")}] state=${p.state} stage=${p.stage || "—"} processed=${p.processed} total=${p.total ?? "?"} pct=${pct ?? "—"}`;
    if (line !== lastLine) {
      console.log(line);
      lastLine = line;
    }
    if (p.state === "done") {
      console.log(`DONE: ${JSON.stringify(p.result)}`);
      break;
    }
    if (p.state === "error") {
      console.log(`ERROR: ${p.error}`);
      process.exitCode = 1;
      break;
    }
  }
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
