import "./test-bootstrap";
/**
 * FIXTURE CẤU TRÚC cho DB test (chạy bởi test-db-setup.sh + bước reset
 * của run-ci-tests.sh, LUÔN với DATABASE_URL = DB test — bootstrap ở
 * dòng đầu chặn mọi đích production).
 *
 * Nhiều suite activity kỳ vọng cấu hình "hình dáng production" đã seed:
 * cờ bật Mini App, bộ bậc rank khởi điểm (scripts/seed-rank-tiers.ts),
 * guild id. Đây là các giá trị CẤU TRÚC, không phải secret: tuyệt đối
 * KHÔNG chép token/secret thật vào đây — các check cần Discord API
 * thật (đối chiếu role của bot trong guild...) vẫn là check tích hợp
 * live, chấp nhận fail trong DB test (xem docs/TESTING.md).
 */
import { prisma } from "../src/lib/db";
import { setSetting } from "../src/lib/settings";

const STARTER_RANK_TIERS = [
  { name: "Đồng", minSpendVnd: 0, roleId: "" },
  { name: "Bạc", minSpendVnd: 500000, roleId: "" },
  { name: "Vàng", minSpendVnd: 2000000, roleId: "" },
  { name: "Kim Cương", minSpendVnd: 10000000, roleId: "" },
];

async function main() {
  await setSetting("discord_activity_enabled", "1");
  await setSetting("discord_guild_id", "1505404647924564091");
  await setSetting("discord_rank_tiers", JSON.stringify(STARTER_RANK_TIERS));
  console.log("✔ Fixture cấu trúc DB test: activity_enabled=1, guild_id, rank tiers khởi điểm.");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("⛔ test-db-fixture lỗi:", e instanceof Error ? e.message : e);
  process.exit(1);
});
