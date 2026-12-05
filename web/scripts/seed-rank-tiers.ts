/**
 * SEED BẬC RANK KHỞI ĐIỂM (Tín lệnh 2026-11-30): hệ rank chi tiêu
 * Discord trước nay TẮT vì Setting `discord_rank_tiers` trống và
 * bản cũ KHÔNG có bộ bậc mặc định trong code (bậc do admin cấu
 * hình động 100%). Tín hỏi "thanh tiến trình lên rank đâu" -> seed
 * bộ khởi điểm để thẻ rank + thanh tiến trình hiện thật trên hồ sơ
 * Mini App /user; Tín sửa lại các mốc sau ở trang Rank (dash) /
 * Mini App admin bất cứ lúc nào.
 *
 * Bộ khởi điểm (roleId để trống = chỉ danh hiệu, không gắn role):
 *   Đồng 0đ · Bạc 500.000đ · Vàng 2.000.000đ · Kim Cương 10.000.000đ
 *
 * AN TOÀN: chỉ ghi khi danh sách bậc hiện hành (đọc qua đúng
 * parser production parseDiscordRankTiers) đang RỖNG. Đã có bậc
 * (admin đã cấu hình) -> in ra và thoát, KHÔNG đè.
 *
 * Chạy trên VPS: cd /opt/smmv2 && npx tsx scripts/seed-rank-tiers.ts
 */
import { getSettings, setSetting } from "../src/lib/settings";
import { parseDiscordRankTiers } from "../src/lib/discord-rank";

const STARTER_TIERS = [
  { name: "Đồng", minSpendVnd: 0, roleId: "" },
  { name: "Bạc", minSpendVnd: 500000, roleId: "" },
  { name: "Vàng", minSpendVnd: 2000000, roleId: "" },
  { name: "Kim Cương", minSpendVnd: 10000000, roleId: "" },
];

async function main() {
  const s = await getSettings();
  const current = parseDiscordRankTiers(s.discord_rank_tiers);
  if (current.length > 0) {
    console.log("SKIP: discord_rank_tiers đã có", current.length, "bậc — không đè cấu hình sẵn có:");
    console.log(JSON.stringify(current));
    process.exit(0);
  }
  await setSetting("discord_rank_tiers", JSON.stringify(STARTER_TIERS));
  const after = parseDiscordRankTiers((await getSettings()).discord_rank_tiers);
  console.log("SEEDED discord_rank_tiers:", JSON.stringify(after));
  if (after.length !== STARTER_TIERS.length) {
    console.error("FAIL: đọc lại sau seed không đủ bậc.");
    process.exit(1);
  }
  console.log("OK: đã seed", after.length, "bậc rank khởi điểm.");
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
