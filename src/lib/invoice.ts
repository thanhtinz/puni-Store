import path from "node:path";
import fs from "node:fs";
import sharp from "sharp";
import { formatVnd, formatVnDateTime } from "./format";
import { lucideIcon, discordIcon } from "./invoice-icons";

// Tên shop dự phòng khi không lấy được tên server động (nơi gọi luôn truyền
// tên guild thật; fallback này chỉ để renderer không bao giờ vỡ).
const SERVER_NAME_FALLBACK = "Puni Store";

/**
 * ẢNH HOÁ ĐƠN THANH TOÁN — mẫu Puni Store Tín gửi 2026-11-29
 * (thẻ trắng viền tím, vương miện + "Puni Store", vòng trạng thái,
 * dải 3 ô thông tin, bảng sản phẩm, tổng thanh toán tím, hộp hỗ
 * trợ discord.gg/punistore ở chân). Sáu trạng thái dùng CHUNG
 * một khung (Tín chốt 2026-11-29 "Làm đầy đủ"): success "Thanh
 * toán thành công!", processing "Thanh toán đang được xử lý!",
 * failed "Thanh toán thất bại!", awaiting "Chờ thanh toán!",
 * canceled "Đơn hàng đã huỷ!", refunded "Đã hoàn tiền!".
 *
 * Khác hoá đơn cũ (lib/invoice.ts — ghép chữ lên khuôn JPG xanh
 * dương của Tín): mẫu này KHÔNG có khuôn ảnh — toàn bộ thẻ được VẼ
 * bằng SVG rồi raster sang PNG bằng sharp, tái dùng đúng hạ tầng
 * sẵn có: font Be Vietnam Pro + Baloo 2 trong assets/fonts
 * (fonts.conf đi kèm), formatVnd + formatVnDateTime (lib/format).
 *
 * Mọi icon là path CHUẨN mã nguồn mở trong lib/invoice-icons.ts
 * (Lucide + logo Discord của Simple Icons) — không tự vẽ tay.
 * Sản phẩm KHÔNG có icon/logo (Tín chốt 2026-11-29): tên bắt đầu
 * ngay từ mép trái cột Sản phẩm.
 *
 * Renderer THUẦN: nhận dữ kiện đơn đã chốt (mã, thời điểm, nhãn
 * phương thức, dòng sản phẩm theo VNĐ, giảm giá VNĐ, trạng thái)
 * → trả Buffer PNG. CHƯA gắn vào luồng gửi nào — nơi gọi tương
 * lai tự lấy dữ kiện đơn thật rồi truyền vào.
 *
 * Số tiền: Tổng tiền hàng = Σ đơn giá × số lượng; Tổng thanh toán
 * = Tổng tiền hàng − Giảm giá. Dòng "Giảm giá" CHỈ vẽ khi giảm
 * giá > 0. Ở processing/failed, "Tổng thanh toán" là số tiền CẦN
 * thanh toán của đơn (cùng công thức).
 */
const ASSETS_DIR = path.join(process.cwd(), "assets");
if (!process.env.FONTCONFIG_FILE) {
  const conf = path.join(ASSETS_DIR, "fonts", "fonts.conf");
  if (fs.existsSync(conf)) process.env.FONTCONFIG_FILE = conf;
}

export interface SuccessInvoiceLine {
  /** Tên hiển thị của dòng: "Sản phẩm — Gói" do nơi gọi soạn. */
  name: string;
  qty: number;
  /** Đơn giá VNĐ nguyên. */
  unitVnd: number;
}

export type InvoiceStatus = "success" | "processing" | "failed" | "awaiting" | "canceled" | "refunded";

