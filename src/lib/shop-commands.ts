// Mặt lệnh bán hàng của bot Puni Store trên Discord: /taodon
// (công cụ STAFF tạo đơn HỘ khách — cơ chế bot cũ, Tín chốt lại
// 2026-11-30 10:12 EST: "Lệnh tạo đơn là của admin"; khách mua
// hàng bằng cách MỞ TICKET Mua hàng ở panel, KHÔNG tự tạo đơn
// bằng lệnh) + /huydon (khách huỷ đơn của mình) + poller giao
// đơn/hết hạn. Lệnh /shop và /orders ĐÃ GỠ (Tín lệnh 2026-11-30
// 08:53 EST): khách xem đơn trong Mini App người dùng (/user).
// THANH TOÁN TRỰC TIẾP từng đơn (không số dư): tạo đơn AWAITING_PAYMENT + giữ kho ->
// khách trả qua MỘT cổng duy nhất có hai nhà cung cấp (SePay: chuyển khoản theo mã
// đơn; Boltcoin: thanh toán bằng USDT qua trang thanh toán của cổng) -> tiền về được xác nhận
// (webhook của nhà cung cấp tương ứng / admin) -> poller giao hàng qua DM.
// LUẬT GỬI HOÁ ĐƠN (Tín sửa 2026-11-30 08:12 EST): ảnh hoá đơn CHỈ ở kênh
// ticket của đơn (bề mặt staff, tin lưu ở Order.ticketMessageId, đổi trạng
// thái thì sửa đúng tin đó). DM của khách KHÔNG nhận ảnh hoá đơn nữa — DM
// chỉ còn: hướng dẫn thanh toán (chữ + QR) lúc tạo đơn và nội dung hàng
// lúc giao. Order.dmMessageId giữ inert trong schema, bot không ghi nữa.
import {
  ActionRowBuilder,
  AttachmentBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type SlashCommandOptionsOnlyBuilder,
  type APIInteractionGuildMember,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type StringSelectMenuInteraction,
  type TextChannel,
  type User,
} from "discord.js";
import { requirePrisma } from "./db";
import { getSetting, setSetting } from "./settings";
import { parseTicketConfig, ticketConfigKey } from "./ticket-core";
import { canLookUpForeignOrder, normalizeOrderCode, orderStatusViewer, parseShopStaffRoleIds, shopStaffRolesKey, taodonStaffAllowed } from "./shop-security";
import { formatOrderStatusView } from "./shop-order-view";
export { taodonStaffAllowed } from "./shop-security";
import { formatVnd, formatVnDateTime } from "./format";
import { renderSuccessInvoice } from "./invoice";
import { error as logError, log as logInfo } from "./logger";
import {
  ShopError,
  cancelPendingOrder,
  createPendingOrder,
  deliverPaidOrder,
  expireOrder,
  listCatalog,
  listExpiredOrderIds,
  listPaidOrderIds,
  type CatalogProduct,
  type PendingOrderResult,
} from "./shop";
import { discordInfoSender, listOrderIdsNeedingInfo, maybeRequestOrderInfo } from "./order-info";
import { isUnifiedCatalogId, listMergedCatalog } from "./web-catalog";
import { requestCreateCatalogOrder } from "./web-bridge";
import { CouponError, applyCouponToOrder, normalizeCouponCode } from "./coupon";
import { getPayConfig, vietqrUrl } from "./pay-config";
import type { Client } from "discord.js";

const BRAND_COLOR = 0x7c3aed; // tím Puni Store
const MAX_QTY = 10;

export function buildShopCommands(): (SlashCommandBuilder | SlashCommandOptionsOnlyBuilder)[] {
  return [
    // /taodon: công cụ STAFF tạo đơn HỘ khách (cơ chế bot cũ B4:
    // lệnh admin, ẩn với người thường bằng default_member_permissions
    // "0" như /admin; handler còn cổng staff riêng — xem isTaodonStaff).
    // /huydon: khách huỷ đơn của chính mình (kiểm kê B5).
    // (/shop + /orders đã gỡ 2026-11-30 — khách xem đơn ở Mini App /user.)
    new SlashCommandBuilder()
      .setName("taodon")
      .setDescription("Tạo đơn cho khách (chỉ staff/admin)")
      .setDefaultMemberPermissions(0)
      .addUserOption((o) =>
        o.setName("customer").setDescription("Khách được tạo đơn hộ").setRequired(true),
      )
      .addStringOption((o) =>
        o.setName("product").setDescription("Tìm sản phẩm khách mua").setRequired(true).setAutocomplete(true),
      )
      .addIntegerOption((o) =>
        o.setName("quantity").setDescription("Số lượng (mặc định 1)").setRequired(false).setMinValue(1).setMaxValue(MAX_QTY),
      )
      .addStringOption((o) =>
        o.setName("coupon").setDescription("Mã giảm giá áp cho đơn (tuỳ chọn)").setRequired(false).setMaxLength(32),
      ),
    new SlashCommandBuilder()
      .setName("huydon")
      .setDescription("Huỷ đơn của bạn đang chờ thanh toán")
      .addStringOption((o) =>
        o.setName("order").setDescription("Mã đơn (vd PUNI100001)").setRequired(true),
      ),
    new SlashCommandBuilder()
      .setName("tracuu")
      .setDescription("Xem trạng thái đơn hàng của bạn (staff có thể tra cứu đơn trong shop)")
      .addStringOption((o) =>
        o.setName("order").setDescription("Mã đơn (vd PUNI100001)").setRequired(true).setMaxLength(40),
      ),
    new SlashCommandBuilder()
      .setName("shopstaffroles")
      .setDescription("Cấu hình role staff shop độc lập với ticket (chỉ admin/server manager)")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption((o) => o.setName("roles").setDescription("Role IDs phân cách dấu phẩy; nhập none để xoá").setRequired(true).setMaxLength(500)),
  ];
}

