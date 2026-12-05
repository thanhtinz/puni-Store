import path from "node:path";
import fs from "node:fs";
import sharp, { type OverlayOptions, type Sharp } from "sharp";

/**
 * THẺ PASS cho lệnh /pass của bot Discord — GHÉP LÊN KHUÔN do Tín
 * gửi 2026-11-21 (bot/assets/pass-card-template.jpg, thẻ oải hương
 * "Thẻ Pass — Gói thành viên đặc quyền"), cùng cách làm với thẻ
 * thành viên: KHÔNG vẽ lại thẻ, chỉ phủ 3 ô động của khuôn rồi ghi
 * giá trị thật đè lên:
 *   - Tên gói trong pill "Gói: …" (khuôn in sẵn "Mochi")
 *   - Thời hạn ở thanh chân (khuôn in sẵn "31/12/2026")
 *   - Mã pass ở thanh chân (khuôn in sẵn "BP-7843F2D9")
 * Ba ô đều nằm trên nền MÀU PHẲNG (pill indigo / thanh chân indigo)
 * nên lớp phủ lấy một dải sạch ngay dưới ô chữ trong chính khuôn,
 * kéo giãn phủ kín — liền mạch, không lộ vết. Toạ độ đo trực tiếp
 * trên file khuôn 1290×860 (grounding + quét pixel):
 *   tên: ink x330–559 y367–445, baseline 440, bắt đầu x=330
 *   ngày: ink x291–505 y700–740, baseline 741, bắt đầu x=291
 *   mã: ink x844–1110 y700–737, baseline 741, bắt đầu x=844
 * Chữ ghi bằng SVG qua sharp, font Baloo 2 đóng gói trong
 * bot/assets/fonts (FONTCONFIG_FILE đặt khi module được import).
 */
const ASSETS_DIR = path.join(process.cwd(), "bot", "assets");
const TEMPLATE_PATH = path.join(ASSETS_DIR, "pass-card-template.jpg");
if (!process.env.FONTCONFIG_FILE) {
  const conf = path.join(ASSETS_DIR, "fonts", "fonts.conf");
  if (fs.existsSync(conf)) process.env.FONTCONFIG_FILE = conf;
}

export interface PassCardInput {
  /** Tên gói cho pill "Gói: …" (đã rút gọn, vd "Mochi"). */
  packageName: string;
  /** Thời hạn đã định dạng dd/mm/yyyy. */
  expiryText: string;
  /** Mã pass, vd "BP-7843F2D9". */
  code: string;
}

const W = 1290;
const H = 860;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Đo bề rộng thật (px) của chữ ở một cỡ font bằng render + trim. */
async function measureText(text: string, fontFamily: string, weight: number, size: number, italic = false): Promise<number> {
  const t = italic ? ` transform="skewX(-4)"` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="300"><text x="10" y="150"${t} font-family="${fontFamily}" font-weight="${weight}" font-size="${size}">${esc(text)}</text></svg>`;
  const { info } = await sharp(Buffer.from(svg)).png().trim().toBuffer({ resolveWithObject: true });
  return info.width;
}

/** Cỡ font để đoạn chữ đạt đúng bề rộng đích (giữ nguyên khi đã nhỏ hơn). */
async function fitSize(text: string, fontFamily: string, weight: number, baseSize: number, targetW: number, italic = false): Promise<number> {
  const w = await measureText(text, fontFamily, weight, baseSize, italic);
  if (w <= targetW) return baseSize;
  return Math.max(20, Math.floor((baseSize * targetW) / w));
}

/** Một lớp phủ: dải sạch (sx, sy, sw, sh) trong khuôn kéo giãn phủ
 *  kín ô (dx, dy, dw, dh) — màu lấy từ chính khuôn nên liền mạch. */
async function coverPatch(
  tpl: Sharp,
  s: { x: number; y: number; w: number; h: number },
  d: { x: number; y: number; w: number; h: number },
): Promise<OverlayOptions> {
  const buf = await tpl
    .clone()
    .extract({ left: s.x, top: s.y, width: s.w, height: s.h })
    .resize(d.w, d.h, { fit: "fill" })
    .png()
    .toBuffer();
  return { input: buf, left: d.x, top: d.y };
}

async function buildTextSvg(input: PassCardInput): Promise<string> {
  // Tên gói: cỡ gốc 87 như khuôn, thu nhỏ dần nếu tên dài quá ô 300px.
  const nameSize = await fitSize(input.packageName, "Baloo 2", 800, 87, 300, true);
  // Ngày + mã: khuôn in ở bề rộng 215 / 267 — co giãn đúng bề rộng đó.
  const dateSize = await fitSize(input.expiryText, "Baloo 2", 700, 60, 215);
  const codeSize = await fitSize(input.code, "Baloo 2", 700, 60, 267);
  const parts = [
    `<g transform="translate(330 440) skewX(-4)"><text x="0" y="0" font-family="Baloo 2" font-weight="800" font-size="${nameSize}" fill="#ffffff">${esc(input.packageName)}</text></g>`,
    `<text x="291" y="741" font-family="Baloo 2" font-weight="700" font-size="${dateSize}" fill="#ffffff">${esc(input.expiryText)}</text>`,
    `<text x="844" y="741" font-family="Baloo 2" font-weight="700" font-size="${codeSize}" letter-spacing="1" fill="#ffffff">${esc(input.code)}</text>`,
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join("")}</svg>`;
}

/** Render thẻ Pass hoàn chỉnh -> PNG 1290×860. */
export async function renderPassCard(input: PassCardInput): Promise<Buffer> {
  const tpl = sharp(TEMPLATE_PATH);
  const layers: OverlayOptions[] = [];
  // Phủ tên gói trong pill: pill có shading dọc (trên sáng, dưới
  // đậm) nên phải nhân bản một CỘT sạch nguyên chiều cao của pill
  // (x585–595, bên phải chữ, không dính mực) rồi kéo ngang phủ ô
  // tên — kéo dải ngang từ đáy pill sẽ lộ khối chữ nhật lệch tông.
  // Ô phủ nằm gọn trong thân pill (mực tên x330–559 y367–445).
  layers.push(await coverPatch(tpl, { x: 585, y: 366, w: 10, h: 86 }, { x: 324, y: 366, w: 252, h: 86 }));
  // Phủ ngày + mã ở thanh chân (dải sạch lấy ngay dưới hàng giá trị).
  layers.push(await coverPatch(tpl, { x: 283, y: 749, w: 237, h: 6 }, { x: 283, y: 693, w: 237, h: 56 }));
  layers.push(await coverPatch(tpl, { x: 836, y: 749, w: 288, h: 6 }, { x: 836, y: 693, w: 288, h: 56 }));
  layers.push({ input: Buffer.from(await buildTextSvg(input)), left: 0, top: 0 });
  return sharp(TEMPLATE_PATH).composite(layers).png().toBuffer();
}
