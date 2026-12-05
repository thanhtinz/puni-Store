import "./test-bootstrap";
/**
 * Kiểm chứng Quản lý tiền tệ TRUNG TÂM (lib/rates.ts) — khôi phục + gom
 * tỉ giá 2026-11-22:
 *  (1) fxDepositRate: chế độ tay -> dùng đúng số nhập, không trừ biên;
 *      chế độ auto -> trừ biên an toàn (mặc định 1%); khoá tay -> auto
 *      không ghi đè; USDT chưa đặt tay -> theo USD.
 *  (2) fetchMarketRates: Frankfurter v2 (chính) suy VNĐ/USD đúng công
 *      thức; nguồn chính chết -> dự phòng open.er-api; cả hai chết -> lỗi.
 *  (3) Tích hợp DB: saveFxSettingsForm ghi fx_manual_* + đồng bộ key
 *      hiệu lực; fx_new_* bị BỎ QUA (chỉ còn USD + USDT); applyMarketRates
 *      (force, nguồn mock) ghi fx_auto_* nhưng KHÔNG đổi tỉ giá đang dùng
 *      của đồng khoá tay; bỏ khoá -> theo auto; nguồn chết ->
 *      rates_auto_error có lỗi và tỉ giá cũ giữ nguyên; auto tắt -> bỏ qua.
 *  (4) PHẦN A (sự cố lưu tỉ giá 2026-11-22): parseVndRateInput chấp nhận
 *      "25974" / "25.974" / "25,974" -> 25974; sai định dạng -> null;
 *      vòng lưu form "25.974" -> DB fx_manual_usd = "25974" + usd_rate
 *      hiệu lực = 25974; form sai định dạng -> NÉM LỖI và không lưu gì.
 *  (6) Đường đọc tỉ giá cũ ĐÃ CHẾT: các file tiêu thụ + form không còn
 *      đọc/ghi trực tiếp sepay_usd_vnd_rate / discord_pay_usd_vnd_rate /
 *      Provider.exchangeRate (grep trên mã nguồn).
 * Chạy: DATABASE_URL=postgresql://postgres@127.0.0.1:5433/smmv2_test npx tsx scripts/test-rates.ts
 * (DB thử phải đã `prisma db push` — chỉ cần bảng Setting cho phần DB.)
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import {
  fxCodesFromSettings, manualRateFor, fxMode, fxMarginPercent, fxDepositRate,
  usdtDepositRate, fetchMarketRates, applyMarketRates, saveFxSettingsForm,
  parseVndRateInput, vndPerUsd,
} from "../src/lib/rates";
let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); } else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); } };

const FX_KEYS = ["fx_manual_usd", "fx_manual_usdt", "fx_auto_usd", "fx_auto_usdt", "fx_lock_usd", "fx_lock_usdt", "fx_usdt_synced", "fx_safety_margin_percent", "usd_rate", "usdt_rate", "rates_auto_enabled", "rates_auto_source", "rates_auto_error", "rates_auto_updated_at", "fx_auto_at_usd", "fx_auto_at_usdt"];

async function main() {
  /* ---------- (1) Logic thuần: biên an toàn + chế độ ---------- */
  const manualOnly: Record<string, string> = { usd_rate: "25000", fx_manual_usd: "25000", rates_auto_enabled: "0", fx_safety_margin_percent: "1" };
  const dManual = fxDepositRate(manualOnly, "USD");
  check("(1a) tay thuần: rate = đúng số nhập, không trừ biên", dManual.rate === 25000 && dManual.marginApplied === false, `rate=${dManual.rate}`);
  check("(1a2) vndPerUsd đọc tỉ giá đang dùng", vndPerUsd(manualOnly) === 25000 && vndPerUsd({}) === 0);

  const autoOn: Record<string, string> = { usd_rate: "25000", fx_auto_usd: "26000", rates_auto_enabled: "1", fx_safety_margin_percent: "1" };
  check("(1b) auto bật + có số auto -> fxMode = auto", fxMode(autoOn, "USD") === "auto");
  const dAuto = fxDepositRate(autoOn, "USD");
  check("(1c) auto: rate = 26000 x (1 - 1%) = 25740", dAuto.rate === 25740 && dAuto.marginApplied === true && dAuto.marginPercent === 1, `rate=${dAuto.rate}`);

  const locked: Record<string, string> = { ...autoOn, fx_manual_usd: "25000", fx_lock_usd: "1" };
  check("(1d) khoá tay: fxMode = manual dù auto bật", fxMode(locked, "USD") === "manual");
  const dLocked = fxDepositRate(locked, "USD");
  check("(1e) khoá tay: rate = 25000, không trừ biên", dLocked.rate === 25000 && dLocked.marginApplied === false, `rate=${dLocked.rate}`);

  const margin2: Record<string, string> = { ...autoOn, fx_safety_margin_percent: "2" };
  check("(1f) biên 2%: rate = 26000 x 0.98 = 25480", fxDepositRate(margin2, "USD").rate === 25480);
  check("(1g) biên trống -> mặc định 1; biên 0 -> 0", fxMarginPercent({}) === 1 && fxMarginPercent({ fx_safety_margin_percent: "0" }) === 0);
  check("(1h) USDT chưa đặt tay -> theo tỉ giá nạp USD", usdtDepositRate(autoOn).rate === dAuto.rate && manualRateFor(autoOn, "USDT") === 0);

  /* ---------- (2) fetchMarketRates qua server mock ---------- */
  const frank = createServer((req, res) => {
    if (req.url?.includes("dead")) { res.writeHead(500); res.end("x"); return; }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify([{ quote: "VND", rate: 26000 }, { quote: "EUR", rate: 0.92 }]));
  });
  const erapi = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ result: "success", rates: { VND: 26100, EUR: 0.93 } }));
  });
  await new Promise<void>((r) => frank.listen(0, "127.0.0.1", r));
  await new Promise<void>((r) => erapi.listen(0, "127.0.0.1", r));
  const frankUrl = `http://127.0.0.1:${(frank.address() as any).port}/v2/rates`;
  const frankDeadUrl = `http://127.0.0.1:${(frank.address() as any).port}/dead`;
  const erapiUrl = `http://127.0.0.1:${(erapi.address() as any).port}/v6/latest/USD`;

  const f1 = await fetchMarketRates({ primaryUrl: frankUrl, fallbackUrl: erapiUrl });
  check("(2a) Frankfurter: USD = 26000 (đúng quote VND)", f1.rates.USD === 26000 && f1.sourceKind === "primary", `USD=${f1.rates.USD}`);
  check("(2b) chỉ quản USD (USDT bám USD): kết quả chỉ có USD", Object.keys(f1.rates).join(",") === "USD", `keys=${Object.keys(f1.rates).join(",")}`);
  const f2 = await fetchMarketRates({ primaryUrl: frankDeadUrl, fallbackUrl: erapiUrl });
  check("(2c) chính chết -> dự phòng er-api, USD = 26100", f2.rates.USD === 26100 && f2.sourceKind === "fallback", `USD=${f2.rates.USD}`);
  let bothDeadThrew = false;
  try { await fetchMarketRates({ primaryUrl: "http://127.0.0.1:1/x", fallbackUrl: "http://127.0.0.1:1/y" }); } catch { bothDeadThrew = true; }
  check("(2d) cả hai nguồn chết -> ném lỗi", bothDeadThrew);
  frank.close(); erapi.close();

  /* ---------- (4a) Parser định dạng VN (thuần) ---------- */
  check("(4a) '25974' -> 25974", parseVndRateInput("25974") === 25974);
  check("(4b) '25.974' -> 25974 (chấm = phân cách nghìn)", parseVndRateInput("25.974") === 25974);
  check("(4c) '25,974' -> 25974 (phẩy = phân cách nghìn)", parseVndRateInput("25,974") === 25974);
  check("(4d) '1.234.567' -> 1234567; có khoảng trắng vẫn đọc", parseVndRateInput("1.234.567") === 1234567 && parseVndRateInput(" 26 000 ") === 26000);
  check("(4e) sai định dạng -> null", parseVndRateInput("abc") === null && parseVndRateInput("25.97.4") === null && parseVndRateInput("") === null && parseVndRateInput("0") === null && parseVndRateInput("-5") === null);

  /* ---------- (6) Đường cũ đã chết (grep mã nguồn) ---------- */
  const OLD_KEYS = /sepay_usd_vnd_rate|discord_pay_usd_vnd_rate|telegram_pay_usd_vnd_rate/;
  const consumerFiles = [
    "src/lib/sepay.ts", "src/lib/sepay-process.ts", "src/lib/discord-money.ts",
    "src/lib/lang-server.ts", "src/lib/purchase.ts", "src/lib/mcp-server.ts",
    "src/app/dashboard/nap-tien/page.tsx",
  ];
  for (const f of consumerFiles) {
    check(`(6) ${f} không còn đọc khoá tỉ giá cũ`, !OLD_KEYS.test(readFileSync(f, "utf8")));
  }
  check("(6) trang Cấu hình nạp tiền không còn ô tỉ giá SePay", !readFileSync("src/app/admin/cau-hinh-nap-tien/page.tsx", "utf8").includes('name="sepay_usd_vnd_rate"'));
  check("(6) dashboard Cổng thanh toán không còn ô tỉ giá Discord", !readFileSync("src/app/d/(dash)/gateway/page.tsx", "utf8").includes("discord_pay_usd_vnd_rate"));
  check("(6) action dashboard không còn ghi tỉ giá Discord", !readFileSync("src/app/d/(dash)/infra/actions.ts", "utf8").includes("discord_pay_usd_vnd_rate"));
  check("(6) action admin Discord không còn ghi tỉ giá Discord", !readFileSync("src/app/actions/discord.ts", "utf8").includes("discord_pay_usd_vnd_rate"));
  check("(6) form nhà cung cấp không còn ô exchangeRate", !readFileSync("src/components/admin-catalog.tsx", "utf8").includes('name="exchangeRate"'));

  /* ---------- (3)+(4b) Tích hợp DB: form + apply + vòng lưu 25.974 ---------- */
  const prior = await prisma.setting.findMany({ where: { key: { in: FX_KEYS } } });
  try {
    await prisma.setting.deleteMany({ where: { key: { in: FX_KEYS } } });

    const fd = new FormData();
    fd.set("rates_form_full", "1");
    fd.set("fx_codes", "USD,USDT");
    fd.set("fx_manual_USD", "25500");
    fd.set("fx_lock_USD", "1");
    fd.set("fx_manual_USDT", "");
    fd.set("fx_safety_margin_percent", "1");
    fd.set("fx_new_code", "GBP");
    fd.set("fx_new_rate", "32000");
    await saveFxSettingsForm(fd);
    let s = await getSettings();
    check("(3a) form: fx_manual_usd = 25500 + khoá tay = 1", s.fx_manual_usd === "25500" && s.fx_lock_usd === "1", `manual=${s.fx_manual_usd} lock=${s.fx_lock_usd}`);
    check("(3b) form: key hiệu lực usd_rate đồng bộ = 25500", s.usd_rate === "25500", `usd_rate=${s.usd_rate}`);
    check("(3c) fx_new_* bị bỏ qua: danh sách vẫn USD,USDT và không có rate_gbp", fxCodesFromSettings(s).join(",") === "USD,USDT" && !s.rate_gbp, `codes=${fxCodesFromSettings(s).join(",")}`);

    await setSetting("rates_auto_enabled", "1");
    const frank2 = createServer((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify([{ quote: "VND", rate: 26200 }, { quote: "EUR", rate: 0.92 }]));
    });
    await new Promise<void>((r) => frank2.listen(0, "127.0.0.1", r));
    const frank2Url = `http://127.0.0.1:${(frank2.address() as any).port}/v2/rates`;
    const applied = await applyMarketRates({ force: true, primaryUrl: frank2Url, fallbackUrl: "http://127.0.0.1:1/y" });
    s = await getSettings();
    check("(3d) apply: fx_auto_usd = 26200 + nguồn đã ghi", s.fx_auto_usd === "26200" && !!s.rates_auto_source && applied.updated.includes("USD"), `auto=${s.fx_auto_usd}`);
    check("(3e) khoá tay: usd_rate ĐANG DÙNG vẫn 25500 (auto không ghi đè)", s.usd_rate === "25500", `usd_rate=${s.usd_rate}`);

    await setSetting("fx_lock_usd", "0");
    await applyMarketRates({ force: true, primaryUrl: frank2Url, fallbackUrl: "http://127.0.0.1:1/y" });
    s = await getSettings();
    check("(3f) bỏ khoá + auto bật: usd_rate đang dùng = 26200 (theo auto)", s.usd_rate === "26200", `usd_rate=${s.usd_rate}`);
    frank2.close();

    let deadThrew = false;
    try { await applyMarketRates({ force: true, primaryUrl: "http://127.0.0.1:1/x", fallbackUrl: "http://127.0.0.1:1/y" }); } catch { deadThrew = true; }
    s = await getSettings();
    check("(3g) nguồn chết: ném lỗi + rates_auto_error có nội dung", deadThrew && !!s.rates_auto_error, `err=${(s.rates_auto_error || "").slice(0, 40)}`);
    check("(3h) nguồn chết: fx_auto_usd giữ nguyên 26200", s.fx_auto_usd === "26200", `auto=${s.fx_auto_usd}`);

    await setSetting("rates_auto_enabled", "0");
    const skipped = await applyMarketRates();
    check("(3i) auto tắt + không ép: bỏ qua, không kéo", !!skipped.skipped && skipped.updated.length === 0, `skipped=${skipped.skipped || ""}`);

    /* Vòng lưu Phần A: nhập "25.974" -> lưu -> DB = 25974 */
    const fdA = new FormData();
    fdA.set("rates_form_full", "1");
    fdA.set("fx_codes", "USD,USDT");
    fdA.set("fx_manual_USD", "25.974");
    fdA.set("fx_lock_USD", "1");
    fdA.set("fx_manual_USDT", "");
    fdA.set("fx_safety_margin_percent", "1");
    await saveFxSettingsForm(fdA);
    s = await getSettings();
    check("(4f) vòng lưu '25.974': fx_manual_usd = '25974'", s.fx_manual_usd === "25974", `manual=${s.fx_manual_usd}`);
    check("(4g) vòng lưu '25.974': tỉ giá hiệu lực usd_rate = 25974 + vndPerUsd = 25974", s.usd_rate === "25974" && vndPerUsd(s) === 25974, `usd_rate=${s.usd_rate}`);

    const fdBad = new FormData();
    fdBad.set("rates_form_full", "1");
    fdBad.set("fx_codes", "USD,USDT");
    fdBad.set("fx_manual_USD", "hai muoi sau nghin");
    fdBad.set("fx_manual_USDT", "");
    let badThrew = false;
    try { await saveFxSettingsForm(fdBad); } catch { badThrew = true; }
    s = await getSettings();
    check("(4h) form sai định dạng: ném lỗi + KHÔNG lưu gì (fx_manual_usd vẫn 25974)", badThrew && s.fx_manual_usd === "25974", `manual=${s.fx_manual_usd}`);
  } finally {
    await prisma.setting.deleteMany({ where: { key: { in: FX_KEYS } } });
    for (const r of prior) await setSetting(r.key, r.value).catch(() => {});
  }

  console.log(`\n== test-rates: ${pass} PASS, ${fail} FAIL ==`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => { console.error("TEST ERROR:", e); await prisma.$disconnect().catch(() => {}); process.exit(2); });