function shopErrorText(err: unknown): string {
  if (err instanceof ShopError) return `❌ ${err.message}`;
  if (err instanceof CouponError) return `❌ ${err.message}`;
  logError("shop", "Lỗi không lường trước", err);
  return "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.";
}
export async function renderOrderInvoice(
  orderCode: string,
  status: "awaiting" | "success" | "failed" | "canceled",
  methodLabel: string,
  lines: { name: string; qty: number; unitVnd: number }[],
  shopName?: string,
  at = new Date(),
  discountVnd = 0,
): Promise<AttachmentBuilder | null> {
  try {
    const png = await renderSuccessInvoice({
      orderCode,
      paidAt: at,
      methodLabel,
      lines,
      discountVnd,
      status,
      shopName,
    });
    return new AttachmentBuilder(png, { name: `hoa-don-${orderCode}.png` });
  } catch (err) {
    logError("shop", `Vẽ ảnh hoá đơn ${orderCode} (${status}) thất bại`, err);
    return null;
  }
}

/** Trình bày thanh toán CHUYỂN KHOẢN cho 1 đơn vừa tạo: gửi DM
 *  hướng dẫn thanh toán TỚI KHÁCH (args.user — chữ, KHÔNG kèm ảnh
 *  hoá đơn theo luật 2026-11-30) và trả embed tóm tắt (kèm QR
 *  VietQR) + cờ dmSent cho nơi gọi. Luồng /taodon (staff tạo hộ)
 *  dùng. */
/** Dựng NỘI DUNG hướng dẫn thanh toán SePay (các dòng chữ + URL
 *  QR) — phần THUẦN, không gửi đi đâu. presentSepayPayment dùng
 *  để DM khách lúc tạo đơn; poller PaymentNoticeJob của bot
 *  ticket dùng lại ĐÚNG nội dung này để đăng vào ticket Mua
 *  hàng của khách (Tín lệnh 2026-12-04 10:04) — một nguồn nội
 *  dung duy nhất, không chép tay hai nơi.
 *  Mã giảm giá đã áp cho đơn (nếu có): nội dung phải hiện tổng
 *  gốc + số giảm + SỐ PHẢI TRẢ (tổng - giảm) và QR sinh theo số
 *  phải trả — webhook SePay cũng khớp đúng số này. */
export async function buildSepayPaymentLines(args: {
  result: PendingOrderResult;
  discount?: { code: string; discountVnd: bigint } | null;
}): Promise<{ payLines: string; qr: string | null }> {
  const db = requirePrisma();
  const { result } = args;
  const cfg = await getPayConfig(db);
  const discountVnd = args.discount?.discountVnd ?? 0n;
  const payableVnd = result.totalVnd - discountVnd;
  const qr = vietqrUrl(cfg, payableVnd, result.orderCode);

  const payLines = [
    `🧾 **Đơn ${result.orderCode} — ${result.productName} (${result.variantName}) x${result.quantity}**`,
    ...(discountVnd > 0n
      ? [
          `Tổng tiền: **${formatVnd(result.totalVnd)}**`,
          `Mã giảm giá ${args.discount?.code}: **−${formatVnd(discountVnd)}**`,
        ]
      : []),
    `Số tiền cần chuyển: **${formatVnd(payableVnd)}**`,
    `Ngân hàng: **${cfg.bankCode}** — Số tài khoản: **${cfg.bankAccount}**${cfg.bankHolder ? ` — Chủ TK: **${cfg.bankHolder}**` : ""}`,
    `Nội dung chuyển khoản (bắt buộc đúng): **${result.orderCode}**`,
    `⏰ Hạn thanh toán: **${formatVnDateTime(result.expiresAt)}** — quá hạn đơn tự huỷ và kho được nhả lại.`,
    "Nhân viên sẽ giao hàng cho bạn ngay khi thanh toán được xác nhận.",
  ].join("\n");
  return { payLines, qr };
}

export async function presentSepayPayment(args: {
  user: User;
  guildName?: string;
  result: PendingOrderResult;
  discount?: { code: string; discountVnd: bigint } | null;
}): Promise<{ embed: EmbedBuilder; dmSent: boolean }> {
  const { result } = args;
  const { payLines, qr } = await buildSepayPaymentLines({ result, discount: args.discount });

  let dmSent = false;
  try {
    const dm = await args.user.createDM();
    await dm.send({ content: payLines });
    dmSent = true;
  } catch (err) {
    logError("shop", `Gửi DM hướng dẫn thanh toán ${result.orderCode} thất bại`, err);
  }

  const emb = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`Đơn ${result.orderCode} — chờ thanh toán`)
    .setDescription(payLines + (dmSent ? "\n\n📩 Đã gửi kèm vào DM của bạn." : "\n\n⚠️ Không mở được DM của bạn — lưu lại thông tin thanh toán ở đây nhé."));
  if (qr) emb.setImage(qr);
  return { embed: emb, dmSent };
}
const STATUS_LABEL: Record<string, string> = {
  PENDING: "⏳ Đang xử lý",
  AWAITING_PAYMENT: "💳 Chờ thanh toán",
  PAID: "✅ Đã thanh toán",
  DELIVERED: "📦 Đã giao",
  COMPLETED: "✅ Hoàn tất",
  CANCELED: "🚫 Đã huỷ",
  REFUNDED: "↩️ Đã hoàn tiền",
};
// ---------- Sửa tin hoá đơn ở kênh ticket khi đơn đổi trạng thái ----------
// Luật gửi (Tín sửa 2026-11-30): ảnh hoá đơn CHỈ sống ở kênh ticket
// của đơn — mỗi đơn đúng 1 tin ảnh ở đó, đổi trạng thái thì SỬA đúng
// tin đã lưu, không đăng mới. DM khách không còn tin hoá đơn nào.

