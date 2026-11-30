// Mặt khách của bot Puni Store trên Discord: /shop (chọn sản phẩm -> gói -> số lượng -> mua),
// /balance, /orders. KHÔNG có lệnh admin ở đây — quản trị làm trong Mini App (chốt của Tín).
// Giao hàng: DM cho khách kèm ẢNH HOÁ ĐƠN đúng mẫu đã duyệt (lib/invoice) + nội dung stock;
// messageId của tin DM được lưu vào Order.dmMessageId để các đợt sau SỬA tin khi đổi trạng thái
// (luật: mỗi đơn đúng 1 tin DM + 1 tin kênh ticket, đổi trạng thái thì sửa, không đăng mới).
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { requirePrisma } from "./db";
import { formatVnd, formatVnDateTime } from "./format";
import { renderSuccessInvoice } from "./invoice";
import { error as logError } from "./logger";
import {
  ShopError,
  ensureUser,
  getBalance,
  getProductDetail,
  listCatalog,
  listMyOrders,
  purchase,
  type CatalogProduct,
} from "./shop";

const BRAND_COLOR = 0x7c3aed; // tím Puni Store
const MAX_QTY = 10;

export function buildShopCommands(): SlashCommandBuilder[] {
  return [
    new SlashCommandBuilder().setName("shop").setDescription("Xem cửa hàng Puni Store và mua hàng"),
    new SlashCommandBuilder().setName("balance").setDescription("Xem số dư Puni Store của bạn"),
    new SlashCommandBuilder().setName("orders").setDescription("Xem các đơn hàng gần đây của bạn"),
  ];
}

// ---------- customId (gắn ownerId để người khác không bấm phiên mua của nhau) ----------
const cid = {
  product: (ownerId: string) => `shop:p:${ownerId}`,
  variant: (productId: string, ownerId: string) => `shop:v:${productId}:${ownerId}`,
  qty: (variantId: string, ownerId: string) => `shop:q:${variantId}:${ownerId}`,
  buy: (variantId: string, qty: number, ownerId: string) => `shop:buy:${variantId}:${qty}:${ownerId}`,
};

function isOwner(customIdOwner: string, userId: string): boolean {
  return customIdOwner === userId;
}

async function denyForeign(interaction: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
  await interaction.reply({ content: "Đây là phiên mua hàng của người khác — gõ /shop để mở phiên của bạn.", ephemeral: true });
}

function shopErrorText(err: unknown): string {
  if (err instanceof ShopError) return `❌ ${err.message}`;
  logError("shop", "Lỗi không lường trước", err);
  return "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.";
}

function catalogEmbed(products: CatalogProduct[]): EmbedBuilder {
  const emb = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle("🛍️ Puni Store — Cửa hàng")
    .setDescription("Chọn sản phẩm ở menu bên dưới để xem chi tiết và mua.");
  for (const p of products.slice(0, 25)) {
    const lines = p.variants.length
      ? p.variants.map((v) => `• ${v.name} — **${formatVnd(v.priceVnd)}** — còn ${v.available}`).join("\n")
      : "Chưa có gói đang bán";
    emb.addFields({ name: p.categoryName ? `${p.name} (${p.categoryName})` : p.name, value: lines.slice(0, 1024) });
  }
  return emb;
}

function productSelect(products: CatalogProduct[], ownerId: string): ActionRowBuilder<StringSelectMenuBuilder> {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(cid.product(ownerId))
    .setPlaceholder("Chọn sản phẩm...")
    .addOptions(
      products.slice(0, 25).map((p) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(p.name.slice(0, 100))
          .setValue(p.id)
          .setDescription(
            p.variants.length
              ? `Từ ${formatVnd(p.variants.reduce((m, v) => (v.priceVnd < m ? v.priceVnd : m), p.variants[0].priceVnd))} — ${p.variants.reduce((s, v) => s + v.available, 0)} trong kho`
              : "Chưa có gói đang bán",
          ),
      ),
    );
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

async function handleShopCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const db = requirePrisma();
  await ensureUser(db, interaction.user.id, interaction.user.username, interaction.user.globalName);
  const products = await listCatalog(db);
  if (products.length === 0) {
    await interaction.reply({ content: "Cửa hàng hiện chưa có sản phẩm nào đang bán.", ephemeral: true });
    return;
  }
  await interaction.reply({
    embeds: [catalogEmbed(products)],
    components: [productSelect(products, interaction.user.id)],
    ephemeral: true,
  });
}

