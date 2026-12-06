// Lõi THUẦN của ĐĂNG GIÁ LÊN DISCORD (Tín lệnh 2026-12-04 11:04 +
// chỉnh 11:08 + mẫu bố cục 11:11 + chốt ảnh 11:12) — file này
// không chạm DB/Discord để test độc lập: chuẩn hoá payload phía
// web ghi vào PricePostJob + dựng các khối nội dung Components V2.
// BỐ CỤC TIN (theo mẫu Tín gửi, branding Puni Store):
//   Container (dải nhấn tím thương hiệu)
//     Section: [TextDisplay tên SP + TextDisplay các dòng giá
//       "• <gói> : `giá`"] + Thumbnail = ICON sản phẩm (góc phải)
//     TextDisplay "Gói bao gồm :" dạng quote (chỉ khi sản phẩm
//       có dữ kiện quyền lợi thật — phía web chiết từ mô tả SP)
//     TextDisplay mô tả (khi không có khối quyền lợi)
//     MediaGallery: BÌA LỚN ngang của sản phẩm
//   ActionRow (NGOÀI container): đúng 1 nút link "Mua Hàng" trỏ
//   tới kênh panel ticket cho khách nhảy sang mở ticket mua.
// Ảnh lấy TỰ ĐỘNG từ trường ảnh sản phẩm ở trang quản trị (icon
// vuông -> thumbnail, bìa ngang -> banner; chỉ có 1 ảnh thì dùng
// cho cả 2 vị trí; chưa có ảnh thì bỏ vị trí đó, tin vẫn đăng).

import { formatVnd, formatVnDateTime } from "./format";
import { applyFlashAmount } from "./flash-core";

/** Guild chính của shop. */
export const PRICE_POST_GUILD_ID = "1505404647924564091";
/** Kênh panel 🎫┊ticket — nơi khách mở ticket mua hàng. */
export const PRICE_POST_TICKET_CHANNEL_ID = "1505410533938172054";
/** Link bấm vào là nhảy thẳng tới kênh panel ticket. */
export const PRICE_POST_TICKET_URL = `https://discord.com/channels/${PRICE_POST_GUILD_ID}/${PRICE_POST_TICKET_CHANNEL_ID}`;
/** Nhãn nút link trong action row dưới container. */
export const PRICE_POST_BUTTON_LABEL = "Mua Hàng";
/** Emoji giỏ hàng trên nút như mẫu Tín gửi. */
export const PRICE_POST_BUTTON_EMOJI = "🛒";
/** Màu dải nhấn (accent) của container V2 — tím thương hiệu Puni Store. */
export const PRICE_POST_ACCENT_COLOR = 0x7c3aed;

/** Các họ sản phẩm được đăng giá. */
export const PRICE_POST_KINDS = ["PREMIUM_BOT", "PREMIUM_WEB", "BOOST", "DECOR"] as const;
export type PricePostKind = (typeof PRICE_POST_KINDS)[number];

export function isPricePostKind(v: unknown): v is PricePostKind {
  return typeof v === "string" && (PRICE_POST_KINDS as readonly string[]).includes(v);
}

export interface PricePostLine {
  label: string;
  priceText: string;
}

export interface PricePostPayload {
  title: string;
  /** ICON sản phẩm (ảnh vuông/logo) — vị trí thumbnail của section đầu. */
  iconUrl?: string | null;
  /** BÌA LỚN ngang — media gallery dưới khối quyền lợi. */
  imageUrl?: string | null;
  /** Màu accent dạng số (0xRRGGBB); thiếu -> màu thương hiệu. */
  color?: number | null;
  priceLines: PricePostLine[];
  /** Quyền lợi THẬT của gói (phía web chiết từ dữ liệu sản phẩm);
   *  rỗng -> không có khối "Gói bao gồm". */
  benefits?: string[];
  /** Mô tả thường — hiện khi không có khối quyền lợi. */
  description?: string | null;
  /** Ghi chú phụ (vd luật nhân giá Boost). */
  note?: string | null;
}

