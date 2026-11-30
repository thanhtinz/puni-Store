// Mặt Discord của STOCK SALE (đợt 5) — chạy trong process bot
// bán hàng:
//   - Board Stock V2 ở kênh board của campaign (đồng bộ tại chỗ
//     theo marker stock:pick:<id>, luật 1 board/campaign).
//   - Nút pick mang TÊN SẢN PHẨM (stock:pick) -> quote -> chọn số
//     lượng (stock:qty) -> allocateStockPick nguyên tử; nút "Lượt
//     của tôi" (stock:quota) -> tin ephemeral đúng mẫu đã duyệt.
//   - Hàng đợi StockTicketJob: tạo ticket cho đơn stock qua cơ
//     chế ticket đợt 4 (record + kênh riêng) rồi đăng embed đơn +
//     2 nút cổng thanh toán + ĐÚNG 1 nút Huỷ của khách vào ticket
//     (B23 — không nút staff; thao tác staff ở Mini App).
//   - Nút pay_choose (gửi thông tin thanh toán VÀO ticket) +
//     pay_cancel (khách huỷ đơn của mình -> hoàn kho + slot + lượt).
// Mọi handler đều trả lời rõ ràng — không im lặng.
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextChannel,
  type ButtonInteraction,
  type Client,
  type GuildMember,
  type APIInteractionGuildMember,
  type MessageEditOptions,
  type StringSelectMenuInteraction,
} from "discord.js";
import { requirePrisma } from "./db";
import { getConfig } from "./env";
import { formatVnd, formatVnDateTime } from "./format";
import { error as logError, log } from "./logger";
import { replyEphemeralSafe } from "./interaction";
import { bntpayReady, getBntPaySecrets, getPayConfig, sepayReady, vietqrUrl } from "./pay-config";
import { BntPayError, bntPayCreateOrder, bntPayExpiryMinutes, bntPayQrPayload, usdtAmountFor } from "./bntpay";
import { renderPaymentQrPng } from "./pay-qr";
import { attachOrderPayMeta } from "./shop";
import { renderOrderInvoice, updateDmInvoiceMessage, updateTicketInvoiceMessage } from "./shop-commands";
import {
  allocateStockPick,
  cancelOrderAndReleaseStock,
  getStockQuotaView,
  loadGlobalRoleQuotas,
  quoteStockPick,
  stockRoleRestrictEnabled,
  stockMyQuotaText,
  type RoleQuotaLike,
} from "./stock-sale";
import { buildStockBoardPayload, messageHasStockMarker, type StockBoardCampaignLike } from "./stock-board";
import {
  TICKET_PANEL_ACCENT,
  buildChannelName,
  buildCloseRow,
  categoryByKey,
} from "./ticket-core";
import { claimTicketNumber, createTicketRecord, getTicketConfig } from "./ticket";

const SCOPE = "stock";
const BRAND_COLOR = 0x7c3aed; // tím Puni Store (embed đơn)

const STATUS_LABEL: Record<string, string> = {
  PENDING: "⏳ Đang xử lý",
  AWAITING_PAYMENT: "💳 Chờ thanh toán",
  PAID: "✅ Đã thanh toán",
  DELIVERED: "📦 Đã giao",
  COMPLETED: "✅ Hoàn tất",
  CANCELED: "🚫 Đã huỷ",
  REFUNDED: "↩️ Đã hoàn tiền",
};

/** Role của người bấm lấy từ interaction.member (dữ liệu Discord
 *  gửi kèm interaction — đáng tin cậy, không phải client tự khai). */
function memberRoleIds(interaction: ButtonInteraction | StringSelectMenuInteraction): string[] {
  const m = interaction.member as GuildMember | APIInteractionGuildMember | null;
  if (!m) return [];
  if (Array.isArray((m as APIInteractionGuildMember).roles)) {
    return [...(m as APIInteractionGuildMember).roles];
  }
  return [...(m as GuildMember).roles.cache.keys()];
}

/* ---------------- Board Stock V2: đồng bộ tại chỗ ---------------- */

let boardSyncBusy = false;

