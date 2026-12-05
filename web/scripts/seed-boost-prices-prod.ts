/**
 * SEED GIÁ GÓI BOOST VÀO PRODUCTION (Tín lệnh 2026-12-02 06:52 EST).
 *
 * Bảng giá token 1 THÁNG (mỗi token = 2 boost; gốc 2 boost = 15.000đ
 * → 7.500đ/boost; gói lớn trừ dần 2–5k vào tổng):
 *   2 boost = 15.000 · 8 boost = 58.000 (60.000−2.000)
 *   14 boost = 102.000 (105.000−3.000) · 20 boost = 146.000 (150.000−4.000)
 *   24 boost = 175.000 (180.000−5.000)
 *
 * Ghi QUA ĐÚNG ĐƯỜNG CỦA HỆ: savePuniBoostPackage (lib puni-boost —
 * cùng hàm server action /tinklh/nguoncungcap dùng). Idempotent:
 * đã có gói cùng (months=1, boosts) thì CẬP NHẬT giá/tên/sort/active,
 * trùng thừa thì tắt active bản trùng; chưa có thì tạo mới.
 *
 * CHẠY TRÊN VPS (production): cd /opt/smmv2 && npx tsx scripts/seed-boost-prices-prod.ts
 * KHÔNG import test-bootstrap (file này CỐ Ý ghi production theo lệnh chủ shop;
 * vẫn tự kiểm tên DB đích = "smmv2" trước khi ghi, sai là dừng).
 */
import fs from "fs";
import path from "path";

// Nạp .env vào process.env TRƯỚC khi import src/lib/* (PrismaClient tạo lúc import).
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
  console.error("DB đích KHÔNG phải production (smmv2) — DỪNG, không ghi gì.");
  process.exit(1);
}

const TABLE = [
  { boosts: 2, priceVnd: 15000, sort: 1 },
  { boosts: 8, priceVnd: 58000, sort: 2 },
  { boosts: 14, priceVnd: 102000, sort: 3 },
  { boosts: 20, priceVnd: 146000, sort: 4 },
  { boosts: 24, priceVnd: 175000, sort: 5 },
];

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { savePuniBoostPackage, listPuniBoostPackages } = await import("../src/lib/puni-boost");

  const before = await listPuniBoostPackages(false);
  console.log("TRƯỚC:", JSON.stringify(before));

  for (const t of TABLE) {
    const name = `${t.boosts} Boost · 1 tháng`;
    const matches = before
      .filter((r) => r.months === 1 && r.boosts === t.boosts)
      .sort((a, b) => a.id - b.id);
    if (matches.length === 0) {
      const { id } = await savePuniBoostPackage({
        name, boosts: t.boosts, months: 1, priceVnd: t.priceVnd, active: true, sort: t.sort,
      });
      console.log(`CREATE id=${id} "${name}" = ${t.priceVnd}đ`);
    } else {
      const [first, ...rest] = matches;
      await savePuniBoostPackage({
        id: first.id, name, boosts: t.boosts, months: 1, priceVnd: t.priceVnd, active: true, sort: t.sort,
      });
      console.log(`UPDATE id=${first.id} "${name}" = ${t.priceVnd}đ`);
      for (const extra of rest) {
        await prisma.puniBoostPackage.update({ where: { id: extra.id }, data: { active: false } });
        console.log(`DEACTIVATE-DUP id=${extra.id} (gói trùng ${t.boosts} boost/1 tháng — đã tắt để shop không hiện trùng)`);
      }
    }
  }

  const afterAll = await listPuniBoostPackages(false);
  console.log("SAU (toàn bộ):", JSON.stringify(afterAll));
  const afterActive = await listPuniBoostPackages(true);
  console.log("SAU (active — đúng thứ API catalog shop trả):", JSON.stringify(afterActive));
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
