import "./test-bootstrap";
/* Test builder embed "đơn hàng đã thanh toán" (lib/discord-order-embed.ts)
 * — mẫu thẻ hoá đơn Tín gửi 2026-11-29:
 *  1. Cấu trúc payload đúng mẫu (author/tựa/cảm ơn/mục thông tin/mục
 *     sản phẩm/tổng + trạng thái/footer)
 *  2. Tiền VNĐ bằng formatVnd — TUYỆT ĐỐI không có "$"/"USD" trong payload
 *  3. Nhiều sản phẩm + số lượng > 1 (giá dòng = cả dòng, tên có ×N)
 *  4. Ánh xạ trạng thái PAID/DELIVERED/COMPLETED (+ PARTIAL cũ -> nhãn PAID)
 *  5. Giờ Việt Nam dạng "29/11/2026 11:55" (kể cả ca qua ngày)
 *  6. Tên shop = tên server động truyền vào + lùi về SERVER_NAME_FALLBACK
 * Chạy: npx tsx scripts/test-discord-order-embed.ts (thuần, không cần DB). */
import {
  buildPaidOrderEmbedData, paidOrderStatusLabel, formatVnDateTime,
  PAID_ORDER_EMBED_COLOR, type PaidOrderEmbedInput,
} from "../src/lib/discord-order-embed";
import { SERVER_NAME_FALLBACK } from "../src/lib/discord-server-name";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const T = new Date("2026-11-29T04:55:00.000Z"); // = 11:55 giờ Việt Nam

/* 1+2+6. Đơn mẫu đúng dáng thật: CapCut Pro ×1 = 15.080đ, PRE100006 */
const d = buildPaidOrderEmbedData({
  code: "PRE100006",
  status: "PAID",
  customerDiscordId: "847746890808164383",
  createdAt: T,
  items: [{ productName: "CapCut Pro", variantName: "Pro/Team cấp sẵn 7 ngày", quantity: 1, lineTotalVnd: 15080 }],
  totalVnd: 15080,
  shopName: "Puni bán hàng",
});
check("1a author = tên shop cấu hình", d.author === "Puni bán hàng", d.author);
check("1b màu xanh lá thành công", d.color === PAID_ORDER_EMBED_COLOR && d.color === 0x059669);
check("1c tiêu đề", d.title === "Đơn hàng thành công!");
check("1d mô tả cảm ơn đúng mẫu", d.description === "Cảm ơn bạn đã mua hàng. Đơn hàng của bạn đã được xử lý thành công.");
check("1e footer tên shop + hệ thống tự động", d.footer === "Puni bán hàng • Hệ thống xử lý đơn tự động", d.footer);
check("1f đủ 4 field theo thứ tự mẫu", d.fields.map((f) => f.name).join("|") === "THÔNG TIN ĐƠN HÀNG|SẢN PHẨM|Tổng thanh toán|Trạng thái", d.fields.map((f) => f.name));
const info = d.fields[0].value;
check("1g thông tin: mã đơn", info.includes("Mã đơn hàng: **PRE100006**"), info);
check("1h thông tin: khách là mention", info.includes("Khách hàng: <@847746890808164383>"), info);
check("1i thông tin: thời gian VN", info.includes("Thời gian: 29/11/2026 11:55"), info);
check("1j sản phẩm: tên — gói ×1 + giá dòng", d.fields[1].value === "**CapCut Pro — Pro/Team cấp sẵn 7 ngày ×1**\n15.080đ", d.fields[1].value);
check("1k tổng nổi bật VNĐ", d.fields[2].value === "**15.080đ**", d.fields[2].value);
check("1l trạng thái PAID", d.fields[3].value === "Đã thanh toán", d.fields[3].value);
const payload = JSON.stringify(d);
check("2a payload KHÔNG có ký tự $", !payload.includes("$"), payload);
check("2b payload KHÔNG có USD", !payload.includes("USD"), payload);
check("2c payload không hardcode SUNNY", !payload.includes("SUNNY"), payload);

