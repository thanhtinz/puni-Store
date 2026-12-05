import "./test-bootstrap";
/**
 * Test GĐ3 bot Discord: hồ sơ warn + bộ máy chống raid (RaidGuard).
 * Chạy: npx tsx scripts/test-discord-mod.ts
 */
import { prisma } from "../src/lib/db";
import { addDiscordWarn, listDiscordWarns, countActiveWarns, removeDiscordWarn, RaidGuard } from "../src/lib/discord-mod";

let pass = 0, fail = 0;
function ok(cond: boolean, label: string) { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } }

const U = "888000111222333444";
const MOD = "888000999888777666";

async function main() {
  try {
    const w1 = await addDiscordWarn({ guildId: "123", discordUserId: U, discordName: "member1", modId: MOD, modName: "mod1", reason: "Spam link" });
    const w2 = await addDiscordWarn({ guildId: "123", discordUserId: U, discordName: "member1", modId: MOD, reason: "Ngôn từ không phù hợp" });
    ok(w1.id > 0 && w2.id > w1.id, "W1 tạo 2 warn liên tiếp");
    ok((await countActiveWarns(U)) === 2, "W2 đếm warn đang hiệu lực = 2");
    const list = await listDiscordWarns(U, true);
    ok(list.length === 2 && list[0].id === w2.id, "W3 danh sách warn mới nhất trước");
    const rmWrong = await removeDiscordWarn({ discordUserId: "000", warnId: w1.id, removedBy: MOD });
    ok(!rmWrong.ok, "W4 unwarn nhắm warn của người khác -> chặn");
    const rm1 = await removeDiscordWarn({ discordUserId: U, warnId: w1.id, removedBy: MOD });
    ok(rm1.ok && rm1.warnId === w1.id, "W5 unwarn đúng bản ghi theo id");
    const rmDup = await removeDiscordWarn({ discordUserId: U, warnId: w1.id, removedBy: MOD });
    ok(!rmDup.ok, "W6 unwarn lại bản đã gỡ -> chặn");
    const rmLatest = await removeDiscordWarn({ discordUserId: U, removedBy: MOD });
    ok(rmLatest.ok && rmLatest.warnId === w2.id, "W7 unwarn không id -> gỡ warn hiệu lực gần nhất");
    ok((await countActiveWarns(U)) === 0, "W8 hết warn hiệu lực");
    const history = await listDiscordWarns(U, false);
    ok(history.length === 2 && history.every((w) => !w.active && !!w.removedAt), "W9 lịch sử còn nguyên, đã đánh dấu gỡ");
  } finally {
    await prisma.discordWarn.deleteMany({ where: { discordUserId: U } });
  }

  // RaidGuard: ngưỡng 10 lượt / 60 giây
  const g = new RaidGuard(10, 60_000);
  const t0 = 1_000_000;
  let early = true;
  for (let i = 0; i < 10; i++) { const r = g.recordJoin(t0 + i * 1000); if (r.raid || r.kick) early = false; }
  ok(early && !g.inRaid, "R1 10 lượt trong cửa sổ -> chưa raid");
  const trig = g.recordJoin(t0 + 10_500);
  ok(trig.raid && trig.kick && g.inRaid, "R2 lượt 11 vượt ngưỡng -> bật raid + kick");
  const during = g.recordJoin(t0 + 20_000);
  ok(during.raid && during.kick && g.raidKicks === 2, "R3 đang raid: lượt vào mới bị kick, đếm kick");
  const notYet = g.poll(t0 + 20_000 + 119_000);
  ok(!notYet.ended && g.inRaid, "R4 chưa yên đủ 2 cửa sổ -> raid còn bật");
  const ended = g.poll(t0 + 20_000 + 121_000);
  ok(ended.ended && ended.kicks === 2 && !g.inRaid, "R5 yên đủ lâu -> tự tắt raid, báo số kick");
  // cửa sổ trượt: lượt rải rác không cộng dồn qua cửa sổ
  const g2 = new RaidGuard(3, 10_000);
  g2.recordJoin(0); g2.recordJoin(5_000); g2.recordJoin(11_000);
  ok(!g2.inRaid, "R6 lượt ngoài cửa sổ trượt không tính (3 lượt nhưng chỉ 2 trong cửa sổ)");

  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
