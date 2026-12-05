import "./test-bootstrap";
/* Test thẻ thành viên /profile + hiển thị tiền VNĐ của bot Discord:
 *  1. formatVnd: chấm phân cách nghìn kiểu VN + hậu tố đ
 *  2. discordMoneyText: GĐ3 định dạng thẳng VNĐ nguyên (không còn tỉ giá/fail-closed)
 *  3. renderMemberCard: render thật qua sharp lên khuôn bot/assets —
 *     đủ 3 nhánh (có rank tiếp theo / rank cao nhất / chưa bật rank),
 *     có avatar và không avatar; kết quả là PNG 1290×825.
 * Chạy: npx tsx scripts/test-member-card.ts */
import sharp from "sharp";
import { formatVnd, discordMoneyText } from "../src/lib/discord-money";
import { renderMemberCard, type MemberCardInput } from "../src/lib/member-card";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

async function main() {
  check("formatVnd 1.350.000đ", formatVnd(1350000) === "1.350.000đ", formatVnd(1350000));
  check("formatVnd 0đ", formatVnd(0) === "0đ", formatVnd(0));
  check("formatVnd làm tròn", formatVnd(520000.6) === "520.001đ", formatVnd(520000.6));
  check("formatVnd số âm", formatVnd(-25000) === "-25.000đ", formatVnd(-25000));

  // GĐ3: tiền lõi đã là VNĐ nguyên — discordMoneyText định dạng thẳng, không tỉ giá.
  check("discordMoneyText VNĐ thẳng 25.000đ", discordMoneyText(25000) === "25.000đ", discordMoneyText(25000));
  check("discordMoneyText 6.200.000đ", discordMoneyText(6200000) === "6.200.000đ", discordMoneyText(6200000));
  check("discordMoneyText 0đ, không $", discordMoneyText(0) === "0đ" && !discordMoneyText(100).includes("$"), discordMoneyText(100));

  const avatar = await sharp({
    create: { width: 400, height: 400, channels: 3, background: { r: 120, g: 80, b: 200 } },
  }).png().toBuffer();

  const base: MemberCardInput = {
    displayName: "Khánh Linh",
    memberNo: "0237",
    memberSince: "03/2025",
    passActive: true,
    spendText: "2.480.000đ",
    ordersText: "41",
    progressPct: 0.827,
    remainText: "520.000đ",
    nextRankName: "Vàng",
    maxRank: false,
    avatar,
  };
  const png1 = await renderMemberCard(base);
  const m1 = await sharp(png1).metadata();
  check("render có rank tiếp theo: PNG 1290×825", m1.format === "png" && m1.width === 1290 && m1.height === 825, m1);
  check("render có dung lượng thật (>100KB)", png1.length > 100_000, png1.length);

  const png2 = await renderMemberCard({ ...base, remainText: null, nextRankName: null, maxRank: true, progressPct: 1, passActive: false });
  const m2 = await sharp(png2).metadata();
  check("render rank cao nhất + Pass chưa kích hoạt", m2.width === 1290 && png2.length > 100_000, png2.length);

  const png3 = await renderMemberCard({ ...base, remainText: null, nextRankName: null, maxRank: false, progressPct: 0, avatar: null });
  const m3 = await sharp(png3).metadata();
  check("render chưa bật rank + không avatar", m3.width === 1290 && png3.length > 100_000, png3.length);

  console.log(`\nALL ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
