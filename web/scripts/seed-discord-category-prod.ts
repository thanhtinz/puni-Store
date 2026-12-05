/**
 * SEED DANH MỤC "Discord" — CHẠY TRÊN PRODUCTION (DB bot
 * puni_store qua PUNI_STORE_DATABASE_URL trong .env của app).
 *
 * Tín lệnh 2026-12-03 15:42: "Seed danh mục discord đi cho
 * trang trí decor, boost thuộc danh mục discord".
 *
 * - Tạo Category name "Discord", slug "discord", active=true
 *   trong bảng "Category" của catalog phía bot (idempotent
 *   theo slug — chạy lại không tạo trùng). Admin danh mục đọc
 *   cùng nguồn listPuniCatalog nên thấy nó như danh mục thường.
 * - Gán SẢN PHẨM NEO BOOST (slug "boost-discord", active=false
 *   — điểm neo kênh đánh giá Boost) vào danh mục này: Boost
 *   thuộc danh mục Discord ở tầng dữ liệu.
 * - Trang trí (decor) KHÔNG có hàng trong catalog bot (dữ liệu
 *   decor nằm ở SubSavr/DB web) nên không gán ở tầng dữ liệu
 *   được; bề mặt web ánh xạ decor vào danh mục Discord ở tầng
 *   hiển thị (nhãn + breadcrumb trang chi tiết, ô lọc "Discord"
 *   ở lưới shop — xem web-shop-v10.tsx và pub/san-pham).
 *
 * GUARD: chỉ chạy khi DB đích đúng là "puni_store"; cuối
 * script đối chiếu CỨNG (danh mục tồn tại + đang bật + sản
 * phẩm neo đã gán đúng) — lệch thì exit 2.
 */
import {
  PUNI_BOOST_PRODUCT_SLUG,
  getPuniBoostFeedbackProductId,
  getPuniPool,
  listPuniCatalog,
  savePuniCategory,
} from "../src/lib/puni-store-db";

async function main() {
  const p = getPuniPool();
  const db = await p.query(`SELECT current_database() AS d`);
  const dbName = String((db.rows[0] as { d?: string } | undefined)?.d ?? "");
  if (dbName !== "puni_store") {
    console.error(`⛔ DB đích không phải "puni_store" (đang là "${dbName}") — DỪNG.`);
    process.exit(1);
  }

  const before = await listPuniCatalog();
  let cat = before.categories.find((c) => c.slug === "discord") ?? null;
  if (!cat) {
    const { id } = await savePuniCategory({ name: "Discord", slug: "discord", sortOrder: 10, active: true });
    console.log(`+ Tạo danh mục Discord: id=${id}`);
  } else if (!cat.active || cat.name !== "Discord") {
    await savePuniCategory({ id: cat.id, name: "Discord", slug: "discord", sortOrder: cat.sortOrder, active: true });
    console.log(`~ Cập nhật danh mục Discord sẵn có: id=${cat.id}`);
  } else {
    console.log(`= Danh mục Discord đã có sẵn: id=${cat.id}`);
  }

  const pid = await getPuniBoostFeedbackProductId();
  if (!pid) {
    console.error("⛔ Không dựng được sản phẩm neo Boost (boost-discord) — DỪNG.");
    process.exit(2);
  }

  const mid = await listPuniCatalog();
  cat = mid.categories.find((c) => c.slug === "discord") ?? null;
  if (!cat) {
    console.error("⛔ Sau khi seed vẫn không thấy danh mục Discord — DỪNG.");
    process.exit(2);
  }
  await p.query(`UPDATE "Product" SET "categoryId" = $1, "updatedAt" = now() WHERE id = $2`, [cat.id, pid]);
  console.log(`+ Gán sản phẩm neo Boost (${PUNI_BOOST_PRODUCT_SLUG}, id=${pid}) -> danh mục Discord (${cat.id})`);

  /* Đối chiếu cứng sau seed. */
  const after = await listPuniCatalog();
  const catAfter = after.categories.find((c) => c.slug === "discord");
  const anchor = after.products.find((x) => x.slug === PUNI_BOOST_PRODUCT_SLUG);
  const ok = !!catAfter && catAfter.active && !!anchor && anchor.categoryId === catAfter.id;
  console.log(JSON.stringify({
    category: catAfter ? { id: catAfter.id, name: catAfter.name, slug: catAfter.slug, active: catAfter.active, productCount: catAfter.productCount } : null,
    anchor: anchor ? { id: anchor.id, slug: anchor.slug, categoryId: anchor.categoryId, active: anchor.active } : null,
    totalCategories: after.categories.length,
  }, null, 2));
  await p.end().catch(() => undefined);
  if (!ok) {
    console.error("⛔ Đối chiếu sau seed KHÔNG khớp — kiểm tra lại.");
    process.exit(2);
  }
  console.log("✅ SEED DISCORD XONG — đối chiếu khớp.");
}

main().catch((e) => {
  console.error("⛔ Seed lỗi:", e);
  process.exit(1);
});
