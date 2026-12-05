import path from "node:path";
import fs from "node:fs";
import sharp from "sharp";

/**
 * ẢNH HOÁ ĐƠN THANH TOÁN: ghép dữ liệu thật của đơn (mã đơn, ngày
 * thanh toán, phương thức, bảng sản phẩm, tạm tính / giảm giá / tổng,
 * ghi chú) lên KHUÔN ẢNH do Tín cung cấp (bot/assets/invoice-template.jpg
 * 1024×1536 — mẫu xanh dương, các ô giá trị để trống). Hệ thống gửi ảnh
 * này cho khách khi đơn đã thanh toán + giao hàng xong để khách giữ
 * làm bằng chứng bảo hành.
 *
 * Toạ độ gốc đo trực tiếp trên file khuôn bằng quét pixel
 * (2026-11-20), sau đó Tín tự tinh chỉnh trên canvas — số đang dùng
 * là SỐ CỦA TÍN:
 *  - 3 ô thông tin: baseline mã (496,366) cỡ 30, ngày (496,427)
 *    cỡ 29, phương thức (496,492) cỡ 31.
 *  - Bảng sản phẩm: 5 hàng, hàng đầu tâm y 686, giãn 62; cột sản
 *    phẩm x=62, số lượng tâm 541, đơn giá neo phải 748, thành
 *    tiền neo phải 943, cỡ 24.
 *  - Tạm tính: ô x 790..974 tâm y 1062 (neo phải 960); Giảm giá:
 *    tâm y 1121; Tổng thanh toán: ô trắng x 795..968 tâm y 1193
 *    (neo phải 954).
 *  - Ghi chú: ô x 47..486, y 1110..1202, chữ từ (62, 1146).
 * Quá 5 dòng sản phẩm: nơi gọi tự gộp các dòng thừa thành một dòng
 * tổng "… và N mục khác" trước khi truyền vào (renderer chỉ vẽ).
 *
 * Nhãn phương thức do nơi gọi soạn NGẮN GỌN cho vừa ô — riêng chuyển
 * khoản SePay ghi đúng "Ngân hàng" (Tín chốt 2026-11-20: "chỗ hình
 * thức ghi ngân hàng đc rồi").
 */
const ASSETS_DIR = path.join(process.cwd(), "bot", "assets");
const TEMPLATE_PATH = path.join(ASSETS_DIR, "invoice-template.jpg");
if (!process.env.FONTCONFIG_FILE) {
  const conf = path.join(ASSETS_DIR, "fonts", "fonts.conf");
  if (fs.existsSync(conf)) process.env.FONTCONFIG_FILE = conf;
}

export interface InvoiceLine {
  name: string;
  qty: number;
  /** Đơn giá đã định dạng sẵn theo tiền tệ của kênh bán. */
  unitText: string;
  /** Thành tiền đã định dạng sẵn. */
  totalText: string;
}

export interface InvoiceInput {
  orderCode: string;
  /** Ngày thanh toán đã định dạng — CHỈ NGÀY, không giờ
   *  (Tín chốt 2026-11-20), vd "20/11/2026". */
  paidAtText: string;
  /** Phương thức đã định dạng, vd "Chuyển khoản ngân hàng". */
  methodText: string;
  /** Tối đa 5 dòng (nơi gọi tự gộp dòng thừa). */
  lines: InvoiceLine[];
  subtotalText: string;
  /** Giảm giá đã định dạng (kèm dấu -), null/"" = để trống. */
  discountText: string | null;
  totalText: string;
  /** Ghi chú cho khách; null = dòng mặc định về bảo hành. */
  note: string | null;
}