function cleanLine(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

function cleanHttpUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const u = v.trim();
  if (!/^https:\/\/[^\s"'<>]+$/i.test(u) || u.length > 1000) return null;
  return u;
}

/** Chuẩn hoá payload thô (JSON string phía web ghi, hoặc object đã
 *  parse): hỏng/thiếu tiêu đề/thiếu dòng giá -> null (fail-closed,
 *  poller chốt job FAILED với lỗi rõ thay vì đăng tin rác). */
export function parsePricePostPayload(raw: unknown): PricePostPayload | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const title = cleanLine(o.title, 200);
  if (!title) return null;
  const linesRaw = Array.isArray(o.priceLines) ? o.priceLines : [];
  const priceLines: PricePostLine[] = [];
  for (const it of linesRaw) {
    if (!it || typeof it !== "object") continue;
    const r = it as Record<string, unknown>;
    const label = cleanLine(r.label, 120);
    const priceText = cleanLine(r.priceText, 120);
    if (label && priceText) priceLines.push({ label, priceText });
    if (priceLines.length >= 20) break;
  }
  if (!priceLines.length) return null;
  const benefits: string[] = [];
  if (Array.isArray(o.benefits)) {
    for (const b of o.benefits) {
      const line = cleanLine(b, 200);
      if (line) benefits.push(line);
      if (benefits.length >= 10) break;
    }
  }
  const color =
    typeof o.color === "number" && Number.isInteger(o.color) && o.color >= 0 && o.color <= 0xffffff
      ? o.color
      : null;
  return {
    title,
    iconUrl: cleanHttpUrl(o.iconUrl),
    imageUrl: cleanHttpUrl(o.imageUrl),
    color,
    priceLines,
    benefits,
    description: cleanText(o.description, 1500) || null,
    note: cleanLine(o.note, 400) || null,
  };
}

/** Trần tổng ký tự nội dung text của 1 tin Components V2 (Discord). */
export const PRICE_POST_V2_TEXT_BUDGET = 3900;

/** Dữ kiện một đợt Flash Sale để gắn vào tin đăng giá: % đã kẹp
 *  trần (đọc từ DB web ở lib/price-post) + giá GỐC các gói của
 *  sản phẩm để đối chiếu theo tên gói. */
export interface PricePostFlashDeal {
  percent: number;
  saleName: string;
  endsAt: Date;
  variantPrices: { name: string; price: number }[];
}

/** Gắn Flash Sale vào payload đăng giá (họ PREMIUM): dòng giá nào
 *  khớp tên gói trong DB web thì viết lại thành giá ĐÃ giảm (đúng
 *  công thức của web) kèm giá gốc, và chèn dòng ghi chú đợt flash
 *  (tên đợt + % giảm + giờ kết thúc, giờ VN) lên đầu note. Không
 *  dòng nào khớp -> trả nguyên payload (fail-soft: thà đăng giá
 *  gốc còn hơn gắn nhãn giảm sai). Hàm thuần — không chạm DB. */
export function applyFlashToPricePostPayload(
  payload: PricePostPayload,
  deal: PricePostFlashDeal,
): PricePostPayload {
  if (!deal.percent || deal.percent <= 0) return payload;
  const byName = new Map<string, number>();
  for (const v of deal.variantPrices) {
    if (v.name && v.price > 0 && !byName.has(v.name)) byName.set(v.name, v.price);
  }
  let matched = 0;
  const priceLines = payload.priceLines.map((l) => {
    const base = byName.get(l.label);
    if (base == null) return l;
    matched++;
    const flashPrice = applyFlashAmount(base, deal.percent);
    return {
      label: l.label,
      priceText: `${formatVnd(flashPrice)} · Flash −${deal.percent}% (gốc ${l.priceText})`,
    };
  });
  if (!matched) return payload;
  const flashNote =
    `⚡ FLASH SALE${deal.saleName ? ` "${deal.saleName}"` : ""} — giảm ${deal.percent}%, đến ${formatVnDateTime(deal.endsAt)}`;
  const note = payload.note ? `${flashNote}\n${payload.note}` : flashNote;
  return { ...payload, priceLines, note };
}

export interface PricePostView {
  accentColor: number;
  /** TextDisplay tên sản phẩm trong section đầu. */
  nameText: string;
  /** TextDisplay giá trong section đầu: mỗi gói 1 dòng "• <gói> : `giá`". */
  priceText: string;
  /** TextDisplay khối quyền lợi dạng quote; rỗng = bỏ khối. */
  benefitsText: string;
  /** TextDisplay mô tả/ghi chú; rỗng = bỏ khối. */
  bodyText: string;
  /** ICON sản phẩm cho thumbnail của section; null = section không có thumbnail (dùng text display thường). */
  iconUrl: string | null;
  /** BÌA LỚN cho media gallery; null = bỏ khối ảnh lớn. */
  imageUrl: string | null;
  buttonLabel: string;
  buttonEmoji: string;
  buttonUrl: string;
}

/** Dựng các khối nội dung V2 từ payload đã chuẩn hoá. Tổng ký tự
 *  các TextDisplay bị kẹp trong ngân sách V2: ưu tiên giữ tên +
 *  bảng giá + quyền lợi, mô tả bị cắt trước nếu tràn. */
export function buildPricePostView(payload: PricePostPayload): PricePostView {
  const nameText = `## ${payload.title}`.slice(0, 250);
  const priceLines = payload.priceLines.map((l) => `• ${l.label} : \`${l.priceText}\``);
  let priceText = "";
  for (const line of priceLines) {
    const next = priceText ? `${priceText}\n${line}` : line;
    if (next.length > 1500) break;
    priceText = next;
  }
  let benefitsText = "";
  if (payload.benefits && payload.benefits.length) {
    const quoted = payload.benefits.map((b) => `> • ${b}`).join("\n");
    benefitsText = `**Gói bao gồm :**\n${quoted}`.slice(0, 1800);
  }
  const bodyParts: string[] = [];
  if (!benefitsText && payload.description) bodyParts.push(payload.description);
  if (payload.note) bodyParts.push(payload.note);
  let bodyText = bodyParts.join("\n\n");
  const used = nameText.length + priceText.length + benefitsText.length;
  const room = Math.max(0, PRICE_POST_V2_TEXT_BUDGET - used);
  if (bodyText.length > room) bodyText = bodyText.slice(0, room).trimEnd();
  return {
    accentColor: payload.color ?? PRICE_POST_ACCENT_COLOR,
    nameText,
    priceText,
    benefitsText,
    bodyText,
    iconUrl: payload.iconUrl ?? null,
    imageUrl: payload.imageUrl ?? null,
    buttonLabel: PRICE_POST_BUTTON_LABEL,
    buttonEmoji: PRICE_POST_BUTTON_EMOJI,
    buttonUrl: PRICE_POST_TICKET_URL,
  };
}