async function handleProductSelect(interaction: StringSelectMenuInteraction): Promise<void> {
  const ownerId = interaction.customId.split(":")[2];
  if (!isOwner(ownerId, interaction.user.id)) return denyForeign(interaction);
  const db = requirePrisma();
  const product = await getProductDetail(db, interaction.values[0]);
  if (!product) {
    await interaction.update({ content: "Sản phẩm này không còn bán nữa.", embeds: [], components: [] });
    return;
  }
  const sellable = product.variants.filter((v) => v.available > 0);
  const emb = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(product.name)
    .setDescription(product.description || "Chọn gói bên dưới để mua.");
  emb.addFields(
    product.variants.map((v) => ({
      name: `${v.name} — ${formatVnd(v.priceVnd)}`,
      value: v.available > 0 ? `Còn ${v.available} trong kho` : "Hết hàng",
    })),
  );
  const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  if (sellable.length > 0) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(cid.variant(product.id, interaction.user.id))
      .setPlaceholder("Chọn gói...")
      .addOptions(
        sellable.map((v) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(`${v.name} — ${formatVnd(v.priceVnd)}`.slice(0, 100))
            .setValue(v.id)
            .setDescription(`Còn ${v.available} trong kho`),
        ),
      );
    components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu));
  }
  await interaction.update({ embeds: [emb], components });
}

async function handleVariantSelect(interaction: StringSelectMenuInteraction): Promise<void> {
  const [, , productId, ownerId] = interaction.customId.split(":");
  if (!isOwner(ownerId, interaction.user.id)) return denyForeign(interaction);
  const db = requirePrisma();
  const product = await getProductDetail(db, productId);
  const variant = product?.variants.find((v) => v.id === interaction.values[0]);
  if (!product || !variant) {
    await interaction.update({ content: "Gói này không còn bán nữa.", embeds: [], components: [] });
    return;
  }
  await showBuyPanel(interaction, product.name, variant.id, variant.name, variant.priceVnd, variant.available, 1);
}

async function showBuyPanel(
  interaction: StringSelectMenuInteraction,
  productName: string,
  variantId: string,
  variantName: string,
  priceVnd: bigint,
  available: number,
  qty: number,
): Promise<void> {
  const maxQty = Math.min(MAX_QTY, available);
  const emb = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle("Xác nhận mua")
    .addFields(
      { name: "Sản phẩm", value: `${productName} — ${variantName}` },
      { name: "Đơn giá", value: formatVnd(priceVnd), inline: true },
      { name: "Số lượng", value: String(qty), inline: true },
      { name: "Tổng", value: `**${formatVnd(priceVnd * BigInt(qty))}**`, inline: true },
    )
    .setFooter({ text: "Thanh toán bằng số dư Puni Store. Hàng được giao qua DM ngay sau khi mua." });
  const qtyMenu = new StringSelectMenuBuilder()
    .setCustomId(cid.qty(variantId, interaction.user.id))
    .setPlaceholder("Chọn số lượng...")
    .addOptions(
      Array.from({ length: maxQty }, (_, i) => i + 1).map((n) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`Số lượng: ${n}`)
          .setValue(String(n))
          .setDefault(n === qty),
      ),
    );
  const buyBtn = new ButtonBuilder()
    .setCustomId(cid.buy(variantId, qty, interaction.user.id))
    .setLabel(`Mua — ${formatVnd(priceVnd * BigInt(qty))}`)
    .setStyle(ButtonStyle.Primary);
  await interaction.update({
    embeds: [emb],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(qtyMenu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(buyBtn),
    ],
  });
}

async function handleQtySelect(interaction: StringSelectMenuInteraction): Promise<void> {
  const [, , variantId, ownerId] = interaction.customId.split(":");
  if (!isOwner(ownerId, interaction.user.id)) return denyForeign(interaction);
  const db = requirePrisma();
  const variant = await db.variant.findUnique({ where: { id: variantId }, include: { product: true } });
  if (!variant) {
    await interaction.update({ content: "Gói này không còn bán nữa.", embeds: [], components: [] });
    return;
  }
  const available = await db.stockItem.count({ where: { variantId, status: "AVAILABLE" } });
  const qty = Math.max(1, Math.min(parseInt(interaction.values[0], 10) || 1, Math.max(1, available)));
  await showBuyPanel(interaction, variant.product.name, variant.id, variant.name, variant.priceVnd, Math.max(available, 1), qty);
}

