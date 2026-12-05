/**
 * ĐỒNG BỘ GIÁ MỐC BOOST — CHẠY TRÊN PRODUCTION (Tín lệnh
 * 2026-12-04 14:56).
 *
 * Việc làm (idempotent, chạy lại vô hại):
 *  1. Đọc giá mốc hiện hành TỪ BẢNG GÓI (giá gói 2 boost của
 *     1 tháng / 3 tháng — trạng thái production trước khi có
 *     Setting giá mốc).
 *  2. Ghi 2 Setting giá mốc + đồng bộ lại toàn bộ 200 gói qua
 *     savePuniBoostBasePrices. Với giá production hiện hành
 *     (15.000/35.000, đã đối chiếu tuyến tính 100%) bước này là
 *     IDENTITY — checksum bảng gói trước/sau phải y hệt.
 *  3. Đối chiếu cứng sau đồng bộ: đúng 200 gói, 0 gói lệch
 *     công thức; in checksum trước/sau để so bằng mắt.
 *
 * GUARD: chỉ chạy khi DATABASE_URL trỏ đúng DB "smmv2"
 * (production) — sai DB là dừng ngay, không ghi gì.
 */
import * as crypto from "crypto";
import { getPuniBoostBasePrices, listPuniBoostPackages, savePuniBoostBasePrices } from "../src/lib/puni-boost";
import { prisma } from "../src/lib/db";

function checksum(rows: { months: number; boosts: number; priceVnd: number; active: boolean }[]): string {
  const s = rows
    .slice()
    .sort((a, b) => a.months - b.months || a.boosts - b.boosts)
    .map((r) => `${r.months}-${r.boosts}-${r.priceVnd}-${r.active}`)
    .join(",");
  return crypto.createHash("md5").update(s).digest("hex");
}

async function main() {
  const dbName = await prisma.$queryRawUnsafe<Array<{ d: string }>>("SELECT current_database() AS d");
  const name = dbName[0]?.d ?? "";
  if (name !== "smmv2") {
    console.error(`⛔ DATABASE_URL không trỏ DB production "smmv2" (đang là "${name}") — DỪNG.`);
    process.exit(1);
  }

  const before = await listPuniBoostPackages(false);
  const beforeSum = checksum(before);
  const anchor1 = before.find((p) => p.months === 1 && p.boosts === 2);
  const anchor3 = before.find((p) => p.months === 3 && p.boosts === 2);
  if (!anchor1 || !anchor3) {
    console.error("⛔ Không tìm thấy gói mốc 2 boost (1 tháng/3 tháng) trong bảng — DỪNG, không ghi gì.");
    process.exit(1);
  }
  console.log(`Trước: ${before.length} gói, checksum=${beforeSum}, mốc đọc từ bảng: 1 tháng=${anchor1.priceVnd}, 3 tháng=${anchor3.priceVnd}`);

  const r = await savePuniBoostBasePrices({ base1m: anchor1.priceVnd, base3m: anchor3.priceVnd });
  console.log(`Đã ghi Setting giá mốc + đồng bộ ${r.packages} gói.`);

  const after = await listPuniBoostPackages(false);
  const afterSum = checksum(after);
  const base = await getPuniBoostBasePrices();
  const mismatches = after.filter(
    (p) => p.priceVnd !== (p.months === 1 ? base.base1m : base.base3m) * (p.boosts / 2),
  );
  console.log(`Sau: ${after.length} gói, checksum=${afterSum}, giá mốc đọc lại: 1 tháng=${base.base1m}, 3 tháng=${base.base3m}, gói lệch công thức=${mismatches.length}`);
  if (after.length !== 200 || mismatches.length > 0) {
    console.error("⛔ Đối chiếu sau đồng bộ KHÔNG đạt (số gói/lệch công thức) — kiểm tra ngay.");
    process.exit(2);
  }
  console.log(beforeSum === afterSum
    ? "✅ Checksum trước/sau GIỐNG HỆT — giá bán không đổi một đồng."
    : "⚠️ Checksum KHÁC trước (chỉ chấp nhận được nếu giá mốc chủ động đổi — lần chạy đầu phải giống hệt).");
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("CRASH:", e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
