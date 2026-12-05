import "./test-bootstrap";
/**
 * test-stepup-toggle: công tắc tổng step-up (Setting stepup_required,
 * lib/auth stepUpRequired) — không có hàng = mặc định BẬT, "0" = tắt,
 * "1" = bật. Chạy: npx tsx scripts/test-stepup-toggle.ts
 */
import { prisma } from "../src/lib/db";
import { stepUpRequired } from "../src/lib/auth";

let pass = 0, fail = 0;
function check(name: string, ok: boolean) {
  if (ok) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name); }
}

async function main() {
  const KEY = "stepup_required";
  const original = await prisma.setting.findUnique({ where: { key: KEY } });
  try {
    await prisma.setting.deleteMany({ where: { key: KEY } });
    check("chưa có cấu hình -> mặc định BẬT", (await stepUpRequired()) === true);
    await prisma.setting.create({ data: { key: KEY, value: "0" } });
    check("đặt 0 -> TẮT", (await stepUpRequired()) === false);
    await prisma.setting.update({ where: { key: KEY }, data: { value: "1" } });
    check("đặt 1 -> BẬT", (await stepUpRequired()) === true);
    await prisma.setting.update({ where: { key: KEY }, data: { value: "" } });
    check("giá trị lạ/rỗng -> BẬT (an toàn)", (await stepUpRequired()) === true);
  } finally {
    await prisma.setting.deleteMany({ where: { key: KEY } });
    if (original) await prisma.setting.create({ data: { key: KEY, value: original.value } });
  }
  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