async function syncOneStockBoard(
  client: Client,
  campaign: StockBoardCampaignLike & { boardChannelId: string | null; boardMessageId: string | null; boardHash: string | null },
  roleQuotas: RoleQuotaLike[],
  roleRestrict: boolean,
): Promise<void> {
  const db = requirePrisma();
  if (!campaign.boardChannelId || !client.user) return;
  const channel = await client.channels.fetch(campaign.boardChannelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return;
  const textChannel = channel as TextChannel;
  const { payload, hash } = buildStockBoardPayload(campaign, roleQuotas, roleRestrict);
  const editPayload = payload as unknown as MessageEditOptions;

  const saveBoard = async (messageId: string) => {
    await db.stockCampaign.update({
      where: { id: campaign.id },
      data: { boardMessageId: messageId, boardHash: hash },
    });
  };

  // 1) Có message id đã lưu + tin còn đó và là của bot -> sửa tại chỗ.
  if (campaign.boardMessageId) {
    const existing = await textChannel.messages.fetch(campaign.boardMessageId).catch(() => null);
    if (existing && existing.author.id === client.user.id) {
      if (campaign.boardHash === hash) return;
      await existing.edit(editPayload);
      await saveBoard(existing.id);
      return;
    }
  }

  // 2) Nhận nuôi board mới nhất của bot trong kênh có marker của
  // campaign này + xoá các bản trùng (luật 1 board duy nhất).
  const recent = await textChannel.messages.fetch({ limit: 50 }).catch(() => null);
  if (recent) {
    const mine = [...recent.values()]
      .filter((m) => m.author.id === client.user?.id && messageHasStockMarker(m, campaign.id))
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
    if (mine.length) {
      const keeper = mine[0];
      if (campaign.boardHash !== hash || campaign.boardMessageId !== keeper.id) {
        await keeper.edit(editPayload);
      }
      await saveBoard(keeper.id);
      for (const dup of mine.slice(1)) {
        await dup.delete().catch(() => {});
      }
      return;
    }
  }

  // 3) Chưa có -> đăng mới.
  const sent = await textChannel.send(payload);
  await saveBoard(sent.id);
}

/** Đồng bộ board cho mọi campaign đang chạy có kênh board (gọi
 *  từ poller + ngay sau mỗi lượt pick thành công). */
export async function syncStockBoards(client: Client): Promise<void> {
  if (boardSyncBusy) return;
  boardSyncBusy = true;
  try {
    const db = requirePrisma();
    const dayAgo = new Date(Date.now() - 24 * 3600 * 1000);
    const campaigns = await db.stockCampaign.findMany({
      where: {
        boardChannelId: { not: null },
        OR: [{ status: { in: ["ACTIVE", "PAUSED"] } }, { status: "CANCELLED", updatedAt: { gte: dayAgo } }],
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    if (!campaigns.length) return;
    const roleQuotas = await loadGlobalRoleQuotas(db).catch(() => [] as RoleQuotaLike[]);
    const roleRestrict = await stockRoleRestrictEnabled();
    for (const c of campaigns) {
      try {
        await syncOneStockBoard(client, c, roleQuotas, roleRestrict);
      } catch (e) {
        logError(SCOPE, `Đồng bộ board campaign ${c.id} lỗi`, e);
      }
    }
  } catch (e) {
    logError(SCOPE, "Đồng bộ board Stock Sale lỗi", e);
  } finally {
    boardSyncBusy = false;
  }
}

/* ---------------- Pick + Lượt của tôi ---------------- */

async function runStockAllocate(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  campaignId: string,
  qty: number,
): Promise<void> {
  const db = requirePrisma();
  const r = await allocateStockPick(db, {
    campaignId,
    discordId: interaction.user.id,
    discordName: interaction.user.username,
    discordGlobalName: interaction.user.globalName,
    memberRoleIds: memberRoleIds(interaction),
    qty,
    idempotencyKey: `ix:${interaction.id}`,
  });
  if (!r.ok) {
    await interaction.editReply({ content: r.message, components: [] }).catch(() => {});
    return;
  }
  // Ticket cho đơn được tạo ngay (job chạy nền — lỗi Discord API
  // không đụng đơn/stock) + board cập nhật số slot còn.
  void processStockTicketJobs(interaction.client).catch((e) => logError(SCOPE, "Xử lý job ticket sau pick lỗi", e));
  void syncStockBoards(interaction.client).catch(() => {});
  log(SCOPE, `Pick thành công: đơn ${r.orderCode} (${r.stockOrderNumber}) — ${r.qty} × ${r.productName} cho ${interaction.user.tag}`);
  await interaction.editReply({
    content:
      `Pick thành công! Đơn **${r.orderCode}** — ${r.qty} × ${formatVnd(r.unitPriceVnd)} = **${formatVnd(r.totalVnd)}**.\n` +
      "Ticket của đơn đang được tạo — vào ticket để chọn cách thanh toán (QR ngân hàng / thanh toán bằng USDT). " +
      `Stock của chiến dịch còn **${r.remaining}**.`,
    components: [],
  }).catch(() => {});
}

async function handlePickButton(interaction: ButtonInteraction, campaignId: string): Promise<void> {
  await interaction.deferReply({ ephemeral: true }).catch(() => {});
  const db = requirePrisma();
  const quote = await quoteStockPick(db, {
    campaignId,
    discordId: interaction.user.id,
    memberRoleIds: memberRoleIds(interaction),
  });
  if (!quote) {
    await interaction.editReply({ content: "Chiến dịch này không còn tồn tại." }).catch(() => {});
    return;
  }
  if (!quote.ok) {
    await interaction.editReply({ content: quote.message || "Chưa pick được lúc này." }).catch(() => {});
    return;
  }
  if (quote.maxQty <= 1) {
    await runStockAllocate(interaction, campaignId, 1);
    return;
  }
  const max = Math.min(quote.maxQty, 25);
  const price = quote.campaign.discountPriceVnd;
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`stock:qty:${campaignId}`)
    .setPlaceholder("Chọn số lượng muốn pick")
    .addOptions(
      Array.from({ length: max }, (_, i) => i + 1).map((n) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`${n} sản phẩm — ${formatVnd(price * BigInt(n))}`)
          .setValue(String(n)),
      ),
    );
  await interaction.editReply({
    content:
      `Bạn có thể pick tối đa **${quote.maxQty}** sản phẩm của chiến dịch này (stock còn ${quote.availableStock}` +
      `${quote.weekly.remaining != null ? ` · quota tuần còn ${quote.weekly.remaining}` : ""}` +
      `${quote.cap.remaining != null ? ` · trần chiến dịch còn ${quote.cap.remaining}` : ""}). Chọn số lượng:`,
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  }).catch(() => {});
}

async function handleQtySelect(interaction: StringSelectMenuInteraction, campaignId: string): Promise<void> {
  const qty = parseInt(interaction.values?.[0] || "0", 10) || 0;
  await interaction.update({ content: "Đang xử lý lượt pick…", components: [] }).catch(() => {});
  if (!campaignId || qty < 1) {
    await interaction.editReply({ content: "Lượt pick không hợp lệ.", components: [] }).catch(() => {});
    return;
  }
  await runStockAllocate(interaction, campaignId, qty);
}

/** Icon đầu tiêu đề tin ẩn "Lượt của tôi" (ảnh mẫu Tín gửi: bát cơm). */
const STOCK_QUOTA_TITLE_ICON = "🍚";

async function handleQuotaButton(interaction: ButtonInteraction, campaignId: string): Promise<void> {
  const db = requirePrisma();
  const view = await getStockQuotaView(db, {
    campaignId,
    discordId: interaction.user.id,
    memberRoleIds: memberRoleIds(interaction),
  });
  if (!view) {
    await replyEphemeralSafe(interaction, "Chiến dịch này không còn tồn tại.", SCOPE);
    return;
  }
  const roleLabel = view.appliedRole
    ? (interaction.guild?.roles.cache.has(view.appliedRole.roleId)
      ? `<@&${view.appliedRole.roleId}>`
      : (view.appliedRole.roleName || `<@&${view.appliedRole.roleId}>`))
    : null;
  const text = stockMyQuotaText(view, { roleLabel });
  const body = [`# ${STOCK_QUOTA_TITLE_ICON} ${text.title}`, ...text.lines];
  if (text.subtext) body.push(`-# ${text.subtext}`);
  const emb = new EmbedBuilder().setColor(0xffffff).setDescription(body.join("\n"));
  await interaction
    .reply({ embeds: [emb], ephemeral: true, allowedMentions: { parse: [] } })
    .catch(() => {});
}

/* ---------------- Hàng đợi tạo ticket cho đơn Stock ---------------- */

let ticketJobBusy = false;

type OrderWithItems = {
  id: string;
  code: string;
  userId: string;
  username: string;
  status: string;
  totalVnd: bigint;
  payMethod: string | null;
  expiresAt: Date | null;
  ticketChannelId: string | null;
  ticketMessageId: string | null;
  dmMessageId: string | null;
  items: { productName: string; variantName: string; quantity: number; priceVnd: bigint }[];
};

/** Hàng nút cổng thanh toán trong ticket đơn stock: chỉ hiện nhà
 *  cung cấp ĐANG sẵn sàng + đúng 1 nút Huỷ của khách (luật B23). */
async function buildStockPayRows(orderCode: string): Promise<ActionRowBuilder<ButtonBuilder>[]> {
  const db = requirePrisma();
  const cfg = await getPayConfig(db);
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  const payRow = new ActionRowBuilder<ButtonBuilder>();
  if (sepayReady(cfg)) {
    payRow.addComponents(
      new ButtonBuilder().setCustomId(`pay_choose:${orderCode}:SEPAY`).setLabel("QR ngân hàng").setStyle(ButtonStyle.Primary),
    );
  }
  if (bntpayReady(cfg)) {
    payRow.addComponents(
      new ButtonBuilder().setCustomId(`pay_choose:${orderCode}:BNTPAY`).setLabel("Thanh toán bằng USDT").setStyle(ButtonStyle.Success),
    );
  }
  if (payRow.components.length) rows.push(payRow);
  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`pay_cancel:${orderCode}`).setLabel("Huỷ đơn").setStyle(ButtonStyle.Danger),
    ),
  );
  return rows;
}