const W = 1024;
const H = 1536;
const NAVY = "#0d3b8c";
const DEFAULT_NOTE = "Vui lòng giữ hoá đơn này để được hỗ trợ bảo hành nhanh chóng.";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function measure(inner: string): Promise<number> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="200">${inner}</svg>`;
  const { info } = await sharp(Buffer.from(svg)).png().trim().toBuffer({ resolveWithObject: true });
  return info.width;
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
    const w = await measure(
      `<text x="0" y="60" font-family="${family}" font-weight="${weight}" font-size="${s}">${esc(text)}</text>`,
    );
    if (w <= maxW) return s;
  }
  return sizes[sizes.length - 1];
}

// Hàng đầu tâm y=686, giãn hàng 62 (số Tín chỉnh trên canvas).
const ROW_CENTERS = [686, 748, 810, 872, 934];

export async function renderInvoice(input: InvoiceInput): Promise<Buffer> {
  const parts: string[] = [];
  const text = (
    x: number,
    baseline: number,
    size: number,
    family: string,
    weight: number,
    fill: string,
    body: string,
    anchor = "start",
  ) =>
    `<text x="${x}" y="${baseline}" text-anchor="${anchor}" font-family="${family}" font-weight="${weight}" font-size="${size}" fill="${fill}">${esc(body)}</text>`;

  // 3 ô thông tin đầu hoá đơn — toạ độ baseline + cỡ chữ do Tín tự
  // chỉnh trên canvas (2026-11-20): mã (496,366) cỡ 30, ngày
  // (496,427) cỡ 29, phương thức (496,492) cỡ 31. Chuỗi dài hơn ô
  // thì thu nhỏ dần từ cỡ của Tín.
  const infoRows: Array<[string, number, number, number]> = [
    [input.orderCode, 496, 366, 30],
    [input.paidAtText, 496, 427, 29],
    [input.methodText, 496, 492, 31],
  ];
  for (const [value, x, baseline, baseSize] of infoRows) {
    const steps = [baseSize, baseSize - 2, baseSize - 4, baseSize - 6, baseSize - 8, baseSize - 10, 16];
    const size = await fitSize(value, "Be Vietnam Pro", 700, [...new Set(steps)], 180);
    parts.push(text(x, baseline, size, "Be Vietnam Pro", 700, NAVY, value));
  }

  // Bảng sản phẩm (tối đa 5 hàng của khuôn).
  const lines = input.lines.slice(0, 5);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cy = ROW_CENTERS[i];
    const nameSize = await fitSize(line.name, "Be Vietnam Pro", 600, [24, 22, 20, 18], 388);
    parts.push(text(62, cy + 8, nameSize, "Be Vietnam Pro", 600, NAVY, line.name));
    parts.push(text(541, cy + 8, 24, "Baloo 2", 700, NAVY, String(line.qty), "middle"));
    parts.push(text(748, cy + 8, 24, "Baloo 2", 700, NAVY, line.unitText, "end"));
    parts.push(text(943, cy + 8, 24, "Baloo 2", 700, NAVY, line.totalText, "end"));
  }

  // Ghi chú: tối đa 2 dòng trong ô (62..470).
  const note = (input.note ?? DEFAULT_NOTE).trim() || DEFAULT_NOTE;
  const words = note.split(/\s+/);
  const noteLines: string[] = [];
  let cur = "";
  for (const w of words) {
    const trial = cur ? `${cur} ${w}` : w;
    const width = await measure(
      `<text x="0" y="60" font-family="Be Vietnam Pro" font-weight="500" font-size="23">${esc(trial)}</text>`,
    );
    if (width > 400 && cur) {
      noteLines.push(cur);
      cur = w;
      if (noteLines.length === 2) break;
    } else cur = trial;
  }
  if (noteLines.length < 2 && cur) noteLines.push(cur);
  noteLines.slice(0, 2).forEach((l, i) => {
    parts.push(text(62, 1146 + i * 34, 23, "Be Vietnam Pro", 500, NAVY, l));
  });

  // Khối tổng.
  parts.push(text(960, 1071, 26, "Baloo 2", 800, NAVY, input.subtotalText, "end"));
  if (input.discountText) {
    parts.push(text(960, 1130, 26, "Baloo 2", 800, "#177245", input.discountText, "end"));
  }
  parts.push(text(954, 1203, 28, "Baloo 2", 800, NAVY, input.totalText, "end"));

  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join("")}</svg>`;
  return sharp(TEMPLATE_PATH)
    .composite([{ input: Buffer.from(overlay), left: 0, top: 0 }])
    .png()
    .toBuffer();
}
