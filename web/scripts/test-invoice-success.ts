import "./test-bootstrap";
import sharp from "sharp";
import fs from "fs";
import { buildSuccessInvoiceSvg, renderSuccessInvoice } from "../src/lib/invoice-success";
import { formatVnd } from "../src/lib/discord-money";

/**
 * Test renderer ẢNH hoá đơn thanh toán (mẫu Puni Store Tín gửi
 * 2026-11-29): kiểm cấu trúc SVG (số tiền khớp formatVnd, dòng
 * giảm chỉ hiện khi có giảm, icon CHUẨN Lucide/Simple Icons,
 * KHÔNG còn icon sản phẩm, 6 trạng thái success/processing/
 * failed/awaiting/canceled/refunded đúng tiêu đề + nhãn + đĩa),
 * PNG hợp lệ, và ghi các ảnh mẫu ra thư mục bằng chứng cho Tín
 * duyệt.
 */

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}

async function saveProof(name: string, buf: Buffer) {
  const dir = "/home/hatch/workspace/smm-anh";
  if (!fs.existsSync(dir)) return;
  await sharp(buf).png().toFile(`${dir}/${name}`);
}

const PAID_AT = new Date("2026-11-29T11:55:00+07:00");

async function main() {
  // 1) Mẫu chính theo brief: CapCut Pro ×1, 15.080đ, PRE100006,
  //    Chuyển khoản, KHÔNG giảm giá.
  const input1 = {
    orderCode: "PRE100006",
    paidAt: PAID_AT,
    methodLabel: "Chuyển khoản",
    lines: [{ name: "CapCut Pro — Pro/Team cấp sẵn 7 ngày", qty: 1, unitVnd: 15080 }],
    discountVnd: 0,
  };
  const svg1 = await buildSuccessInvoiceSvg(input1);
  ok("mẫu 1: có mã đơn #PRE100006", svg1.includes("#PRE100006"));
  ok("mẫu 1: giờ VN dd/MM/yyyy HH:mm", svg1.includes("29/11/2026 11:55"));
  ok("mẫu 1: phương thức Chuyển khoản", svg1.includes("Chuyển khoản"));
  ok("mẫu 1: tổng = 15.080đ qua formatVnd", svg1.includes(formatVnd(15080)));
  ok("mẫu 1: KHÔNG có dòng Giảm giá", !svg1.includes("Giảm giá"));
  ok("mẫu 1: không có ký hiệu $", !svg1.includes("$"));
  ok("mẫu 1: có hộp hỗ trợ discord.gg/punistore", svg1.includes("discord.gg/punistore"));
  ok("mẫu 1: có tiêu đề Thanh toán thành công!", svg1.includes("Thanh toán thành công!"));
  ok("mẫu 1: nhãn ô giữa = Thời gian thanh toán", svg1.includes("Thời gian thanh toán"));
  // Icon CHUẨN: vương miện Lucide + logo Discord Simple Icons.
  ok("mẫu 1: vương miện Lucide (path chuẩn)", svg1.includes("M11.562 3.266"));
  ok("mẫu 1: logo Discord Simple Icons (path chuẩn)", svg1.includes("M20.317 4.3698"));
  // KHÔNG còn icon sản phẩm: không màu chip cũ nào + tên bắt đầu x=88.
  const chipColors = ["#2563eb", "#0e9594", "#e8590c", "#c2255c", "#2f9e44"];
  ok("mẫu 1: không còn chip icon sản phẩm", chipColors.every((c) => !svg1.includes(c)));
  ok("mẫu 1: tên sản phẩm bắt đầu từ mép trái cột (x=88)", svg1.includes('<text x="88"'));

  const png1 = await renderSuccessInvoice(input1);
  const meta1 = await sharp(png1).metadata();
  ok("mẫu 1: PNG ngang 1024", meta1.format === "png" && meta1.width === 1024, `${meta1.format} ${meta1.width}x${meta1.height}`);
  ok("mẫu 1: dung lượng hợp lệ", png1.length > 50_000, String(png1.length));
  await saveProof("invoice-success-puni-icons-20261129.png", png1);

  // 2) Biến thể CÓ giảm giá 5.000đ → tổng 10.080đ.
  const input2 = { ...input1, discountVnd: 5000 };
  const svg2 = await buildSuccessInvoiceSvg(input2);
  ok("mẫu 2: có dòng Giảm giá", svg2.includes("Giảm giá"));
  ok("mẫu 2: số giảm -5.000đ", svg2.includes(formatVnd(-5000)));
  ok("mẫu 2: tổng sau giảm 10.080đ", svg2.includes(formatVnd(10080)));
  const png2 = await renderSuccessInvoice(input2);
  await saveProof("invoice-success-puni-icons-discount-20261129.png", png2);

  // 2b) Trạng thái PROCESSING — cùng dữ kiện đơn mẫu 1.
  const svgP = await buildSuccessInvoiceSvg({ ...input1, status: "processing" });
  ok("processing: tiêu đề đang xử lý", svgP.includes("Thanh toán đang được xử lý!"));
  ok("processing: dòng phụ chờ xác nhận", svgP.includes("Vui lòng chờ xác nhận thanh toán."));
  ok("processing: nhãn ô giữa = Thời gian", svgP.includes(">Thời gian<"));
  ok("processing: KHÔNG còn nhãn Thời gian thanh toán", !svgP.includes("Thời gian thanh toán"));
  ok("processing: tổng vẫn 15.080đ", svgP.includes(formatVnd(15080)));
  ok("processing: kim đồng hồ Lucide clock", svgP.includes("M12 6v6l4 2"));
  const pngP = await renderSuccessInvoice({ ...input1, status: "processing" });
  const metaP = await sharp(pngP).metadata();
  ok("processing: PNG hợp lệ", metaP.format === "png" && metaP.width === 1024 && pngP.length > 50_000, `${metaP.format} ${pngP.length}`);
  await saveProof("invoice-processing-puni-20261129.png", pngP);

  // 2c) Trạng thái FAILED — cùng dữ kiện đơn mẫu 1.
  const svgF = await buildSuccessInvoiceSvg({ ...input1, status: "failed" });
  ok("failed: tiêu đề thất bại", svgF.includes("Thanh toán thất bại!"));
  ok("failed: dòng phụ chưa được thanh toán", svgF.includes("chưa được thanh toán"));
  ok("failed: nhãn ô giữa = Thời gian", svgF.includes(">Thời gian<"));
  ok("failed: KHÔNG còn nhãn Thời gian thanh toán", !svgF.includes("Thời gian thanh toán"));
  ok("failed: tổng vẫn 15.080đ", svgF.includes(formatVnd(15080)));
  const pngF = await renderSuccessInvoice({ ...input1, status: "failed" });
  const metaF = await sharp(pngF).metadata();
  ok("failed: PNG hợp lệ", metaF.format === "png" && metaF.width === 1024 && pngF.length > 50_000, `${metaF.format} ${pngF.length}`);
  await saveProof("invoice-failed-puni-20261129.png", pngF);

  // 2d) Trạng thái AWAITING (Chờ thanh toán) — cùng dữ kiện đơn mẫu 1.
  const svgA = await buildSuccessInvoiceSvg({ ...input1, status: "awaiting" });
  ok("awaiting: tiêu đề Chờ thanh toán!", svgA.includes("Chờ thanh toán!"));
  ok("awaiting: dòng phụ đang chờ thanh toán", svgA.includes("đang chờ thanh toán"));
  ok("awaiting: dòng phụ hoàn tất thanh toán", svgA.includes("Vui lòng hoàn tất thanh toán để đơn được xử lý."));
  ok("awaiting: nhãn ô giữa = Thời gian", svgA.includes(">Thời gian<"));
  ok("awaiting: KHÔNG còn nhãn Thời gian thanh toán", !svgA.includes("Thời gian thanh toán"));
  ok("awaiting: tổng vẫn 15.080đ", svgA.includes(formatVnd(15080)));
  ok("awaiting: đĩa chàm (#818cf8 → #4f46e5)", svgA.includes("#818cf8") && svgA.includes("#4f46e5"));
  ok("awaiting: icon hourglass Lucide", svgA.includes("M17 22v-4.172"));
  const pngA = await renderSuccessInvoice({ ...input1, status: "awaiting" });
  const metaA = await sharp(pngA).metadata();
  ok("awaiting: PNG hợp lệ", metaA.format === "png" && metaA.width === 1024 && pngA.length > 50_000, `${metaA.format} ${pngA.length}`);
  await saveProof("invoice-awaiting-puni-20261129.png", pngA);

  // 2e) Trạng thái CANCELED (Đã huỷ) — cùng dữ kiện đơn mẫu 1.
  const svgC = await buildSuccessInvoiceSvg({ ...input1, status: "canceled" });
  ok("canceled: tiêu đề Đơn hàng đã huỷ!", svgC.includes("Đơn hàng đã huỷ!"));
  ok("canceled: dòng phụ đã bị huỷ", svgC.includes("Đơn hàng của bạn đã bị huỷ."));
  ok("canceled: nhãn ô giữa = Thời gian", svgC.includes(">Thời gian<"));
  ok("canceled: KHÔNG còn nhãn Thời gian thanh toán", !svgC.includes("Thời gian thanh toán"));
  ok("canceled: tổng vẫn 15.080đ", svgC.includes(formatVnd(15080)));
  ok("canceled: đĩa xám slate (#94a3b8 → #64748b)", svgC.includes("#94a3b8") && svgC.includes("#64748b"));
  ok("canceled: icon ban Lucide", svgC.includes("m4.9 4.9 14.2 14.2"));
  const pngC = await renderSuccessInvoice({ ...input1, status: "canceled" });
  const metaC = await sharp(pngC).metadata();
  ok("canceled: PNG hợp lệ", metaC.format === "png" && metaC.width === 1024 && pngC.length > 50_000, `${metaC.format} ${pngC.length}`);
  await saveProof("invoice-canceled-puni-20261129.png", pngC);

  // 2f) Trạng thái REFUNDED (Đã hoàn tiền) — cùng dữ kiện đơn mẫu 1.
  const svgR = await buildSuccessInvoiceSvg({ ...input1, status: "refunded" });
  ok("refunded: tiêu đề Đã hoàn tiền!", svgR.includes("Đã hoàn tiền!"));
  ok("refunded: dòng phụ hoàn lại cho bạn", svgR.includes("đã được hoàn lại cho bạn."));
  ok("refunded: nhãn ô giữa = Thời gian", svgR.includes(">Thời gian<"));
  ok("refunded: KHÔNG còn nhãn Thời gian thanh toán", !svgR.includes("Thời gian thanh toán"));
  ok("refunded: thanh tổng đổi nhãn Tổng tiền hoàn lại", svgR.includes("Tổng tiền hoàn lại"));
  ok("refunded: KHÔNG còn nhãn Tổng thanh toán", !svgR.includes("Tổng thanh toán"));
  ok("refunded: tổng vẫn 15.080đ", svgR.includes(formatVnd(15080)));
  ok("refunded: đĩa teal (#2dd4bf → #0d9488)", svgR.includes("#2dd4bf") && svgR.includes("#0d9488"));
  ok("refunded: icon rotate-ccw Lucide", svgR.includes("9.75 9.75 0 0 0-6.74 2.74"));
  const pngR = await renderSuccessInvoice({ ...input1, status: "refunded" });
  const metaR = await sharp(pngR).metadata();
  ok("refunded: PNG hợp lệ", metaR.format === "png" && metaR.width === 1024 && pngR.length > 50_000, `${metaR.format} ${pngR.length}`);
  await saveProof("invoice-refunded-puni-20261129.png", pngR);

  // 2g) REFUNDED có giảm giá: dòng Giảm giá vẫn hiện + tổng hoàn
  //     lại = 15.080 − 5.000 = 10.080đ.
  const svgRG = await buildSuccessInvoiceSvg({ ...input1, status: "refunded", discountVnd: 5000 });
  ok("refunded+giảm: có dòng Giảm giá", svgRG.includes("Giảm giá"));
  ok("refunded+giảm: số giảm -5.000đ", svgRG.includes(formatVnd(-5000)));
  ok("refunded+giảm: tổng hoàn lại 10.080đ", svgRG.includes(formatVnd(10080)));

  // 3) Nhiều sản phẩm + số lượng > 1: tổng tiền hàng phải khớp
  //    Σ đơn giá × SL; phương thức Crypto (USDT).
  const input3 = {
    orderCode: "ST-2026-000123",
    paidAt: PAID_AT,
    methodLabel: "Crypto (USDT)",
    lines: [
      { name: "CapCut Pro — Pro/Team cấp sẵn 7 ngày", qty: 2, unitVnd: 15080 },
      { name: "CapCut Pro — Pro/Team dùng thử 30 ngày", qty: 1, unitVnd: 45000 },
      { name: "Discord Decor — Avatar Decoration Hoa Anh Đào Phiên Bản Giới Hạn Mùa Xuân", qty: 3, unitVnd: 99000 },
    ],
    discountVnd: 0,
  };
  const svg3 = await buildSuccessInvoiceSvg(input3);
  const subtotal3 = 15080 * 2 + 45000 + 99000 * 3;
  ok("mẫu 3: thành tiền dòng ×2", svg3.includes(formatVnd(15080 * 2)));
  ok("mẫu 3: thành tiền dòng ×3", svg3.includes(formatVnd(99000 * 3)));
  ok("mẫu 3: tổng tiền hàng khớp Σ", svg3.includes(formatVnd(subtotal3)), formatVnd(subtotal3));
  ok("mẫu 3: phương thức Crypto (USDT)", svg3.includes("Crypto (USDT)"));
  ok("mẫu 3: mã đơn ST-", svg3.includes("#ST-2026-000123"));
  const png3 = await renderSuccessInvoice(input3);
  const meta3 = await sharp(png3).metadata();
  ok("mẫu 3: nhiều dòng → thẻ cao hơn mẫu 1", (meta3.height ?? 0) > (meta1.height ?? 0), `${meta3.height} vs ${meta1.height}`);

  console.log(`\n${pass} PASS / ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
