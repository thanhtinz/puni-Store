import "./test-bootstrap";
/**
 * Kiểm chứng: sản phẩm TRANG TRÍ DISCORD (có nguồn SubSavr) KHÔNG
 * lọt vào catalog Premium thường qua regularCatalogWhere() (Tín bắt
 * 2026-12-01: "sao sản phẩm trang trí discord lại nằm trong premium").
 * Chạy trên DB TEST (test-bootstrap chặn production):
 *   npx tsx scripts/check-decor-not-in-premium.ts
 * Tự tạo fixture (1 SP tay + 1 SP decor có providerId + 1 SP mồ côi
 * providerId NULL nhưng gói gắn providerGroup "subsavr" + 1 bộ sưu
 * tập slug ss-) rồi tự dọn sau khi kiểm.
 */
import { prisma } from "../src/lib/db";
import { regularCatalogWhere } from "../src/lib/order-scope";

let pass = 0, fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) { pass++; console.log("PASS", label); }
  else { fail++; console.log("FAIL", label); }
}

const TAG = "check-decor-scope";
async function cleanup() {
  const prods = await prisma.premiumProduct.findMany({
    where: { slug: { startsWith: TAG } }, select: { id: true },
  });
  if (prods.length) {
    await prisma.premiumVariant.deleteMany({ where: { productId: { in: prods.map((p) => p.id) } } });
  }
  await prisma.premiumProduct.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.premiumCategory.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.provider.deleteMany({ where: { name: TAG } });
}

async function main() {
  await cleanup();
  const provider = await prisma.provider.create({
    data: { name: TAG, apiUrl: "https://example.invalid", apiKey: "fixture" },
  });
  const shopCat = await prisma.premiumCategory.create({
    data: { name: "Fixture Premium", slug: `${TAG}-shop` },
  });
  const decorCat = await prisma.premiumCategory.create({
    data: { name: "Fixture Collection", slug: `${TAG}-ss-col` },
  });
  const hand = await prisma.premiumProduct.create({
    data: {
      name: "Fixture Hand Premium", slug: `${TAG}-hand`, categoryId: shopCat.id,
      variants: { create: [{ name: "1 tháng", price: 50000 }] },
    },
  });
  const decor = await prisma.premiumProduct.create({
    data: {
      name: "Fixture Decor Item", slug: `${TAG}-decor`, categoryId: decorCat.id,
      providerId: provider.id, providerProductId: "sku-fixture",
      variants: { create: [{ name: "Vĩnh viễn", price: 99000, providerGroup: "subsavr" }] },
    },
  });
  const orphan = await prisma.premiumProduct.create({
    data: {
      name: "Fixture Orphan", slug: `${TAG}-orphan`, categoryId: shopCat.id,
      variants: { create: [{ name: "Vĩnh viễn", price: 99000, providerGroup: "subsavr" }] },
    },
  });

  const listed = await prisma.premiumProduct.findMany({
    where: { active: true, ...regularCatalogWhere() },
    select: { id: true },
  });
  const ids = new Set(listed.map((p) => p.id));
  ok(ids.has(hand.id), "SP Premium tay (providerId NULL, gói không nhóm) CÓ trong catalog Premium");
  ok(!ids.has(decor.id), "SP decor (providerId != NULL, nhóm subsavr) KHÔNG lọt catalog Premium");
  ok(!ids.has(orphan.id), "SP mồ côi (providerId NULL, gói nhóm subsavr) KHÔNG lọt catalog Premium");

  const grouped = await prisma.premiumProduct.groupBy({
    by: ["categoryId"],
    where: { active: true, ...regularCatalogWhere() },
  });
  const catIds = new Set(grouped.map((g) => g.categoryId));
  ok(catIds.has(shopCat.id), "Danh mục shop có SP thường -> còn pill danh mục");
  ok(!catIds.has(decorCat.id), "Bộ sưu tập decor KHÔNG thành pill danh mục Premium");

  await cleanup();
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  if (fail > 0) process.exitCode = 1;
}

main()
  .catch(async (e) => { console.error(e); await cleanup().catch(() => {}); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
