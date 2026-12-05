import { formatVnd } from "./discord-money";
import { SERVER_NAME_FALLBACK } from "./discord-server-name";

/**
 * Embed "ĐƠN HÀNG ĐÃ THANH TOÁN" cho bot Discord — mẫu thẻ hoá đơn
 * Tín gửi 2026-11-29 (thẻ "SUNNY STORE"): header tên shop → tiêu đề
 * "Đơn hàng thành công!" + lời cảm ơn → THÔNG TIN ĐƠN HÀNG (mã đơn /
 * khách / thời gian) → SẢN PHẨM (từng món ×số lượng + giá dòng) →
 * Tổng thanh toán nổi bật + trạng thái → footer "<Tên shop> • Hệ
 * thống xử lý đơn tự động".
 *
 * LUẬT TIỀN: mọi giá trong embed này là VNĐ nguyên (tiền lõi của hệ
 * sau đợt chuyển VNĐ 2026-11-29), format bằng formatVnd dùng chung
 * (lib/discord-money) — bot KHÔNG BAO GIỜ hiện $/USD, kể cả khi mẫu
 * gốc ghi $.
 *
 * Builder THUẦN trả plain data (cùng khuôn buildGiveawayEmbedData) —
 * nơi gửi thật bọc lại bằng EmbedBuilder. Tên shop = TÊN SERVER
 * động (nơi gọi phân giải qua lib/discord-server-name rồi truyền
 * vào), KHÔNG hardcode.
 */

export interface PaidOrderItem {
  productName: string;
  variantName?: string | null;
  quantity: number;
  /** Giá của CẢ dòng (đơn giá × số lượng), VNĐ nguyên. */
  lineTotalVnd: number;
}

/**
 * Kiểu bố cục phần thân embed (Tín phản hồi 2026-11-29 12:34 EST:
 * "cho nó căn 2 bên như ảnh" — nhãn trái / giá trị phải như thẻ mẫu):
 * - "columns": mỗi hàng thông tin = cặp field inline (nhãn | giá trị)
 *   + field đệm để ép xuống hàng — cách Discord-native gần nhất.
 * - "mono": toàn thân (thông tin + sản phẩm + tổng) trong MỘT code
 *   block monospace, giá trị đệm khoảng trắng thẳng một cột phải.
 * Không truyền = bố cục gốc (field gộp dòng) — giữ tương thích ngược.
 */
export type PaidOrderLayout = "columns" | "mono";

export interface PaidOrderEmbedInput {
  /** Mã đơn thật của hệ (PUNI…; đơn cũ PRE…). */
  code: string;
  /** Trạng thái đơn thật: PAID / DELIVERED / COMPLETED (PARTIAL cũ hiện như PAID). */
  status: string;
  customerDiscordId?: string | null;
  customerName?: string | null;
  /** Thời gian đơn (tạo/thanh toán) — hiện theo giờ Việt Nam. */
  createdAt: Date | string;
  items: PaidOrderItem[];
  /** Tổng thanh toán, VNĐ nguyên. */
  totalVnd: number;
  /** Tên server động (lib/discord-server-name); trống -> SERVER_NAME_FALLBACK. */
  shopName?: string | null;
  /** Bố cục thân embed; trống = bố cục gốc. */
  layout?: PaidOrderLayout;
}

export interface PaidOrderEmbedData {
  color: number;
  author: string;
  title: string;
  description: string;
  fields: { name: string; value: string; inline: boolean }[];
  footer: string;
}

/** Xanh lá "đã giao/hoàn thành" — cùng mã màu MGMT_STATUS_COLOR của bot. */
export const PAID_ORDER_EMBED_COLOR = 0x059669;

/**
 * Nhãn trạng thái cho thẻ ĐÃ THANH TOÁN: gốc luôn là "Đã thanh toán"
 * (đây là biên nhận tiền), kèm hậu tố theo mức hoàn tất của đơn.
 * Trạng thái lạ trả nguyên mã để lỗi cấu hình lộ ra thay vì nói sai.
 */
export function paidOrderStatusLabel(status: string): string {
  switch (status) {
    // PARTIAL "Giao một phần" đã bỏ (lệnh Tín 2026-11-29): đơn cũ
    // còn mang trạng thái này rơi về nhãn PAID an toàn.
    case "PAID": return "Đã thanh toán";
    case "PARTIAL": return "Đã thanh toán";
    case "DELIVERED": return "Đã thanh toán · Đã giao hàng";
    case "COMPLETED": return "Đã thanh toán · Hoàn thành";
    default: return status || "Đã thanh toán";
  }
}

/** Date -> "29/11/2026 11:55" (giờ Việt Nam, 24h) — đúng dạng mẫu. */
export function formatVnDateTime(d: Date | string): string {
  const parts = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(d));
  const p: Record<string, string> = {};
  for (const part of parts) p[part.type] = part.value;
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

type EmbedField = PaidOrderEmbedData["fields"][number];
const ZWSP = "\u200B";

/** Tên 1 dòng sản phẩm: "Tên — Gói ×SL" (dùng chung mọi bố cục). */
function itemLineName(it: PaidOrderItem): string {
  const qty = Math.max(1, Math.floor(it.quantity) || 1);
  return `${it.productName}${it.variantName ? ` — ${it.variantName}` : ""} ×${qty}`;
}

/** Khách hàng dạng mention (ngoài code block Discord mới render). */
function customerMention(input: PaidOrderEmbedInput): string {
  return input.customerDiscordId
    ? `<@${input.customerDiscordId}>`
    : (input.customerName || "—");
}

