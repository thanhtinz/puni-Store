// ================================================================
//  BOARD STOCK V2 (đợt 5) — dựng theo mẫu Discohook Tín gửi
//  (share B7qch1Z9) + lệnh "làm embed V2" của Tín: Components V2,
//  Container accent BRAND 0x3866cc (share không có color/footer ->
//  bỏ footer), thứ tự: TextDisplay tên/mô tả (+ dòng Yêu cầu ánh
//  xạ theo rule role) -> Separator THẬT -> TextDisplay sản phẩm/
//  slot -> Separator -> TextDisplay thông tin -> ActionRow NẰM
//  TRONG khung. Nút sản phẩm: customId `stock:pick:<id>`, nhãn =
//  TÊN SẢN PHẨM, emoji động butterfly, style Success, khoá khi
//  campaign không ACTIVE. ĐÃ GỠ nút "My Orders"/"Stock
//  Information" khỏi mặt board + bỏ tên gói/giá gốc gạch ngang.
//
//  Nhận diện board để sửa tại chỗ = MARKER: tin của bot mà tổng
//  text (gồm custom_id) chứa `stock:pick:<campaignId>`; board
//  embed đời cũ cũng mang custom_id này nên được nhận nuôi và sửa
//  thành V2 tại chỗ, không đăng trùng.
// ================================================================
import { createHash } from "crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  type MessageCreateOptions,
} from "discord.js";
import { formatVnd } from "./format";
import { effectiveStockStatus, type RoleQuotaLike } from "./stock-sale";

export const STOCK_BOARD_COLOR = 0x3866cc;
export const STOCK_EMOJI_BUTTERFLY = { id: "1576732181034836038", name: "butterfly", animated: true } as const;
export const STOCK_EMOJI_MY_QUOTA = { id: "1576739019923005521", name: "animeahhhhh", animated: true } as const;
export const STOCK_EMOJI_ARROW = { id: "1576737508845166638", name: "Arrow2", animated: false } as const;
export const STOCK_EMOJI_ALERT = { id: "1576736993482641551", name: "alert", animated: true } as const;

const BUTTERFLY = `<a:${STOCK_EMOJI_BUTTERFLY.name}:${STOCK_EMOJI_BUTTERFLY.id}>`;
const ARROW = `<:${STOCK_EMOJI_ARROW.name}:${STOCK_EMOJI_ARROW.id}>`;
const ALERT = `<a:${STOCK_EMOJI_ALERT.name}:${STOCK_EMOJI_ALERT.id}>`;

export interface StockBoardCampaignLike {
  id: string;
  name: string;
  description: string | null;
  productName: string;
  discountPriceVnd: bigint;
  availableStock: number;
  status: string;
  startsAt: Date;
  endsAt: Date;
}

export interface StockBoardButtonSpec {
  customId: string;
  label: string;
  emoji: { id: string; name: string; animated: boolean };
  style: "Success" | "Primary";
  disabled: boolean;
}

export interface StockBoardData {
  title: string;
  color: number;
  blocks: { head: string; product: string; info: string };
  buttons: StockBoardButtonSpec[];
  status: string;
  hash: string;
}

export function stockBoardTitle(c: { name?: string | null }): string {
  return String(c.name || "Stock Sale").slice(0, 250);
}

export function stockBoardMarker(campaignId: string): string {
  return `stock:pick:${campaignId}`;
}

function roleRequirementText(r: RoleQuotaLike): string {
  const weekly = r.weeklyLimit == null ? "không giới hạn lượt/tuần" : `tối đa ${r.weeklyLimit} lượt/tuần`;
  const cap = r.maxPerUser != null ? `, trần ${r.maxPerUser}/chiến dịch` : "";
  return `<@&${r.roleId}>: ${weekly}${cap}`;
}

