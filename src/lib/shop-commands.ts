// Mặt khách của bot Puni Store trên Discord: /shop (chọn sản phẩm -> gói -> số lượng ->
// tạo đơn), /orders. KHÔNG có lệnh admin ở đây — quản trị làm trong Mini App (chốt của Tín).
// THANH TOÁN TRỰC TIẾP từng đơn (không số dư): tạo đơn AWAITING_PAYMENT + giữ kho ->
// khách trả qua MỘT cổng duy nhất có hai nhà cung cấp (SePay: chuyển khoản theo mã
// đơn; BNT Pay: thanh toán bằng USDT qua trang thanh toán của cổng) -> tiền về được xác nhận
// (webhook của nhà cung cấp tương ứng / admin) -> poller giao hàng qua DM kèm ẢNH
// HOÁ ĐƠN đúng mẫu đã duyệt (lib/invoice).
// messageId của tin DM lưu ở Order.dmMessageId — luật: mỗi đơn đúng 1 tin DM (+ 1 tin
// kênh ticket ở đợt ticket), đổi trạng thái thì SỬA tin đã lưu, không đăng mới.
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  SlashCommandBuilder,
  type SlashCommandOptionsOnlyBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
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
  attachOrderPayMeta,
  cancelPendingOrder,
  createPendingOrder,
  deliverPaidOrder,
  ensureUser,
  expireOrder,
  getProductDetail,
  listCatalog,
  listExpiredOrderIds,
  listMyOrders,
  listPaidOrderIds,
  type CatalogProduct,
  type PendingOrderResult,
} from "./shop";
import { cancelOrderAndReleaseStock, releaseStockForOrder } from "./stock-sale";
import { bntpayReady, getBntPaySecrets, getPayConfig, sepayReady, vietqrUrl } from "./pay-config";
import { BntPayError, bntPayCreateOrder, bntPayExpiryMinutes, bntPayQrPayload, usdtAmountFor } from "./bntpay";
import { renderPaymentQrPng } from "./pay-qr";
import type { Client } from "discord.js";

const BRAND_COLOR = 0x7c3aed; // tím Puni Store
const MAX_QTY = 10;

