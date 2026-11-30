// Mặt khách của bot Puni Store trên Discord: /taodon (tạo đơn tay) +
// /huydon (huỷ đơn của mình) + poller giao đơn/hết hạn. Lệnh /shop và
// /orders ĐÃ GỠ (Tín lệnh 2026-11-30 08:53 EST): khách mua qua
// /taodon / board Stock / ticket, xem đơn trong Mini App người dùng
// (lệnh /user). KHÔNG có lệnh admin ở đây — quản trị làm trong Mini App.
// THANH TOÁN TRỰC TIẾP từng đơn (không số dư): tạo đơn AWAITING_PAYMENT + giữ kho ->
// khách trả qua MỘT cổng duy nhất có hai nhà cung cấp (SePay: chuyển khoản theo mã
// đơn; BNT Pay: thanh toán bằng USDT qua trang thanh toán của cổng) -> tiền về được xác nhận
// (webhook của nhà cung cấp tương ứng / admin) -> poller giao hàng qua DM.
// LUẬT GỬI HOÁ ĐƠN (Tín sửa 2026-11-30 08:12 EST): ảnh hoá đơn CHỈ ở kênh
// ticket của đơn (bề mặt staff, tin lưu ở Order.ticketMessageId, đổi trạng
// thái thì sửa đúng tin đó). DM của khách KHÔNG nhận ảnh hoá đơn nữa — DM
// chỉ còn: hướng dẫn thanh toán (chữ + QR) lúc tạo đơn và nội dung hàng
// lúc giao. Order.dmMessageId giữ inert trong schema, bot không ghi nữa.
import {
  AttachmentBuilder,
  EmbedBuilder,
  SlashCommandBuilder,
  type SlashCommandOptionsOnlyBuilder,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type StringSelectMenuInteraction,
  type TextChannel,
  type User,
} from "discord.js";
import { requirePrisma } from "./db";
import { formatVnd, formatVnDateTime } from "./format";
import { renderSuccessInvoice } from "./invoice";
import { error as logError } from "./logger";
import {
  ShopError,
  createPendingOrder,
  deliverPaidOrder,
  expireOrder,
  listCatalog,
  listExpiredOrderIds,
  listPaidOrderIds,
  type PendingOrderResult,
} from "./shop";
import { cancelOrderAndReleaseStock, releaseStockForOrder } from "./stock-sale";
import { getPayConfig, vietqrUrl } from "./pay-config";
import type { Client } from "discord.js";

const BRAND_COLOR = 0x7c3aed; // tím Puni Store
const MAX_QTY = 10;

export function buildShopCommands(): (SlashCommandBuilder | SlashCommandOptionsOnlyBuilder)[] {
  return [
    // Đợt 5 (theo kiểm kê B4/B5): tạo đơn tay + huỷ đơn của chính mình.
    // (/shop + /orders đã gỡ 2026-11-30 — khách xem đơn ở Mini App /user.)
    new SlashCommandBuilder()
      .setName("taodon")
      .setDescription("Tạo đơn mua hàng trực tiếp bằng lệnh")
      .addStringOption((o) =>
        o.setName("product").setDescription("Tìm sản phẩm / gói muốn mua").setRequired(true).setAutocomplete(true),
      )
      .addIntegerOption((o) =>
        o.setName("quantity").setDescription("Số lượng (mặc định 1)").setRequired(false).setMinValue(1).setMaxValue(MAX_QTY),
      ),
    new SlashCommandBuilder()
      .setName("huydon")
      .setDescription("Huỷ đơn của bạn đang chờ thanh toán")
      .addStringOption((o) =>
        o.setName("order").setDescription("Mã đơn (vd PUNI100001)").setRequired(true),
      ),
  ];
}

