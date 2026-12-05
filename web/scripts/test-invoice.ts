import "./test-bootstrap";
import sharp from "sharp";
import fs from "fs";
import { prisma } from "../src/lib/db";
import { renderInvoice } from "../src/lib/invoice";
import { buildInvoiceForOrder, buildInvoiceDataForOrder, invoiceEmbedData } from "../src/lib/invoice-send";
import { vnd } from "../src/lib/format";

/** Ảnh mẫu chỉ ghi khi thư mục bằng chứng tồn tại (máy của Bé) —
 *  trên CI runner không có thư mục này thì bỏ qua, không fail test. */
async function saveProof(name: string, buf: Buffer) {
  const dir = "/home/hatch/workspace/smm-anh";
  if (!fs.existsSync(dir)) return;
  await sharp(buf).png().toFile(`${dir}/${name}`);
}

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}

async function main() {
  // 1) Renderer với đúng số Tín chỉnh trên canvas + luật chữ ngắn.
  const sample = await renderInvoice({
    orderCode: "PRE100123",
    paidAtText: "20/11/2026",
    methodText: "Ngân hàng",
    lines: [
      { name: "CapCut Pro — Gói 12 tháng", qty: 1, unitText: "350.000đ", totalText: "350.000đ" },
      { name: "Discord Nitro — Gói 1 tháng", qty: 2, unitText: "135.000đ", totalText: "270.000đ" },
    ],
    subtotalText: "620.000đ",
    discountText: "-20.000đ",
    totalText: "600.000đ",
    note: null,
  });
  const meta = await sharp(sample).metadata();
  ok("renderer: PNG 1024x1536", meta.width === 1024 && meta.height === 1536 && meta.format === "png");
  ok("renderer: dung lượng hợp lệ", sample.length > 200_000, String(sample.length));
  await saveProof("invoice-sample-v3.png", sample);

  // 2) buildInvoiceForOrder trên dữ liệu đơn thật (fixture trong DB local).
  const suffix = String(Date.now() % 100000);
  const user = await prisma.user.create({
    data: { username: `inv_test_${suffix}`, email: `inv_test_${suffix}@test.local`, passwordHash: "x", role: "USER", apiKey: `invtest${suffix}${suffix}`, depositCode: `I${suffix}`.padEnd(6, "0").slice(0, 6) } as any,
  });
  const category = await prisma.premiumCategory.create({
    data: { name: "Inv Test", slug: `inv-test-${suffix}` } as any,
  });
  const product = await prisma.premiumProduct.create({
    data: { categoryId: category.id, name: "CapCut Pro", slug: `inv-test-${suffix}`, color: "#3178fc", fulfillment: "MANUAL" } as any,
  });
  const variant = await prisma.premiumVariant.create({
    data: { productId: product.id, name: "Gói 12 tháng", price: 35000, cost: 0, warrantyDays: 30 } as any,
  });
  const pp = await prisma.purchasePayment.create({
    data: {
      code: `MUA99${suffix}`, userId: user.id, method: "SEPAY", amount: 600000,
      status: "EXECUTED", snapshot: "{}", paidAt: new Date("2026-11-20T14:15:00Z"),
    } as any,
  });
  const order = await prisma.premiumOrder.create({
    data: {
      code: `PRE99${suffix}`, userId: user.id, variantId: variant.id, quantity: 2,
      total: 60000, promoDiscount: 10000, passDiscount: 0, status: "DELIVERED",
      purchasePaymentId: pp.id, purchaseLineNo: 0, deliveryData: "key-xxx",
    } as any,
  });
  const buf = await buildInvoiceForOrder(order as any, vnd);
  ok("buildInvoiceForOrder: trả buffer", !!buf && buf.length > 200_000);
  if (buf) {
    const m2 = await sharp(buf).metadata();
    ok("buildInvoiceForOrder: PNG 1024x1536", m2.width === 1024 && m2.height === 1536);
    await saveProof("invoice-fixture-v1.png", buf);
  }
  // Đơn số dư (không phiên cổng) vẫn dựng được.
  const order2 = await prisma.premiumOrder.create({
    data: {
      code: `PRE98${suffix}`, userId: user.id, variantId: variant.id, quantity: 1,
      total: 35000, status: "DELIVERED", deliveryData: "key-yyy",
    } as any,
  });
  const buf2 = await buildInvoiceForOrder(order2 as any, vnd);
  ok("buildInvoiceForOrder: đơn số dư ví dựng được", !!buf2 && buf2.length > 200_000);

  // 3) Dữ liệu hoá đơn cho embed chữ của bot (lệnh Tín 2026-11-28: DM
  // hoá đơn không gửi ảnh nữa) — CÙNG bộ số liệu với ảnh ở mục 2.
  const data = await buildInvoiceDataForOrder(order as any, vnd);
  ok("buildInvoiceDataForOrder: có dữ liệu", !!data);
  if (data) {
    ok("data: mã đơn", data.orderCode === order.code);
    ok("data: SePay -> nhãn 'Ngân hàng'", data.methodText === "Ngân hàng", data.methodText);
    ok("data: ngày thanh toán chỉ ngày dd/MM/yyyy", data.paidAtText === "20/11/2026", data.paidAtText);
    ok("data: 1 dòng sản phẩm", data.lines.length === 1);
    ok("data: dòng = tên SP — gói × SL", data.lines[0].name === "CapCut Pro — Gói 12 tháng" && data.lines[0].qty === 2, data.lines[0].name);
    ok("data: đơn giá = tạm tính / SL", data.lines[0].unitText === vnd(35000), data.lines[0].unitText);
    ok("data: thành tiền = tạm tính", data.lines[0].totalText === vnd(70000), data.lines[0].totalText);
    ok("data: tạm tính = tổng + giảm giá", data.subtotalText === vnd(70000), data.subtotalText);
    ok("data: giảm giá kèm dấu -", data.discountText === `-${vnd(10000)}`, String(data.discountText));
    ok("data: tổng thanh toán", data.totalText === vnd(60000), data.totalText);

    const emb = invoiceEmbedData(data);
    const byName = new Map(emb.fields.map((f) => [f.name, f.value]));
    ok("embed: title có mã đơn", emb.title.includes(order.code));
    ok("embed: đủ trường chính", ["Mã đơn", "Ngày thanh toán", "Phương thức", "Sản phẩm", "Tạm tính", "Giảm giá", "Tổng thanh toán"].every((n) => byName.has(n)), [...byName.keys()].join(","));
    ok("embed: phương thức 'Ngân hàng'", byName.get("Phương thức") === "Ngân hàng");
    ok("embed: dòng sản phẩm có tên + SL + thành tiền", (byName.get("Sản phẩm") || "").includes("CapCut Pro") && (byName.get("Sản phẩm") || "").includes("× 2") && (byName.get("Sản phẩm") || "").includes(vnd(70000)));
    ok("embed: tổng thanh toán nổi bật", byName.get("Tổng thanh toán") === `**${vnd(60000)}**`);
    ok("embed: footer là câu bảo hành của ảnh", emb.footer.includes("bảo hành"));
    ok("embed: không một tham chiếu file ảnh nào", !JSON.stringify(emb).includes(".png") && !JSON.stringify(emb).includes("attachment://"));
  }
  const data2 = await buildInvoiceDataForOrder(order2 as any, vnd);
  ok("data: đơn không phiên cổng -> 'Số dư ví'", !!data2 && data2.methodText === "Số dư ví", data2?.methodText);
  ok("data: không giảm giá -> discountText null", !!data2 && data2.discountText === null);
  if (data2) {
    const emb2 = invoiceEmbedData(data2);
    ok("embed: không giảm giá thì không field Giảm giá", !emb2.fields.some((f) => f.name === "Giảm giá"));
  }

  // Dọn fixture.
  await prisma.premiumOrder.deleteMany({ where: { id: { in: [order.id, order2.id] } } });
  await prisma.purchasePayment.delete({ where: { id: pp.id } });
  await prisma.premiumVariant.delete({ where: { id: variant.id } });
  await prisma.premiumProduct.delete({ where: { id: product.id } });
  await prisma.premiumCategory.delete({ where: { id: category.id } });
  await prisma.user.delete({ where: { id: user.id } });

  console.log(fail === 0 ? `ALL ${pass} PASS, 0 FAIL` : `${pass} PASS, ${fail} FAIL`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
