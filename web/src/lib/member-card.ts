import path from "node:path";
import fs from "node:fs";
import sharp, { type OverlayOptions } from "sharp";

/**
 * THẺ THÀNH VIÊN cho lệnh /profile của bot Discord: ghép dữ liệu thật của
 * khách (avatar Discord, tên, số thành viên, tháng/năm tham gia, trạng thái
 * Pass, chi tiêu + số đơn Discord, tiến độ lên rank) lên KHUÔN ẢNH do Tín
 * cung cấp (bot/assets/member-card-blue.jpg — khuôn sạch đã đổi tông tím→xanh dương theo mẫu hoá đơn Tín duyệt 2026-11-20 (bản tím gốc member-card.jpg giữ nguyên), các ô động để trống).
 * Mọi toạ độ dưới đây đã đo trực tiếp trên file khuôn 1290×825 và kiểm
 * chứng bằng bản ghép mẫu trước khi code.
 *
 * Chữ vẽ bằng SVG qua sharp (librsvg + fontconfig): font Baloo 2 /
 * Be Vietnam Pro đóng gói sẵn trong bot/assets/fonts kèm fonts.conf trỏ
 * đúng thư mục đó — FONTCONFIG_FILE phải được đặt TRƯỚC lần render đầu
 * tiên trong tiến trình bot (đặt ngay khi module này được import).
 */
const ASSETS_DIR = path.join(process.cwd(), "bot", "assets");
const TEMPLATE_PATH = path.join(ASSETS_DIR, "member-card-blue.jpg");
if (!process.env.FONTCONFIG_FILE) {
  const conf = path.join(ASSETS_DIR, "fonts", "fonts.conf");
  if (fs.existsSync(conf)) process.env.FONTCONFIG_FILE = conf;
}

export interface MemberCardInput {
  displayName: string;
  /** Số thành viên đã đệm 0, vd "0237". */
  memberNo: string;
  /** Tháng/năm tham gia, vd "03/2025". */
  memberSince: string;
  passActive: boolean;
  /** Chi tiêu đã định dạng sẵn bằng VNĐ (lib/discord-money), vd "2.480.000đ". */
  spendText: string;
  /** Số đơn đã định dạng, vd "41". */
  ordersText: string;
  /** Tiến độ tới rank tiếp theo 0..1 (1 = rank cao nhất / đầy thanh). */
  progressPct: number;
  /** Số tiền còn thiếu tới rank tiếp theo đã định dạng; null khi không có rank tiếp theo. */
  remainText: string | null;
  /** Tên rank tiếp theo; null khi không còn rank nào phía trên. */
  nextRankName: string | null;
  /** Đang ở rank cao nhất (có rank, không còn rank trên). */
  maxRank: boolean;
  /** Ảnh avatar PNG/JPEG/WebP của khách; null = giữ nguyên hình mẫu trong khuôn. */
  avatar: Buffer | null;
}

const W = 1290;
const H = 825;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Đo bề rộng thật (px) của một đoạn SVG <text> bằng cách render riêng rồi
 * trim phần trong suốt — cần để đặt huy hiệu sau tên và vương miện giữa
 * dòng mốc (SVG không tự cho biết chữ dài bao nhiêu).
 */
async function measureSvgFragment(inner: string, height = 825): Promise<number> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="${height}">${inner}</svg>`;
  const { info } = await sharp(Buffer.from(svg))
    .png()
    .trim()
    .toBuffer({ resolveWithObject: true });
  return info.width;
}

function nameFontSize(name: string): number {
  if (name.length <= 12) return 82;
  if (name.length <= 18) return 68;
  return 56;
}

/** Huy hiệu tích xanh tím cạnh tên: 12 cánh + đĩa + dấu tích trắng.
 *  Scale quanh tâm (cx,cy) — cỡ do Tín chỉnh trên canvas: 0.65. */
function badgeSvg(cx: number, cy: number, scale = 1): string {
  const bumps: string[] = [];
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    bumps.push(
      `<circle cx="${(cx + 26 * Math.cos(a)).toFixed(1)}" cy="${(cy + 26 * Math.sin(a)).toFixed(1)}" r="10" fill="#2b8aef"/>`,
    );
  }
  return (
    `<g transform="translate(${cx} ${cy}) scale(${scale}) translate(${-cx} ${-cy})">${bumps.join("")}` +
    `<circle cx="${cx}" cy="${cy}" r="29" fill="#2b8aef"/>` +
    `<ellipse cx="${cx - 3}" cy="${cy - 8}" rx="20" ry="12" fill="#7cc0ff" opacity="0.35"/>` +
    `<path d="M ${cx - 13} ${cy + 1} L ${cx - 4} ${cy + 10} L ${cx + 15} ${cy - 10}" stroke="#ffffff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`
  );
}

/** Thanh tiến độ rank: phủ track mới + phần fill sọc chéo theo %.
 * Vị trí/kích thước track do Tín tự chỉnh trên canvas (2026-11-20):
 * (445,517) 770×57; fill lùi (13,10), cao = h-20, rộng tối đa = w-26. */
