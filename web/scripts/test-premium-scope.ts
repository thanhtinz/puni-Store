import "./test-bootstrap";
/**
 * Test phạm vi khu Premium ở admin (luật tách nguồn): trang /admin/premium
 * chỉ chứa sản phẩm KHÔNG có gói thuộc khu riêng nào — sản phẩm khu
 * riêng (gói mang providerGroup, vd cheapcord) không được lọt sang,
 * sản phẩm chưa có gói vẫn hiện.
 * Chạy: npx tsx scripts/test-premium-scope.ts
 */
import { prisma } from "../src/lib/db";
import { PREMIUM_AREA_WHERE } from "../src/lib/admin-premium-data";

let pass = 0, fail = 0;
function ok(cond: boolean, label: string) { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } }

async function main() {
  const ids: number[] = [];
  try {
    const cat = await prisma.premiumCategory.findFirst();
    const mk = async (name: string, slug: string) => {
      const p = await prisma.premiumProduct.create({ data: { categoryId: cat!.id, name, slug, fulfillment: "MANUAL", active: true } as any });
      ids.push(p.id);
      return p;
    };
    const a = await mk("ZZ Scope Premium", "zz-scope-premium");
    await prisma.premiumVariant.create({ data: { productId: a.id, name: "Gói A", price: 100, active: true } as any });
    const b = await mk("ZZ Scope Discord", "zz-scope-discord");
    await prisma.premiumVariant.create({ data: { productId: b.id, name: "Gói B", price: 100, active: true, providerGroup: "cheapcord" } as any });
    const c = await mk("ZZ Scope Empty", "zz-scope-empty");

    const scoped = await prisma.premiumProduct.findMany({ where: { ...PREMIUM_AREA_WHERE, id: { in: ids } }, select: { id: true } });
    const scopedIds = scoped.map((x) => x.id);
    ok(scopedIds.includes(a.id), "S1 sản phẩm Premium (gói không nhóm) hiện ở trang Premium");
    ok(!scopedIds.includes(b.id), "S2 sản phẩm Discord (gói cheapcord) KHÔNG lọt sang trang Premium");
    ok(scopedIds.includes(c.id), "S3 sản phẩm chưa có gói nào vẫn hiện (luật tạo sản phẩm trước)");

    const totalScoped = await prisma.premiumProduct.count({ where: { ...PREMIUM_AREA_WHERE } });
    const totalAll = await prisma.premiumProduct.count({ where: {} });
    ok(totalAll - totalScoped >= 1, "S4 tổng đã lọc nhỏ hơn tổng toàn catalog đúng phần khu riêng");

    const grouped = await prisma.premiumProduct.groupBy({ by: ["categoryId"], where: { ...PREMIUM_AREA_WHERE }, _count: { _all: true } });
    ok(grouped.reduce((s, g) => s + g._count._all, 0) === totalScoped, "S5 đếm danh mục theo phạm vi khớp tổng đã lọc");
  } finally {
    if (ids.length) {
      await prisma.premiumVariant.deleteMany({ where: { productId: { in: ids } } });
      await prisma.premiumProduct.deleteMany({ where: { id: { in: ids } } });
    }
  }
  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