function stockTicketEmbed(
  order: OrderWithItems,
  stockOrder: { orderNumber: string; createdAt: Date },
  pick: { roleId: string | null; roleName: string | null },
  campaignName: string,
): EmbedBuilder {
  const item = order.items[0];
  const lines: { name: string; value: string; inline?: boolean }[] = [
    { name: "Mã đơn", value: order.code, inline: true },
    { name: "Đơn Stock", value: stockOrder.orderNumber, inline: true },
    { name: "Trạng thái", value: STATUS_LABEL[order.status] ?? order.status, inline: true },
    { name: "Chiến dịch", value: campaignName, inline: true },
    { name: "Sản phẩm", value: item ? `${item.productName} — ${item.variantName} × ${item.quantity}` : "—" },
    { name: "Tổng tiền", value: formatVnd(order.totalVnd), inline: true },
  ];
  if (pick.roleId) {
    lines.push({ name: "Role lúc pick", value: pick.roleName || pick.roleId, inline: true });
  }
  lines.push({ name: "Lúc pick", value: formatVnDateTime(stockOrder.createdAt), inline: true });
  return new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`🧾 Đơn ${order.code}`)
    .addFields(lines)
    .setFooter({ text: "Puni Store • Đơn Stock Sale" });
}

/** Ảnh hoá đơn của đơn stock: đúng 1 tin ở ticket + 1 tin ở DM,
 *  lưu message id vào đơn để các bước sau SỬA đúng tin đó. */
