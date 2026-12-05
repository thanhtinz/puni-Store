import "./test-bootstrap";
/** Test embed hồ sơ /profile (src/lib/discord-profile.ts) + quét bot:
 *  lệnh Tín 2026-11-28 — bỏ ẢNH THẺ khỏi /profile; bot chỉ trả
 *  embed/chữ cho hồ sơ, giữ đủ thông tin ảnh thẻ từng mang.
 *  (Riêng phần "bỏ ảnh hoá đơn" của lệnh 28/11 đã bị luật ẢNH HOÁ
 *  ĐƠN 6 TRẠNG THÁI ngày 2026-11-29 thay thế — xem mục 5.)
 *  Chạy: npx tsx scripts/test-discord-profile.ts */
import fs from "fs";
import { buildDiscordProfileEmbed, profileProgressBar } from "../src/lib/discord-profile";

let pass = 0, fail = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log(`PASS ${label}`); }
  else { fail++; console.log(`FAIL ${label}\n  expected: ${e}\n  actual:   ${a}`); }
}
function ok(cond: boolean, label: string) {
  if (cond) { pass++; console.log(`PASS ${label}`); } else { fail++; console.log(`FAIL ${label}`); }
}

const base = {
  displayName: "Thanh Tín",
  memberNo: "0237",
  memberSince: "03/2025",
  spendText: "2.480.000đ",
  ordersText: "41",
  avatarUrl: "https://cdn.discordapp.com/avatars/123/abc.png",
};

/* ---- 1. Đủ thông tin ảnh thẻ từng mang (ca có rank tiếp theo) ---- */
const d1 = buildDiscordProfileEmbed({
  ...base, progressPct: 0.5, remainText: "520.000đ", nextRankName: "Kim Cương", maxRank: false,
});
eq(d1.title, "Thanh Tín", "profile: title = tên hiển thị");
eq(d1.thumbnail, base.avatarUrl, "profile: thumbnail = avatar khách");
eq(d1.fields.map((f) => f.name), ["Số thành viên", "Khách từ", "Tổng chi tiêu", "Số đơn", "Mốc tiếp theo"], "profile: đủ 5 field đúng thứ tự");
eq(d1.fields[0].value, "No.0237", "profile: số thành viên giữ dạng No. như trên thẻ");
eq(d1.fields[1].value, "03/2025", "profile: khách từ tháng/năm");
eq(d1.fields[2].value, "2.480.000đ", "profile: tổng chi tiêu VNĐ");
eq(d1.fields[3].value, "41", "profile: số đơn");
ok(d1.fields[4].value.includes("Còn **520.000đ** nữa lên **Kim Cương**"), "profile: dòng mốc còn-thiếu + rank tiếp theo");
ok(d1.fields[4].value.includes("50%"), "profile: hiện % tiến độ");

/* ---- 2. Thanh tiến độ dạng chữ ---- */
eq(profileProgressBar(0), "▱▱▱▱▱▱▱▱▱▱", "bar: 0% rỗng hết");
eq(profileProgressBar(1), "▰▰▰▰▰▰▰▰▰▰", "bar: 100% đầy hết");
eq(profileProgressBar(0.5), "▰▰▰▰▰▱▱▱▱▱", "bar: 50% nửa thanh");
eq(profileProgressBar(1.7), "▰▰▰▰▰▰▰▰▰▰", "bar: >1 kẹp về đầy");
eq(profileProgressBar(-0.4), "▱▱▱▱▱▱▱▱▱▱", "bar: <0 kẹp về rỗng");
eq(profileProgressBar(NaN), "▱▱▱▱▱▱▱▱▱▱", "bar: NaN -> rỗng, không vỡ");

/* ---- 3. Rank cao nhất ---- */
const d2 = buildDiscordProfileEmbed({ ...base, progressPct: 1, remainText: null, nextRankName: null, maxRank: true });
eq(d2.fields.length, 5, "profile maxrank: vẫn 5 field");
ok(d2.fields[4].value.includes("Đã đạt rank cao nhất"), "profile maxrank: dòng rank cao nhất");
ok(d2.fields[4].value.includes("100%"), "profile maxrank: 100%");

/* ---- 4. Chưa có rank / hệ rank chưa bật -> không field mốc ---- */
const d3 = buildDiscordProfileEmbed({ ...base, progressPct: 0, remainText: null, nextRankName: null, maxRank: false });
eq(d3.fields.length, 4, "profile norank: chỉ 4 field, không field mốc rỗng");

/* ---- 5. Quét payload bot: không còn ảnh render nào trong câu trả lời ---- */
const botSrc = fs.readFileSync("bot/index.ts", "utf8");
ok(!botSrc.includes("renderMemberCard"), "bot: không còn gọi renderMemberCard");
ok(!botSrc.includes("the-thanh-vien"), "bot: không còn đính kèm the-thanh-vien.png");
ok(!botSrc.includes("buildInvoiceForOrder"), "bot: không còn render ảnh hoá đơn");
// ĐÃ GỠ assert "không còn đính kèm hoa-don-*.png" (sửa 2026-11-30):
// luật "bỏ hẳn ảnh hoá đơn" ngày 28/11 chỉ sống 1 ngày — ngày
// 29/11 Tín chốt hệ ẢNH HOÁ ĐƠN 6 TRẠNG THÁI, mỗi đơn đúng 1 tin
// ảnh ở kênh ticket + 1 ở DM (đổi trạng thái thì sửa tin cũ), và
// bot cũ ĐÍNH KÈM hoa-don-<mã đơn>.png theo đúng luật đó
// (renderSuccessInvoice + syncInvoiceSurface trong bot/index.ts).
// Assert cũ vì thế FAIL oan trên hành vi đã bị thay thế. Luật DM
// hiện hành (30/11: DM không nhận ảnh hoá đơn nữa) áp cho bot MỚI
// puni-Store; bot cũ trong repo này đã bị gỡ hẳn (đợt tách repo),
// phần quét bot/index.ts ở đây chỉ còn giá trị lịch sử.
ok(botSrc.includes("buildDiscordProfileEmbed"), "bot: /profile dựng embed hồ sơ từ lib");
ok(botSrc.includes("buildInvoiceDataForOrder") && botSrc.includes("invoiceEmbedData"), "bot: DM hoá đơn dùng dữ liệu + embed chữ");
ok(botSrc.includes("invoiceSentFor"), "bot: cờ gửi hoá đơn đúng một lần vẫn còn");
const invoiceSendSrc = fs.readFileSync("src/lib/invoice-send.ts", "utf8");
ok(invoiceSendSrc.includes('SEPAY: "Ngân hàng"'), "hoá đơn: nhãn SePay vẫn đúng 'Ngân hàng'");
ok(invoiceSendSrc.includes("buildInvoiceForOrder"), "hoá đơn: renderer ảnh vẫn giữ cho route web");

console.log(`\n== test-discord-profile: ${pass} PASS, ${fail} FAIL ==`);
process.exit(fail ? 1 : 0);
