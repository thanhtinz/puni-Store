import "./test-bootstrap";
/**
 * Kiểm chứng GIÁ MỐC BOOST (Tín lệnh 2026-12-04 14:56): giá Boost
 * TUYẾN TÍNH từ mốc 2 boost — admin chỉ còn cấu hình ĐÚNG 2 giá
 * mốc (2 boost · 1 tháng / 3 tháng) ở /tinklh/sanpham qua
 * savePuniBoostBasePrices; mọi gói 2..200 tự suy (mốc × n/2) và
 * bảng PuniBoostPackage (read-model cho web bán + form staff/
 * admin + tạo đơn) được đồng bộ trong cùng 1 transaction.
 *
 * Ca kiểm:
 *  - Hàm thuần boostPriceFromBase: đúng các mốc neo đã chốt
 *    (15.000/35.000 -> 2/14/24/200 boost) + mốc lẻ vẫn nguyên.
 *  - Tên/thứ tự gói chuẩn khớp bản seed 2026-12-03.
 *  - DB test: lưu giá mốc -> đủ 200 gói, MỌI gói khớp công thức;
 *    đổi mốc -> toàn bộ gói + giá tạo đơn (đọc qua
 *    listPuniBoostPackages) đổi theo ngay, không gói nào giữ
 *    giá cũ; giá mốc đọc lại đúng.
 *  - Validate fail-closed: mốc 0 / âm / NaN bị chặn, DB không đổi.
 * Cuối suite khôi phục mốc gốc 15.000/35.000 cho các suite sau.
 *
 * Chạy trên DB TEST (bootstrap chặn production) qua runner
 * scripts/run-ci-tests.sh.
 */
process.env.PUNI_STORE_DATABASE_URL = process.env.PUNI_STORE_DATABASE_URL || process.env.DATABASE_URL || "";

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};

async function main(): Promise<void> {
  const {
    boostPriceFromBase, boostPackageName, boostPackageSort,
    getPuniBoostBasePrices, savePuniBoostBasePrices, listPuniBoostPackages,
  } = await import("../src/lib/puni-boost");

  /* ---- Hàm thuần: suy giá từ mốc ---- */
  check("mốc 15.000: 2 boost = 15.000", boostPriceFromBase(15000, 2) === 15000);
  check("mốc 15.000: 14 boost = 105.000", boostPriceFromBase(15000, 14) === 105000);
  check("mốc 15.000: 24 boost = 180.000", boostPriceFromBase(15000, 24) === 180000);
  check("mốc 15.000: 200 boost = 1.500.000", boostPriceFromBase(15000, 200) === 1500000);
  check("mốc 35.000: 2 boost = 35.000", boostPriceFromBase(35000, 2) === 35000);
  check("mốc 35.000: 24 boost = 420.000", boostPriceFromBase(35000, 24) === 420000);
  check("mốc 35.000: 200 boost = 3.500.000", boostPriceFromBase(35000, 200) === 3500000);
  check("mốc lẻ 15.001: 2 boost = 15.001, 4 boost = 30.002 (nguyên, không làm tròn)",
    boostPriceFromBase(15001, 2) === 15001 && boostPriceFromBase(15001, 4) === 30002);
  check("tên gói chuẩn", boostPackageName(14, 1) === "14 Boost · 1 tháng" && boostPackageName(2, 3) === "2 Boost · 3 tháng");
  check("thứ tự gói chuẩn 1..200",
    boostPackageSort(2, 1) === 1 && boostPackageSort(200, 1) === 100 &&
    boostPackageSort(2, 3) === 101 && boostPackageSort(200, 3) === 200);

  /* ---- DB: lưu mốc -> đồng bộ toàn bộ bảng gói ---- */
  const r1 = await savePuniBoostBasePrices({ base1m: 15000, base3m: 35000 });
  check("lưu mốc gốc: đồng bộ đủ 200 gói", r1.packages === 200, `packages=${r1.packages}`);
  const all1 = await listPuniBoostPackages(false);
  check("bảng gói có đúng 200 gói", all1.length === 200, `count=${all1.length}`);
  check("mọi gói khớp công thức mốc 15.000/35.000",
    all1.every((p) => p.priceVnd === boostPriceFromBase(p.months === 1 ? 15000 : 35000, p.boosts)));
  const got1 = await getPuniBoostBasePrices();
  check("đọc lại giá mốc = 15.000/35.000", got1.base1m === 15000 && got1.base3m === 35000);

  /* ---- Đổi mốc -> mọi gói đổi theo ngay ---- */
  const r2 = await savePuniBoostBasePrices({ base1m: 21000, base3m: 39000 });
  check("đổi mốc: đồng bộ lại đủ 200 gói", r2.packages === 200);
  const all2 = await listPuniBoostPackages(true);
  check("sau đổi mốc: mọi gói khớp mốc mới 21.000/39.000, không gói nào giữ giá cũ",
    all2.length === 200 && all2.every((p) => p.priceVnd === boostPriceFromBase(p.months === 1 ? 21000 : 39000, p.boosts)));
  const spot = (months: number, boosts: number) => all2.find((p) => p.months === months && p.boosts === boosts)?.priceVnd;
  check("điểm neo sau đổi mốc: 2 boost 1 tháng = 21.000", spot(1, 2) === 21000);
  check("điểm neo sau đổi mốc: 14 boost 1 tháng = 147.000", spot(1, 14) === 147000);
  check("điểm neo sau đổi mốc: 200 boost 3 tháng = 3.900.000", spot(3, 200) === 3900000);
  const got2 = await getPuniBoostBasePrices();
  check("đọc lại giá mốc = 21.000/39.000", got2.base1m === 21000 && got2.base3m === 39000);

  /* ---- Validate fail-closed ---- */
  let blocked = 0;
  for (const bad of [{ base1m: 0, base3m: 35000 }, { base1m: 15000, base3m: -1 }, { base1m: NaN, base3m: 35000 }]) {
    try { await savePuniBoostBasePrices(bad); } catch { blocked++; }
  }
  check("mốc 0 / âm / NaN đều bị chặn", blocked === 3, `blocked=${blocked}`);
  const got3 = await getPuniBoostBasePrices();
  check("sau các lần lưu hỏng: giá mốc không đổi (21.000/39.000)", got3.base1m === 21000 && got3.base3m === 39000);

  /* ---- Khôi phục mốc gốc cho các suite sau ---- */
  await savePuniBoostBasePrices({ base1m: 15000, base3m: 35000 });
  const got4 = await getPuniBoostBasePrices();
  check("đã khôi phục mốc gốc 15.000/35.000", got4.base1m === 15000 && got4.base3m === 35000);

  console.log(`\n== test-boost-base-prices: ${pass} PASS / ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error("SUITE CRASH:", e);
  process.exit(1);
});