async function postStockInvoiceImages(
  client: Client,
  channel: TextChannel,
  order: OrderWithItems,
): Promise<void> {
  const db = requirePrisma();
  const item = order.items[0];
  const status = order.status === "PAID" ? "success" : "awaiting";
  const note = status === "success"
    ? `✅ **Đơn ${order.code} đã thanh toán** — hàng đã giao vào DM của khách.`
    : `💳 **Đơn ${order.code} — chờ thanh toán**\nChọn cách thanh toán bằng các nút ở tin đơn phía trên.`;
  const makeFile = async (): Promise<AttachmentBuilder | null> =>
    renderOrderInvoice(
      order.code,
      status,
      order.payMethod === "BNTPAY" ? "USDT (BNT Pay)" : "Chuyển khoản",
      item ? [{ name: `${item.productName} — ${item.variantName}`, qty: item.quantity, unitVnd: Number(item.priceVnd) }] : [],
      undefined,
      new Date(),
    );

  if (!order.ticketMessageId) {
    const f = await makeFile();
    if (f) {
      const msg = await channel.send({ content: note, files: [f] });
      await db.order.update({ where: { id: order.id }, data: { ticketMessageId: msg.id } });
      order.ticketMessageId = msg.id;
    }
  }
  if (!order.dmMessageId) {
    const user = await client.users.fetch(order.userId).catch(() => null);
    if (user) {
      const f = await makeFile();
      if (f) {
        const dm = await user.createDM();
        const msg = await dm.send({
          content: `🧾 Hoá đơn đơn **${order.code}** — xem và thanh toán trong ticket của đơn trên server nhé.`,
          files: [f],
        }).catch(() => null);
        if (msg) {
          await db.order.update({ where: { id: order.id }, data: { dmMessageId: msg.id } });
          order.dmMessageId = msg.id;
        }
      }
    }
  }
}