type InvoiceSurfaceStatus = "success" | "failed" | "canceled";

async function renderStoredInvoice(
  order: { code: string; payMethod: string | null; createdAt: Date; paidAt: Date | null; discountVnd: bigint; items: { productName: string; variantName: string; quantity: number; priceVnd: bigint }[] },
  status: InvoiceSurfaceStatus,
): Promise<AttachmentBuilder | null> {
  const item = order.items[0];
  return renderOrderInvoice(
    order.code,
    status,
    (order.payMethod === "BOLTCOIN" || order.payMethod === "BNTPAY") ? "Crypto" : "Chuyển khoản",
    item ? [{ name: `${item.productName} — ${item.variantName}`, qty: item.quantity, unitVnd: Number(item.priceVnd) }] : [],
    undefined,
    status === "success" ? (order.paidAt ?? new Date()) : order.createdAt,
    Number(order.discountVnd ?? 0n),
  );
}

/** Sửa tin hoá đơn ở KÊNH TICKET của đơn.
 *  Đơn không có ticket/tin thì bỏ qua. Lỗi chỉ log, không throw. */
export async function updateTicketInvoiceMessage(
  client: Client,
  orderId: string,
  status: InvoiceSurfaceStatus,
  content: string,
): Promise<void> {
  try {
    const db = requirePrisma();
    const order = await db.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order?.ticketChannelId || !order.ticketMessageId) return;
    const channel = await client.channels.fetch(order.ticketChannelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return;
    const msg = await (channel as TextChannel).messages.fetch(order.ticketMessageId).catch(() => null);
    if (!msg) return;
    const invoiceFile = await renderStoredInvoice(order, status);
    await msg.edit({ content, files: invoiceFile ? [invoiceFile] : [] });
  } catch (err) {
    logError("shop", `Sửa hoá đơn ticket của đơn ${orderId} thất bại`, err);
  }
}

// ---------- /taodon (STAFF tạo đơn hộ khách) + /huydon ----------

