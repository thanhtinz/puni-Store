import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import sharp from "sharp";

/**
 * VÉ MÃ GIẢM GIÁ: in mã + dòng quyền lợi lên KHUÔN VÉ do Tín cung cấp
 * (bot/assets/coupon-template.png 1290×430 — vé ngang nền trong suốt
 * đã bỏ phông đen, cuống xanh dương có icon quà ở phải; Tín lệnh
 * 2026-11-20: "mỗi mã 1 cái", hiện ở kênh mã giảm giá Discord).
 *
 * Vùng chữ đo bằng quét pixel trên khuôn: phần vé trắng bên trái
 * x 33..991, y 52..349 (cột giữa x=500 trắng y 70..348); đường đứt
 * nét nằm trong mép ~30px. Chữ căn GIỮA vùng trắng (tâm x 505):
 *  - Mã: Baloo 2 800, navy #0d3b8c, cỡ gốc 92, baseline 202.
 *  - Quyền lợi: Be Vietnam Pro 600, xanh #1f62a2, cỡ gốc 42,
 *    baseline 280 (nơi gọi tự soạn ngắn, vd "Giảm 10% · HSD
 *    31/12/2026"); dài thì renderer thu nhỏ dần.
 */
const ASSETS_DIR = path.join(process.cwd(), "bot", "assets");
const TEMPLATE_PATH = path.join(ASSETS_DIR, "coupon-template.png");
if (!process.env.FONTCONFIG_FILE) {
  const conf = path.join(ASSETS_DIR, "fonts", "fonts.conf");
  if (fs.existsSync(conf)) process.env.FONTCONFIG_FILE = conf;
}

export interface CouponTicketInput {
  /** Mã giảm giá, vd "BNT10". */
  code: string;
  /** Dòng quyền lợi đã định dạng sẵn, vd "Giảm 10% · HSD 31/12/2026". */
  benefitText: string;
}

const W = 1290;
const H = 430;
const CENTER_X = 505;
const NAVY = "#0d3b8c";
const BLUE = "#1f62a2";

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
  value: string,
  family: string,
  weight: number,
  sizes: number[],
  maxW: number,
): Promise<number> {
  for (const size of sizes) {
    const w = await measure(
      `<text x="0" y="100" font-family="${family}" font-weight="${weight}" font-size="${size}">${esc(value)}</text>`,
    );
    if (w <= maxW) return size;
  }
  return sizes[sizes.length - 1];
}

export async function renderCouponTicket(input: CouponTicketInput): Promise<Buffer> {
  const codeSize = await fitSize(input.code, "Baloo 2", 800, [92, 84, 76, 68, 60, 52, 44, 38], 800);
  const benefitSize = await fitSize(input.benefitText, "Be Vietnam Pro", 600, [42, 38, 34, 30, 26], 800);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <text x="${CENTER_X}" y="202" text-anchor="middle" font-family="Baloo 2" font-weight="800" font-size="${codeSize}" letter-spacing="2" fill="${NAVY}">${esc(input.code)}</text>
  <text x="${CENTER_X}" y="280" text-anchor="middle" font-family="Be Vietnam Pro" font-weight="600" font-size="${benefitSize}" fill="${BLUE}">${esc(input.benefitText)}</text>
</svg>`;
  return sharp(TEMPLATE_PATH)
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .png()
    .toBuffer();
}

/** Hash nội dung hiển thị của một mã — đổi là board vẽ lại vé. */
export function couponTicketHash(c: {
  code: string;
  type: string;
  value: number;
  minOrder: number;
  maxDiscount: number;
  endsAt: Date | string | null;
}): string {
  const ends = c.endsAt ? new Date(c.endsAt).toISOString() : "";
  return crypto
    .createHash("sha1")
    .update([c.code, c.type, c.value, c.minOrder, c.maxDiscount, ends].join("|"))
    .digest("hex")
    .slice(0, 12);
}

export interface CouponBoardEntry {
  msgId: string;
  hash: string;
}

/**
 * Lập kế hoạch hội tụ board vé: mã mới -> post, mã đổi nội dung ->
 * edit, mã biến mất (hết hạn/tắt/hết lượt) -> del. Hàm thuần để test.
 */
export function planCouponBoard(
  current: Record<string, CouponBoardEntry>,
  desired: Array<{ id: number; hash: string }>,
): { post: number[]; edit: number[]; del: number[] } {
  const want = new Map(desired.map((d) => [String(d.id), d.hash]));
  const post: number[] = [];
  const edit: number[] = [];
  const del: number[] = [];
  for (const [id, hash] of want) {
    const cur = current[id];
    if (!cur) post.push(Number(id));
    else if (cur.hash !== hash) edit.push(Number(id));
  }
  for (const id of Object.keys(current)) {
    if (!want.has(id)) del.push(Number(id));
  }
  return { post, edit, del };
}