async function processOneStockTicketJob(
  client: Client,
  job: { id: string; guildId: string; discordId: string; attempts: number; ticketId: string | null },
): Promise<void> {
  const db = requirePrisma();
  const full = await db.stockTicketJob.findUnique({
    where: { id: job.id },
    include: {
      pickLog: { include: { campaign: true, order: { include: { items: true } }, stockOrder: true } },
    },
  });
  if (!full?.pickLog?.order || !full.pickLog.campaign || !full.pickLog.stockOrder) {
    await db.stockTicketJob.update({
      where: { id: job.id },
      data: { status: "FAILED", attempts: job.attempts + 1, lastError: "Thiếu campaign/đơn liên kết", nextRetryAt: new Date(Date.now() + 3600_000) },
    });
    return;
  }
  const order = full.pickLog.order as unknown as OrderWithItems;
  const campaign = full.pickLog.campaign;
  const stockOrder = full.pickLog.stockOrder;

  if (!["AWAITING_PAYMENT", "PAID"].includes(order.status)) {
    await db.stockTicketJob.update({
      where: { id: job.id },
      data: { status: "DONE", lastError: `Đơn ở trạng thái ${order.status} — không cần ticket` },
    });
    return;
  }

  const cfg = await getTicketConfig(job.guildId);
  if (!cfg) {
    await db.stockTicketJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        attempts: job.attempts + 1,
        lastError: "Guild chưa có cấu hình ticket (ticket_config) — nạp cấu hình rồi job tự chạy lại",
        nextRetryAt: new Date(Date.now() + 3600_000),
      },
    });
    return;
  }

  const guild = await client.guilds.fetch(job.guildId).catch(() => null);
  if (!guild || !client.user) throw new Error("Không lấy được guild/bot user để tạo ticket");

  // Record ticket (dùng chung bảng + cơ chế đợt 4).
  let ticket = job.ticketId ? await db.discordTicket.findUnique({ where: { id: job.ticketId } }) : null;
  if (!ticket) {
    const number = await claimTicketNumber(db, job.guildId);
    ticket = await createTicketRecord(db, {
      guildId: job.guildId,
      channelId: null,
      openerId: job.discordId,
      category: categoryByKey("muahang")!.key,
      number,
      topic: `Đơn ${order.code}`,
    });
    await db.stockTicketJob.update({ where: { id: job.id }, data: { ticketId: ticket.id, attempts: job.attempts + 1 } });
    await db.stockOrder.update({ where: { id: stockOrder.id }, data: { ticketId: ticket.id } });
  }

  // Kênh ticket: tạo mới (hoặc dùng lại kênh đã gắn ở record).
  let channel: TextChannel | null = null;
  if (ticket.channelId) {
    const ch = await client.channels.fetch(ticket.channelId).catch(() => null);
    if (ch && ch.type === ChannelType.GuildText) channel = ch as TextChannel;
  }
  if (!channel) {
    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: job.discordId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.EmbedLinks] },
      ...cfg.staffRoleIds.map((rid) => ({
        id: rid,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks],
      })),
    ];
    // Bot ticket cũng phải THẤY kênh này để chạy nút Đóng/Xoá của
    // đợt 4 (tin chào có hàng nút đóng của bot ticket).
    const ticketBotId = getConfig().ticketClientId;
    if (ticketBotId && ticketBotId !== client.user.id) {
      overwrites.push({
        id: ticketBotId,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks],
      });
    }
    channel = await guild.channels.create({
      name: buildChannelName(ticket.number),
      type: ChannelType.GuildText,
      parent: cfg.parentCategoryId ?? undefined,
      topic: `Đơn ${order.code} • Khách: ${order.username} • ${categoryByKey("muahang")!.label}`,
      permissionOverwrites: overwrites,
    });
    await db.discordTicket.update({ where: { id: ticket.id }, data: { channelId: channel.id } });

    const welcome = new EmbedBuilder()
      .setColor(TICKET_PANEL_ACCENT)
      .setTitle(`🎫 ${buildChannelName(ticket.number)} — ${categoryByKey("muahang")!.label}`)
      .setDescription(
        [
          `Xin chào <@${job.discordId}>! Đây là ticket riêng cho **đơn ${order.code}**.`,
          "",
          "Chọn cách thanh toán ở tin đơn ngay bên dưới. Hàng sẽ được giao tự động ngay khi thanh toán được xác nhận.",
          "Khi đã xong, nhân viên sẽ đóng ticket này giúp bạn.",
        ].join("\n"),
      );
    await channel.send({ content: `<@${job.discordId}>`, embeds: [welcome], components: [buildCloseRow()] });
  }

  await db.order.update({ where: { id: order.id }, data: { ticketChannelId: channel.id } });
  order.ticketChannelId = channel.id;

  // Tin đơn + nút cổng (chống trùng: kênh đã có embed đơn này thì thôi).
  const recent = await channel.messages.fetch({ limit: 10 }).catch(() => null);
  const already = recent
    ? [...recent.values()].some(
        (m) => m.author.id === client.user?.id && m.embeds.some((e) => (e.title || "").includes(order.code)),
      )
    : false;
  if (!already) {
    const rows = await buildStockPayRows(order.code);
    const payCfg = await getPayConfig(db);
    const noGateway = !sepayReady(payCfg) && !bntpayReady(payCfg);
    const pickRoleName = full.pickLog.roleId
      ? (await db.stockRoleQuota.findFirst({
          where: { campaignId: campaign.id, roleId: full.pickLog.roleId },
          select: { roleName: true },
        }))?.roleName ?? null
      : null;
    await channel.send({
      content: `<@${job.discordId}>` + (noGateway ? "\n⚠️ Cổng thanh toán đang được cấu hình — đơn của bạn đã được giữ slot, thanh toán ngay khi cổng sẵn sàng." : ""),
      embeds: [stockTicketEmbed(order, stockOrder, { roleId: full.pickLog.roleId, roleName: pickRoleName }, campaign.name)],
      components: order.status === "AWAITING_PAYMENT" ? rows : [],
    });
  }

  await postStockInvoiceImages(client, channel, order);

  await db.stockTicketJob.update({
    where: { id: job.id },
    data: { status: "DONE", channelId: channel.id, lastError: null },
  });
}