/** Bỏ dấu tiếng Việt để khớp tìm kiếm không dấu (như board bản cũ). */
function stripDiacritics(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

/** Role ID của member trong interaction (bản guild member đầy đủ
 *  hoặc bản API rút gọn — cùng cách ticket.ts đọc). */
function memberRoleIdsOf(member: unknown): string[] {
  const m = member as GuildMember | APIInteractionGuildMember | null;
  if (!m) return [];
  if (Array.isArray((m as APIInteractionGuildMember).roles)) {
    return [...(m as APIInteractionGuildMember).roles];
  }
  return [...(m as GuildMember).roles.cache.keys()];
}

/** Quyết định THUẦN "có phải staff được dùng /taodon" — tách ra
 *  để test không cần Discord:
 *   - quyền Administrator hoặc ManageGuild (định nghĩa staff của
 *     giveaway) -> staff;
 *   - nếu không, phải mang ít nhất 1 role trong staffRoleIds của
 *     cấu hình ticket guild (role Nhân viên/Quản lý — định nghĩa
 *     staff của ticket). staffRoleIds null = guild chưa cấu hình
 *     ticket -> chỉ còn đường quyền ở trên. */
/** Cổng staff của /taodon (nhiều lớp như bot cũ: lệnh đã ẩn ở
 *  tầng đăng ký bằng default_member_permissions "0", handler kiểm
 *  lại ở đây — người thường gọi thẳng vẫn bị chặn rõ ràng). */
async function isTaodonStaff(
  interaction: ChatInputCommandInteraction | StringSelectMenuInteraction | AutocompleteInteraction,
): Promise<boolean> {
  const perms = interaction.memberPermissions;
  let staffRoleIds: string[] | null = null;
  if (interaction.guildId) {
    let shopRoleRaw: string | null = null;
    let shopRoleReadOk = true;
    try {
      shopRoleRaw = await getSetting(shopStaffRolesKey(interaction.guildId));
    } catch {
      shopRoleReadOk = false;
    }
    if (!shopRoleReadOk) {
      staffRoleIds = [];
    } else if (shopRoleRaw !== null) {
      // A malformed explicit shop setting fails closed; it never widens access
      // by silently falling back to ticket roles.
      staffRoleIds = parseShopStaffRoleIds(shopRoleRaw) ?? [];
    } else {
      // Backward compatibility for servers already using ticket staff roles.
      const cfg = parseTicketConfig(
        await getSetting(ticketConfigKey(interaction.guildId)).catch(() => null),
        interaction.guildId,
      );
      staffRoleIds = cfg ? cfg.staffRoleIds : null;
    }
  }
  return taodonStaffAllowed({
    guildId: interaction.guildId,
    isAdminPerm: !!perms?.has(PermissionFlagsBits.Administrator),
    isManageGuildPerm: !!perms?.has(PermissionFlagsBits.ManageGuild),
    memberRoleIds: memberRoleIdsOf(interaction.member),
    staffRoleIds,
  });
}

async function handleShopStaffRoles(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply({ ephemeral: true });
  const perms = interaction.memberPermissions;
  if (!interaction.guildId || (!perms?.has(PermissionFlagsBits.Administrator) && !perms?.has(PermissionFlagsBits.ManageGuild))) {
    await interaction.editReply({ content: "Chỉ admin hoặc người có quyền Manage Server mới cấu hình được role staff shop." });
    return;
  }
  const input = interaction.options.getString("roles", true).trim();
  const roleIds = /^none$/i.test(input) ? [] : input.split(/[\s,]+/).filter(Boolean);
  if (roleIds.length > 20 || roleIds.some((id) => !/^\d{5,25}$/.test(id))) {
    await interaction.editReply({ content: "Danh sách role không hợp lệ. Dùng tối đa 20 role ID số, phân cách bằng dấu phẩy; nhập none để xoá." });
    return;
  }
  const uniqueRoleIds = [...new Set(roleIds)];
  await setSetting(shopStaffRolesKey(interaction.guildId), JSON.stringify(uniqueRoleIds));
  logInfo("shop", `Đã cập nhật shop staff roles guild=${interaction.guildId} count=${uniqueRoleIds.length} actor=${interaction.user.id}`);
  await interaction.editReply({ content: uniqueRoleIds.length
    ? `Đã lưu ${uniqueRoleIds.length} role staff shop. Các role ticket cũ sẽ không còn được dùng làm fallback.`
    : "Đã xoá role staff shop; chỉ admin/Manage Server còn quyền staff." });
}

const TAODON_DENIED = "❌ Lệnh tạo đơn chỉ dành cho staff/admin của shop — khách xem sản phẩm và đơn hàng trong Puni Store / Mini App /user nhé.";

async function handleTaodonAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  try {
    // Autocomplete cũng qua cổng staff: người thường không dò
    // được danh mục qua lệnh của staff.
    if (!(await isTaodonStaff(interaction))) {
      await interaction.respond([]);
      return;
    }
    const db = requirePrisma();
    const focused = stripDiacritics(interaction.options.getFocused() || "");
    const words = focused.split(/\s+/).filter(Boolean);
    const { products } = await listMergedCatalog(db);
    const choices: { name: string; value: string }[] = [];
    for (const p of products) {
      if (!p.variants.length) continue;
      const hay = stripDiacritics(p.name);
      if (words.length && !words.every((w) => hay.includes(w))) continue;
      const minPrice = p.variants.reduce((m, v) => (v.priceVnd < m ? v.priceVnd : m), p.variants[0].priceVnd);
      // Giá trong catalog hợp nhất đã là giá sau Flash Sale (lib/
      // web-catalog) — gắn nhãn để staff biết giá đang giảm.
      const flashPct = p.variants.reduce((m, v) => Math.max(m, v.flashPercent ?? 0), 0);
      choices.push({
        name: `${p.name} — từ ${formatVnd(minPrice)}${flashPct > 0 ? ` · Flash −${flashPct}%` : ""}`.slice(0, 100),
        value: p.id,
      });
      if (choices.length >= 25) break;
    }
    await interaction.respond(choices);
  } catch {
    await interaction.respond([]).catch(() => {});
  }
}

/* ---------- Bước chọn GÓI của /taodon (Tín bổ sung 2026-11-30
 * 20:00 EST: "Lệnh taodon cũng thiếu chọn gói") ----------
 * customId của menu tdv: mang ĐỦ ngữ cảnh của bước 1 — khách, số
 * lượng, mã giảm và SẢN PHẨM đã chọn (đoạn 5). Bước 2 kiểm gói
 * staff chọn phải thuộc ĐÚNG sản phẩm đó mới tạo đơn (fail-closed):
 * menu cũ 4 đoạn (chưa có productId) vẫn parse được với productId
 * = null — handler lùi về kiểm gói tồn tại trong catalog. */

export interface TaodonMenuData {
  buyerId: string;
  quantity: number;
  couponCode: string;
  productId: string | null;
}

export function buildTaodonMenuCustomId(data: TaodonMenuData): string {
  return `tdv:${data.buyerId}:${data.quantity}:${data.couponCode}:${data.productId ?? ""}`;
}

/** Parse customId tdv: — dữ liệu hỏng/trừu tượng -> null. */
export function parseTaodonMenuCustomId(customId: string): TaodonMenuData | null {
  const parts = String(customId || "").split(":");
  if (parts[0] !== "tdv" || parts.length < 3 || !parts[1]) return null;
  const quantity = Math.min(Math.max(parseInt(parts[2] || "1", 10) || 1, 1), MAX_QTY);
  return {
    buyerId: parts[1],
    quantity,
    couponCode: parts[3] || "",
    productId: parts[4] ? parts[4] : null,
  };
}

/** Gói staff chọn có thuộc ĐÚNG sản phẩm đã chọn ở bước 1 không —
 *  hàm thuần, là chốt kiểm phía bot trước khi tạo đơn. */
export function resolveTaodonVariant(
  product: CatalogProduct,
  variantId: string,
): CatalogProduct["variants"][number] | null {
  return product.variants.find((v) => v.id === variantId) ?? null;
}

/** Dựng hàng menu chọn gói của 1 sản phẩm (chỉ gói của sản phẩm
 *  đó, tối đa 25 như giới hạn Discord). */