async function handleBuyButton(interaction: ButtonInteraction): Promise<void> {
  const [, , variantId, qtyStr, ownerId] = interaction.customId.split(":");
  if (!isOwner(ownerId, interaction.user.id)) return denyForeign(interaction);
  const qty = parseInt(qtyStr, 10) || 1;
  await interaction.deferReply({ ephemeral: true });
  const db = requirePrisma();
  try {
    const result = await purchase(db, {
      userId: interaction.user.id,
      username: interaction.user.username,
      globalName: interaction.user.globalName,
      variantId,
      quantity: qty,
    });

    // Ảnh hoá đơn đúng mẫu đã duyệt — trạng thái success, phương thức = số dư.
    let invoiceFile: AttachmentBuilder | null = null;
    try {
      const png = await renderSuccessInvoice({
        orderCode: result.orderCode,
        paidAt: new Date(),
        methodLabel: "Số dư tài khoản",
        lines: [{ name: `${result.productName} — ${result.variantName}`, qty: result.quantity, unitVnd: Number(result.unitVnd) }],
        discountVnd: 0,
        status: "success",
        shopName: interaction.guild?.name ?? undefined,
      });
      invoiceFile = new AttachmentBuilder(png, { name: `hoa-don-${result.orderCode}.png` });
    } catch (err) {
      logError("shop", `Vẽ ảnh hoá đơn ${result.orderCode} thất bại (đơn vẫn giao bình thường)`, err);
    }

    const deliveryText = [
      `✅ **Đơn ${result.orderCode} — ${result.productName} (${result.variantName}) x${result.quantity}**`,
      `Tổng đã trừ: **${formatVnd(result.totalVnd)}** — số dư còn: **${formatVnd(result.balanceAfter)}**`,
      "",
      "📦 **Nội dung đơn của bạn:**",
      ...result.deliveryItems.map((d) => `\`${d}\``),
    ].join("\n");

    // Giao qua DM (đường chính thức) + lưu messageId để sửa khi đổi trạng thái về sau.
    let dmDelivered = false;
    try {
      const dm = await interaction.user.createDM();
      const msg = await dm.send({
        content: deliveryText,
        files: invoiceFile ? [invoiceFile] : [],
      });
      await db.order.update({ where: { code: result.orderCode }, data: { dmMessageId: msg.id } });
      dmDelivered = true;
    } catch (err) {
      logError("shop", `Gửi DM giao hàng ${result.orderCode} thất bại — giao tại phiên ephemeral thay thế`, err);
    }

    await interaction.editReply({
      content: dmDelivered
        ? `🎉 Mua thành công! Đơn **${result.orderCode}** đã giao vào DM của bạn (kèm ảnh hoá đơn). Số dư còn: **${formatVnd(result.balanceAfter)}**`
        : `🎉 Mua thành công đơn **${result.orderCode}**! Không mở được DM của bạn nên hàng giao ngay tại đây — lưu lại ngay nhé.\n\n${deliveryText}`,
      files: dmDelivered || !invoiceFile ? [] : [invoiceFile],
    });
  } catch (err) {
    await interaction.editReply({ content: shopErrorText(err) });
  }
}

async function handleBalanceCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const db = requirePrisma();
  await ensureUser(db, interaction.user.id, interaction.user.username, interaction.user.globalName);
  const bal = (await getBalance(db, interaction.user.id)) ?? 0n;
  const emb = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle("💰 Số dư Puni Store")
    .setDescription(`Số dư hiện tại của bạn: **${formatVnd(bal)}**`)
    .setFooter({ text: "Nạp số dư: liên hệ admin trong Mini App / kênh hỗ trợ." });
  await interaction.reply({ embeds: [emb], ephemeral: true });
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

async function handleOrdersCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const db = requirePrisma();
  await ensureUser(db, interaction.user.id, interaction.user.username, interaction.user.globalName);
  const orders = await listMyOrders(db, interaction.user.id, 10);
  if (orders.length === 0) {
    await interaction.reply({ content: "Bạn chưa có đơn hàng nào. Gõ /shop để xem cửa hàng nhé.", ephemeral: true });
    return;
  }
  const emb = new EmbedBuilder().setColor(BRAND_COLOR).setTitle("🧾 Đơn hàng gần đây của bạn");
  for (const o of orders) {
    const items = o.items.map((i) => `${i.productName} — ${i.variantName} x${i.quantity}`).join(", ");
    emb.addFields({
      name: `${o.code} — ${STATUS_LABEL[o.status] ?? o.status}`,
      value: `${items}\nTổng: **${formatVnd(o.totalVnd)}** — ${formatVnDateTime(o.createdAt)}`,
    });
  }
  await interaction.reply({ embeds: [emb], ephemeral: true });
}

/** Điểm vào duy nhất cho interaction của bot shop (sau /ping). Trả true nếu đã xử lý. */
export async function handleShopInteraction(
  interaction: ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction,
): Promise<boolean> {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "shop") { await handleShopCommand(interaction); return true; }
      if (interaction.commandName === "balance") { await handleBalanceCommand(interaction); return true; }
      if (interaction.commandName === "orders") { await handleOrdersCommand(interaction); return true; }
      return false;
    }
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId.startsWith("shop:p:")) { await handleProductSelect(interaction); return true; }
      if (interaction.customId.startsWith("shop:v:")) { await handleVariantSelect(interaction); return true; }
      if (interaction.customId.startsWith("shop:q:")) { await handleQtySelect(interaction); return true; }
      return false;
    }
    if (interaction.isButton()) {
      if (interaction.customId.startsWith("shop:buy:")) { await handleBuyButton(interaction); return true; }
      return false;
    }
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
