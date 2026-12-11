import path from "node:path";
import fs from "node:fs";
import sharp from "sharp";
import QRCode from "qrcode";

// ẢNH QR THANH TOÁN cho đường trả bằng USDT (Boltcoin) — ngang hàng
// ảnh QR VietQR của đường SePay: khách quét QR để mở TRANG THANH TOÁN
// của cổng, nơi đã có sẵn địa chỉ ví + số USDT CHÍNH XÁC của đơn.
// Phản hồi tạo đơn của Boltcoin (hợp đồng OpenAPI 2.1.0, đối chiếu
// lib/boltcoin của web đang chạy thật) KHÔNG có trường QR/payload
// riêng — chỉ có checkoutUrl + payment.address/amount — nên QR ở
// đây mã hoá checkoutUrl (nơi lấy payload: boltcoinQrPayload ở
// lib/boltcoin). Vẽ bằng SVG rồi raster PNG bằng sharp, cùng hạ tầng
// font Be Vietnam Pro + Baloo 2 trong assets/fonts như lib/invoice.
const ASSETS_DIR = path.join(process.cwd(), "assets");
if (!process.env.FONTCONFIG_FILE) {
  const conf = path.join(ASSETS_DIR, "fonts", "fonts.conf");
  if (fs.existsSync(conf)) process.env.FONTCONFIG_FILE = conf;
}

const PURPLE_DEEP = "#5b21b6";
const BORDER = "#e1d9f2";
const INK = "#17141f";
const SUB = "#6e6a7e";
const LABEL = "#7a7590";
const BVN = "Be Vietnam Pro";
const BALOO = "Baloo 2";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface PaymentQrInput {
  /** Nội dung mã hoá vào QR — checkoutUrl của cổng (xem boltcoinQrPayload). */
  payload: string;
  /** Số tiền hiển thị dưới QR, vd "10.000123 USDT". */
  amountLabel: string;
  /** Nhãn mạng hiển thị, vd "TRON". */
  networkLabel: string;
  /** Mã đơn PUNI* hiển thị để đối chiếu. */
  orderCode: string;
}

/**
 * Vẽ thẻ QR thanh toán (PNG): tiêu đề, QR ở giữa trên nền trắng có
 * vùng lặng (quiet zone) đủ cho máy quét, số tiền + mạng + mã đơn
 * bên dưới. Lỗi (payload rỗng/quá dài cho QR) -> throw, nơi gọi bắt
 * và gửi tin không kèm QR chứ không làm hỏng luồng tạo đơn.
 */
export async function renderPaymentQrPng(input: PaymentQrInput): Promise<Buffer> {
  const payload = String(input.payload || "").trim();
  if (!payload) throw new Error("QR thanh toán: payload rỗng");

  const qrSvg = await QRCode.toString(payload, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 0,
  });
  const viewBox = qrSvg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  if (!viewBox) throw new Error("QR thanh toán: không đọc được viewBox của QR");
  // Nhúng nguyên SVG của QR thành svg con có vị trí/kích thước riêng
  // (giữ nguyên viewBox để sharp scale đúng tỉ lệ module).
  const nested = qrSvg.replace(
    "<svg ",
    `<svg x="88" y="112" width="344" height="344" `,
  );

  const W = 520;
  const H = 624;
  const cx = W / 2;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="28" fill="#ffffff" stroke="${BORDER}" stroke-width="2"/>`,
    `<text x="${cx}" y="66" text-anchor="middle" font-family="${BALOO}" font-weight="700" font-size="31" fill="${PURPLE_DEEP}">QUÉT QR ĐỂ THANH TOÁN</text>`,
    // Hộp trắng + viền quanh QR: phần đệm 24px mỗi phía là vùng lặng cho máy quét.
    `<rect x="64" y="88" width="392" height="392" rx="16" fill="#ffffff" stroke="${BORDER}" stroke-width="2"/>`,
    nested,
    `<text x="${cx}" y="530" text-anchor="middle" font-family="${BVN}" font-weight="700" font-size="30" fill="${INK}">${esc(input.amountLabel)}</text>`,
    `<text x="${cx}" y="564" text-anchor="middle" font-family="${BVN}" font-weight="500" font-size="20" fill="${SUB}">Mạng ${esc(input.networkLabel)} • Đơn ${esc(input.orderCode)}</text>`,
    `<text x="${cx}" y="596" text-anchor="middle" font-family="${BVN}" font-weight="400" font-size="16" fill="${LABEL}">Quét để mở trang thanh toán — ví + số USDT đã có sẵn</text>`,
    `</svg>`,
  ].join("");
  return sharp(Buffer.from(svg)).png().toBuffer();
}