export function buildTaodonVariantMenuRow(
  product: CatalogProduct,
  customId: string,
): ActionRowBuilder<StringSelectMenuBuilder> {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder("Chọn gói")
    .addOptions(
      product.variants.slice(0, 25).map((v) => ({
        label: (v.available > 0
          ? `${v.name} — ${formatVnd(v.priceVnd)}${v.flashPercent ? ` · Flash −${v.flashPercent}%` : ""} · còn ${v.available}`
          : `${v.name} — Hết hàng`).slice(0, 100),
        value: v.id,
      })),
    );
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

/** /taodon — STAFF tạo đơn HỘ khách (đúng cơ chế bot cũ B4):
 *  staff chọn khách (option customer) + sản phẩm (autocomplete)
 *  + số lượng -> bot trả menu chọn gói (ephemeral, customId
 *  tdv:<id khách>:<số lượng>:<mã giảm>:<id sản phẩm>) -> staff
 *  chọn gói mới tạo đơn THẬT cho khách ở bước menu
 *  (handleTaodonVariantMenu). */
async function handleTaodonCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!(await isTaodonStaff(interaction))) {
    await interaction.reply({ content: TAODON_DENIED, ephemeral: true });
    return;
  }
  const customer = interaction.options.getUser("customer", true);
  if (customer.bot) {
    await interaction.reply({ content: "❌ Không tạo đơn cho tài khoản bot được.", ephemeral: true });
    return;
  }
  const productId = interaction.options.getString("product", true);
  const qty = interaction.options.getInteger("quantity") ?? 1;
  // Mã giảm giá (tuỳ chọn): kiểm định dạng ngay tại đây; tính hợp
  // lệ đầy đủ (hạn/lượt/tối thiểu) do lõi coupon kiểm LẠI lúc áp
  // thật ở bước chọn gói. Mã đi theo customId của menu (đoạn 4).
  const couponRaw = interaction.options.getString("coupon");
  let couponCode = "";
  if (couponRaw && couponRaw.trim()) {
    const norm = normalizeCouponCode(couponRaw);
    if (!norm) {
      await interaction.reply({ content: "❌ Mã giảm giá không đúng định dạng (3–32 ký tự chữ/số, không dấu).", ephemeral: true });
      return;
    }
    couponCode = norm;
  }
  const db = requirePrisma();
  const { products } = await listMergedCatalog(db);
  const product = products.find((p) => p.id === productId);
  if (!product || product.variants.length === 0) {
    await interaction.reply({ content: "❌ Sản phẩm không tồn tại hoặc đã ngưng bán.", ephemeral: true });
    return;
  }
  const customId = buildTaodonMenuCustomId({ buyerId: customer.id, quantity: qty, couponCode, productId: product.id });
  await interaction.reply({
    content: `Tạo đơn **${product.name}** cho <@${customer.id}>${couponCode ? ` — mã giảm giá **${couponCode}** sẽ áp khi chọn gói` : ""} — chọn gói:`,
    components: [buildTaodonVariantMenuRow(product, customId)],
    ephemeral: true,
  });
}

/** Bước 2 của /taodon: staff chọn gói trong menu tdv: -> tạo đơn
 *  CHO KHÁCH (createPendingOrder với danh tính khách) + DM hướng
 *  dẫn thanh toán tới KHÁCH (presentSepayPayment), staff nhận xác
 *  nhận ẩn. Kiểm lại cổng staff ở bước này (bảo vệ nhiều lớp —
 *  menu là ephemeral của staff nhưng không dựa vào đó) + kiểm gói
 *  thuộc đúng sản phẩm đã chọn ở bước 1 (chốt fail-closed trong
 *  thân hàm). Đơn tạo ra mang ĐÚNG gói staff đã chọn ở bước này
 *  (values[0] truyền thẳng xuống createPendingOrder). */
