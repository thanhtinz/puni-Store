import "./test-bootstrap";
/**
 * Test: nhóm BỘ SƯU TẬP Trang trí Discord cho board Discord (lệnh
 * Tín 2026-11-21 — board Trang trí hiện theo bộ sưu tập, bấm vào
 * mới hiện sản phẩm). Kiểm buildCollectionGroups: gom đúng theo
 * PremiumCategory của sản phẩm nguồn, chỉ tính biến thể
 * providerGroup "subsavr" đang bật (nguồn duy nhất còn lại sau khi
 * gỡ nguồn decor đời đầu 2026-11-28; chỉ hiện khi subsavr_enabled BẬT),
 * min = giá rẻ nhất, sắp xếp nhiều sản phẩm trước.
 * Chạy: npx tsx scripts/test-collection-groups.ts
 */
import { prisma } from "../src/lib/db";
import { buildCollectionGroups } from "../src/lib/discord-catalog";
import { getSettings, setSetting } from "../src/lib/settings";

let pass = 0, fail = 0;
function ok(cond: boolean, name: string) {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`); }
}

async function main() {
  const suffix = Date.now().toString(36);
  const catA = await prisma.premiumCategory.create({ data: { name: `TEST Col A ${suffix}`, slug: `test-col-a-${suffix}` } });
  const catB = await prisma.premiumCategory.create({ data: { name: `TEST Col B ${suffix}`, slug: `test-col-b-${suffix}` } });
  const mk = async (catId: number, name: string, group: string | null, price: number, active = true, variantActive = true) => {
    const p = await prisma.premiumProduct.create({
      data: { categoryId: catId, name, slug: `test-${suffix}-${Math.random().toString(36).slice(2, 8)}`, fulfillment: "API", active },
    });
    await prisma.premiumVariant.create({
      data: { productId: p.id, name: "Gói", price, active: variantActive, providerGroup: group },
    });
    return p;
  };
  const origSs = (await getSettings()).subsavr_enabled;
  await setSetting("subsavr_enabled", "1");
  try {
    await mk(catA.id, `TEST A1 ${suffix}`, "subsavr", 500);
    await mk(catA.id, `TEST A2 ${suffix}`, "subsavr", 300);
    await mk(catB.id, `TEST B1 ${suffix}`, "subsavr", 700);
    await mk(catA.id, `TEST Decoy Group ${suffix}`, "gamekeys", 100); // khác providerGroup -> loại
    await mk(catA.id, `TEST Decoy Off ${suffix}`, "subsavr", 100, false); // sản phẩm tắt -> loại
    await mk(catA.id, `TEST Decoy VOff ${suffix}`, "subsavr", 100, true, false); // biến thể tắt -> loại

    const groups = await buildCollectionGroups();
    const gA = groups.find((g) => g.key === `ss:${catA.id}`);
    const gB = groups.find((g) => g.key === `ss:${catB.id}`);
    ok(!!gA, "có nhóm bộ sưu tập A với key ss:<categoryId>");
    ok(gA?.label === catA.name, "nhãn nhóm = tên bộ sưu tập (PremiumCategory)");
    ok(gA?.products.length === 2, "A có đúng 2 sản phẩm subsavr đang bán (loại decoy nhóm khác/tắt)");
    ok(gA?.products.find((p) => p.name.startsWith("TEST A2"))?.min === 300, "min = giá biến thể subsavr rẻ nhất");
    ok(gB?.products.length === 1, "B có đúng 1 sản phẩm");
    ok(groups.indexOf(gA!) < groups.indexOf(gB!), "sắp xếp: bộ sưu tập nhiều sản phẩm lên trước");
    ok(!groups.some((g) => g.products.some((p) => p.name.includes("Decoy"))), "không nhóm nào chứa sản phẩm decoy");
  } finally {
    await setSetting("subsavr_enabled", origSs ?? "0");
    await prisma.premiumVariant.deleteMany({ where: { product: { categoryId: { in: [catA.id, catB.id] } } } });
    await prisma.premiumProduct.deleteMany({ where: { categoryId: { in: [catA.id, catB.id] } } });
    await prisma.premiumCategory.deleteMany({ where: { id: { in: [catA.id, catB.id] } } });
    await prisma.$disconnect();
  }

  console.log(`\n=== test-collection-groups: ${pass} PASS, ${fail} FAIL ===`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
