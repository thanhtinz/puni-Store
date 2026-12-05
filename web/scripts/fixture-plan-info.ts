/** FIXTURE test (chỉ DB test): sản phẩm demo cho card THÔNG TIN
 *  GÓI — 1 gói CÓ điền detail, 1 gói để TRỐNG. Chạy với
 *  DATABASE_URL trỏ DB test (bootstrap chặn production). */
import "./test-bootstrap";
import { prisma } from "../src/lib/db";

async function main(): Promise<void> {
  const cat = await prisma.premiumCategory.findFirst({ where: { active: true }, orderBy: { id: "asc" } });
  if (!cat) throw new Error("DB test chưa có danh mục active nào");
  const old = await prisma.premiumProduct.findUnique({ where: { slug: "demo-plan-info" } });
  if (old) {
    await prisma.premiumVariant.deleteMany({ where: { productId: old.id } });
    await prisma.premiumProduct.delete({ where: { id: old.id } });
  }
  const p = await prisma.premiumProduct.create({
    data: {
      name: "Demo Thông Tin Gói",
      slug: "demo-plan-info",
      categoryId: cat.id,
      active: true,
      fulfillment: "MANUAL",
      description: "Sản phẩm demo để kiểm chứng card Thông tin gói theo từng gói.\nMỗi gói có nội dung riêng.",
    },
  });
  await prisma.premiumVariant.create({
    data: {
      productId: p.id,
      name: "1 tháng",
      price: 50000,
      sort: 1,
      active: true,
      detail: "<p><strong>Gói 1 tháng bao gồm:</strong></p><ul><li>Tài khoản riêng chính chủ</li><li>Bảo hành toàn thời gian sử dụng</li><li>Hỗ trợ nâng cấp từ gói cũ</li></ul>",
    },
  });
  await prisma.premiumVariant.create({
    data: {
      productId: p.id,
      name: "12 tháng",
      price: 499000,
      sort: 2,
      active: true,
      detail: null,
    },
  });
  console.log("fixture ok:", p.id, p.slug, "cat:", cat.slug);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