export interface SuccessInvoiceInput {
  orderCode: string;
  /**
   * Thời điểm hiển thị ở ô giữa — vẽ dạng dd/MM/yyyy HH:mm giờ VN.
   * success: thời điểm thanh toán; các trạng thái còn lại: thời điểm tạo đơn.
   */
  paidAt: Date;
  /** Nhãn phương thức, vd "Chuyển khoản" (SePay) / "Crypto (USDT)" (BNT Pay). */
  methodLabel: string;
  lines: SuccessInvoiceLine[];
  /** Giảm giá VNĐ nguyên (mã giảm / reseller); 0 hoặc âm = không có dòng giảm. */
  discountVnd: number;
  /** Trạng thái thanh toán; mặc định "success". */
  status?: InvoiceStatus;
  /** Tên shop ở header — nơi gọi truyền TÊN SERVER động
   *  (tên guild); trống -> SERVER_NAME_FALLBACK. */
  shopName?: string;
  /** Link hỗ trợ ở chân thẻ; mặc định theo mẫu. */
  supportLink?: string;
}

/**
 * Cấu hình trình bày theo trạng thái — CHỈ vòng icon + tiêu đề +
 * dòng phụ + nhãn ô thời gian + nhãn thanh tổng đổi; khung thẻ,
 * thanh tổng (tím thương hiệu) và hộp hỗ trợ giữ nguyên cho cả 6
 * trạng thái. Đĩa trạng thái: success xanh lá + Lucide check,
 * processing vàng/cam + kim đồng hồ Lucide clock, failed đỏ +
 * Lucide x, awaiting chàm + Lucide hourglass, canceled xám slate
 * + Lucide ban, refunded teal + Lucide rotate-ccw (đã soi ở kích
 * thước thật: mũi tên vòng đọc rõ nhất trong các icon gợi hoàn
 * tiền). Thanh tổng chỉ đổi NHÃN ở refunded ("Tổng tiền hoàn
 * lại") — cùng vị trí/cỡ chữ, không cơ cấu lại khung; các trạng
 * thái còn lại giữ "Tổng thanh toán" (ở processing/failed/
 * awaiting/canceled là số tiền cần thanh toán của đơn).
 */
type StatusGlyph = "check" | "x" | "clock" | "hourglass" | "ban" | "rotateCcw";
const STATUS_CONF: Record<InvoiceStatus, {
  gradFrom: string; gradTo: string; titleColor: string;
  title: string; sub: string; timeLabel: string; totalLabel: string;
  glyph: StatusGlyph;
}> = {
  success: {
    gradFrom: "#4ade80", gradTo: "#16a34a", titleColor: "#14121f",
    title: "Thanh toán thành công!",
    sub: "Đơn hàng của bạn đã được xử lý hoàn tất.",
    timeLabel: "Thời gian thanh toán",
    totalLabel: "Tổng thanh toán",
    glyph: "check",
  },
  processing: {
    gradFrom: "#fbbf24", gradTo: "#f59e0b", titleColor: "#d97706",
    title: "Thanh toán đang được xử lý!",
    sub: "Đơn hàng của bạn đang được xử lý. Vui lòng chờ xác nhận thanh toán.",
    timeLabel: "Thời gian",
    totalLabel: "Tổng thanh toán",
    glyph: "clock",
  },
  failed: {
    gradFrom: "#f87171", gradTo: "#dc2626", titleColor: "#dc2626",
    title: "Thanh toán thất bại!",
    sub: "Đơn hàng của bạn chưa được thanh toán. Vui lòng thử lại hoặc liên hệ hỗ trợ.",
    timeLabel: "Thời gian",
    totalLabel: "Tổng thanh toán",
    glyph: "x",
  },
  awaiting: {
    gradFrom: "#818cf8", gradTo: "#4f46e5", titleColor: "#4338ca",
    title: "Chờ thanh toán!",
    sub: "Đơn hàng của bạn đang chờ thanh toán. Vui lòng hoàn tất thanh toán để đơn được xử lý.",
    timeLabel: "Thời gian",
    totalLabel: "Tổng thanh toán",
    glyph: "hourglass",
  },
  canceled: {
    gradFrom: "#94a3b8", gradTo: "#64748b", titleColor: "#475569",
    title: "Đơn hàng đã huỷ!",
    sub: "Đơn hàng của bạn đã bị huỷ.",
    timeLabel: "Thời gian",
    totalLabel: "Tổng thanh toán",
    glyph: "ban",
  },
  refunded: {
    gradFrom: "#2dd4bf", gradTo: "#0d9488", titleColor: "#0f766e",
    title: "Đã hoàn tiền!",
    sub: "Số tiền của đơn hàng đã được hoàn lại cho bạn.",
    timeLabel: "Thời gian",
    totalLabel: "Tổng tiền hoàn lại",
    glyph: "rotateCcw",
  },
};