/** Quét hàng đợi tạo ticket (poller gọi mỗi vòng + ngay sau pick). */
export async function processStockTicketJobs(client: Client): Promise<void> {
  if (ticketJobBusy) return;
  ticketJobBusy = true;
  try {
    const db = requirePrisma();
    const jobs = await db.stockTicketJob.findMany({
      where: { status: { in: ["PENDING", "FAILED"] }, nextRetryAt: { lte: new Date() } },
      orderBy: { createdAt: "asc" },
      take: 3,
    });
    for (const job of jobs) {
      try {
        await processOneStockTicketJob(client, job);
      } catch (e) {
        const attempts = job.attempts + 1;
        const backoff = Math.min(30 * 60_000, 30_000 * 2 ** Math.min(6, attempts));
        await db.stockTicketJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            attempts,
            lastError: e instanceof Error ? e.message.slice(0, 500) : String(e).slice(0, 500),
            nextRetryAt: new Date(Date.now() + backoff),
          },
        }).catch(() => {});
        logError(SCOPE, `Job tạo ticket ${job.id} lỗi (thử lại sau backoff)`, e);
      }
    }
  } catch (e) {
    logError(SCOPE, "Quét job ticket Stock Sale lỗi", e);
  } finally {
    ticketJobBusy = false;
  }
}

/* ---------------- Nút thanh toán trong ticket ---------------- */

async function loadOwnOrder(interaction: ButtonInteraction, code: string) {
  const db = requirePrisma();
  const order = await db.order.findUnique({ where: { code } });
  if (!order) {
    await replyEphemeralSafe(interaction, `Không tìm thấy đơn **${code}**.`, SCOPE);
    return null;
  }
  if (order.userId !== interaction.user.id) {
    await replyEphemeralSafe(interaction, "Đây là đơn của người khác — chỉ chủ đơn mới thao tác được.", SCOPE);
    return null;
  }
  return order;
}

