import "./test-bootstrap";
import { prisma } from "../src/lib/db";
import { checkPromo } from "../src/lib/promo";
import { computeCartPayable } from "../src/lib/purchase";
import { createChannelCode, updateChannelCode, deleteChannelCode, listChannelCodes } from "../src/lib/channel-promo";

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}
async function throws(name: string, fn: () => Promise<unknown>, part: string) {
  try { await fn(); ok(name, false, "không ném lỗi"); }
  catch (e: any) { ok(name, String(e?.message || e).includes(part), String(e?.message || e)); }
}

async function main() {
  const suffix = String(Date.now() % 100000);
  const WEB = `PWEB${suffix}`, DIS = `PDIS${suffix}`, TEL = `PTEL${suffix}`;
  await prisma.discountCode.createMany({
    data: [
      { code: WEB, channel: "WEB", type: "PERCENT", value: 10, scope: "PREMIUM" },
      { code: DIS, channel: "DISCORD", type: "PERCENT", value: 20, scope: "PREMIUM" },
      { code: TEL, channel: "TELEGRAM", type: "FIXED", value: 500, scope: "PREMIUM" },
    ] as any,
  });

  // Áp đúng kênh được, áp chéo bị chặn như mã sai.
  ok("WEB áp ở WEB", (await checkPromo(WEB, "PREMIUM", 10000, "WEB"))?.discount === 1000);
  await throws("WEB áp chéo Discord bị chặn", () => checkPromo(WEB, "PREMIUM", 10000, "DISCORD"), "không hợp lệ");
  await throws("WEB áp chéo Telegram bị chặn", () => checkPromo(WEB, "PREMIUM", 10000, "TELEGRAM"), "không hợp lệ");
  ok("DISCORD áp ở Discord", (await checkPromo(DIS, "PREMIUM", 10000, "DISCORD"))?.discount === 2000);
  await throws("DISCORD áp ở WEB bị chặn", () => checkPromo(DIS, "PREMIUM", 10000, "WEB"), "không hợp lệ");
  ok("TELEGRAM áp ở Telegram", (await checkPromo(TEL, "PREMIUM", 10000, "TELEGRAM"))?.discount === 500);
  await throws("TELEGRAM áp ở Discord bị chặn", () => checkPromo(TEL, "PREMIUM", 10000, "DISCORD"), "không hợp lệ");
  // Mặc định (không truyền kênh) = WEB.
  ok("mặc định là kênh WEB", (await checkPromo(WEB, "PREMIUM", 10000))?.discount === 1000);

  // Quản lý theo kênh trên bot.
  const created = await createChannelCode("DISCORD", { code: `NEW${suffix}`, type: "PERCENT", value: 15, days: 7 });
  ok("bot Discord tạo mã DISCORD", created.channel === "DISCORD" && !!created.endsAt);
  await throws("tạo trùng mã của kênh khác bị chặn", () => createChannelCode("TELEGRAM", { code: WEB, type: "PERCENT", value: 5 }), "đã tồn tại");
  await throws("sửa mã WEB qua kho Discord bị chặn", () => updateChannelCode("DISCORD", WEB, { active: false }), "không thuộc kho");
  await throws("xoá mã WEB qua kho Telegram bị chặn", () => deleteChannelCode("TELEGRAM", WEB), "không thuộc kho");
  const edited = await updateChannelCode("DISCORD", `NEW${suffix}`, { value: 25, active: false });
  ok("sửa mã trong đúng kho", edited.value === 25 && edited.active === false);
  // Chế độ public/private (lệnh Tín 2026-11-20): tạo mặc định công
  // khai; tạo với isPublic=false là mã riêng; lật qua lại được.
  ok("mã tạo qua bot mặc định CÔNG KHAI", created.isPublic === true);
  const priv = await createChannelCode("TELEGRAM", { code: `PRIV${suffix}`, type: "PERCENT", value: 5, isPublic: false });
  ok("tạo mã RIÊNG (isPublic=false)", priv.isPublic === false && priv.channel === "TELEGRAM");
  const flipped = await updateChannelCode("TELEGRAM", `PRIV${suffix}`, { isPublic: true });
  ok("lật riêng -> công khai", flipped.isPublic === true);
  await deleteChannelCode("TELEGRAM", `PRIV${suffix}`);
  const list = await listChannelCodes("DISCORD");
  ok("list chỉ gồm mã của kênh", list.every((c) => c.channel === "DISCORD") && list.some((c) => c.code === DIS));

  // computeCartPayable tôn trọng kênh.
  const category = await prisma.premiumCategory.create({ data: { name: "PC Test", slug: `pc-test-${suffix}` } as any });
  const product = await prisma.premiumProduct.create({
    data: { categoryId: category.id, name: "PC Prod", slug: `pc-prod-${suffix}`, color: "#3178fc", fulfillment: "MANUAL" } as any,
  });
  const variant = await prisma.premiumVariant.create({
    data: { productId: product.id, name: "Gói PC", price: 10000, cost: 0, warrantyDays: 30 } as any,
  });
  const lines = [{ variantId: variant.id, qty: 1, custom: {} }];
  const withDis = await computeCartPayable(lines, DIS, undefined, "DISCORD");
  ok("giỏ Discord dùng mã Discord giảm 20%", withDis.total === 8000, String(withDis.total));
  await throws("giỏ WEB dùng mã Discord bị chặn", () => computeCartPayable(lines, DIS, undefined, "WEB"), "không hợp lệ");

  // Dọn dẹp.
  await prisma.discountCode.deleteMany({ where: { code: { in: [WEB, DIS, TEL, `NEW${suffix}`] } } });
  await prisma.premiumVariant.delete({ where: { id: variant.id } });
  await prisma.premiumProduct.delete({ where: { id: product.id } });
  await prisma.premiumCategory.delete({ where: { id: category.id } });

  console.log(fail === 0 ? `ALL ${pass} PASS, 0 FAIL` : `${pass} PASS, ${fail} FAIL`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