export function buildShopCommands(): (SlashCommandBuilder | SlashCommandOptionsOnlyBuilder)[] {
  return [
    new SlashCommandBuilder().setName("shop").setDescription("Xem cửa hàng Puni Store và mua hàng"),
    new SlashCommandBuilder().setName("orders").setDescription("Xem các đơn hàng gần đây của bạn"),
    // Đợt 5 (theo kiểm kê B4/B5): tạo đơn tay + huỷ đơn của chính mình.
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

// ---------- customId (gắn ownerId để người khác không bấm phiên mua của nhau) ----------
const cid = {
  product: (ownerId: string) => `shop:p:${ownerId}`,
  variant: (productId: string, ownerId: string) => `shop:v:${productId}:${ownerId}`,
  qty: (variantId: string, ownerId: string) => `shop:q:${variantId}:${ownerId}`,
  buy: (variantId: string, qty: number, ownerId: string) => `shop:buy:${variantId}:${qty}:${ownerId}`,
  buyc: (variantId: string, qty: number, ownerId: string) => `shop:buyc:${variantId}:${qty}:${ownerId}`,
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
  const cfg = await getPayConfig(db);
  await showBuyPanel(interaction, product.name, variant.id, variant.name, variant.priceVnd, variant.available, 1, {
    sepay: sepayReady(cfg),
    bntpay: bntpayReady(cfg),
  });
}

async function showBuyPanel(
  interaction: StringSelectMenuInteraction,
  productName: string,
  variantId: string,
  variantName: string,
  priceVnd: bigint,
  available: number,
  qty: number,
  methods: { sepay: boolean; bntpay: boolean },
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
    .setFooter({ text: "Thanh toán trực tiếp theo đơn: chuyển khoản theo mã đơn hoặc thanh toán bằng USDT qua BNT Pay. Hàng chỉ giao khi tiền về đã được xác nhận." });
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
  // Một cổng, hai nhà cung cấp: hiện nút mua theo nhà cung cấp đang
  // sẵn sàng. Cả hai đều tắt -> giữ nút chuyển khoản (bấm vào sẽ nhận
  // thông báo cổng đang đóng từ tầng lõi, fail-closed như cũ).
  const buyBtn = new ButtonBuilder()
    .setCustomId(cid.buy(variantId, qty, interaction.user.id))
    .setLabel(`Mua — ${formatVnd(priceVnd * BigInt(qty))}`)
    .setStyle(ButtonStyle.Primary);
  const buttons: ButtonBuilder[] = [];
  if (methods.sepay || !methods.bntpay) buttons.push(buyBtn);
  if (methods.bntpay) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(cid.buyc(variantId, qty, interaction.user.id))
        .setLabel(`Thanh toán bằng USDT — ${formatVnd(priceVnd * BigInt(qty))}`)
        .setStyle(ButtonStyle.Success),
    );
  }
  await interaction.update({
    embeds: [emb],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(qtyMenu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(buttons),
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
  const cfg = await getPayConfig(db);
  await showBuyPanel(interaction, variant.product.name, variant.id, variant.name, variant.priceVnd, Math.max(available, 1), qty, {
    sepay: sepayReady(cfg),
    bntpay: bntpayReady(cfg),
  });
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

/** Ảnh QR thanh toán BNT Pay (Buffer PNG; mỗi nơi gửi tự bọc
 * AttachmentBuilder riêng). Lỗi vẽ -> null: luồng đơn vẫn chạy,
 * khách còn link + ví + số USDT dạng chữ để trả tay. */
async function renderBntPayQrPng(
  orderCode: string,
  payload: string,
  amountLabel: string,
  networkLabel: string,
): Promise<Buffer | null> {
  try {
    return await renderPaymentQrPng({ payload, amountLabel, networkLabel, orderCode });
  } catch (err) {
    logError("shop", `Vẽ ảnh QR thanh toán ${orderCode} thất bại`, err);
    return null;
  }
}

/** Trình bày thanh toán CHUYỂN KHOẢN cho 1 đơn vừa tạo: gửi DM
 *  (đường chính thức — hướng dẫn + ảnh hoá đơn awaiting, lưu
 *  dmMessageId để poller sửa khi đổi trạng thái) và trả embed tóm
 *  tắt cho nơi gọi hiện tại chỗ. Dùng chung cho nút Mua của /shop
 *  và lệnh /taodon (đợt 5). */
export async function presentSepayPayment(args: {
  user: User;
  guildName?: string;
  result: PendingOrderResult;
}): Promise<EmbedBuilder> {
  const db = requirePrisma();
  const { result } = args;
  const cfg = await getPayConfig(db);
  const qr = vietqrUrl(cfg, result.totalVnd, result.orderCode);
  const methodLabel = cfg.provider ? `Chuyển khoản (${cfg.provider})` : "Chuyển khoản";
  const invoiceFile = await renderOrderInvoice(
    result.orderCode,
    "awaiting",
    methodLabel,
    [{ name: `${result.productName} — ${result.variantName}`, qty: result.quantity, unitVnd: Number(result.unitVnd) }],
    args.guildName,
  );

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
    const msg = await dm.send({ content: payLines, files: invoiceFile ? [invoiceFile] : [] });
    await db.order.update({ where: { code: result.orderCode }, data: { dmMessageId: msg.id } });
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

async function handleBuyButton(interaction: ButtonInteraction): Promise<void> {
  const [, , variantId, qtyStr, ownerId] = interaction.customId.split(":");
  if (!isOwner(ownerId, interaction.user.id)) return denyForeign(interaction);
  const qty = parseInt(qtyStr, 10) || 1;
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
    await interaction.editReply({ embeds: [emb], files: [] });
  } catch (err) {
    await interaction.editReply({ content: shopErrorText(err) });
  }
}

/**
 * Thanh toán bằng USDT (BNT Pay): tạo đơn AWAITING_PAYMENT
 * (payMethod BNTPAY) -> tạo đơn BNT Pay với externalOrderId = mã
 * đơn -> gửi khách ẢNH QR THANH TOÁN (quét mở trang thanh toán của
 * cổng, ngang hàng QR VietQR của đường SePay) + link + địa chỉ ví +
 * số USDT CHÍNH XÁC cổng trả về để trả tay khi không quét được.
 * Tiền về được xác nhận qua webhook BNT Pay (web vận hành bot) ->
 * đơn PAID -> poller giao như đường SePay. Lỗi ở bất kỳ bước nào sau
 * khi đơn đã tạo (cổng từ chối/hết số tối thiểu...) -> HUỶ đơn + nhả
 * kho ngay, không để đơn treo chờ một đường tiền không tồn tại.
 */
async function handleBuyUsdtButton(interaction: ButtonInteraction): Promise<void> {
  const [, , variantId, qtyStr, ownerId] = interaction.customId.split(":");
  if (!isOwner(ownerId, interaction.user.id)) return denyForeign(interaction);
  const qty = parseInt(qtyStr, 10) || 1;
  await interaction.deferReply({ ephemeral: true });
  const db = requirePrisma();
  let pendingOrderId: string | null = null;
  try {
    const result = await createPendingOrder(db, {
      userId: interaction.user.id,
      username: interaction.user.username,
      globalName: interaction.user.globalName,
      variantId,
      quantity: qty,
      payMethod: "BNTPAY",
    });
    pendingOrderId = result.orderId;

    const cfg = await getPayConfig(db);
    const secrets = await getBntPaySecrets(db);
    if (!bntpayReady(cfg) || !secrets) {
      throw new ShopError("PAY_NOT_CONFIGURED", "Cổng thanh toán USDT đang tạm đóng — chọn chuyển khoản hoặc quay lại sau ít phút nhé.");
    }
    const amountUsdt = usdtAmountFor(result.totalVnd, cfg.bntpay.rateVndPerUsdt);
    if (amountUsdt < 1) {
      throw new ShopError("INVALID_INPUT", `Tổng đơn ${formatVnd(result.totalVnd)} chưa đạt tối thiểu 1 USDT của cổng thanh toán USDT — chọn chuyển khoản giúp mình nhé.`);
    }
    let created;
    try {
      created = await bntPayCreateOrder(
        { apiUrl: cfg.bntpay.apiUrl, apiKey: secrets.apiKey, webhookSecret: secrets.webhookSecret },
        {
          externalOrderId: result.orderCode,
          amountUsdt,
          network: cfg.bntpay.defaultNetwork,
          expiredMinutes: bntPayExpiryMinutes(cfg.sessionMinutes),
          orderDesc: `Puni Store ${result.orderCode}`,
        },
      );
    } catch (err) {
      if (err instanceof BntPayError) logError("shop", `BNT Pay từ chối tạo đơn ${result.orderCode}: ${err.message} (HTTP ${err.httpStatus})`, err);
      throw new ShopError("PAY_NOT_CONFIGURED", "Cổng thanh toán USDT (BNT Pay) chưa nhận đơn được — thử lại sau ít phút hoặc chọn chuyển khoản nhé.");
    }
    if (!created.checkoutUrl && !created.paymentAddress) {
      throw new ShopError("PAY_NOT_CONFIGURED", "Cổng thanh toán USDT (BNT Pay) không trả về địa chỉ thanh toán — thử lại sau ít phút nhé.");
    }
    await attachOrderPayMeta(db, result.orderId, {
      orderToken: created.orderToken || null,
      cryptoAmount: created.cryptoAmount ?? String(amountUsdt),
      paymentAddress: created.paymentAddress ?? null,
      network: cfg.bntpay.defaultNetwork,
      checkoutUrl: created.checkoutUrl ?? null,
    });
    // Đơn + đường tiền đã chốt xong: lỗi ở bước báo tin phía dưới
    // KHÔNG được huỷ đơn nữa (khách vẫn trả được theo link/địa chỉ).
    pendingOrderId = null;

    const exactAmount = created.cryptoAmount ?? String(amountUsdt);
    const invoiceFile = await renderOrderInvoice(
      result.orderCode,
      "awaiting",
      "USDT (BNT Pay)",
      [{ name: `${result.productName} — ${result.variantName}`, qty: result.quantity, unitVnd: Number(result.unitVnd) }],
      interaction.guild?.name ?? undefined,
    );
    // QR thanh toán: mã hoá checkoutUrl (trang của cổng đã có sẵn ví
    // + số USDT chính xác) — ngang hàng QR VietQR của đường SePay.
    const qrPayload = bntPayQrPayload(created);
    const qrPng = qrPayload
      ? await renderBntPayQrPng(result.orderCode, qrPayload, `${exactAmount} USDT`, cfg.bntpay.defaultNetwork)
      : null;
    const qrName = `qr-thanh-toan-${result.orderCode}.png`;
    const payLines = [
      `🧾 **Đơn ${result.orderCode} — ${result.productName} (${result.variantName}) x${result.quantity}**`,
      `Tổng: **${formatVnd(result.totalVnd)}** ≈ **${exactAmount} USDT** (mạng **${cfg.bntpay.defaultNetwork}**)`,
      ...(qrPng ? ["📷 **Quét ảnh QR thanh toán đính kèm** để mở trang thanh toán — ví và đúng số USDT đã có sẵn trên trang. Không quét được thì thanh toán tay theo thông tin dưới đây:"] : []),
      ...(created.paymentAddress ? [`Địa chỉ ví nhận: \`${created.paymentAddress}\``] : []),
      "⚠️ Phải chuyển **ĐÚNG số USDT** ở trên — cổng đối soát bằng số tiền chính xác, sai số là tiền không tự khớp đơn.",
      `⏰ Hạn thanh toán: **${formatVnDateTime(result.expiresAt)}** — quá hạn đơn tự huỷ và kho được nhả lại.`,
      "Hàng sẽ tự giao vào DM này ngay khi tiền về được xác nhận.",
    ].join("\n");
    const payRow = created.checkoutUrl
      ? new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setLabel("Mở trang thanh toán BNT Pay").setStyle(ButtonStyle.Link).setURL(created.checkoutUrl),
        )
      : null;

    let dmSent = false;
    try {
      const dm = await interaction.user.createDM();
      const dmFiles = [
        ...(invoiceFile ? [invoiceFile] : []),
        ...(qrPng ? [new AttachmentBuilder(qrPng, { name: qrName })] : []),
      ];
      const msg = await dm.send({ content: payLines, files: dmFiles, components: payRow ? [payRow] : [] });
      await db.order.update({ where: { code: result.orderCode }, data: { dmMessageId: msg.id } });
      dmSent = true;
    } catch (err) {
      logError("shop", `Gửi DM hướng dẫn thanh toán BNT Pay ${result.orderCode} thất bại`, err);
    }

    const emb = new EmbedBuilder()
      .setColor(BRAND_COLOR)
      .setTitle(`Đơn ${result.orderCode} — chờ thanh toán USDT`)
      .setDescription(payLines + (dmSent ? "\n\n📩 Đã gửi kèm vào DM của bạn." : "\n\n⚠️ Không mở được DM của bạn — lưu lại thông tin thanh toán ở đây nhé."));
    if (qrPng) emb.setImage(`attachment://${qrName}`);
    await interaction.editReply({
      embeds: [emb],
      files: qrPng ? [new AttachmentBuilder(qrPng, { name: qrName })] : [],
      components: payRow ? [payRow] : [],
    });
  } catch (err) {
    if (pendingOrderId) {
      await cancelPendingOrder(db, pendingOrderId).catch(() => false);
    }
    await interaction.editReply({ content: shopErrorText(err) });
  }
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

// ---------- Sửa tin hoá đơn đã lưu khi đơn đổi trạng thái ----------
// Luật gửi (mẫu đã duyệt): mỗi đơn đúng 1 tin ảnh ở DM + 1 tin ở
// kênh ticket; đổi trạng thái thì SỬA đúng tin đã lưu, không đăng mới.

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

/** Sửa tin hoá đơn ở DM của khách (đường huỷ tay — poller có đường
 *  riêng cho giao/hết hạn). Lỗi chỉ log, không throw. */
export async function updateDmInvoiceMessage(
  client: Client,
  orderId: string,
  status: InvoiceSurfaceStatus,
  content: string,
): Promise<void> {
  try {
    const db = requirePrisma();
    const order = await db.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order?.dmMessageId) return;
    const user = await client.users.fetch(order.userId).catch(() => null);
    if (!user) return;
    const dm = await user.createDM();
    const msg = await dm.messages.fetch(order.dmMessageId).catch(() => null);
    if (!msg) return;
    const invoiceFile = await renderStoredInvoice(order, status);
    await msg.edit({ content, files: invoiceFile ? [invoiceFile] : [] });
  } catch (err) {
    logError("shop", `Sửa hoá đơn DM của đơn ${orderId} thất bại`, err);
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

/** /taodon — khách tạo đơn tay cho chính mình: cùng engine + cùng
 *  trình bày thanh toán như nút Mua của /shop (đơn AWAITING_PAYMENT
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
  await updateDmInvoiceMessage(interaction.client, order.id, "canceled", note);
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
      if (interaction.commandName === "shop") { await handleShopCommand(interaction); return true; }
      if (interaction.commandName === "orders") { await handleOrdersCommand(interaction); return true; }
      if (interaction.commandName === "taodon") { await handleTaodonCommand(interaction); return true; }
      if (interaction.commandName === "huydon") { await handleHuydonCommand(interaction); return true; }
      return false;
    }
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId.startsWith("shop:p:")) { await handleProductSelect(interaction); return true; }
      if (interaction.customId.startsWith("shop:v:")) { await handleVariantSelect(interaction); return true; }
      if (interaction.customId.startsWith("shop:q:")) { await handleQtySelect(interaction); return true; }
      return false;
    }
    if (interaction.isButton()) {
      if (interaction.customId.startsWith("shop:buyc:")) { await handleBuyUsdtButton(interaction); return true; }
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
        const order = await db.order.findUnique({ where: { id } });
        try {
          const user = await client.users.fetch(delivered.userId);
          const dm = await user.createDM();
          const unit = delivered.quantity > 0 ? Number(delivered.totalVnd) / delivered.quantity : Number(delivered.totalVnd);
          const invoiceFile = await renderOrderInvoice(
            delivered.orderCode,
            "success",
            order?.payMethod === "BNTPAY" ? "USDT (BNT Pay)" : "Chuyển khoản",
            [{ name: `${delivered.productName} — ${delivered.variantName}`, qty: delivered.quantity, unitVnd: Math.round(unit) }],
            undefined,
            order?.paidAt ?? new Date(),
          );
          let edited = false;
          if (order?.dmMessageId) {
            try {
              const old = await dm.messages.fetch(order.dmMessageId);
              await old.edit({
                content: `✅ **Đơn ${delivered.orderCode} đã thanh toán** — hàng ở tin nhắn ngay dưới đây.`,
                files: invoiceFile ? [invoiceFile] : [],
              });
              edited = true;
            } catch { /* tin cũ bị xoá — gửi tin mới bên dưới */ }
          }
          if (!edited) {
            const m = await dm.send({
              content: `✅ **Đơn ${delivered.orderCode} đã thanh toán** — hàng ở tin nhắn ngay dưới đây.`,
              files: invoiceFile ? [invoiceFile] : [],
            });
            await db.order.update({ where: { id }, data: { dmMessageId: m.id } });
          }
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
        if (!order?.dmMessageId) continue;
        try {
          const user = await client.users.fetch(order.userId);
          const dm = await user.createDM();
          const old = await dm.messages.fetch(order.dmMessageId);
          const item = order.items[0];
          const invoiceFile = await renderOrderInvoice(
            order.code,
            "failed",
            order.payMethod === "BNTPAY" ? "USDT (BNT Pay)" : "Chuyển khoản",
            item ? [{ name: `${item.productName} — ${item.variantName}`, qty: item.quantity, unitVnd: Number(item.priceVnd) }] : [],
            undefined,
            order.createdAt,
          );
          await old.edit({
            content: `⌛ **Đơn ${order.code} đã hết hạn thanh toán** và tự huỷ — kho đã được nhả lại. Gõ /shop để đặt đơn mới nhé.`,
            files: invoiceFile ? [invoiceFile] : [],
          });
        } catch { /* DM đóng/tin bị xoá — bỏ qua, trạng thái DB đã đúng */ }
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