const PROGRESS = { x: 445, y: 517, w: 770, h: 57 };
function progressSvg(pct: number): string {
  const { x, y, w, h } = PROGRESS;
  const p = Math.max(0, Math.min(1, pct));
  const fillX = x + 13, fillY = y + 10, fillH = h - 20, fillMaxW = w - 26;
  const fillW = Math.round(fillMaxW * p);
  const fill =
    p > 0
      ? `<clipPath id="fillClip"><rect x="${fillX}" y="${fillY}" width="${fillW}" height="${fillH}" rx="${fillH / 2}"/></clipPath>` +
        `<g clip-path="url(#fillClip)"><rect x="${fillX}" y="${fillY}" width="${fillW}" height="${fillH}" fill="url(#stripes)"/>` +
        `<rect x="${fillX}" y="${fillY}" width="${fillW}" height="${fillH / 2}" fill="url(#gloss)"/></g>`
      : "";
  return (
    `<defs>` +
    `<pattern id="stripes" width="36" height="36" patternUnits="userSpaceOnUse" patternTransform="rotate(55)">` +
    `<rect width="36" height="36" fill="#7cc0ff"/><rect width="18" height="36" fill="#d8efff"/></pattern>` +
    `<linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient></defs>` +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#0a2a5e"/>` +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="none" stroke="#7db4f0" stroke-opacity="0.6" stroke-width="3.5"/>` +
    `<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="${h / 2 - 2}" fill="none" stroke="#cfe6ff" stroke-width="1.5"/>` +
    fill
  );
}