/* 3. Nhiều sản phẩm, số lượng > 1 */
const d2 = buildPaidOrderEmbedData({
  code: "ST-2026-000002",
  status: "COMPLETED",
  customerName: "Khách lẻ",
  createdAt: T,
  items: [
    { productName: "CapCut Pro", variantName: "Pro/Team cấp sẵn 7 ngày", quantity: 2, lineTotalVnd: 30160 },
    { productName: "Discord Decor", variantName: null, quantity: 3, lineTotalVnd: 45000 },
  ],
  totalVnd: 75160,
  shopName: "Puni bán hàng",
});
check("3a dòng 1 ×2 giá cả dòng", d2.fields[1].value.includes("**CapCut Pro — Pro/Team cấp sẵn 7 ngày ×2**\n30.160đ"), d2.fields[1].value);
check("3b dòng 2 không gói vẫn có ×3", d2.fields[1].value.includes("**Discord Decor ×3**\n45.000đ"), d2.fields[1].value);
check("3c hai sản phẩm cách nhau dòng trống", d2.fields[1].value.split("\n\n").length === 2, d2.fields[1].value);
check("3d tổng nhiều sản phẩm", d2.fields[2].value === "**75.160đ**", d2.fields[2].value);
check("3e khách không có Discord id -> hiện tên", d2.fields[0].value.includes("Khách hàng: Khách lẻ"), d2.fields[0].value);
check("3f mã đơn ST- giữ nguyên", d2.fields[0].value.includes("**ST-2026-000002**"), d2.fields[0].value);

/* 4. Ánh xạ trạng thái */
check("4a PAID", paidOrderStatusLabel("PAID") === "Đã thanh toán");
check("4b DELIVERED", paidOrderStatusLabel("DELIVERED") === "Đã thanh toán · Đã giao hàng");
check("4c COMPLETED", paidOrderStatusLabel("COMPLETED") === "Đã thanh toán · Hoàn thành");
check("4d PARTIAL (đã bỏ trạng thái) rơi về nhãn PAID", paidOrderStatusLabel("PARTIAL") === "Đã thanh toán");
check("4e trạng thái lạ trả nguyên mã (không nói sai)", paidOrderStatusLabel("AWAITING_PAYMENT") === "AWAITING_PAYMENT");

/* 5. Định dạng giờ Việt Nam */
check("5a đúng dạng dd/MM/yyyy HH:mm", formatVnDateTime(T) === "29/11/2026 11:55", formatVnDateTime(T));
check("5b qua ngày theo giờ VN", formatVnDateTime(new Date("2026-11-29T17:30:00.000Z")) === "30/11/2026 00:30", formatVnDateTime(new Date("2026-11-29T17:30:00.000Z")));
check("5c nhận chuỗi ISO", formatVnDateTime("2026-11-29T04:55:00.000Z") === "29/11/2026 11:55");

/* 6. Tên shop lùi về mặc định = SERVER_NAME_FALLBACK (tên server) */
const d3 = buildPaidOrderEmbedData({ code: "PRE1", status: "PAID", createdAt: T, items: [], totalVnd: 0, shopName: "  " });
check("6a shopName trống -> SERVER_NAME_FALLBACK", d3.author === SERVER_NAME_FALLBACK && d3.footer.startsWith(SERVER_NAME_FALLBACK + " • "), d3.footer);
check("6b không sản phẩm -> SẢN PHẨM hiện —, tổng 0đ", d3.fields[1].value === "—" && d3.fields[2].value === "**0đ**", d3.fields);

/* 7. PHƯƠNG ÁN A "columns" — cặp field inline nhãn | giá trị (Tín 12:34
 * EST: "cho nó căn 2 bên như ảnh") */
const base: PaidOrderEmbedInput = {
  code: "PRE100006", status: "PAID", customerDiscordId: "847746890808164383",
  createdAt: T,
  items: [{ productName: "CapCut Pro", variantName: "Pro/Team cấp sẵn 7 ngày", quantity: 1, lineTotalVnd: 15080 }],
  totalVnd: 15080, shopName: "Puni bán hàng",
};
const dc = buildPaidOrderEmbedData({ ...base, layout: "columns" });
const pairAt = (fields: typeof dc.fields, label: string) => {
  const i = fields.findIndex((f) => f.value === label);
  return i >= 0 ? fields[i + 1] : undefined;
};
check("7a columns: mở đầu bằng header THÔNG TIN ĐƠN HÀNG", dc.fields[0].name === "THÔNG TIN ĐƠN HÀNG" && dc.fields[0].inline === false);
check("7b columns: cặp Mã đơn hàng | **PRE100006** đều inline", pairAt(dc.fields, "Mã đơn hàng")?.value === "**PRE100006**" && pairAt(dc.fields, "Mã đơn hàng")?.inline === true, dc.fields);
check("7c columns: cặp Khách hàng | mention đậm", pairAt(dc.fields, "Khách hàng")?.value === "**<@847746890808164383>**", dc.fields);
check("7d columns: cặp Thời gian | giờ VN", pairAt(dc.fields, "Thời gian")?.value === "**29/11/2026 11:55**", dc.fields);
check("7e columns: SẢN PHẨM giữ dạng tên đậm + giá dòng", dc.fields.some((f) => f.name === "SẢN PHẨM" && f.value === "**CapCut Pro — Pro/Team cấp sẵn 7 ngày ×1**\n15.080đ"), dc.fields);
check("7f columns: cặp Tổng thanh toán | **15.080đ**", pairAt(dc.fields, "Tổng thanh toán")?.value === "**15.080đ**", dc.fields);
check("7g columns: cặp Trạng thái | Đã thanh toán", pairAt(dc.fields, "Trạng thái")?.value === "**Đã thanh toán**", dc.fields);
check("7h columns: payload không $ / không USD", !JSON.stringify(dc).includes("$") && !JSON.stringify(dc).includes("USD"));

