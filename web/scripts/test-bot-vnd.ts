import "./test-bootstrap";
/** Test LUẬT GIÁ VNĐ PHÍA BOT DISCORD (lệnh Tín 2026-11-28 "Bot discord
 *  giá vnd" + siết cứng cùng ngày "Bot ko đc hiện $ nữa xoá $ hết đi"):
 *  GĐ3: mọi số tiền bot hiển thị cho khách là VNĐ NGUYÊN gốc qua hàm dùng chung
 *  lib/discord-money.ts (không còn tỉ giá trong đường tiền Shop); lỗi
 *  checkPromo MỌI kênh ra VNĐ. PHẦN QUÉT CỨNG ở cuối: mọi
 *  payload mẫu bot sinh ra + mã nguồn render phía bot KHÔNG chứa "$"
 *  và không chứa "USD" (USDT là đơn vị crypto của cổng Crypto — ngoại
 *  lệ có chủ đích, xem báo cáo đợt này). */
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import { discordMoneyText, formatVnd } from "../src/lib/discord-money";
import * as fs from "node:fs";
import { checkPromo } from "../src/lib/promo";

let pass = 0, fail = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log(`PASS ${label}`); }
  else { fail++; console.log(`FAIL ${label}\n  expected: ${e}\n  actual:   ${a}`); }
}
function ok(cond: boolean, label: string, extra = "") {
  if (cond) { pass++; console.log(`PASS ${label}`); } else { fail++; console.log(`FAIL ${label} ${extra}`); }
}

// Tỉ giá khoá tay 26.000đ/$ như production.
const S = { fx_manual_usd: "26000", fx_lock_usd: "1", rates_auto_enabled: "0" };

async function main() {
  // --- Lớp định dạng thuần: GĐ3 tiền lõi là VNĐ nguyên, định dạng thẳng ---
  eq(discordMoneyText(26000), "26.000đ", "26.000đ nguyên -> 26.000đ");
  eq(discordMoneyText(32098560), "32.098.560đ", "32.098.560đ (chấm phân cách nghìn, không lẻ)");
  eq(discordMoneyText(0), "0đ", "0 -> 0đ");
  eq(discordMoneyText(15080), "15.080đ", "neo giá CapCut 15.080đ — giá khách thấy KHÔNG đổi sau GĐ3");

  // --- Khoản GỐC VNĐ: formatVnd chỉ định dạng, không quy đổi ---
  eq(formatVnd(50000), "50.000đ", "số VNĐ gốc 50000 giữ nguyên 50.000đ");
  eq(formatVnd(120000), "120.000đ", "số VNĐ gốc 120000 giữ nguyên 120.000đ");
  eq(formatVnd(520000), "520.000đ", "số VNĐ gốc 520000 giữ nguyên 520.000đ");

  // --- Lỗi checkPromo theo kênh (DB thật) ---
  const before = await getSettings();
  const saved: Record<string, string> = {
    fx_manual_usd: before.fx_manual_usd ?? "",
    fx_lock_usd: before.fx_lock_usd ?? "",
    rates_auto_enabled: before.rates_auto_enabled ?? "",
    usd_rate: before.usd_rate ?? "",
  };
  const suffix = String(Date.now() % 100000);
  const DIS = `VNDIS${suffix}`, WEB = `VNWEB${suffix}`;
  try {
    await setSetting("fx_manual_usd", "26000");
    await setSetting("fx_lock_usd", "1");
    await setSetting("rates_auto_enabled", "0");
    await setSetting("usd_rate", "26000");
    await prisma.discountCode.createMany({
      data: [
        { code: DIS, channel: "DISCORD", type: "PERCENT", value: 10, scope: "PREMIUM", minOrder: 10000 },
        { code: WEB, channel: "WEB", type: "PERCENT", value: 10, scope: "PREMIUM", minOrder: 10000 },
      ] as any,
    });
    // GĐ3: minOrder 10000 là VNĐ nguyên -> MỌI kênh báo 10.000đ, không kênh nào còn USD.
    let disMsg = "";
    try { await checkPromo(DIS, "PREMIUM", 5000, "DISCORD"); } catch (e: any) { disMsg = String(e?.message || e); }
    ok(disMsg.includes("10.000đ"), "lỗi minOrder kênh DISCORD ra VNĐ", disMsg);
    ok(!disMsg.includes("$"), "lỗi minOrder kênh DISCORD không còn $", disMsg);
    let webMsg = "";
    try { await checkPromo(WEB, "PREMIUM", 5000, "WEB"); } catch (e: any) { webMsg = String(e?.message || e); }
    ok(webMsg.includes("10.000đ"), "lỗi minOrder kênh WEB cũng ra VNĐ sau GĐ3", webMsg);
    ok(!webMsg.includes("$"), "lỗi minOrder kênh WEB không còn $", webMsg);
  } finally {
    await prisma.discountCode.deleteMany({ where: { code: { in: [DIS, WEB] } } });
    for (const [k, v] of Object.entries(saved)) await setSetting(k, v);
  }

  // --- QUÉT CỨNG (lệnh Tín 2026-11-28 "xoá $ hết đi"): payload mẫu ---
  // Mọi chuỗi bot sinh ra cho khách không được chứa "$" và không chứa
  // "USD" (USDT = đơn vị crypto của cổng Crypto, ngoại lệ có chủ đích).
  const BAD = (t: string) => t.includes("$") || /USD(?!T)/.test(t);
  const payloads: Record<string, string> = {
    "dòng bảng giá danh mục": `• CapCut Pro — từ ${discordMoneyText(15080)}`,
    "mô tả dropdown bộ sưu tập": `từ ${discordMoneyText(259740)} · 12 sản phẩm`,
    "mô tả gói ở màn chi tiết": `${discordMoneyText(129740)} · bảo hành 30 ngày · còn 5`,
    "tổng tiền đơn hàng": discordMoneyText(32098560),
    "chi tiêu thẻ thành viên": discordMoneyText(6200000),
    "số 0đ": discordMoneyText(0),
    "số tiền VNĐ gốc (SePay)": formatVnd(260000),
  };
  for (const [label, text] of Object.entries(payloads)) {
    ok(!BAD(text), `payload sạch $/USD: ${label}`, text.slice(0, 120));
  }

  // --- QUÉT MÃ NGUỒN render phía bot: tiền CHỈ qua lib/discord-money ---
  // (mọi bề mặt bot đã kiểm chứng gọi dcUsd/discordMoneyText/formatVnd;
  // quét này chặn hồi quy: ai gọi thẳng usd() của lib/format hoặc gõ
  // cứng "$…"/"USD cents" vào chuỗi phía bot là test đỏ ngay.)
  const libFiles = fs.readdirSync("src/lib")
    .filter((f) => f.startsWith("discord-") && f.endsWith(".ts") && !f.startsWith("discord-dash"))
    .map((f) => `src/lib/${f}`);
  const botFiles = ["bot/index.ts", "src/lib/member-card.ts", "src/lib/invoice.ts", "src/lib/spend-board.ts", ...libFiles];
  for (const f of botFiles) {
    const src = fs.readFileSync(f, "utf8");
    ok(!/\busd\s*\(/.test(src), `nguồn ${f}: không gọi usd() trực tiếp`);
    ok(!src.includes("USD cents"), `nguồn ${f}: không còn chữ "USD cents"`);
    ok(!/["'`]\s*\$\d|\$\d+\s*["'`]/.test(src), `nguồn ${f}: không có chuỗi giá $ cứng`);
  }

  console.log(`\n== test-bot-vnd: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
