import "./test-bootstrap";
/**
 * Test Phase E (2026-11-28) — cache settings + catalog opt-in của tiến
 * trình bot:
 *  - MẶC ĐỊNH TẮT: ghi thẳng DB (prisma) rồi đọc lại là thấy ngay
 *    (giữ nguyên hành vi web/test từ trước tới nay).
 *  - BẬT cache: lần đọc 2 trong TTL dùng bản nhớ (ghi thẳng DB chưa
 *    thấy), invalidateSettingsCache/setSetting thì thấy ngay.
 *  - Catalog: bật cache -> sản phẩm tạo thẳng DB chưa vào catalog cho
 *    tới khi invalidateCatalogCache; hash quay vòng đúng như không
 *    cache sau khi làm mới.
 * Chạy: npx tsx scripts/test-perf-cache.ts
 */
import { prisma } from "../src/lib/db";
import { getSettings, setSetting, enableSettingsCache, invalidateSettingsCache } from "../src/lib/settings";
import { buildCatalogGroups, catalogHash, enableCatalogCache, invalidateCatalogCache } from "../src/lib/discord-catalog";

let pass = 0, fail = 0;
function ok(cond: boolean, label: string) { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } }

const KEY = "perf_cache_probe";

async function main() {
  let productId = 0;
  try {
    /* ----- Settings: mặc định tắt = đọc tươi ----- */
    await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: "v1" }, update: { value: "v1" } });
    ok((await getSettings())[KEY] === "v1", "S1 mặc định: đọc thấy giá trị vừa ghi thẳng DB");
    await prisma.setting.update({ where: { key: KEY }, data: { value: "v2" } });
    ok((await getSettings())[KEY] === "v2", "S2 mặc định: ghi thẳng DB lần 2 vẫn thấy ngay (không cache)");

    /* ----- Settings: bật cache ----- */
    enableSettingsCache(60_000);
    ok((await getSettings())[KEY] === "v2", "S3 bật cache: lần đọc đầu nạp từ DB");
    await prisma.setting.update({ where: { key: KEY }, data: { value: "v3" } });
    ok((await getSettings())[KEY] === "v2", "S4 trong TTL: ghi thẳng DB chưa lan vào cache (đúng thiết kế TTL)");
    invalidateSettingsCache();
    ok((await getSettings())[KEY] === "v3", "S5 invalidate: đọc lại thấy v3");
    await setSetting(KEY, "v4");
    ok((await getSettings())[KEY] === "v4", "S6 setSetting cùng tiến trình: tự xoá cache, thấy ngay v4");
    // Object trả về là bản sao: caller sửa không làm bẩn cache.
    const leak = await getSettings();
    leak[KEY] = "HACKED";
    ok((await getSettings())[KEY] === "v4", "S7 caller sửa object trả về không làm bẩn cache");
    enableSettingsCache(0); // tắt lại cho phần catalog + dọn dẹp
    invalidateSettingsCache();

    /* ----- Catalog: bật cache ----- */
    const cat = await prisma.premiumCategory.findFirst();
    if (!cat) throw new Error("thiếu category seed");
    enableCatalogCache(60_000);
    const g0 = await buildCatalogGroups();
    const p = await prisma.premiumProduct.create({
      data: { categoryId: cat.id, name: "ZZ Perf Cache", slug: "zz-perf-cache", fulfillment: "MANUAL", active: true } as any,
    });
    productId = p.id;
    await prisma.premiumVariant.create({ data: { productId: p.id, name: "Gói ZZ", price: 123, cost: 100, active: true } as any });
    const g1 = await buildCatalogGroups();
    ok(catalogHash(g1) === catalogHash(g0) && !g1.some((g) => g.products.some((x) => x.id === p.id)),
      "C1 trong TTL: sản phẩm mới ghi thẳng DB chưa vào catalog (đúng thiết kế TTL)");
    invalidateCatalogCache();
    const g2 = await buildCatalogGroups();
    ok(g2.some((g) => g.products.some((x) => x.id === p.id && x.min === 123)), "C2 invalidate: catalog nạp lại, sản phẩm mới xuất hiện đúng giá");
    await prisma.premiumProduct.update({ where: { id: p.id }, data: { active: false } });
    invalidateCatalogCache();
    const g3 = await buildCatalogGroups();
    ok(catalogHash(g3) === catalogHash(g0), "C3 tắt sản phẩm + invalidate: hash quay về như ban đầu");
    enableCatalogCache(0);
    invalidateCatalogCache();
  } finally {
    if (productId) {
      await prisma.premiumVariant.deleteMany({ where: { productId } });
      await prisma.premiumProduct.deleteMany({ where: { id: productId } });
    }
    await prisma.setting.deleteMany({ where: { key: KEY } });
  }
  console.log(`\n${pass} PASS, ${fail} FAIL`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
