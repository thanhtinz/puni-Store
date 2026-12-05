/**
 * SEED GIÁ GÓI BOOST 3 THÁNG VÀO PRODUCTION (Tín lệnh 2026-12-02
 * 20:56 EST — bộ gói 3 tháng cho cùng các mốc boost của bộ 1 tháng).
 *
 * Neo: 2 boost 3 tháng = 35.000đ → đơn giá neo 17.500đ/boost;
 * các gói lớn áp ĐÚNG quy tắc giảm của bộ 1 tháng (trừ dần vào
 * tổng tuyến tính): 8 trừ 2.000 · 14 trừ 3.000 · 20 trừ 4.000 ·
 * 24 trừ 5.000:
 *   2 = 35.000 · 8 = 138.000 · 14 = 242.000 · 20 = 346.000 · 24 = 415.000
 *
 * Ghi QUA ĐÚNG ĐƯỜNG CỦA HỆ: savePuniBoostPackage (cùng hàm server
 * action /tinklh dùng). Idempotent theo (months=3, boosts).
 *
 * CHẠY TRÊN VPS (production): cd /opt/smmv2 && npx tsx scripts/seed-boost-3month-prod.ts
 * Tự kiểm tên DB đích = "smmv2" trước khi ghi, sai là dừng.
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

/** sort nối tiếp sau bộ 1 tháng (sort 1–5) để shop xếp 1 tháng trước. */
const TABLE = [
  { boosts: 2, priceVnd: 35000, sort: 6 },
  { boosts: 8, priceVnd: 138000, sort: 7 },
  { boosts: 14, priceVnd: 242000, sort: 8 },
  { boosts: 20, priceVnd: 346000, sort: 9 },
  { boosts: 24, priceVnd: 415000, sort: 10 },
];

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { savePuniBoostPackage, listPuniBoostPackages } = await import("../src/lib/puni-boost");

  const before = await listPuniBoostPackages(false);
  console.log("TRƯỚC:", JSON.stringify(before));

  for (const t of TABLE) {
    const name = `${t.boosts} Boost · 3 tháng`;
    const matches = before
      .filter((r) => r.months === 3 && r.boosts === t.boosts)
      .sort((a, b) => a.id - b.id);
    if (matches.length === 0) {
      const { id } = await savePuniBoostPackage({
        name, boosts: t.boosts, months: 3, priceVnd: t.priceVnd, active: true, sort: t.sort,
      });
      console.log(`CREATE id=${id} "${name}" = ${t.priceVnd}đ`);
    } else {
      const [first, ...rest] = matches;
      await savePuniBoostPackage({
        id: first.id, name, boosts: t.boosts, months: 3, priceVnd: t.priceVnd, active: true, sort: t.sort,
      });
      console.log(`UPDATE id=${first.id} "${name}" = ${t.priceVnd}đ`);
      for (const extra of rest) {
        await prisma.puniBoostPackage.update({ where: { id: extra.id }, data: { active: false } });
        console.log(`DEACTIVATE-DUP id=${extra.id} (gói trùng ${t.boosts} boost/3 tháng — đã tắt để shop không hiện trùng)`);
      }
    }
  }

  const afterAll = await listPuniBoostPackages(false);
  console.log("SAU (toàn bộ):", JSON.stringify(afterAll));
  const afterActive = await listPuniBoostPackages(true);
  console.log("SAU (active — đúng thứ API catalog shop trả):", JSON.stringify(afterActive));

  /* Đối chiếu cứng với bảng giá Tín chốt — sai là báo lỗi rõ. */
  const expect: Record<number, number> = { 2: 35000, 8: 138000, 14: 242000, 20: 346000, 24: 415000 };
  const bad = afterActive.filter((r) => r.months === 3 && expect[r.boosts] !== r.priceVnd);
  const count3 = afterActive.filter((r) => r.months === 3).length;
  if (bad.length > 0 || count3 !== 5) {
    console.error(`ĐỐI CHIẾU THẤT BẠI: gói 3 tháng active=${count3}, lệch giá:`, JSON.stringify(bad));
    process.exit(2);
  }
  console.log("ĐỐI CHIẾU OK: đủ 5 gói 3 tháng active, giá khớp bảng Tín chốt.");
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