/* 8. PHƯƠNG ÁN B "mono" — 1 code block, giá trị thẳng một cột */
const dm = buildPaidOrderEmbedData({ ...base, customerName: "Thanh Tín", layout: "mono" });
const blockField = dm.fields.find((f) => f.value.startsWith("```"));
check("8a mono: có field code block", !!blockField, dm.fields);
const blockLines = (blockField?.value ?? "").replace(/^```\n/, "").replace(/\n```$/, "").split("\n");
const valueStart = (label: string, value: string) => {
  const line = blockLines.find((l) => l.startsWith(label));
  if (!line || !line.includes(value)) return -1;
  const chars = [...line];
  // Cột bắt đầu của giá trị = ký tự khác khoảng trắng đầu tiên sau nhãn.
  return chars.findIndex((c, i) => i >= [...label].length && c !== " ");
};
check("8b mono: 4 hàng nhãn có đủ trong block", ["Mã đơn hàng", "Khách hàng", "Thời gian", "Tổng thanh toán"].every((l) => blockLines.some((x) => x.startsWith(l))), blockLines);
const starts = [valueStart("Mã đơn hàng", "PRE100006"), valueStart("Khách hàng", "Thanh Tín"), valueStart("Thời gian", "29/11/2026 11:55"), valueStart("Tổng thanh toán", "15.080đ")];
check("8c mono: giá trị bắt đầu CÙNG một cột ký tự", starts.every((s) => s > 0) && new Set(starts).size === 1, starts);
check("8d mono: sản phẩm trong block dạng tên ×SL + giá dòng dưới", blockLines.includes("CapCut Pro — Pro/Team cấp sẵn 7 ngày ×1") && blockLines.includes("15.080đ"), blockLines);
check("8e mono: field Trạng thái riêng dưới block", dm.fields.some((f) => f.name === "Trạng thái" && f.value === "Đã thanh toán"), dm.fields);
check("8f mono: payload không $ / không USD", !JSON.stringify(dm).includes("$") && !JSON.stringify(dm).includes("USD"));
check("8g mono: dòng kẻ ngang không quá trần mobile 40", blockLines.filter((l) => l.startsWith("─")).every((l) => [...l].length <= 40), blockLines);
const dm2 = buildPaidOrderEmbedData({
  code: "ST-2026-000002", status: "COMPLETED", customerName: "Khách lẻ", createdAt: T,
  items: [
    { productName: "CapCut Pro", variantName: "Pro/Team cấp sẵn 7 ngày", quantity: 2, lineTotalVnd: 30160 },
    { productName: "Discord Decor", variantName: null, quantity: 3, lineTotalVnd: 45000 },
  ],
  totalVnd: 75160, shopName: "Puni bán hàng", layout: "mono",
});
const dm2Block = dm2.fields.find((f) => f.value.startsWith("```"))?.value ?? "";
check("8h mono: nhiều sản phẩm — cả 2 tên + 2 giá dòng trong block", dm2Block.includes("CapCut Pro — Pro/Team cấp sẵn 7 ngày ×2") && dm2Block.includes("30.160đ") && dm2Block.includes("Discord Decor ×3") && dm2Block.includes("45.000đ") && dm2Block.includes("75.160đ"), dm2Block);

console.log(`\n== test-discord-order-embed: ${pass} PASS / ${fail} FAIL ==`);
process.exit(fail ? 1 : 0);