async function handleTaodonVariantMenu(interaction: StringSelectMenuInteraction): Promise<void> {
  const menuData = parseTaodonMenuCustomId(interaction.customId);
  const variantId = interaction.values[0];
  if (!(await isTaodonStaff(interaction))) {
    await interaction.reply({ content: TAODON_DENIED, ephemeral: true });
    return;
  }
  if (!menuData || !variantId) {
    await interaction.update({ content: "❌ Dữ liệu chọn gói không hợp lệ — chạy lại /taodon nhé.", components: [] });
    return;
  }
  const { buyerId, quantity: qty, productId } = menuData;
  const couponCode = menuData.couponCode ? normalizeCouponCode(menuData.couponCode) : null;
  const buyer = await interaction.client.users.fetch(buyerId).catch(() => null);
  if (!buyer || buyer.bot) {
    await interaction.update({ content: "❌ Không tìm thấy khách để tạo đơn.", components: [] });
    return;
  }
  await interaction.update({ content: "Đang tạo đơn…", components: [] });
  const db = requirePrisma();
  try {
    // CHỐT GÓI ↔ SẢN PHẨM (fail-closed): gói staff chọn phải thuộc
    // ĐÚNG sản phẩm đã chọn ở bước 1 (productId mang trong
    // customId). Gói của sản phẩm khác / sản phẩm đã ngưng bán ->
    // TỪ CHỐI, không tạo đơn nào. Menu cũ không mang productId ->
    // kiểm gói còn tồn tại trong catalog.
    const { products: catalog } = await listMergedCatalog(db);
    let chosenProduct: CatalogProduct | null = null;
    if (productId) {
      const product = catalog.find((p) => p.id === productId);
      if (!product) {
        await interaction.editReply({ content: "❌ Sản phẩm đã chọn đã ngưng bán — chạy lại /taodon nhé.", components: [] });
        return;
      }
      if (!resolveTaodonVariant(product, variantId)) {
        await interaction.editReply({
          content: `❌ Gói bạn chọn không thuộc sản phẩm **${product.name}** — chưa tạo đơn nào. Chạy lại /taodon và chọn gói trong menu của đúng sản phẩm nhé.`,
          components: [],
        });
        return;
      }
      chosenProduct = product;
    } else {
      chosenProduct = catalog.find((p) => resolveTaodonVariant(p, variantId)) ?? null;
      if (!chosenProduct) {
        await interaction.editReply({ content: "❌ Gói bạn chọn không còn bán — chạy lại /taodon nhé.", components: [] });
        return;
      }
    }
    /* Sản phẩm thuộc CATALOG HỢP NHẤT: đơn sinh ở DB WEB qua
     * cầu nối (web tự gửi hướng dẫn thanh toán vào ticket/DM
     * của khách kèm nút checkout) — KHÔNG tạo đơn ở DB bot
     * (gói không tồn tại ở đó). Mã giảm đi cùng để web kiểm +
     * áp (sai mã = không sinh đơn, báo rõ ở đây). */
    if (isUnifiedCatalogId(chosenProduct.id)) {
      const made = await requestCreateCatalogOrder({
        customerDiscordId: buyer.id,
        customerName: buyer.username,
        variantId,
        quantity: qty,
        promoCode: couponCode,
      });
      if (!made.ok) {
        await interaction.editReply({ content: `❌ Chưa tạo được đơn: ${made.message}`, components: [] });
        return;
      }
      const variant = resolveTaodonVariant(chosenProduct, variantId);
      await interaction.editReply({
        content:
          `✅ Đã tạo đơn **${made.code}** — ${chosenProduct.name} (${variant?.name ?? ""}) x${qty} — **${formatVnd(BigInt(made.total))}** cho <@${buyer.id}>.` +
          (couponCode ? ` Mã **${couponCode}** đã được web kiểm tra và áp vào đơn (nếu hợp lệ, tổng trên đã trừ giảm).` : "") +
          " Hướng dẫn thanh toán sẽ được gửi vào ticket Mua hàng đang mở của khách (không có ticket thì qua DM) kèm nút mở trang thanh toán.",
        components: [],
      });
      return;
    }
    const result = await createPendingOrder(db, {
      userId: buyer.id,
      username: buyer.username,
      globalName: buyer.globalName,
      variantId,
      quantity: qty,
      payMethod: "SEPAY",
    });
    // Mã giảm giá (nếu staff nhập): áp NGAY vào đơn vừa tạo bằng
    // cùng lõi coupon của mặt khách. Áp không được -> HUỶ đơn vừa
    // tạo (fail-closed: không để khách phải trả đủ tiền cho 1 đơn
    // staff định giảm giá) + báo rõ lý do cho staff.
    let discount: { code: string; discountVnd: bigint } | null = null;
    if (couponCode) {
      try {
        // Role hiện tại của khách trong guild — lõi coupon dùng để
        // kiểm eligibility của mã ROLE (không lấy được member thì
        // mã ROLE bị từ chối fail-closed như mã không tồn tại).
        let memberRoleIds: string[] | null = null;
        if (interaction.guild) {
          const member = await interaction.guild.members.fetch(buyer.id).catch(() => null);
          if (member) memberRoleIds = [...member.roles.cache.keys()];
        }
        const applied = await applyCouponToOrder(db, { orderId: result.orderId, code: couponCode, memberRoleIds });
        discount = { code: applied.couponCode, discountVnd: applied.discountVnd };
      } catch (err) {
        await cancelPendingOrder(db, result.orderId).catch(() => false);
        await interaction.editReply({
          content: `❌ Không áp được mã giảm giá **${couponCode}**: ${err instanceof CouponError ? err.message : "lỗi không xác định"} — đơn đã huỷ, chưa tạo đơn nào cho khách.`,
          components: [],
        });
        return;
      }
    }
    const { dmSent } = await presentSepayPayment({
      user: buyer,
      guildName: interaction.guild?.name ?? undefined,
      result,
      discount,
    });
    const payable = result.totalVnd - (discount?.discountVnd ?? 0n);
    await interaction.editReply({
      content:
        `✅ Đã tạo đơn **${result.orderCode}** — ${result.productName} (${result.variantName}) x${result.quantity} — **${formatVnd(result.totalVnd)}** cho <@${buyer.id}>.` +
        (discount ? ` Mã **${discount.code}** giảm **${formatVnd(discount.discountVnd)}** — khách cần trả **${formatVnd(payable)}**.` : "") +
        (dmSent
          ? " Hướng dẫn thanh toán đã gửi vào DM của khách."
          : " ⚠️ Không mở được DM của khách — báo khách mở DM hoặc xem đơn trong Mini App (lệnh /user)."),
      components: [],
    });
  } catch (err) {
    await interaction.editReply({ content: shopErrorText(err), components: [] });
  }
}

/** Quyết định THUẦN của /huydon — tách ra để test không cần
 *  Discord/DB. Đầu vào: đơn theo (code + chính chủ người gọi) có
 *  hay không; đơn theo code một mình (chỉ tra khi người gọi là
 *  staff và không có đơn chính chủ); người gọi có phải staff
 *  (cổng isTaodonStaff dùng chung với /taodon) hay không.
 *  Fail-closed + không lộ thông tin: người THƯỜNG tra mã đơn của
 *  người khác -> "not_found" Y HỆT đơn không tồn tại. */
export type HuydonDecision =
  | { kind: "own_cancel" }
  | { kind: "own_wrong_status"; status: string }
  | { kind: "staff_cancel"; ownerId: string }
  | { kind: "staff_wrong_status"; status: string }
  | { kind: "not_found" };