function shopErrorText(err: unknown): string {
  if (err instanceof ShopError) return `❌ ${err.message}`;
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
): Promise<AttachmentBuilder | null> {
  try {
    const png = await renderSuccessInvoice({
      orderCode,
      paidAt: at,
      methodLabel,
      lines,
      discountVnd: 0,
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
 *  hướng dẫn thanh toán (chữ — KHÔNG kèm ảnh hoá đơn theo luật
 *  2026-11-30) và trả embed tóm tắt (kèm QR VietQR) cho nơi gọi
 *  hiện tại chỗ. /taodon dùng; nút trong ticket Stock tự trình bày
 *  theo cùng mẫu này. */
export async function presentSepayPayment(args: {
  user: User;
  guildName?: string;
  result: PendingOrderResult;
}): Promise<EmbedBuilder> {
  const db = requirePrisma();
  const { result } = args;
  const cfg = await getPayConfig(db);
  const qr = vietqrUrl(cfg, result.totalVnd, result.orderCode);

  const payLines = [
    `🧾 **Đơn ${result.orderCode} — ${result.productName} (${result.variantName}) x${result.quantity}**`,
    `Số tiền cần chuyển: **${formatVnd(result.totalVnd)}**`,
    `Ngân hàng: **${cfg.bankCode}** — Số tài khoản: **${cfg.bankAccount}**${cfg.bankHolder ? ` — Chủ TK: **${cfg.bankHolder}**` : ""}`,
    `Nội dung chuyển khoản (bắt buộc đúng): **${result.orderCode}**`,
    `⏰ Hạn thanh toán: **${formatVnDateTime(result.expiresAt)}** — quá hạn đơn tự huỷ và kho được nhả lại.`,
    "Hàng sẽ tự giao vào DM này ngay khi tiền về được xác nhận.",
  ].join("\n");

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
  return emb;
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
  order: { code: string; payMethod: string | null; createdAt: Date; paidAt: Date | null; items: { productName: string; variantName: string; quantity: number; priceVnd: bigint }[] },
  status: InvoiceSurfaceStatus,
): Promise<AttachmentBuilder | null> {
  const item = order.items[0];
  return renderOrderInvoice(
    order.code,
    status,
    order.payMethod === "BNTPAY" ? "USDT (BNT Pay)" : "Chuyển khoản",
    item ? [{ name: `${item.productName} — ${item.variantName}`, qty: item.quantity, unitVnd: Number(item.priceVnd) }] : [],
    undefined,
    status === "success" ? (order.paidAt ?? new Date()) : order.createdAt,
  );
}

/** Sửa tin hoá đơn ở KÊNH TICKET của đơn (đơn Stock Sale — đợt 5).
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

// ---------- /taodon + /huydon (đợt 5) ----------

/** Bỏ dấu tiếng Việt để khớp tìm kiếm không dấu (như board bản cũ). */
function stripDiacritics(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

async function handleTaodonAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  try {
    const db = requirePrisma();
    const focused = stripDiacritics(interaction.options.getFocused() || "");
    const words = focused.split(/\s+/).filter(Boolean);
    const products = await listCatalog(db);
    const choices: { name: string; value: string }[] = [];
    for (const p of products) {
      for (const v of p.variants) {
        if (v.available <= 0) continue;
        const hay = stripDiacritics(`${p.name} ${v.name}`);
        if (words.length && !words.every((w) => hay.includes(w))) continue;
        choices.push({
          name: `${p.name} — ${v.name} — ${formatVnd(v.priceVnd)}`.slice(0, 100),
          value: v.id,
        });
        if (choices.length >= 25) break;
      }
      if (choices.length >= 25) break;
    }
    await interaction.respond(choices);
  } catch {
    await interaction.respond([]).catch(() => {});
  }
}

/** /taodon — khách tạo đơn tay cho chính mình: engine đơn chung +
 *  trình bày thanh toán presentSepayPayment (đơn AWAITING_PAYMENT
 *  + giữ kho + DM hướng dẫn chuyển khoản). */
async function handleTaodonCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const variantId = interaction.options.getString("product", true);
  const qty = interaction.options.getInteger("quantity") ?? 1;
  await interaction.deferReply({ ephemeral: true });
  const db = requirePrisma();
  try {
    const result = await createPendingOrder(db, {
      userId: interaction.user.id,
      username: interaction.user.username,
      globalName: interaction.user.globalName,
      variantId,
      quantity: qty,
      payMethod: "SEPAY",
    });
    const emb = await presentSepayPayment({
      user: interaction.user,
      guildName: interaction.guild?.name ?? undefined,
      result,
    });
    await interaction.editReply({ embeds: [emb] });
  } catch (err) {
    await interaction.editReply({ content: shopErrorText(err) });
  }
}

/** /huydon — khách huỷ đơn CỦA CHÍNH MÌNH đang chờ thanh toán:
 *  huỷ + nhả kho; đơn Stock Sale thì hoàn slot + lượt qua
 *  releaseStockForOrder (điểm lệch C-2: áp hành vi bot cũ — hoàn). */
async function handleHuydonCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const code = (interaction.options.getString("order", true) || "").trim().toUpperCase();
  await interaction.deferReply({ ephemeral: true });
  const db = requirePrisma();
  const order = await db.order.findFirst({ where: { code, userId: interaction.user.id } });
  if (!order) {
    await interaction.editReply({ content: `Không tìm thấy đơn **${code}** của bạn.` });
    return;
  }
  if (order.status !== "AWAITING_PAYMENT") {
    await interaction.editReply({
      content: `Đơn **${code}** đang ở trạng thái ${STATUS_LABEL[order.status] ?? order.status} — chỉ huỷ được đơn đang chờ thanh toán.`,
    });
    return;
  }
  const canceled = await cancelOrderAndReleaseStock(db, order.id);
  if (!canceled) {
    await interaction.editReply({ content: `Đơn **${code}** vừa đổi trạng thái — không huỷ được nữa.` });
    return;
  }
  const note = `🚫 **Đơn ${order.code} đã huỷ** theo yêu cầu của bạn — kho đã được nhả lại.`;
  await updateTicketInvoiceMessage(interaction.client, order.id, "canceled", note);
  await interaction.editReply({ content: `Đã huỷ đơn **${code}**. Kho (và lượt pick nếu là đơn Stock Sale) đã được hoàn lại.` });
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
      return false;
    }
    // Nút/menu của bot shop: hiện không còn — các nút mua trong ticket
    // Stock do handleStockInteraction (stock-commands) xử lý trước.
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
        // Đơn có kênh ticket (Stock Sale): sửa tin hoá đơn trong
        // ticket sang success — luật 1 đơn 1 tin/bề mặt.
        await updateTicketInvoiceMessage(
          client, id, "success",
          `✅ **Đơn ${delivered.orderCode} đã thanh toán** — hàng đã giao vào DM của khách.`,
        );
      }

      for (const id of await listExpiredOrderIds(db)) {
        const done = await expireOrder(db, id).catch(() => false);
        if (!done) continue;
        // Đơn Stock Sale: hết hạn phiên CŨNG hoàn slot + lượt pick
        // (releaseStockForOrder — hành vi engine bản cũ, điểm C-2/C5).
        await releaseStockForOrder(db, id).catch(() => ({ released: false }));
        const order = await db.order.findUnique({ where: { id }, include: { items: true } });
        if (order) {
          await updateTicketInvoiceMessage(
            client, id, "failed",
            `⌛ **Đơn ${order.code} đã hết hạn thanh toán** và tự huỷ — slot và lượt pick (nếu có) đã được hoàn lại.`,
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
