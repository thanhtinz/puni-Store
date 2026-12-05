/**
 * LÀM MỚI TRẠNG THÁI STOCK BOOST 2 NGUỒN TRÊN PRODUCTION
 * (Tín lệnh 2026-12-02 20:56 — bootstrap trạng thái "tạm hết
 * hàng" sau khi dựng cơ chế failover Veyra + SubSavr).
 *
 * Chạy refreshBoostStock({ force: true }) của lib boost-stock:
 * - Veyra: trạng thái học từ fulfil thật; "out" quá 30 phút thì
 *   lùi về "unknown" ở lượt refresh này (KHÔNG mua thử nữa — kho
 *   token đã bỏ 2026-12-02 21:31, mua thử là kẹt tiền).
 * - SubSavr: đọc catalogue + số dư thật (không tốn tiền).
 * Sau đó in trạng thái từng nguồn/duration + availability tổng
 * hợp cho gói nhỏ nhất (2 boost) của 1 tháng và 3 tháng.
 *
 * CHẠY TRÊN VPS: cd /opt/smmv2 && npx tsx scripts/refresh-boost-stock-prod.ts
 * Tự kiểm tên DB đích = "smmv2" trước khi chạy, sai là dừng.
 */
import fs from "fs";
import path from "path";

const envPath = path.resolve(process.cwd(), ".env");
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const mm = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (!mm) continue;
  let v = mm[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (process.env[mm[1]] === undefined) process.env[mm[1]] = v;
}
const dbUrl = process.env.DATABASE_URL || "";
let dbName = "?";
try { dbName = new URL(dbUrl).pathname.replace(/^\//, ""); } catch { /* giữ "?" */ }
console.log("DB đích:", dbName);
if (dbName !== "smmv2") {
  console.error("DB đích KHÔNG phải production (smmv2) — DỪNG.");
  process.exit(1);
}

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { refreshBoostStock, getBoostAvailability } = await import("../src/lib/boost-stock");

  const state = await refreshBoostStock({ force: true });
  console.log("TRẠNG THÁI NGUỒN:", JSON.stringify(state, null, 2));
  for (const months of [1, 3] as const) {
    const a = await getBoostAvailability(months, 2);
    console.log(`AVAILABILITY ${months} tháng (gói 2 boost):`, JSON.stringify(a));
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
