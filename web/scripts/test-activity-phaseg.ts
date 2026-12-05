import "./test-bootstrap";
/* Test Phase G (Mini App admin — 2026-11-28) PHẦN 2:
 *  G.2 Rank: plan thuần (bỏ dòng trống, trùng mốc/loại role/mốc <= 0
 *      bị chặn, > 50 bậc bị chặn) + lưu/đọc đúng setting
 *      discord_rank_tiers, bot đọc lại được qua parseDiscordRankTiers.
 *  (G.3 Pass Discord + G.4 Cashback Shop ĐÃ GỠ hoàn toàn khỏi hệ
 *  thống theo lệnh Tín 2026-11-28 — giảm giá chỉ còn mã giảm giá;
 *  G.5 Cấu hình vận hành đã gỡ khỏi Mini App trước đó — cấu hình
 *  bot nhà ở web store.puni.bot.)
 * Chạy: npx tsx scripts/test-activity-phaseg.ts (cần DB đã push). */
import { prisma } from "../src/lib/db";
import { getSettings } from "../src/lib/settings";
import { parseDiscordRankTiers } from "../src/lib/discord-rank";
import {
  getActivityRankTiers,
  planRankTiers,
  saveActivityRankTiers,
  type ActivityAdmin,
} from "../src/lib/activity-admin";

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

const SUPER: ActivityAdmin = { discordId: "847746890808164383", username: "test-super", isSuper: true };
const SUB: ActivityAdmin = { discordId: "700000000000000099", username: "test-sub", isSuper: false };
void SUB;
const SETTING_KEYS = [
  "discord_rank_tiers",
  "discord_stat_open", "discord_stat_close", "discord_stat_role", "discord_stat_labels",
  "discord_raid_join_limit", "discord_raid_join_window_sec", "discord_bot_restart_nonce", "discord_bot_token",
];

async function main() {
  const snap = await prisma.setting.findMany({ where: { key: { in: SETTING_KEYS } } });
  const restore = async () => {
    await prisma.setting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
    for (const r of snap) await prisma.setting.create({ data: r });
  };
  try {
    /* ---------- G.2 Rank ---------- */
    const blank = planRankTiers([{ name: "", minVnd: "", roleId: "" }, { name: "Bạc", minVnd: "100.000", roleId: "" }]); // GĐ3: mốc VNĐ
    ok(blank.ok && blank.tiers.length === 1 && blank.tiers[0].minSpendVnd === 100000, "G2a plan rank: bỏ dòng trống, 100.000đ -> 100000");
    ok(!planRankTiers([{ name: "A", minVnd: "100.000", roleId: "" }, { name: "B", minVnd: "100.000", roleId: "" }]).ok, "G2b trùng mốc chi tiêu bị chặn");
    ok(planRankTiers([{ name: "A", minVnd: "0", roleId: "" }]).ok, "G2c mốc 0 tường minh hợp lệ (bậc nền, vd Đồng 0đ — sửa test 2026-12-01 theo thiết kế rank hiện hành)");
    ok(!planRankTiers([{ name: "A", minVnd: "abc", roleId: "" }]).ok, "G2c2 mốc rác (không phải số) bị chặn");
    ok(!planRankTiers([{ name: "A", minVnd: "10.000", roleId: "abc" }]).ok, "G2d role không phải ID số bị chặn");
    ok(!planRankTiers(Array.from({ length: 51 }, (_, i) => ({ name: `R${i}`, minVnd: String((i + 1) * 1000), roleId: "" }))).ok, "G2e 51 bậc bị chặn (tối đa 50)");
    const savedRank = await saveActivityRankTiers(SUPER, {
      tiers: [
        { name: "Vàng", minVnd: 500000, roleId: "123456789012345678" },
        { name: "Bạc", minVnd: 100000, roleId: "" },
      ],
    });
    ok(savedRank.ok && savedRank.data.count === 2, "G2f lưu 2 bậc rank");
    const sAfterRank = await getSettings();
    const parsed = parseDiscordRankTiers(sAfterRank.discord_rank_tiers);
    ok(parsed.length === 2 && parsed[0].name === "Bạc" && parsed[1].roleId === "123456789012345678", "G2g bot/dashboard đọc lại đúng setting (đã sắp xếp theo mốc)");
    const rankView = await getActivityRankTiers();
    ok(rankView.tiers.length === 2 && rankView.tiers[1].minVnd === 500000, "G2h đọc cho UI: minVnd đúng");
  } finally {
    await restore();
  }
  console.log(`\n== test-activity-phaseg: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => { console.error(e); process.exit(1); });
