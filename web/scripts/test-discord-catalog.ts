import "./test-bootstrap";
/**
 * Test catalog Discord (chốt 2026-11-16; bảng giá theo kênh đã gỡ
 * 2026-11-28 — phần còn lại phục vụ màn chi tiết/tìm kiếm): nhóm + sản phẩm +
 * giá rẻ nhất từ dữ liệu Shop thật; phân trang 25; chi tiết sản phẩm (mô tả
 * ngắn, gói đang bật, thông tin gói lùi về note nguồn như trang mua web);
 * sản phẩm tắt biến mất; hash đổi theo dữ liệu.
 * Chạy: npx tsx scripts/test-discord-catalog.ts
 */
import { prisma } from "../src/lib/db";
import { buildCatalogGroups, catalogHash, catalogPage, getCatalogProduct } from "../src/lib/discord-catalog";

let pass = 0, fail = 0;
function ok(cond: boolean, label: string) { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } }

async function main() {
  let productId = 0;
  try {
    const groups0 = await buildCatalogGroups();
    ok(groups0.length >= 1 && groups0.every((g) => g.products.length >= 1), "C1 có nhóm và mọi nhóm đều có sản phẩm");
    ok(groups0.every((g) => g.products.every((p) => p.id > 0 && p.min > 0)), "C2 sản phẩm có id + giá rẻ nhất > 0");

    const pg = catalogPage(Array.from({ length: 60 }, (_, i) => i), 0);
    const pgLast = catalogPage(Array.from({ length: 60 }, (_, i) => i), 99);
    ok(pg.pages === 3 && pg.items.length === 25, "C3 phân trang: 60 mục -> 3 trang, trang đầu 25");
    ok(pgLast.page === 2 && pgLast.items.length === 10, "C3b trang cuối 10 mục, trang vượt bị kẹp về cuối");

    const cat = await prisma.premiumCategory.findFirst();
    const product = await prisma.premiumProduct.create({
      data: { categoryId: cat!.id, name: "ZZ Catalog Test", slug: "zz-catalog-test", tagline: "Mô tả ngắn ZZ", fulfillment: "MANUAL", active: true } as any,
    });
    productId = product.id;
    await prisma.premiumVariant.createMany({
      data: [
        { productId: product.id, name: "Gói đắt", price: 300, cost: 200, active: true, detail: "Chi tiết gói đắt" } as any,
        { productId: product.id, name: "Gói rẻ", price: 150, cost: 100, active: true, providerNote: "NOTE-FALLBACK" } as any,
        { productId: product.id, name: "Gói tắt", price: 50, cost: 10, active: false } as any,
      ],
    });
    const groups1 = await buildCatalogGroups();
    const ref = groups1.find((g) => g.key === "premium")?.products.find((p) => p.id === product.id);
    ok(!!ref && ref.min === 150, "C4 sản phẩm mới vào đúng nhóm, giá rẻ nhất là gói đang bật rẻ nhất (150, bỏ gói tắt 50)");
    ok(catalogHash(groups1) !== catalogHash(groups0), "C5 hash đổi khi dữ liệu đổi");

    const detail = await getCatalogProduct(product.id);
    ok(!!detail && detail.tagline === "Mô tả ngắn ZZ" && detail.groupLabel === "Tài khoản Premium", "C6 chi tiết: mô tả ngắn + đúng nhóm");
    ok(!!detail && detail.variants.length === 2 && detail.variants[0].price === 150 && detail.variants[1].price === 300, "C6b gói đang bật, xếp giá tăng dần, bỏ gói tắt");
    ok(!!detail && detail.variants[0].detail === "NOTE-FALLBACK" && detail.variants[1].detail === "Chi tiết gói đắt", "C6c thông tin gói: có detail dùng detail, trống lùi về note nguồn");

    await prisma.premiumProduct.update({ where: { id: product.id }, data: { active: false } });
    ok((await getCatalogProduct(product.id)) === null, "C7 tắt sản phẩm -> chi tiết trống");
    const groups2 = await buildCatalogGroups();
    ok(!groups2.some((g) => g.products.some((p) => p.id === product.id)), "C7b tắt sản phẩm -> biến khỏi catalog");
    ok(catalogHash(groups2) === catalogHash(groups0), "C7c hash quay về như ban đầu");

    // C8: BNT Shop NGỪNG BÁN TOP-UP (lệnh Tín 2026-11-23) + GỠ HẲN
    // các nhóm FZR (lệnh Tín 2026-11-24): sản phẩm nhóm topups /
    // gamekeys / giftcards — kể cả đang active — KHÔNG bao giờ xuất
    // hiện trong catalog bot/Mini App: không có nhóm của chúng, không
    // lọt vào bất kỳ nhóm nào khác; catalog chỉ còn premium (+ subsavr
    // khi công tắc bật — nguồn decor đời đầu đã gỡ hẳn 2026-11-28).
    const zzIds: number[] = [];
    let zzProviderId = 0;
    try {
      const provider = await prisma.provider.create({
        data: { name: "ZZ Test", apiUrl: "https://example.invalid", apiKey: "zz", driver: "STANDARD" } as any,
      });
      zzProviderId = provider.id;
      const mk = async (name: string, description: string | null, variantName: string, price: number, group = "topups") => {
        const p = await prisma.premiumProduct.create({
          data: { categoryId: cat!.id, name, slug: `zz-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, fulfillment: "API", active: true, providerId: provider.id, description } as any,
        });
        zzIds.push(p.id);
        await prisma.premiumVariant.create({
          data: { productId: p.id, name: variantName, price, cost: price, active: true, providerGroup: group } as any,
        });
        return p;
      };
      await mk("ZZ Sus Game", "ZZ Sus Game top-up.", "100 Goldstar", 500);
      await mk("ZZ Sus Game (Indonesia)", "Region: Indonesia", "128 Goldstar", 300);
      // C8c: các nhóm FZR cũ (gamekeys/giftcards/manual/steam/telegram)
      // cũng bị loại y hệt sau lệnh gỡ hẳn 2026-11-24.
      await mk("ZZ Sus Key", null, "Steam Key", 700, "gamekeys");
      await mk("ZZ Sus Card", null, "Gift Card 10", 800, "giftcards");
      const groupsT = await buildCatalogGroups();
      ok(!groupsT.some((g) => g.key === "topups"), "C8a bot: không còn nhóm topups trong catalog");
      ok(!groupsT.some((g) => g.products.some((p) => zzIds.includes(p.id))), "C8b bot: sản phẩm topups/gamekeys/giftcards active vẫn bị loại khỏi mọi nhóm");
      ok(groupsT.every((g) => g.key === "premium" || g.key === "subsavr"), "C8d bot: catalog CHỈ còn nhóm premium (+ subsavr khi bật)");
    } finally {
      if (zzIds.length) {
        await prisma.premiumVariant.deleteMany({ where: { productId: { in: zzIds } } });
        await prisma.premiumProduct.deleteMany({ where: { id: { in: zzIds } } });
      }
      if (zzProviderId) await prisma.provider.delete({ where: { id: zzProviderId } }).catch(() => {});
    }
  } finally {
    if (productId) {
      await prisma.premiumVariant.deleteMany({ where: { productId } });
      await prisma.premiumProduct.delete({ where: { id: productId } }).catch(() => {});
    }
  }
  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
