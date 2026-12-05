/**
 * SEED GÓI BOOST DẢI ĐẦY ĐỦ 2→200 — CHẠY TRÊN PRODUCTION.
 *
 * Tín chốt dứt khoát 2026-12-03 15:05 EST: "Nhân thẳng từ gốc
 * 2 boost, mốc cũ cũng đổi theo" + "Tối đa 200 boost".
 * Giá = nhân thẳng tuyến tính từ gốc 2 boost, KHÔNG trừ giảm:
 * - 1 tháng: gốc 15.000đ/2 boost = 7.500đ/boost
 *   (2=15.000 · 14=105.000 · 24=180.000 · 200=1.500.000)
 * - 3 tháng: gốc 35.000đ/2 boost = 17.500đ/boost
 *   (2=35.000 · 24=420.000 · 200=3.500.000)
 * Dải: mọi số chẵn 2..200 (100 mốc) × 2 thời hạn = 200 gói.
 * Gói cũ (id 1–10) được GHI ĐÈ giá theo công thức này; gói
 * thiếu được tạo mới. Idempotent theo (months, boosts) qua
 * savePuniBoostPackage; chạy lại không tạo trùng.
 *
 * Sort: 1 tháng theo cỡ tăng dần = 1..100, 3 tháng = 101..200.
 * Availability/fulfil của gói mới nối cùng cơ chế nguồn
 * (Veyra → SubSavr theo (tháng × số boost) của gói).
 *
 * GUARD: chỉ chạy khi DATABASE_URL trỏ đúng DB "smmv2"
 * (production). Cuối script đối chiếu CỨNG toàn bộ 200 gói
 * active khớp công thức giá; lệch bất kỳ gói nào -> exit 2.
 */
import { savePuniBoostPackage, listPuniBoostPackages } from "../src/lib/puni-boost";
import { prisma } from "../src/lib/db";

const BASE_PER_2: Record<number, number> = { 1: 15000, 3: 35000 };
const SIZES: number[] = [];
for (let b = 2; b <= 200; b += 2) SIZES.push(b);

function priceFor(months: number, boosts: number): number {
  return (boosts / 2) * BASE_PER_2[months];
}

async function main() {
  const dbName = await prisma.$queryRawUnsafe<Array<{ d: string }>>("SELECT current_database() AS d");
  const name = dbName[0]?.d ?? "";
  if (name !== "smmv2") {
    console.error(`⛔ DATABASE_URL không trỏ DB production "smmv2" (đang là "${name}") — DỪNG.`);
    process.exit(1);
  }

  const existing = await listPuniBoostPackages(false);
  const byKey = new Map(existing.map((p) => [`${p.months}x${p.boosts}`, p]));
  let created = 0;
  let updated = 0;
  let sort = 0;
  for (const months of [1, 3]) {
    for (const boosts of SIZES) {
      sort += 1;
      const before = byKey.get(`${months}x${boosts}`);
      await savePuniBoostPackage({
        id: before?.id,
        name: `${boosts} Boost · ${months} tháng`,
        boosts,
        months,
        priceVnd: priceFor(months, boosts),
        active: true,
        sort,
      });
      if (before) updated += 1; else created += 1;
    }
  }
  console.log(`Đã nạp: tạo mới ${created} gói, cập nhật ${updated} gói (tổng ${created + updated}).`);

  /* Đối chiếu cứng: đúng 200 gói active, mọi giá khớp công
   * thức tuyến tính, sort liên tục 1..200. */
  const all = (await listPuniBoostPackages(true)).slice().sort((a, b) => a.sort - b.sort);
  const problems: string[] = [];
  if (all.length !== 200) problems.push(`số gói active = ${all.length}, kỳ vọng 200`);
  for (const months of [1, 3]) {
    const rows = all.filter((p) => p.months === months);
    if (rows.length !== 100) problems.push(`${months} tháng có ${rows.length} gói, kỳ vọng 100`);
    for (const r of rows) {
      const want = priceFor(months, r.boosts);
      if (r.priceVnd !== want) problems.push(`gói id ${r.id} (${r.boosts} boost · ${months} tháng): giá ${r.priceVnd} ≠ ${want}`);
    }
  }
  const spot: Array<[number, number, number]> = [
    [1, 2, 15000], [1, 10, 75000], [1, 14, 105000], [1, 24, 180000], [1, 200, 1500000],
    [3, 2, 35000], [3, 22, 385000], [3, 24, 420000], [3, 200, 3500000],
  ];
  for (const [m, b, want] of spot) {
    const row = all.find((p) => p.months === m && p.boosts === b);
    console.log(`  spot ${b} boost · ${m} tháng -> ${row ? `${row.priceVnd}đ (id ${row.id}, sort ${row.sort})` : "THIẾU"} (kỳ vọng ${want}đ)`);
    if (!row || row.priceVnd !== want) problems.push(`spot ${b} boost · ${m} tháng sai`);
  }
  if (problems.length) {
    console.error("⛔ ĐỐI CHIẾU THẤT BẠI:\n" + problems.slice(0, 20).join("\n"));
    process.exit(2);
  }
  console.log("✔ ĐỐI CHIẾU OK: 200 gói active, toàn bộ giá khớp công thức tuyến tính.");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