async function buildOverlaySvg(input: MemberCardInput): Promise<string> {
  const parts: string[] = [];

  // Viền khung avatar (avatar ghép riêng ở lớp dưới overlay này).
  // Số đo do Tín tự chỉnh trên canvas (2026-11-20): vòng viền ôm theo
  // quầng sáng của khung trên khuôn.
  parts.push(
    `<rect x="82" y="198" width="342" height="300" rx="53" fill="none" stroke="#eaf6ff" stroke-width="8"/>`,
  );

  // Tên + huy hiệu (đo bề rộng tên thật để đặt huy hiệu sát sau tên).
  // Baseline tên 296 + tâm huy hiệu 273: Tín tự chỉnh trên canvas.
  const size = nameFontSize(input.displayName);
  const nameText = `<text x="494" y="296" font-family="Baloo 2" font-weight="800" font-size="${size}" fill="#ffffff">${esc(input.displayName)}</text>`;
  const nameW = await measureSvgFragment(nameText);
  parts.push(nameText);
  parts.push(badgeSvg(Math.round(494 + nameW + 39), 273, 0.65));

  // Hai ô số liệu (số đơn x=1081: Tín tự chỉnh trên canvas).
  parts.push(
    `<text x="629" y="452" font-family="Baloo 2" font-weight="800" font-size="43" fill="#ffffff">${esc(input.spendText)}</text>`,
  );
  parts.push(
    `<text x="1081" y="453" font-family="Baloo 2" font-weight="800" font-size="43" fill="#ffffff">${esc(input.ordersText)}</text>`,
  );

  // Ba chip trái: cả 3 dòng chữ bắt đầu cùng x=178, sát hẳn icon (icon của 3
  // chip đều kết thúc ở x=174, cách 4px) — lệch x là nhìn thấy ngay.
  parts.push(
    `<text x="178" y="546" font-family="Be Vietnam Pro" font-weight="600" font-size="22" fill="#ffffff">No.${esc(input.memberNo)}</text>`,
  );
  parts.push(
    `<text x="178" y="604" font-family="Be Vietnam Pro" font-weight="600" font-size="22" fill="#ffffff">Khách từ ${esc(input.memberSince)}</text>`,
  );
  const passWord = input.passActive ? "Đã kích hoạt" : "Chưa kích hoạt";
  const passColor = input.passActive ? "#4ade80" : "#fbbf24";
  parts.push(
    `<text x="178" y="668" font-family="Be Vietnam Pro" font-weight="600" font-size="20" fill="#ffffff">Pass: <tspan fill="${passColor}">${passWord}</tspan></text>`,
  );
  // KHÔNG vẽ icon trạng thái sau chữ Pass (lệnh Tín 2026-11-20: "chỗ
  // kích hoạt, chưa kích hoạt không cần icon ở cuối").

  // Thanh tiến độ.
  parts.push(progressSvg(input.progressPct));

  // Dòng mốc: nhãn "Mốc tiếp theo:" đã in sẵn trên khuôn. Đoạn nối
  // bắt đầu x=677, baseline 612 — x do Tín tự chỉnh trên canvas
  // (2026-11-20); ngân sách bề rộng dòng = 1215 - 677 = 538.
  if (input.nextRankName && input.remainText) {
    // Cỡ chữ phải KHỚP nhãn in sẵn thì cả câu mới liền một dòng: giữ
    // chữ thường ở 29px như nhãn khuôn, chỉ thu nhỏ DẦN tên rank /
    // số tiền khi dòng dài; chữ thường chỉ chịu nhỏ ở hai bậc cuối
    // dành cho tên rank + số tiền rất dài.
    // KHÔNG vẽ icon trước tên rank (lệnh Tín 2026-11-20: "Bỏ cái
    // icon trước tên rank đi") — dòng chỉ còn chữ liền nhau.
    const candidates = [
      { label: 29, remain: 34, rank: 30 },
      { label: 29, remain: 34, rank: 28 },
      { label: 29, remain: 31, rank: 26 },
      { label: 27, remain: 29, rank: 24 },
      { label: 25, remain: 27, rank: 22 },
      { label: 23, remain: 25, rank: 20 },
    ];
    const remainText = input.remainText;
    const nextRankName = input.nextRankName;
    const lineTextOf = (label: number, remain: number) =>
      `<text x="677" y="612" xml:space="preserve">` +
      `<tspan font-family="Be Vietnam Pro" font-weight="400" font-size="${label}" fill="#ffffff">còn </tspan>` +
      `<tspan font-family="Baloo 2" font-weight="700" font-size="${remain}" fill="#a8d4ff">${esc(remainText)}</tspan>` +
      `<tspan font-family="Be Vietnam Pro" font-weight="400" font-size="${label}" fill="#ffffff"> nữa lên </tspan></text>`;
    const rankTextOf = (rank: number) =>
      `<text x="0" y="60" font-family="Baloo 2" font-weight="800" font-size="${rank}" fill="#ffffff">${esc(nextRankName)}</text>`;
    let pick = candidates[candidates.length - 1];
    let lineW = 0;
    for (const c of candidates) {
      const lw = await measureSvgFragment(lineTextOf(c.label, c.remain));
      const rw = await measureSvgFragment(rankTextOf(c.rank));
      lineW = lw;
      pick = c;
      if (lw + 16 + rw <= 538) break;
    }
    // Tên rank cách đoạn chữ trước 16px — bản bỏ vương miện để gap 4
    // nên tên rank dính sát chữ "lên", Tín bắt xích ra (2026-11-20).
    const rankX = Math.round(677 + lineW + 16);
    parts.push(lineTextOf(pick.label, pick.remain));
    parts.push(
      `<text x="${rankX}" y="612" font-family="Baloo 2" font-weight="800" font-size="${pick.rank}" fill="#ffffff">${esc(nextRankName)}</text>`,
    );
  } else if (input.maxRank) {
    parts.push(
      `<text x="677" y="612" font-family="Be Vietnam Pro" font-weight="600" font-size="29" fill="#ffffff">Đã đạt rank cao nhất</text>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join("")}</svg>`;
}

/** Ghép avatar khách vào khung: đặt tại (91,203), cỡ 332×296, bo
 * góc 54, cắt từ trên xuống. Đây là số Tín TỰ CHỈNH trên canvas
 * (chốt lần đầu 2026-11-20; chỉnh lại cùng ngày: y 207->203, cao
 * 285->296) — áp đúng số của Tín, không tự đo lại. */
async function prepareAvatar(buf: Buffer): Promise<Buffer> {
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="332" height="296"><rect x="0" y="0" width="332" height="296" rx="54" fill="#ffffff"/></svg>`,
  );
  return sharp(buf)
    .resize(332, 296, { fit: "cover", position: "top" })
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

/** Nền lót dưới avatar: avatar Discord dạng PNG trong suốt (nhân vật
 *  cắt nền) mà ghép thẳng lên khuôn thì hình mẫu trong khuôn (con thỏ)
 *  lộ ra xung quanh — Tín bắt 2026-11-20 "avatar sao vẫn giữ cái cũ".
 *  Lót một nền xanh dương gradient đúng tông khuôn (trên #2f7fd0,
 *  dưới #123a75) phủ kín khung trước khi đặt avatar lên. */
function avatarBackdrop(): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="332" height="296">` +
      `<defs><linearGradient id="avbg" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0" stop-color="#2f7fd0"/><stop offset="1" stop-color="#123a75"/></linearGradient></defs>` +
      `<rect x="0" y="0" width="332" height="296" rx="54" fill="url(#avbg)"/></svg>`,
  );
}

/** Render thẻ thành viên hoàn chỉnh -> PNG 1290×825. */
export async function renderMemberCard(input: MemberCardInput): Promise<Buffer> {
  const overlay = await buildOverlaySvg(input);
  const layers: OverlayOptions[] = [];
  if (input.avatar) {
    try {
      const av = await prepareAvatar(input.avatar);
      layers.push({ input: avatarBackdrop(), left: 91, top: 203 });
      layers.push({ input: av, left: 91, top: 203 });
    } catch {
      // Avatar hỏng/không đọc được -> giữ nguyên hình mẫu trong khuôn.
    }
  }
  layers.push({ input: Buffer.from(overlay), left: 0, top: 0 });
  return sharp(TEMPLATE_PATH).composite(layers).png().toBuffer();
}