async function handlePayChooseButton(interaction: ButtonInteraction, code: string, method: string): Promise<void> {
  const db = requirePrisma();
  const order = await loadOwnOrder(interaction, code);
  if (!order) return;
  if (order.status !== "AWAITING_PAYMENT") {
    await replyEphemeralSafe(interaction, `Đơn **${code}** không còn chờ thanh toán.`, SCOPE);
    return;
  }
  const channel = interaction.channel;
  if (!channel || !channel.isTextBased()) return;
  const textChannel = channel as TextChannel;
  const cfg = await getPayConfig(db);

  if (method === "SEPAY") {
    if (!sepayReady(cfg)) {
      await replyEphemeralSafe(interaction, "Cổng chuyển khoản chưa sẵn sàng — thử cách khác hoặc chờ shop cấu hình.", SCOPE);
      return;
    }
    if (order.payMethod !== "SEPAY") {
      await db.order.update({ where: { id: order.id }, data: { payMethod: "SEPAY" } });
    }
    const qr = vietqrUrl(cfg, order.totalVnd, order.code);
    const emb = new EmbedBuilder()
      .setColor(BRAND_COLOR)
      .setTitle(`Thanh toán đơn ${order.code} — Chuyển khoản`)
      .setDescription(
        [
          `Số tiền cần chuyển: **${formatVnd(order.totalVnd)}**`,
          `Ngân hàng: **${cfg.bankCode}** — Số tài khoản: **${cfg.bankAccount}**${cfg.bankHolder ? ` — Chủ TK: **${cfg.bankHolder}**` : ""}`,
          `Nội dung chuyển khoản (bắt buộc đúng): **${order.code}**`,
          order.expiresAt ? `⏰ Hạn thanh toán: **${formatVnDateTime(order.expiresAt)}**` : "",
          "Hàng tự giao vào DM ngay khi tiền về được xác nhận.",
        ].filter(Boolean).join("\n"),
      );
    if (qr) emb.setImage(qr);
    await textChannel.send({ embeds: [emb] });
    await replyEphemeralSafe(interaction, "Đã gửi thông tin chuyển khoản vào ticket này.", SCOPE);
    return;
  }

  if (method === "BNTPAY") {
    await interaction.deferReply({ ephemeral: true }).catch(() => {});
    const secrets = await getBntPaySecrets(db);
    if (!bntpayReady(cfg) || !secrets) {
      await interaction.editReply({ content: "Cổng USDT chưa sẵn sàng — thử QR ngân hàng hoặc chờ shop cấu hình." }).catch(() => {});
      return;
    }
    const amountUsdt = usdtAmountFor(order.totalVnd, cfg.bntpay.rateVndPerUsdt);
    if (amountUsdt < 1) {
      await interaction.editReply({ content: "Số tiền đơn nhỏ hơn mức tối thiểu 1 USDT của cổng — chọn QR ngân hàng nhé." }).catch(() => {});
      return;
    }
    let created;
    try {
      created = await bntPayCreateOrder(
        { apiUrl: cfg.bntpay.apiUrl, apiKey: secrets.apiKey, webhookSecret: secrets.webhookSecret },
        {
          externalOrderId: order.code,
          amountUsdt,
          network: cfg.bntpay.defaultNetwork,
          expiredMinutes: bntPayExpiryMinutes(cfg.sessionMinutes),
          orderDesc: `Puni Store ${order.code}`,
        },
      );
    } catch (e) {
      // Lỗi cổng KHÔNG huỷ đơn — khách thử lại hoặc chọn cổng khác.
      logError(SCOPE, `Tạo đơn BNT Pay cho ${order.code} lỗi`, e);
      const msg = e instanceof BntPayError ? e.message : "Cổng USDT đang lỗi, thử lại sau ít phút.";
      await interaction.editReply({ content: `Chưa tạo được yêu cầu thanh toán USDT: ${msg}` }).catch(() => {});
      return;
    }
    if (!created.checkoutUrl && !created.paymentAddress) {
      await interaction.editReply({ content: "Cổng USDT không trả về địa chỉ thanh toán — thử lại sau ít phút hoặc chọn QR ngân hàng." }).catch(() => {});
      return;
    }
    await attachOrderPayMeta(db, order.id, {
      orderToken: created.orderToken || null,
      cryptoAmount: created.cryptoAmount ?? String(amountUsdt),
      paymentAddress: created.paymentAddress ?? null,
      network: cfg.bntpay.defaultNetwork,
      checkoutUrl: created.checkoutUrl ?? null,
    });
    await db.order.update({ where: { id: order.id }, data: { payMethod: "BNTPAY" } });
    const exactAmount = created.cryptoAmount ?? String(amountUsdt);
    const qrPayload = bntPayQrPayload(created);
    const qrPng = qrPayload
      ? await renderPaymentQrPng({ payload: qrPayload, amountLabel: `${exactAmount} USDT`, networkLabel: cfg.bntpay.defaultNetwork, orderCode: order.code }).catch(() => null)
      : null;
    const qrName = `qr-thanh-toan-${order.code}.png`;
    const lines = [
      `💎 **Thanh toán USDT — đơn ${order.code}**`,
      `Số USDT cần chuyển (chuyển ĐÚNG số này): **${exactAmount} USDT** (mạng **${cfg.bntpay.defaultNetwork}**)`,
      ...(qrPng ? ["📷 **Quét ảnh QR thanh toán đính kèm** để mở trang thanh toán — ví và đúng số USDT đã có sẵn trên trang. Không quét được thì thanh toán tay theo thông tin dưới đây:"] : []),
      ...(created.paymentAddress ? [`Địa chỉ ví nhận: \`${created.paymentAddress}\``] : []),
      `⏰ Hạn thanh toán: **${formatVnDateTime(created.expiresAt ?? order.expiresAt ?? new Date())}**`,
      "Hàng tự giao vào DM ngay khi cổng xác nhận thanh toán.",
    ].join("\n");
    const emb = new EmbedBuilder().setColor(BRAND_COLOR).setTitle(`Đơn ${order.code} — chờ thanh toán USDT`).setDescription(lines);
    if (qrPng) emb.setImage(`attachment://${qrName}`);
    const row = created.checkoutUrl
      ? new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setLabel("Mở trang thanh toán BNT Pay").setStyle(ButtonStyle.Link).setURL(created.checkoutUrl),
        )
      : null;
    await textChannel.send({
      embeds: [emb],
      files: qrPng ? [new AttachmentBuilder(qrPng, { name: qrName })] : [],
      components: row ? [row] : [],
    });
    await interaction.editReply({ content: "Đã gửi QR + thông tin thanh toán USDT vào ticket này." }).catch(() => {});
    return;
  }

  await replyEphemeralSafe(interaction, "Cách thanh toán không hợp lệ.", SCOPE);
}