export function buildStockBoardData(
  c: StockBoardCampaignLike,
  roleQuotas: RoleQuotaLike[] = [],
  roleRestrict = false,
): StockBoardData {
  const status = effectiveStockStatus(c);
  const rules = roleQuotas || [];

  const headLines: string[] = [];
  if (c.description) headLines.push(String(c.description).slice(0, 600));
  if (!roleRestrict && rules.length) {
    headLines.push(`Yêu cầu: ${rules.map(roleRequirementText).join(" · ")}`);
  }
  const head = headLines.join("\n").slice(0, 4000);

  const product = [
    `${BUTTERFLY} ${c.productName} • ${formatVnd(c.discountPriceVnd)}`,
    c.availableStock > 0 ? `${c.availableStock} slot` : "Hết slot",
  ].join("\n");

  const infoParts: string[] = [];
  if (roleRestrict) {
    infoParts.push(rules.length
      ? `${ARROW} Chỉ dành cho ${rules.map((r) => `<@&${r.roleId}>`).join(" ")} được pick`
      : `${ARROW} Chỉ dành cho các role được cấu hình được pick — hiện chưa có role nào nên **không ai pick được**.`);
  }
  infoParts.push(`${ALERT} khi khách hàng huỷ đơn sẽ slot sẽ hồi lại ngay trên tin này.`);
  infoParts.push("Mỗi lần pick tính 1 lượt. Pick xong bot tự mở ticket kèm mã QR thanh toán.");
  infoParts.push("Bấm **Lượt của tôi** để xem còn mấy lượt.");
  const info = infoParts.join("\n\n").slice(0, 4000);

  const title = stockBoardTitle(c);
  const buttons: StockBoardButtonSpec[] = [
    {
      customId: `stock:pick:${c.id}`,
      label: String(c.productName || "Pick").slice(0, 80),
      emoji: { ...STOCK_EMOJI_BUTTERFLY },
      style: "Success",
      disabled: status !== "ACTIVE",
    },
    {
      customId: `stock:quota:${c.id}`,
      label: "Lượt của tôi",
      emoji: { ...STOCK_EMOJI_MY_QUOTA },
      style: "Primary",
      disabled: false,
    },
  ];

  const hash = createHash("sha256")
    .update(JSON.stringify({
      t: title, h: head, pr: product, i: info, s: status, a: c.availableStock,
      p: c.discountPriceVnd.toString(), pn: c.productName, rr: roleRestrict ? 1 : 0,
      rq: rules.map((r) => [r.roleId, r.weeklyLimit, r.maxPerUser]),
    }))
    .digest("hex").slice(0, 32);

  return { title, color: STOCK_BOARD_COLOR, blocks: { head, product, info }, buttons, status, hash };
}

/** Xếp dữ liệu thuần vào ContainerBuilder V2 (payload gửi/sửa board). */
export function buildStockBoardPayload(
  c: StockBoardCampaignLike,
  roleQuotas: RoleQuotaLike[] = [],
  roleRestrict = false,
): { payload: MessageCreateOptions; hash: string; data: StockBoardData } {
  const data = buildStockBoardData(c, roleQuotas, roleRestrict);
  const container = new ContainerBuilder().setAccentColor(data.color);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    data.blocks.head ? `# ${data.title}\n${data.blocks.head}` : `# ${data.title}`,
  ));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(data.blocks.product));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(data.blocks.info));
  container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
    data.buttons.map((b) => new ButtonBuilder()
      .setCustomId(b.customId)
      .setLabel(b.label)
      .setEmoji({ id: b.emoji.id, name: b.emoji.name, animated: b.emoji.animated })
      .setStyle(ButtonStyle[b.style])
      .setDisabled(b.disabled)),
  ));
  return {
    payload: {
      components: [container],
      embeds: [], // gỡ embed board đời cũ khi nhận nuôi/sửa tại chỗ
      flags: MessageFlags.IsComponentsV2,
    },
    hash: data.hash,
    data,
  };
}

/** Gom toàn bộ text nhận diện của 1 tin (content + embed + custom_id
 *  + nhãn nút + nội dung TextDisplay) để đối chiếu marker board. */
export function collectMessageMarkerText(message: {
  content?: string | null;
  embeds?: Array<{ title?: string | null; description?: string | null }>;
  components?: Array<unknown>;
}): string {
  const parts: string[] = [message.content ?? ""];
  for (const e of message.embeds ?? []) {
    parts.push(e.title ?? "", e.description ?? "");
  }
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    if (typeof o.custom_id === "string") parts.push(o.custom_id);
    if (typeof o.customId === "string") parts.push(o.customId);
    if (typeof o.content === "string") parts.push(o.content);
    if (typeof o.label === "string") parts.push(o.label);
    for (const v of Object.values(o)) {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") walk(v);
    }
  };
  // discord.js components là class có toJSON(); chuẩn hoá trước khi duyệt.
  for (const comp of message.components ?? []) {
    const json = (comp as { toJSON?: () => unknown }).toJSON ? (comp as { toJSON: () => unknown }).toJSON() : comp;
    walk(json);
  }
  return parts.join("\n");
}

export function messageHasStockMarker(message: Parameters<typeof collectMessageMarkerText>[0], campaignId: string): boolean {
  return collectMessageMarkerText(message).includes(stockBoardMarker(campaignId));
}