export function decideHuydonAction(args: {
  ownOrder: { status: string } | null;
  codeOrder: { userId: string; status: string } | null;
  isStaff: boolean;
}): HuydonDecision {
  if (args.ownOrder) {
    return args.ownOrder.status === "AWAITING_PAYMENT"
      ? { kind: "own_cancel" }
      : { kind: "own_wrong_status", status: args.ownOrder.status };
  }
  if (args.isStaff && args.codeOrder) {
    return args.codeOrder.status === "AWAITING_PAYMENT"
      ? { kind: "staff_cancel", ownerId: args.codeOrder.userId }
      : { kind: "staff_wrong_status", status: args.codeOrder.status };
  }
  return { kind: "not_found" };
}

/** /huydon — khách huỷ đơn CỦA CHÍNH MÌNH đang chờ thanh toán:
 *  huỷ + nhả kho qua cancelPendingOrder (shop.ts).
 *  NHÁNH STAFF (Tín lệnh App Nhân viên 2026-11-30): staff (đúng
 *  cổng isTaodonStaff của /taodon) huỷ THAY cho khách được đơn
 *  AWAITING_PAYMENT của khách theo mã đơn — vẫn qua ĐÚNG
 *  cancelPendingOrder, có ghi log audit + ghi chú ở tin
 *  hoá đơn ticket. Đơn đã trả tiền/giao -> từ chối như thường. */
async function handleHuydonCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const code = normalizeOrderCode(interaction.options.getString("order", true) || "");
  await interaction.deferReply({ ephemeral: true });
  if (!code) {
    await interaction.editReply({ content: "Mã đơn không hợp lệ — vui lòng nhập mã đơn gồm chữ và số." });
    return;
  }
  const db = requirePrisma();
  const ownOrder = await db.order.findFirst({ where: { code, userId: interaction.user.id } });
  // Chỉ khi không có đơn chính chủ mới xét nhánh staff: kiểm cổng
  // staff (dùng chung isTaodonStaff) rồi mới tra đơn theo code.
  let codeOrder: { id: string; code: string; userId: string; status: string } | null = null;
  let staff = false;
  if (!ownOrder) {
    staff = await isTaodonStaff(interaction);
    if (canLookUpForeignOrder(staff, false)) {
      codeOrder = await db.order.findFirst({ where: { code } });
    }
  }
  const decision = decideHuydonAction({
    ownOrder: ownOrder ? { status: ownOrder.status } : null,
    codeOrder: codeOrder ? { userId: codeOrder.userId, status: codeOrder.status } : null,
    isStaff: staff,
  });

  if (decision.kind === "not_found") {
    await interaction.editReply({ content: `Không tìm thấy đơn **${code}** của bạn.` });
    return;
  }
  if (decision.kind === "own_wrong_status" || decision.kind === "staff_wrong_status") {
    await interaction.editReply({
      content: `Đơn **${code}** đang ở trạng thái ${STATUS_LABEL[decision.status] ?? decision.status} — chỉ huỷ được đơn đang chờ thanh toán.`,
    });
    return;
  }

  const target = decision.kind === "own_cancel" ? ownOrder! : codeOrder!;
  const canceled = await cancelPendingOrder(db, target.id);
  if (!canceled) {
    await interaction.editReply({ content: `Đơn **${code}** vừa đổi trạng thái — không huỷ được nữa.` });
    return;
  }
  if (decision.kind === "staff_cancel") {
    // Audit phía bot: mã đơn + nhân viên huỷ thay + chủ đơn.
    logInfo(
      "shop",
      `AUDIT huydon-staff: nhân viên ${interaction.user.id} (${interaction.user.tag}) đã huỷ thay đơn ${target.code} của khách ${decision.ownerId}`,
    );
    const note = `🚫 **Đơn ${target.code} đã huỷ** bởi nhân viên shop (huỷ thay cho khách) — kho đã được nhả lại.`;
    await updateTicketInvoiceMessage(interaction.client, target.id, "canceled", note);
    await interaction.editReply({
      content: `Đã huỷ đơn **${code}** thay cho khách <@${decision.ownerId}> (nhân viên huỷ thay). Kho đã được nhả lại.`,
    });
    return;
  }
  const note = `🚫 **Đơn ${target.code} đã huỷ** theo yêu cầu của bạn — kho đã được nhả lại.`;
  await updateTicketInvoiceMessage(interaction.client, target.id, "canceled", note);
  await interaction.editReply({ content: `Đã huỷ đơn **${code}**. Kho đã được nhả lại.` });
}

/** Private, minimum-data order status lookup. This deliberately selects only
 * the order summary and item snapshot; encrypted stock/delivery fields are
 * never queried or rendered. */
async function handleOrderStatusCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const code = normalizeOrderCode(interaction.options.getString("order", true) || "");
  await interaction.deferReply({ ephemeral: true });
  if (!code) {
    await interaction.editReply({ content: "Mã đơn không hợp lệ — vui lòng nhập mã đơn gồm chữ và số." });
    return;
  }
  const db = requirePrisma();
  const ownOrder = await db.order.findFirst({
    where: { code, userId: interaction.user.id },
    select: { id: true, code: true, userId: true, status: true, totalVnd: true, createdAt: true, items: { select: { productName: true, variantName: true, quantity: true } } },
  });
  const staff = ownOrder ? false : await isTaodonStaff(interaction);
  const order = ownOrder ?? (staff ? await db.order.findUnique({
    where: { code },
    select: { id: true, code: true, userId: true, status: true, totalVnd: true, createdAt: true, items: { select: { productName: true, variantName: true, quantity: true } } },
  }) : null);
  if (!order || !orderStatusViewer({ requesterId: interaction.user.id, ownerId: order.userId ?? interaction.user.id, isStaff: staff })) {
    await interaction.editReply({ content: "Không tìm thấy đơn phù hợp với tài khoản của bạn." });
    return;
  }
  if (staff && order.userId !== interaction.user.id) {
    logInfo("shop", `AUDIT order-status staff=${interaction.user.id} order=${order.code} guild=${interaction.guildId ?? "DM"}`);
  }
  await interaction.editReply({ content: formatOrderStatusView(order) });
}

