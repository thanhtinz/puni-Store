import "./test-bootstrap";
/**
 * Test GIÁ NGUỒN SAU USD-HOÁ: hệ thống tiền USD cent nên —
 *   ThaTim/STANDARD (giá nguồn là VNĐ): giá đồng bộ quy về cent theo
 *   Provider.exchangeRate (số VNĐ = 1 USD, nhập ở form nhà cung cấp) —
 *   sửa exchangeRate thì giá thay đổi theo đúng công thức. Kèm kiểm
 *   chứng công tắc "Đồng bộ danh mục" của nguồn (lệnh Tín 2026-11-18).
 * Mock ThaTim: server node:http trong file này (port 3996,
 * action=category/balance).
 * (Phần A cũ kiểm giá nguồn FZR — FZR đã gỡ hẳn 2026-11-24 nên phần đó
 * bỏ theo; luật tỉ giá một nguồn nay nằm ở Admin → Quản lý tiền tệ.)
 *   npx tsx scripts/test-rate-source.ts
 */
import { createServer } from "node:http";
import { prisma } from "../src/lib/db";
import { syncProviderPremium } from "../src/lib/provider";

const SID = 999004;
const MARKUP = 20;
const stdSell = (vnd: number, markup: number) => Math.ceil(vnd * (1 + markup / 100)); // GĐ3: giá nguồn ThaTim là VNĐ — bán = vốn x (1+markup), KHÔNG qua tỉ giá nữa

let failures = 0;
const ok = (cond: boolean, label: string) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
  if (!cond) failures++;
};

async function cleanup() {
  const prods = (await prisma.premiumProduct.findMany({ where: { providerId: SID }, select: { id: true } })).map((x) => x.id);
  if (prods.length) {
    const vs = (await prisma.premiumVariant.findMany({ where: { productId: { in: prods } }, select: { id: true } })).map((v) => v.id);
    if (vs.length) {
      await prisma.premiumOrder.deleteMany({ where: { variantId: { in: vs } } });
      await prisma.premiumVariant.deleteMany({ where: { id: { in: vs } } });
    }
    await prisma.premiumProduct.deleteMany({ where: { id: { in: prods } } });
  }
  await prisma.provider.deleteMany({ where: { id: SID } });
}

/* Mock ThaTim: catalog 1 sản phẩm, 1 option 30 ngày giá 257.390đ. */
function startStdMock() {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const params = new URLSearchParams(body);
      res.setHeader("Content-Type", "application/json");
      if (params.get("action") === "category") {
        res.end(JSON.stringify({
          success: true,
          data: [{
            id: 77, name: "MockTube Premium", product_name: "MockTube Premium", category: "MockCat", category_name: "MockCat",
            time_data: [{ option_id: 1, cycle: 30, price: 257390, note: "Gói 1 tháng", is_active: true }],
          }],
        }));
      } else if (params.get("action") === "balance") {
        res.end(JSON.stringify({ success: true, data: { balance: "2573900", currency: "VND" } }));
      } else {
        res.end(JSON.stringify({ success: true, data: [] }));
      }
    });
  });
  return new Promise<typeof server>((r) => server.listen(3996, () => r(server)));
}

async function main() {
  const stdServer = await startStdMock();
  try {
    await cleanup();
    /* B) ThaTim: quy đổi theo exchangeRate ở form nhà cung cấp */
    await prisma.provider.create({
      data: { id: SID, kind: "PREMIUM", driver: "STANDARD", name: "MockStdRate", apiUrl: "http://127.0.0.1:3996/api/product", apiKey: "std_test", currency: "VND", exchangeRate: 25739, markupPercent: MARKUP, active: true },
    });
    const stdVariant = async () => {
      const p = await prisma.premiumProduct.findFirst({ where: { providerId: SID, providerProductId: "77" }, include: { variants: true } });
      return p?.variants[0];
    };
    const stdFresh = async () => (await prisma.provider.findUnique({ where: { id: SID } }))!;
    await syncProviderPremium(await stdFresh() as any);
    const v1 = await stdVariant();
    ok(v1?.price === stdSell(257390, MARKUP) && v1?.cost === 257390,
      `ThaTim: giá = ${v1?.price} / vốn = ${v1?.cost} (kỳ vọng ${stdSell(257390, MARKUP)} / 257390 — VNĐ thẳng)`);
    await prisma.provider.update({ where: { id: SID }, data: { exchangeRate: 10000 } });
    await syncProviderPremium(await stdFresh() as any);
    const v2 = await stdVariant();
    ok(v2?.price === stdSell(257390, MARKUP),
      `ThaTim đổi exchangeRate -> giá KHÔNG đổi (GĐ3: tỉ giá không còn trong giá nguồn VNĐ): giá = ${v2?.price} (kỳ vọng ${stdSell(257390, MARKUP)})`);

    /* B2) Tắt "Đồng bộ danh mục" của nguồn (lệnh Tín 2026-11-18): sản
       phẩm đã có giữ nguyên danh mục admin xếp, sync không tự chuyển. */
    const stdProd = await prisma.premiumProduct.findFirst({ where: { providerId: SID, providerProductId: "77" } });
    const srcCatId = stdProd!.categoryId;
    const adminCat = await prisma.premiumCategory.create({ data: { name: "Danh mục admin xếp (test)", slug: "danh-muc-admin-xep-test" } });
    await prisma.premiumProduct.update({ where: { id: stdProd!.id }, data: { categoryId: adminCat.id } });
    await prisma.provider.update({ where: { id: SID }, data: { syncCategories: false } });
    await syncProviderPremium(await stdFresh() as any);
    const keptCat = (await prisma.premiumProduct.findUnique({ where: { id: stdProd!.id } }))!.categoryId;
    ok(keptCat === adminCat.id, `syncCategories=false: giữ danh mục admin (${keptCat} == ${adminCat.id})`);
    await prisma.provider.update({ where: { id: SID }, data: { syncCategories: true } });
    await syncProviderPremium(await stdFresh() as any);
    const backCat = (await prisma.premiumProduct.findUnique({ where: { id: stdProd!.id } }))!.categoryId;
    ok(backCat === srcCatId, `syncCategories=true: sync chuyển về danh mục nguồn (${backCat} == ${srcCatId})`);
    await prisma.premiumCategory.delete({ where: { id: adminCat.id } }).catch(() => {});

    await cleanup();
    console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAIL`);
    process.exitCode = failures === 0 ? 0 : 1;
  } finally {
    stdServer.close();
  }
}

main().catch(async (e) => {
  console.error(e);
  await cleanup().catch(() => {});
  process.exitCode = 1;
});
