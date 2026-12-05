import "./test-bootstrap";
/* Test THUẦN Pha 1 đa tiền tệ (2026-12-02): định dạng/quy đổi của
 * lib/money + parse/lấy snapshot của lib/fx (mock fetch — không
 * chạm DB, không gọi mạng thật). */
import {
  CURRENCIES, amountString, convertVnd, currencyDecimals, formatConverted, formatMoney, vndPerUnit,
} from "../src/lib/money";
import { fetchFxFresh, parseFxSnapshot } from "../src/lib/fx";

let pass = 0, fail = 0;
function ok(cond: boolean, name: string) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name); }
}
function eq(a: unknown, b: unknown, name: string) {
  ok(a === b, `${name} (got=${JSON.stringify(a)} want=${JSON.stringify(b)})`);
}

async function main() {
  // 15 tiền tệ đúng bộ đã chốt
  eq(CURRENCIES.length, 15, "đủ 15 tiền tệ");
  eq(CURRENCIES[0].code, "VND", "VND là gốc/đầu danh sách");
  for (const code of ["USD", "EUR", "GBP", "CNY", "JPY", "KRW", "THB", "IDR", "PHP", "RUB", "INR", "AED", "BRL", "TRY"]) {
    ok(CURRENCIES.some((c) => c.code === code), `có ${code}`);
  }
  // Số lẻ theo thông lệ đã chốt
  eq(currencyDecimals("VND"), 0, "VND 0 lẻ");
  eq(currencyDecimals("JPY"), 0, "JPY 0 lẻ");
  eq(currencyDecimals("KRW"), 0, "KRW 0 lẻ");
  eq(currencyDecimals("IDR"), 0, "IDR 0 lẻ (chốt riêng)");
  eq(currencyDecimals("USD"), 2, "USD 2 lẻ");
  eq(currencyDecimals("THB"), 2, "THB 2 lẻ");

  // Snapshot mẫu: 1 USD = 26.000 VND, 0.92 EUR, 160 JPY...
  const rates: Record<string, number> = {
    USD: 1, VND: 26000, EUR: 0.92, GBP: 0.79, CNY: 7.2, JPY: 160, KRW: 1400,
    THB: 34, IDR: 16000, PHP: 58, RUB: 90, INR: 84, AED: 3.67, BRL: 5.4, TRY: 34.5,
  };
  eq(vndPerUnit("VND", rates), 1, "vndPerUnit VND = 1");
  eq(vndPerUnit("USD", rates), 26000, "vndPerUnit USD");
  ok(Math.abs((vndPerUnit("EUR", rates) ?? 0) - 26000 / 0.92) < 1e-9, "vndPerUnit EUR");
  eq(vndPerUnit("XXX", rates), null, "thiếu tỉ giá -> null");

  ok(Math.abs((convertVnd(26000, "USD", rates) ?? 0) - 1) < 1e-9, "26.000đ = 1 USD");
  ok(Math.abs((convertVnd(15000, "EUR", rates) ?? 0) - 15000 / (26000 / 0.92)) < 1e-9, "quy đổi EUR đúng");

  // Định dạng: VND nguyên, USD 2 lẻ, JPY 0 lẻ
  ok(formatMoney(15000, "VND", rates, "vi-VN").includes("15.000"), "format VND vi-VN");
  ok(formatMoney(26000, "USD", rates, "en-US").includes("1.00"), "format USD 1.00");
  ok(!formatConverted(160, "JPY", "ja-JP").includes("."), "JPY không có phần lẻ");
  ok(formatMoney(15000, "USD", null, "en-US").includes("15"), "thiếu tỉ giá -> lùi về VNĐ, không chặn");

  // Chống hiển thị 0 cho món rẻ: 1đ -> USD ~0,000038 -> không được thành $0.00
  const tiny = formatMoney(1, "USD", rates, "en-US");
  ok(tiny !== "$0.00" && /0\.0000/.test(tiny), `món rẻ không hiển thị 0 (got=${tiny})`);

  // Chuỗi amount cho cổng (ISO decimals)
  eq(amountString(12.3, "USD"), "12.30", "amountString USD");
  eq(amountString(160.4, "JPY"), "160", "amountString JPY làm tròn 0 lẻ");
  eq(amountString(15000, "VND"), "15000", "amountString VND");

  // parseFxSnapshot: đủ 15 mã mới nhận; thiếu 1 mã -> null
  const good = parseFxSnapshot(JSON.stringify({ base: "USD", rates, fetchedAt: 123456789 }));
  ok(good !== null && good.rates.USD === 1, "parse snapshot hợp lệ");
  const missing = { ...rates }; delete (missing as Record<string, unknown>)["TRY"];
  eq(parseFxSnapshot(JSON.stringify({ rates: missing, fetchedAt: 1 })), null, "thiếu 1 tiền tệ -> null");
  eq(parseFxSnapshot("rác"), null, "JSON rác -> null");
  eq(parseFxSnapshot(null), null, "null -> null");

  // fetchFxFresh bằng mock fetch: payload er-api thật rút gọn
  const fullRates: Record<string, number> = { ...rates, AFN: 66.8, ZWL: 13.2 };
  const mockOk = (async () => ({ ok: true, status: 200, json: async () => ({ result: "success", rates: fullRates }) })) as unknown as typeof fetch;
  const fresh = await fetchFxFresh(mockOk);
  eq(fresh.stale, false, "fetch tươi stale=false");
  eq(Object.keys(fresh.rates).length, 15, "fetch chỉ giữ 15 tiền tệ của shop");
  const mockBad = (async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch;
  let threw = false;
  try { await fetchFxFresh(mockBad); } catch { threw = true; }
  ok(threw, "fetch lỗi HTTP -> throw (caller lùi về bản lưu + stale)");

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