/**
 * PHƯƠNG ÁN A — "columns": mỗi hàng = cặp field inline (nhãn | giá
 * trị) + 1 field đệm vô hình để đủ 3 cột/hàng, ép cặp tiếp theo
 * xuống hàng mới. Tên field để ZWSP, chữ nằm ở value: nhãn thường,
 * giá trị **đậm** — gần nhất với thẻ mẫu (nhãn trái, giá trị phải).
 */
function buildColumnsFields(input: PaidOrderEmbedInput): EmbedField[] {
  const pair = (label: string, value: string, spacer = true): EmbedField[] => {
    const f: EmbedField[] = [
      { name: ZWSP, value: label, inline: true },
      { name: ZWSP, value: `**${value}**`, inline: true },
    ];
    if (spacer) f.push({ name: ZWSP, value: ZWSP, inline: true });
    return f;
  };
  const products = (input.items.length
    ? input.items.map((it) => `**${itemLineName(it)}**\n${formatVnd(it.lineTotalVnd)}`).join("\n\n")
    : "—").slice(0, 1024);
  return [
    { name: "THÔNG TIN ĐƠN HÀNG", value: ZWSP, inline: false },
    ...pair("Mã đơn hàng", input.code),
    ...pair("Khách hàng", customerMention(input)),
    ...pair("Thời gian", formatVnDateTime(input.createdAt)),
    { name: "SẢN PHẨM", value: products, inline: false },
    ...pair("Tổng thanh toán", formatVnd(input.totalVnd)),
    ...pair("Trạng thái", paidOrderStatusLabel(input.status), false),
  ];
}

/** Độ dài hiển thị theo ký tự (tiếng Việt tổ hợp sẵn = 1 ký tự). */
function vlen(s: string): number { return [...s].length; }
function padRight(s: string, width: number): string {
  return s + " ".repeat(Math.max(0, width - vlen(s)));
}

/** Trần bề rộng khối mono cho mobile (ký tự/dòng). */
export const MONO_MAX_WIDTH = 40;

/**
 * PHƯƠNG ÁN B — "mono": toàn thân trong MỘT code block monospace.
 * Các hàng có nhãn (thông tin + tổng) đệm khoảng trắng để GIÁ TRỊ
 * BẮT ĐẦU CÙNG MỘT CỘT; cột tính theo nhãn dài nhất, bề rộng khối
 * chặn ở MONO_MAX_WIDTH cho mobile. Sản phẩm giữ dạng mẫu: tên ×SL
 * một dòng, giá ở dòng dưới. LƯU Ý: trong code block Discord KHÔNG
 * render mention — khách có tên thì hiện tên, chỉ có id thì hiện
 * nguyên "<@id>" (không ping được, đúng tính chất code block).
 */
function buildMonoFields(input: PaidOrderEmbedInput): EmbedField[] {
  const customer = input.customerName || customerMention(input);
  const rows: [string, string][] = [
    ["Mã đơn hàng", input.code],
    ["Khách hàng", customer],
    ["Thời gian", formatVnDateTime(input.createdAt)],
  ];
  const totalRow: [string, string] = ["Tổng thanh toán", formatVnd(input.totalVnd)];
  const valueCol = Math.max(...rows.map(([l]) => vlen(l)), vlen(totalRow[0])) + 2;
  const aligned = ([l, v]: [string, string]) => padRight(l, valueCol) + v;

  const lines: string[] = rows.map(aligned);
  const productLines = input.items.length
    ? input.items.flatMap((it) => [itemLineName(it), formatVnd(it.lineTotalVnd)])
    : ["—"];
  const contentWidth = Math.max(
    ...lines.map(vlen),
    ...productLines.map(vlen),
    valueCol + vlen(totalRow[1]),
  );
  const divider = "─".repeat(Math.min(MONO_MAX_WIDTH, contentWidth));
  lines.push(divider, "SẢN PHẨM", ...productLines, divider, aligned(totalRow));

  let block = "```\n" + lines.join("\n") + "\n```";
  if (block.length > 1024) block = block.slice(0, 1020) + "\n```"; // giữ nguyên cặp fence khi bị cắt
  return [
    { name: "THÔNG TIN ĐƠN HÀNG", value: block, inline: false },
    { name: "Trạng thái", value: paidOrderStatusLabel(input.status), inline: false },
  ];
}

export function buildPaidOrderEmbedData(input: PaidOrderEmbedInput): PaidOrderEmbedData {
  const shopName = (input.shopName || "").trim() || SERVER_NAME_FALLBACK;
  const customer = customerMention(input);
  const info = [
    `Mã đơn hàng: **${input.code}**`,
    `Khách hàng: ${customer}`,
    `Thời gian: ${formatVnDateTime(input.createdAt)}`,
  ].join("\n").slice(0, 1024);

  const blocks = input.items.map((it) => `**${itemLineName(it)}**\n${formatVnd(it.lineTotalVnd)}`);
  const products = (blocks.length ? blocks.join("\n\n") : "—").slice(0, 1024);

  const fields = input.layout === "columns"
    ? buildColumnsFields(input)
    : input.layout === "mono"
      ? buildMonoFields(input)
      : [
          { name: "THÔNG TIN ĐƠN HÀNG", value: info, inline: false },
          { name: "SẢN PHẨM", value: products, inline: false },
          { name: "Tổng thanh toán", value: `**${formatVnd(input.totalVnd)}**`, inline: true },
          { name: "Trạng thái", value: paidOrderStatusLabel(input.status), inline: true },
        ] as EmbedField[];

  return {
    color: PAID_ORDER_EMBED_COLOR,
    author: shopName,
    title: "Đơn hàng thành công!",
    description: "Cảm ơn bạn đã mua hàng. Đơn hàng của bạn đã được xử lý thành công.",
    fields,
    footer: `${shopName} • Hệ thống xử lý đơn tự động`,
  };
}
