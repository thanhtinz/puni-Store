import "./test-bootstrap";
import { prisma } from "../src/lib/db";
import { getSpendBoard, getSpendPosition, boardPeriodRange, boardTitle } from "../src/lib/spend-board";

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}

async function main() {
  const suffix = String(Date.now() % 100000);
  const user = await prisma.user.create({
    data: {
      username: `sb_${suffix}`, email: `sb_${suffix}@example.com`, passwordHash: "x",
      apiKey: `ksb${suffix}`, depositCode: "SB" + suffix.slice(0, 4), refCode: "SB" + suffix, balance: 0, role: "USER", status: "ACTIVE",
    } as any,
  });
  const category = await prisma.premiumCategory.create({ data: { name: "SB Test", slug: `sb-test-${suffix}` } as any });
  const product = await prisma.premiumProduct.create({
    data: { categoryId: category.id, name: "SB Prod", slug: `sb-prod-${suffix}`, color: "#3178fc", fulfillment: "MANUAL" } as any,
  });
  const variant = await prisma.premiumVariant.create({
    data: { productId: product.id, name: "Gói SB", price: 1000, cost: 0, warrantyDays: 30 } as any,
  });

  const now = new Date();
  const thisMonth = boardPeriodRange("month", now).gte!;
  const prevMonth = boardPeriodRange("prev", now).gte!;
  const inMonth = new Date(thisMonth.getTime() + 3600_000);
  const inPrev = new Date(prevMonth.getTime() + 3600_000);
  const old = new Date(prevMonth.getTime() - 86400_000 * 40);

  let seq = 0;
  const mk = async (data: any, at: Date) => {
    seq++;
    await prisma.premiumOrder.create({
      data: {
        code: `SB${suffix}${seq}`, userId: user.id, variantId: variant.id, quantity: 1,
        total: 0, status: "DELIVERED", createdAt: at, ...data,
      } as any,
    });
  };
  // Discord: A tháng này 5000 + tháng trước 3000 + cũ 2000; B tháng này 7000; C chưa trả (AWAITING) tháng này 99999 (không tính); đơn WEB của A (không tính vào Discord).
  await mk({ source: "DISCORD", discordUserId: "DCA", discordName: "Khách A", total: 5000 }, inMonth);
  await mk({ source: "DISCORD", discordUserId: "DCA", discordName: "Khách A", total: 3000 }, inPrev);
  await mk({ source: "DISCORD", discordUserId: "DCA", discordName: "Khách A", total: 2000 }, old);
  await mk({ source: "DISCORD", discordUserId: "DCB", discordName: "Khách B", total: 7000 }, inMonth);
  await mk({ source: "DISCORD", discordUserId: "DCC", discordName: "Khách C", total: 99999, status: "AWAITING_PAYMENT" }, inMonth);
  await mk({ source: "WEB", discordUserId: "DCA", discordName: "Khách A", total: 50000 }, inMonth);
  // Telegram: T1 tháng này 4000.
  await mk({ source: "TELEGRAM", telegramUserId: "TGA", telegramName: "Khách TG", total: 4000 }, inMonth);

  const month = await getSpendBoard("DISCORD", "month", 20, now);
  ok("tháng này: 2 khách (chưa trả + web bị loại)", month.totalCustomers === 2 && month.rows.length === 2, JSON.stringify(month.rows));
  ok("tháng này: B đứng đầu 7000, A thứ hai 5000", month.rows[0]?.key === "DCB" && month.rows[0]?.spendVnd === 7000 && month.rows[1]?.key === "DCA" && month.rows[1]?.spendVnd === 5000);
  ok("tên lấy từ đơn gần nhất", month.rows[1]?.name === "Khách A");

  const prev = await getSpendBoard("DISCORD", "prev", 20, now);
  ok("tháng trước: chỉ A 3000", prev.totalCustomers === 1 && prev.rows[0]?.spendVnd === 3000);

  const all = await getSpendBoard("DISCORD", "all", 20, now);
  ok("mọi thời gian: A 10000 đứng đầu, B 7000", all.rows[0]?.key === "DCA" && all.rows[0]?.spendVnd === 10000 && all.rows[1]?.spendVnd === 7000);

  const pos = await getSpendPosition("DISCORD", "DCA", "month", now);
  ok("hạng của A tháng này = 2, chi tiêu 5000", pos?.position === 2 && pos?.spendVnd === 5000 && pos?.totalCustomers === 2);
  const posNone = await getSpendPosition("DISCORD", "DCZZZ", "month", now);
  ok("khách chưa chi tiêu -> null", posNone === null);

  const tg = await getSpendBoard("TELEGRAM", "month", 20, now);
  ok("Telegram tách riêng: chỉ khách TG 4000", tg.totalCustomers === 1 && tg.rows[0]?.key === "TGA" && tg.rows[0]?.spendVnd === 4000);

  ok("tiêu đề tháng có M/YYYY", boardTitle("month", now).startsWith("Bảng xếp hạng chi tiêu tháng "));
  ok("tiêu đề mọi thời gian", boardTitle("all", now) === "Bảng xếp hạng chi tiêu từ trước tới nay");
  const r = boardPeriodRange("month", now);
  ok("khoảng tháng: gte < lt và phủ hiện tại", !!r.gte && !!r.lt && r.gte <= now && now < r.lt);

  await prisma.premiumOrder.deleteMany({ where: { code: { startsWith: `SB${suffix}` } } });
  await prisma.premiumVariant.delete({ where: { id: variant.id } });
  await prisma.premiumProduct.delete({ where: { id: product.id } });
  await prisma.premiumCategory.delete({ where: { id: category.id } });
  await prisma.user.delete({ where: { id: user.id } });

  console.log(fail === 0 ? `ALL ${pass} PASS, 0 FAIL` : `${pass} PASS, ${fail} FAIL`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