/** Điểm vào duy nhất cho interaction của bot shop (sau /ping). Trả true nếu đã xử lý. */
export async function handleShopInteraction(
  interaction: ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction | AutocompleteInteraction,
): Promise<boolean> {
  try {
    if (interaction.isAutocomplete()) {
      if (interaction.commandName === "taodon") { await handleTaodonAutocomplete(interaction); return true; }
      return false;
    }
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "taodon") { await handleTaodonCommand(interaction); return true; }
      if (interaction.commandName === "huydon") { await handleHuydonCommand(interaction); return true; }
      if (interaction.commandName === "tracuu") { await handleOrderStatusCommand(interaction); return true; }
      if (interaction.commandName === "shopstaffroles") { await handleShopStaffRoles(interaction); return true; }
      return false;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("tdv:")) {
      await handleTaodonVariantMenu(interaction);
      return true;
    }
    // Nút/menu còn lại của bot shop: hiện không còn.
    return false;
  } catch (err) {
    logError("shop", "Handler shop lỗi", err);
    try {
      if (interaction.isRepliable()) {
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp({ content: "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.", ephemeral: true });
        } else {
          await interaction.reply({ content: "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.", ephemeral: true });
        }
      }
    } catch { /* interaction hết hạn — bỏ qua */ }
    return true;
  }
}

// ---------- Poller: giao đơn PAID + huỷ đơn hết hạn ----------
// Chạy mỗi 30s trong process bot shop. Giao hàng do deliverPaidOrder chốt
// trong DB trước (CAS PAID -> DELIVERED, không trùng), DM chỉ là bước báo
// cho khách: DM lỗi thì log rõ, dữ liệu giao vẫn xem lại được ở Mini App.
let pollerRunning = false;

export function startOrderPoller(client: Client): void {
  const tick = async (): Promise<void> => {
    if (pollerRunning) return;
    pollerRunning = true;
    try {
      const db = requirePrisma();

      // Thu thập trường tuỳ chỉnh (Tín lệnh 2026-12-03 19:37):
      // đơn đã thanh toán mà gói còn thiếu thông tin khách phải
      // cung cấp -> bot ping hỏi đúng 1 lần (kênh ticket của đơn
      // hoặc DM). Chạy TRƯỚC vòng giao để tin hỏi đi ngay khi
      // poller thấy đơn PAID; hàm tự khoá trùng bằng
      // infoRequestedAt nên quét lặp mỗi tick vẫn an toàn.
      for (const id of await listOrderIdsNeedingInfo(db).catch(() => [] as string[])) {
        await maybeRequestOrderInfo(db, id, discordInfoSender(client)).catch((err) => {
          logError("order-info", `Ping hỏi thông tin đơn ${id} lỗi`, err);
          return null;
        });
      }

      for (const id of await listPaidOrderIds(db)) {
        const delivered = await deliverPaidOrder(db, id).catch((err) => {
          logError("shop", `Giao đơn ${id} lỗi ở tầng lõi`, err);
          return null;
        });
        if (!delivered) continue;
        try {
          const user = await client.users.fetch(delivered.userId);
          const dm = await user.createDM();
          // DM giao hàng CHỈ gồm nội dung hàng — không kèm ảnh hoá
          // đơn (luật 2026-11-30: ảnh hoá đơn chỉ ở kênh ticket).
          await dm.send({
            content: [
              `📦 **Nội dung đơn ${delivered.orderCode} — ${delivered.productName} (${delivered.variantName}) x${delivered.quantity}**`,
              ...delivered.deliveryItems.map((d) => `\`${d}\``),
            ].join("\n"),
          });
        } catch (err) {
          logError("shop", `DM giao hàng ${delivered.orderCode} thất bại (đơn đã DELIVERED, xem nội dung ở Mini App)`, err);
        }
        // Đơn có kênh ticket: sửa tin hoá đơn trong
        // ticket sang success — luật 1 đơn 1 tin/bề mặt.
        await updateTicketInvoiceMessage(
          client, id, "success",
          `✅ **Đơn ${delivered.orderCode} đã thanh toán** — hàng đã giao vào DM của khách.`,
        );
      }

      for (const id of await listExpiredOrderIds(db)) {
        const done = await expireOrder(db, id).catch(() => false);
        if (!done) continue;
        const order = await db.order.findUnique({ where: { id }, include: { items: true } });
        if (order) {
          await updateTicketInvoiceMessage(
            client, id, "failed",
            `⌛ **Đơn ${order.code} đã hết hạn thanh toán** và tự huỷ — kho đã được nhả lại.`,
          );
        }
        // Không báo DM khi đơn hết hạn nữa (luật 2026-11-30: DM
        // không còn tin hoá đơn/trạng thái — khách xem ở /user).
      }
    } catch (err) {
      logError("shop", "Poller đơn hàng lỗi", err);
    } finally {
      pollerRunning = false;
    }
  };
  const timer = setInterval(() => { void tick(); }, 30_000);
  timer.unref?.();
  void tick();
}