const W = 1024;
const PURPLE_DEEP = "#5b21b6";
const PURPLE = "#7c3aed";
const PURPLE_CROWN = "#6d28d9";
const LAV = "#eae3fa";
const STRIP_BG = "#f5f2fb";
const BORDER = "#e1d9f2";
const INK = "#17141f";
const SUB = "#6e6a7e";
const LABEL = "#7a7590";
const GREEN_DISCOUNT = "#1e9e4a";

const BVN = "Be Vietnam Pro";
const BALOO = "Baloo 2";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function measure(inner: string): Promise<number> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="200">${inner}</svg>`;
  const { info } = await sharp(Buffer.from(svg)).png().trim().toBuffer({ resolveWithObject: true });
  return info.width;
}

async function textWidth(text: string, family: string, weight: number, size: number): Promise<number> {
  return measure(
    `<text x="0" y="60" font-family="${family}" font-weight="${weight}" font-size="${size}">${esc(text)}</text>`,
  );
}

/** Chọn cỡ chữ lớn nhất trong bậc mà đoạn vẫn vừa bề rộng cho phép. */
async function fitSize(
  text: string,
  family: string,
  weight: number,
  sizes: number[],
  maxW: number,
): Promise<number> {
  for (const s of sizes) {
    if ((await textWidth(text, family, weight, s)) <= maxW) return s;
  }
  return sizes[sizes.length - 1];
}

/** Cắt ngắn bằng "…" tới khi vừa bề rộng ở cỡ chữ cho trước. */
async function ellipsize(text: string, family: string, weight: number, size: number, maxW: number): Promise<string> {
  if ((await textWidth(text, family, weight, size)) <= maxW) return text;
  let t = text;
  while (t.length > 4 && (await textWidth(`${t}…`, family, weight, size)) > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function text(
  x: number, baseline: number, size: number, family: string, weight: number,
  fill: string, body: string, anchor = "start",
): string {
  return `<text x="${x}" y="${baseline}" text-anchor="${anchor}" font-family="${family}" font-weight="${weight}" font-size="${size}" fill="${fill}">${esc(body)}</text>`;
}

export async function buildSuccessInvoiceSvg(input: SuccessInvoiceInput): Promise<string> {
  const shopName = (input.shopName || SERVER_NAME_FALLBACK).trim() || SERVER_NAME_FALLBACK;
  const supportLink = (input.supportLink || "discord.gg/punistore").trim() || "discord.gg/punistore";
  const lines = input.lines;
  const subtotal = lines.reduce((s, l) => s + l.unitVnd * l.qty, 0);
  const discount = Math.max(0, Math.round(input.discountVnd || 0));
  const total = Math.max(0, subtotal - discount);
  const paidText = formatVnDateTime(input.paidAt);
  const conf = STATUS_CONF[input.status ?? "success"];

  const parts: string[] = [];
  const X0 = 64; // mép trái nội dung
  const X1 = W - 64; // mép phải nội dung

  // Dòng phụ dài (một số trạng thái) không vừa 1 dòng ở cỡ 29 thì
  // tách tại ranh giới câu thành 2 dòng, khối trạng thái cao thêm.
  const subMaxW = X1 - 216;
  let subLines = [conf.sub];
  if ((await textWidth(conf.sub, BVN, 400, 29)) > subMaxW) {
    const cut = conf.sub.indexOf(". ") + 1;
    if (cut > 1) subLines = [conf.sub.slice(0, cut), conf.sub.slice(cut + 1)];
  }
  const statusExtra = subLines.length > 1 ? 42 : 0;

  // ---- Bố cục dọc (tính trước để biết chiều cao thẻ) ----
  const headerBase = 128;
  const divider1Y = 182;
  const checkCY = 268;
  const stripY = 348 + statusExtra;
  const stripH = 128;
  const tableY = stripY + stripH + 36;
  const headH = 70;
  const rowH = 92;
  const tableH = headH + lines.length * rowH;
  const subtotalBase = tableY + tableH + 62;
  const discountBase = discount > 0 ? subtotalBase + 58 : 0;
  const totalBarY = (discount > 0 ? discountBase : subtotalBase) + 30;
  const totalBarH = 96;
  const divider2Y = totalBarY + totalBarH + 46;
  const supportY = divider2Y + 30;
  const supportH = 148;
  const H = supportY + supportH + 54;

  // ---- Nền + thẻ + 4 góc tím ----
  parts.push(`<rect width="${W}" height="${H}" fill="#efedf4"/>`);
  parts.push(`<rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="30" fill="#ffffff" stroke="${BORDER}" stroke-width="2"/>`);
  const corner = (cx: number, cy: number, dx: number, dy: number) =>
    `<path d="M${cx + dx * 66} ${cy} H${cx} V${cy + dy * 66}" stroke="${PURPLE}" stroke-width="13" fill="none" stroke-linecap="round"/>`;
  parts.push(corner(16, 16, 1, 1));
  parts.push(corner(W - 16, 16, -1, 1));
  parts.push(corner(16, H - 16, 1, -1));
  parts.push(corner(W - 16, H - 16, -1, -1));

  // ---- Header: vương miện + tên shop (căn giữa cả cụm) ----
  const crownW = 118;
  const nameSize = 74;
  const nameW = await textWidth(shopName, BALOO, 800, nameSize);
  const groupW = crownW + 24 + nameW;
  const groupX = (W - groupW) / 2;
  parts.push(lucideIcon("crown", groupX, headerBase - 88, crownW, PURPLE_CROWN, 2));
  // "Puni" đen + "Store" tím khi tên đúng mẫu; tên khác vẽ nguyên một màu tím đậm.
  const sp = shopName.indexOf(" ");
  if (sp > 0) {
    const first = shopName.slice(0, sp);
    const rest = shopName.slice(sp + 1);
    // Neo phần sau theo mép phải của cả cụm (đo khoảng trắng trực
    // tiếp không được — trim của sharp nuốt mất dấu cách).
    const restW = await textWidth(rest, BALOO, 800, nameSize);
    const nameX = groupX + crownW + 24;
    parts.push(text(nameX, headerBase, nameSize, BALOO, 800, "#14121f", first));
    parts.push(text(nameX + nameW - restW, headerBase, nameSize, BALOO, 800, PURPLE_CROWN, rest));
  } else {
    parts.push(text(groupX + crownW + 24, headerBase, nameSize, BALOO, 800, PURPLE_CROWN, shopName));
  }
  parts.push(`<line x1="${X0 + 8}" y1="${divider1Y}" x2="${X1 - 8}" y2="${divider1Y}" stroke="#e3e0ee" stroke-width="2"/>`);

  // ---- Khối trạng thái (đĩa + glyph Lucide trắng + tiêu đề) ----
  parts.push(`<defs><linearGradient id="statusg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${conf.gradFrom}"/><stop offset="1" stop-color="${conf.gradTo}"/></linearGradient></defs>`);
  parts.push(`<circle cx="130" cy="${checkCY}" r="54" fill="url(#statusg)"/>`);
  if (conf.glyph === "clock") {
    // Kim của Lucide "clock": neo tâm hình kim (14, 10) trùng tâm
    // đĩa, scale 4 — đĩa màu đóng vai mặt đồng hồ.
    const s = 4;
    parts.push(lucideIcon("clockHands", 130 - 14 * s, checkCY - 10 * s, 24 * s, "#ffffff", 2.8));
  } else {
    parts.push(lucideIcon(conf.glyph, 130 - 29, checkCY - 29, 58, "#ffffff", 2.6));
  }
  const titleSize = await fitSize(conf.title, BVN, 700, [47, 44, 41, 38], X1 - 214);
  parts.push(text(214, checkCY - 8, titleSize, BVN, 700, conf.titleColor, conf.title));
  parts.push(text(216, checkCY + 38, 29, BVN, 400, SUB, subLines[0]));
  if (subLines.length > 1) {
    parts.push(text(216, checkCY + 38 + 42, 29, BVN, 400, SUB, subLines[1]));
  }

  // ---- Dải 3 ô thông tin ----
  parts.push(`<rect x="${X0}" y="${stripY}" width="${X1 - X0}" height="${stripH}" rx="24" fill="${STRIP_BG}"/>`);
  const cols: Array<{ icon: "clipboardList" | "calendar" | "creditCard"; label: string; value: string; x: number; w: number }> = [
    { icon: "clipboardList", label: "Mã đơn hàng", value: `#${input.orderCode}`, x: X0, w: 302 },
    { icon: "calendar", label: conf.timeLabel, value: paidText, x: X0 + 302, w: 316 },
    { icon: "creditCard", label: "Phương thức", value: input.methodLabel, x: X0 + 618, w: X1 - X0 - 618 },
  ];
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (i > 0) {
      parts.push(`<line x1="${c.x}" y1="${stripY + 26}" x2="${c.x}" y2="${stripY + stripH - 26}" stroke="#ddd6ee" stroke-width="2"/>`);
    }
    parts.push(lucideIcon(c.icon, c.x + 24, stripY + stripH / 2 - 22, 44, "#57536b", 2));
    const labelSize = await fitSize(c.label, BVN, 400, [24, 22, 20, 18], c.w - 100);
    parts.push(text(c.x + 86, stripY + 54, labelSize, BVN, 400, LABEL, c.label));
    const vSize = await fitSize(c.value, BVN, 700, [29, 27, 25, 23, 21, 19], c.w - 100);
    parts.push(text(c.x + 86, stripY + 96, vSize, BVN, 700, INK, c.value));
  }

  // ---- Bảng sản phẩm ----
  const qtyCX = 605;
  const unitRX = 772;
  const totalRX = 936;
  parts.push(`<rect x="${X0}" y="${tableY}" width="${X1 - X0}" height="${tableH}" rx="20" fill="#ffffff" stroke="${BORDER}" stroke-width="2"/>`);
  parts.push(`<path d="M${X0} ${tableY + 20} a20 20 0 0 1 20 -20 h${X1 - X0 - 40} a20 20 0 0 1 20 20 v${headH - 20} h-${X1 - X0} Z" fill="${LAV}"/>`);
  parts.push(text(X0 + 24, tableY + 46, 25, BVN, 700, "#241f35", "Sản phẩm"));
  parts.push(text(qtyCX, tableY + 46, 25, BVN, 700, "#241f35", "Số lượng", "middle"));
  parts.push(text(unitRX, tableY + 46, 25, BVN, 700, "#241f35", "Đơn giá", "end"));
  parts.push(text(totalRX, tableY + 46, 25, BVN, 700, "#241f35", "Thành tiền", "end"));
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const ry = tableY + headH + i * rowH;
    if (i > 0) parts.push(`<line x1="${X0 + 24}" y1="${ry}" x2="${X1 - 24}" y2="${ry}" stroke="#ece8f5" stroke-width="2"/>`);
    // Không icon sản phẩm: tên bắt đầu ngay từ mép trái cột.
    const nameMaxW = qtyCX - 64 - (X0 + 24);
    const nameSize = await fitSize(l.name, BVN, 600, [26, 24, 22, 20, 18], nameMaxW);
    const name = await ellipsize(l.name, BVN, 600, nameSize, nameMaxW);
    parts.push(text(X0 + 24, ry + 57, nameSize, BVN, 600, INK, name));
    parts.push(text(qtyCX, ry + 57, 26, BALOO, 700, INK, `×${l.qty}`, "middle"));
    parts.push(text(unitRX, ry + 57, 26, BALOO, 700, INK, formatVnd(l.unitVnd), "end"));
    parts.push(text(totalRX, ry + 57, 26, BALOO, 700, INK, formatVnd(l.unitVnd * l.qty), "end"));
  }

  // ---- Tổng tiền hàng / Giảm giá / Tổng thanh toán ----
  parts.push(text(X0 + 24, subtotalBase, 28, BVN, 400, "#3a3650", "Tổng tiền hàng"));
  parts.push(text(totalRX, subtotalBase, 29, BALOO, 700, INK, formatVnd(subtotal), "end"));
  if (discount > 0) {
    parts.push(text(X0 + 24, discountBase, 28, BVN, 400, "#3a3650", "Giảm giá"));
    parts.push(text(totalRX, discountBase, 29, BALOO, 700, GREEN_DISCOUNT, formatVnd(-discount), "end"));
  }
  parts.push(`<rect x="${X0}" y="${totalBarY}" width="${X1 - X0}" height="${totalBarH}" rx="22" fill="${LAV}"/>`);
  parts.push(text(X0 + 24, totalBarY + 63, 34, BVN, 700, PURPLE_DEEP, conf.totalLabel));
  const totalText = formatVnd(total);
  const totalSize = await fitSize(totalText, BALOO, 800, [46, 42, 38, 34], 420);
  parts.push(text(totalRX, totalBarY + 66, totalSize, BALOO, 800, PURPLE_DEEP, totalText, "end"));

  // ---- Hộp hỗ trợ ----
  parts.push(`<line x1="${X0 + 8}" y1="${divider2Y}" x2="${X1 - 8}" y2="${divider2Y}" stroke="#e3e0ee" stroke-width="2"/>`);
  const supX = 150;
  const supW = W - supX * 2;
  parts.push(`<rect x="${supX}" y="${supportY}" width="${supW}" height="${supportH}" rx="28" fill="#ffffff" stroke="${PURPLE}" stroke-width="3"/>`);
  const chipX = supX + 44;
  const chipMidY = supportY + supportH / 2;
  parts.push(`<rect x="${chipX}" y="${chipMidY - 44}" width="88" height="88" rx="24" fill="#5f2ee5"/>`);
  parts.push(discordIcon(chipX + 14, chipMidY - 30, 60, "#ffffff"));
  parts.push(`<line x1="${chipX + 116}" y1="${supportY + 30}" x2="${chipX + 116}" y2="${supportY + supportH - 30}" stroke="#ddd6ee" stroke-width="2"/>`);
  const supTextX = chipX + 140;
  parts.push(text(supTextX, supportY + 60, 26, BVN, 400, SUB, "Hỗ trợ & chăm sóc khách hàng"));
  const linkSize = 37;
  parts.push(text(supTextX, supportY + 108, linkSize, BVN, 700, PURPLE_DEEP, supportLink));
  const linkW = await textWidth(supportLink, BVN, 700, linkSize);
  const ax = supTextX + linkW + 16;
  const ay = supportY + 108 - 26;
  parts.push(lucideIcon("externalLink", ax, ay, 25, PURPLE_DEEP, 2.2));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

export async function renderSuccessInvoice(input: SuccessInvoiceInput): Promise<Buffer> {
  const svg = await buildSuccessInvoiceSvg(input);
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Ánh xạ trạng thái đơn (OrderStatus trong schema) -> trạng thái ảnh hoá đơn. */
export function invoiceStatusForOrder(orderStatus: string): InvoiceStatus {
  switch (orderStatus) {
    case "DELIVERED":
    case "COMPLETED":
    case "PAID":
      return "success";
    case "PENDING":
      return "processing";
    case "AWAITING_PAYMENT":
      return "awaiting";
    case "CANCELED":
      return "canceled";
    case "REFUNDED":
      return "refunded";
    default:
      return "processing";
  }
}