async function handlePayCancelButton(interaction: ButtonInteraction, code: string): Promise<void> {
  const db = requirePrisma();
  const order = await loadOwnOrder(interaction, code);
  if (!order) return;
  if (order.status !== "AWAITING_PAYMENT") {
    await replyEphemeralSafe(interaction, `Đơn **${code}** không còn chờ thanh toán nên không huỷ được.`, SCOPE);
    return;
  }
  const canceled = await cancelOrderAndReleaseStock(db, order.id);
  if (!canceled) {
    await replyEphemeralSafe(interaction, `Đơn **${code}** vừa đổi trạng thái — không huỷ được nữa.`, SCOPE);
    return;
  }
  // Gỡ nút khỏi tin đơn + sửa 2 tin hoá đơn sang canceled.
  await interaction.message
    .edit({ components: [], content: `${interaction.message.content}\n🚫 Đơn đã huỷ bởi khách — slot và lượt pick đã hoàn lại.` })
    .catch(() => {});
  const note = `🚫 **Đơn ${order.code} đã huỷ** theo yêu cầu của bạn — kho, slot và lượt pick đã được hoàn lại.`;
  await updateDmInvoiceMessage(interaction.client, order.id, "canceled", note);
  await updateTicketInvoiceMessage(interaction.client, order.id, "canceled", note);
  await replyEphemeralSafe(interaction, `Đã huỷ đơn **${code}**.`, SCOPE);
}

/* ---------------- Dispatcher + poller ---------------- */

/** Route component của Stock Sale. Trả true nếu đã xử lý. */
export async function handleStockInteraction(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
): Promise<boolean> {
  const id = interaction.customId || "";
  try {
    if (interaction.isButton()) {
      if (id.startsWith("stock:pick:")) { await handlePickButton(interaction, id.slice("stock:pick:".length)); return true; }
      if (id.startsWith("stock:quota:")) { await handleQuotaButton(interaction, id.slice("stock:quota:".length)); return true; }
      if (id.startsWith("pay_choose:")) {
        const [, code, method] = id.split(":");
        await handlePayChooseButton(interaction, code, method);
        return true;
      }
      if (id.startsWith("pay_cancel:")) {
        await handlePayCancelButton(interaction, id.slice("pay_cancel:".length));
        return true;
      }
      return false;
    }
    if (interaction.isStringSelectMenu() && id.startsWith("stock:qty:")) {
      await handleQtySelect(interaction, id.slice("stock:qty:".length));
      return true;
    }
    return false;
  } catch (e) {
    logError(SCOPE, `Xử lý component ${id} lỗi`, e);
    await replyEphemeralSafe(interaction, "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.", SCOPE);
    return true;
  }
}

let stockPollerStarted = false;

/** Poller Stock Sale: job tạo ticket + đồng bộ board mỗi 30s. */
export function startStockPoller(client: Client): void {
  if (stockPollerStarted) return;
  stockPollerStarted = true;
  const tick = async () => {
    await processStockTicketJobs(client).catch((e) => logError(SCOPE, "Vòng job ticket lỗi", e));
    await syncStockBoards(client).catch((e) => logError(SCOPE, "Vòng đồng bộ board lỗi", e));
  };
  setTimeout(() => void tick(), 5000);
  setInterval(() => void tick(), 30000);
  log(SCOPE, "Poller Stock Sale đã chạy (job ticket + board mỗi 30s)");
}
