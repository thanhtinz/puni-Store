// BOARD FLASH SALE trên Discord — PHÍA BOT (Tín lệnh 2026-12-05
// 19:36 EST + bắt lỗi 20:50: board là tin COMPONENTS V2 đúng
// khuôn mẫu đăng giá — KHÔNG embed cổ điển): đăng 1 tin vào
// kênh, SỬA TẠI CHỖ khi dữ liệu đổi theo vân tay; mỗi sản phẩm
// trong đợt đang chạy có 1 nút — bấm nút = MỞ TICKET MUA HÀNG
// với sản phẩm chọn sẵn (lib/ticket openTicketForUser, trần
// 1 ticket/người như panel) và thẻ sản phẩm kèm giá sale được
// gửi vào kênh ticket cho staff tạo đơn bằng /taodon.
// Kênh board lấy từ Setting flash_board_channel_id (DB bot) —
// CHƯA cấu hình thì poller bỏ qua vòng + ghi log rõ, không
// hardcode kênh. Giá/lượt trên board đọc từ DB web qua
// lib/web-catalog (fetchFlashBoardData) — CÙNG engine với web:
// hết lượt thì sản phẩm biến khỏi board (giá đã về giá thường).
// Đợt kết thúc/đổi đợt: board của đợt cũ được sửa thành trạng
// thái "Đã kết thúc" (không nút) đúng 1 lần theo vân tay.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
  type ButtonInteraction,
  type Client,
  type TextChannel,
} from "discord.js";
import {
  FLASH_BOARD_CHANNEL_SETTING_KEY,
  FLASH_BOARD_LAST_SALE_SETTING_KEY,
  buildFlashBoardEndedView,
  buildFlashBoardView,
  flashBoardFingerprint,
  flashBoardHashKey,
  flashBoardMessageKey,
  parseFlashBuyCustomId,
  type FlashBoardView,
} from "./flash-board-core";
import { formatVnd } from "./format";
import { replyEphemeralSafe } from "./interaction";
import { error as logError, log, warn } from "./logger";
import { getSetting, setSetting } from "./settings";
import { getTicketConfig, openTicketForUser } from "./ticket";
import { categoryByKey } from "./ticket-core";
import {
  fetchFlashBoardData,
  fetchFlashProductCard,
  fetchFlashSaleById,
  webCatalogReadable,
  type FlashBoardData,
} from "./web-catalog";

const SCOPE = "flash-board";

/** Nhịp poller board Flash Sale: 60 giây (lượt sale đổi theo đơn
 *  nên board cần tươi hơn BXH; chỉ sửa tin khi vân tay đổi). */
export const FLASH_BOARD_POLL_MS = 60_000;

export interface FlashBoardDeps {
  getChannelId: () => Promise<string | null>;
  /** Dữ kiện đợt đang chạy; null = không có đợt (hoặc đọc lỗi —
   *  tầng đọc đã nuốt lỗi, board giữ nguyên, không khép oan). */
  fetchData: () => Promise<FlashBoardData | null>;
  /** Thông tin 1 đợt theo id (cho trạng thái kết thúc). */
  fetchSaleById: (saleId: number) => Promise<{
    id: number;
    name: string;
    percent: number;
    startsAt: Date;
    endsAt: Date;
  } | null>;
  /** Phân biệt "không có đợt đang chạy" (đợt cũ phải khép) với
   *  "chưa đọc được" (giữ nguyên board): tầng đọc trả cờ này. */
  dataReadable: () => Promise<boolean>;
  getStored: (key: string) => Promise<string | null>;
  setStored: (key: string, value: string) => Promise<void>;
  fetchMessage: (channelId: string, messageId: string) => Promise<{ id: string } | null>;
  editMessage: (channelId: string, messageId: string, view: FlashBoardView) => Promise<void>;
  sendMessage: (channelId: string, view: FlashBoardView) => Promise<{ id: string }>;
}

export type FlashBoardSyncResult = "unconfigured" | "posted" | "edited" | "unchanged" | "ended" | "idle" | "unreadable";

/** Khép board của 1 đợt: sửa tin đã lưu thành trạng thái kết
 *  thúc đúng 1 lần (vân tay của view kết thúc khớp thì bỏ qua). */
async function closeBoardForSale(
  deps: FlashBoardDeps,
  channelId: string,
  saleId: number,
): Promise<boolean> {
  const sale = await deps.fetchSaleById(saleId);
  if (!sale) return false;
  const view = buildFlashBoardEndedView(sale);
  const fp = flashBoardFingerprint(view);
  const hashKey = flashBoardHashKey(saleId);
  if ((await deps.getStored(hashKey)) === fp) return false;
  const msgId = (await deps.getStored(flashBoardMessageKey(saleId)))?.trim() || null;
  if (msgId) {
    const existing = await deps.fetchMessage(channelId, msgId);
    if (existing) await deps.editMessage(channelId, msgId, view);
  }
  await deps.setStored(hashKey, fp);
  return true;
}

/** Một vòng đồng bộ board: đăng/sửa board của đợt đang chạy theo
 *  vân tay; khép board đợt cũ khi đợt đổi hoặc đã kết thúc. */
export async function syncFlashBoard(deps: FlashBoardDeps): Promise<FlashBoardSyncResult> {
  const channelId = (await deps.getChannelId())?.trim();
  if (!channelId) return "unconfigured";

  const data = await deps.fetchData();
  const lastSaleRaw = (await deps.getStored(FLASH_BOARD_LAST_SALE_SETTING_KEY))?.trim();
  const lastSaleId = lastSaleRaw ? Number(lastSaleRaw) : null;

  if (!data) {
    // Không có đợt đang chạy: chỉ khép board cũ khi ĐỌC ĐƯỢC dữ
    // kiện (chắc chắn hết đợt); đọc lỗi -> giữ nguyên board.
    if (!(await deps.dataReadable())) return "unreadable";
    if (lastSaleId) {
      await closeBoardForSale(deps, channelId, lastSaleId);
      await deps.setStored(FLASH_BOARD_LAST_SALE_SETTING_KEY, "");
      return "ended";
    }
    return "idle";
  }

  if (lastSaleId && lastSaleId !== data.saleId) {
    await closeBoardForSale(deps, channelId, lastSaleId);
  }

  const view = buildFlashBoardView(data);
  const fp = flashBoardFingerprint(view);
  const msgKey = flashBoardMessageKey(data.saleId);
  const hashKey = flashBoardHashKey(data.saleId);
  const storedMsgId = (await deps.getStored(msgKey))?.trim() || null;
  const storedFp = await deps.getStored(hashKey);

  if (storedMsgId) {
    const existing = await deps.fetchMessage(channelId, storedMsgId);
    if (existing) {
      if (storedFp === fp) {
        await deps.setStored(FLASH_BOARD_LAST_SALE_SETTING_KEY, String(data.saleId));
        return "unchanged";
      }
      await deps.editMessage(channelId, storedMsgId, view);
      await deps.setStored(hashKey, fp);
      await deps.setStored(FLASH_BOARD_LAST_SALE_SETTING_KEY, String(data.saleId));
      return "edited";
    }
    // Tin đã bị xoá khỏi Discord -> đăng 1 tin thay thế.
  }

  const sent = await deps.sendMessage(channelId, view);
  await deps.setStored(msgKey, sent.id);
  await deps.setStored(hashKey, fp);
  await deps.setStored(FLASH_BOARD_LAST_SALE_SETTING_KEY, String(data.saleId));
  return "posted";
}

/** Lắp tin Components V2 từ view thuần — ĐÚNG khuôn mẫu đăng
 *  giá Tín gửi (xem buildPricePostComponents): Container(accent
 *  tím thương hiệu) [ TextDisplay tiêu đề -> thân (khi có) ->
 *  từng Section sản phẩm (TextDisplay tên + TextDisplay giá,
 *  thumbnail = ICON sản phẩm; thiếu icon -> 2 TextDisplay
 *  thường) -> ghi chú cắt bớt (khi có) -> TextDisplay trạng
 *  thái/thời gian -> subtext cuối container ] + các ActionRow
 *  NGOÀI container (1 nút/sản phẩm, icon giỏ hàng như nút "Mua
 *  Hàng" của mẫu). Số component đã được kẹp ở lõi thuần. */
export function buildFlashBoardComponents(
  view: FlashBoardView,
): [ContainerBuilder, ...ActionRowBuilder<ButtonBuilder>[]] {
  const container = new ContainerBuilder().setAccentColor(view.accentColor);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(view.headerText));
  if (view.bodyText) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(view.bodyText));
  }
  for (const p of view.products) {
    if (p.iconUrl) {
      container.addSectionComponents(
        new SectionBuilder()
          .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(p.nameText),
            new TextDisplayBuilder().setContent(p.priceText),
          )
          .setThumbnailAccessory(new ThumbnailBuilder().setURL(p.iconUrl)),
      );
    } else {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(p.nameText),
        new TextDisplayBuilder().setContent(p.priceText),
      );
    }
  }
  if (view.noteText) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(view.noteText));
  }
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(view.statusText),
    new TextDisplayBuilder().setContent(`-# ${view.footerText}`),
  );
  const rows = view.buttonRows.map((row) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      row.map((b) =>
        new ButtonBuilder()
          .setCustomId(b.customId)
          .setLabel(b.label)
          .setEmoji(b.emoji)
          .setStyle(ButtonStyle.Success),
      ),
    ),
  );
  return [container, ...rows];
}

/** Adapter discord.js thật cho deps ở trên. */
function discordDeps(client: Client): FlashBoardDeps {
  const fetchChannel = async (channelId: string): Promise<TextChannel> => {
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || channel.isDMBased()) {
      throw new Error(`Kênh board Flash Sale ${channelId} không hợp lệ hoặc bot không xem được`);
    }
    return channel as TextChannel;
  };
  return {
    getChannelId: async () => {
      try {
        return await getSetting(FLASH_BOARD_CHANNEL_SETTING_KEY);
      } catch {
        return null;
      }
    },
    fetchData: async () => fetchFlashBoardData().catch(() => null),
    fetchSaleById: async (saleId) => fetchFlashSaleById(saleId).catch(() => null),
    dataReadable: async () => webCatalogReadable().catch(() => false),
    getStored: async (key) => {
      try {
        return await getSetting(key);
      } catch {
        return null;
      }
    },
    setStored: async (key, value) => {
      await setSetting(key, value);
    },
    fetchMessage: async (channelId, messageId) => {
      const channel = await fetchChannel(channelId);
      try {
        const msg = await channel.messages.fetch(messageId);
        return { id: msg.id };
      } catch (e) {
        if ((e as { code?: number })?.code === 10008) return null;
        throw e;
      }
    },
    editMessage: async (channelId, messageId, view) => {
      const channel = await fetchChannel(channelId);
      // embeds: [] — dọn embed cổ điển của board bản cũ nếu tin
      // được sửa là tin đăng từ trước đợt V2.
      await channel.messages.edit(messageId, {
        components: buildFlashBoardComponents(view),
        flags: MessageFlags.IsComponentsV2,
        embeds: [],
        allowedMentions: { parse: [] },
      });
    },
    sendMessage: async (channelId, view) => {
      const channel = await fetchChannel(channelId);
      const sent = await channel.send({
        components: buildFlashBoardComponents(view),
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] },
      });
      return { id: sent.id };
    },
  };
}

let flashBoardBusy = false;

export async function runFlashBoardSync(client: Client): Promise<void> {
  if (flashBoardBusy) return;
  flashBoardBusy = true;
  try {
    const result = await syncFlashBoard(discordDeps(client));
    if (result === "unconfigured") {
      warn(SCOPE, `Chưa cấu hình kênh board Flash Sale (Setting ${FLASH_BOARD_CHANNEL_SETTING_KEY}) — bỏ qua vòng này`);
    } else if (result === "posted") {
      log(SCOPE, "Đã đăng board Flash Sale mới vào kênh board");
    } else if (result === "edited") {
      log(SCOPE, "Đã sửa board Flash Sale (dữ liệu đợt/lượt thay đổi)");
    } else if (result === "ended") {
      log(SCOPE, "Đợt Flash Sale đã kết thúc — board đã khép lại");
    }
  } catch (e) {
    logError(SCOPE, "Đồng bộ board Flash Sale lỗi", e);
  } finally {
    flashBoardBusy = false;
  }
}

let flashBoardPollerStarted = false;

export function startFlashBoardPoller(client: Client): void {
  if (flashBoardPollerStarted) return;
  flashBoardPollerStarted = true;
  const tick = async () => {
    await runFlashBoardSync(client).catch((e) => logError(SCOPE, "Vòng đồng bộ board Flash Sale lỗi", e));
  };
  setTimeout(() => void tick(), 15_000);
  setInterval(() => void tick(), FLASH_BOARD_POLL_MS);
  log(SCOPE, "Poller board Flash Sale đã chạy (đồng bộ mỗi 60 giây, chỉ sửa khi dữ liệu đổi)");
}

// ---------- Nút bấm sản phẩm trên board -> mở ticket Mua hàng ----------

/** Thẻ sản phẩm gửi vào kênh ticket: tên + các gói kèm giá sale
 *  (đọc tươi từ DB web lúc bấm) + ghi chú cho staff tạo đơn. */
export function buildFlashProductCardEmbed(productId: number): Promise<EmbedBuilder | null> {
  return fetchFlashProductCard(productId).then((card) => {
    if (!card) return null;
    const lines: string[] = [];
    if (card.saleName && card.percent > 0) {
      lines.push(`⚡ Đang áp **Flash Sale — ${card.saleName}** (giảm ${card.percent}%)`);
      if (card.remaining != null) lines.push(`Lượt sale còn lại: **${card.remaining}**`);
      lines.push("");
    }
    if (card.variants.length) {
      lines.push("**Các gói đang bán:**");
      for (const v of card.variants.slice(0, 15)) {
        lines.push(
          v.salePrice < v.basePrice
            ? `• ${v.name}: ~~${formatVnd(v.basePrice)}~~ → **${formatVnd(v.salePrice)}**`
            : `• ${v.name}: **${formatVnd(v.basePrice)}**`,
        );
      }
    } else {
      lines.push("Sản phẩm hiện chưa có gói đang bán — nhân viên sẽ tư vấn thêm trong ticket này.");
    }
    lines.push("");
    lines.push("Khách bấm mua sản phẩm này từ board Flash Sale. Bạn cho shop biết gói muốn mua nhé — nhân viên sẽ tạo đơn ngay trong ticket này.");
    return new EmbedBuilder()
      .setColor(0x7c5cff)
      .setTitle(`🛒 ${card.name}`.slice(0, 250))
      .setDescription(lines.join("\n").slice(0, 4000));
  });
}

/** Handler nút flash:buy:<productId> trên board: mở ticket Mua
 *  hàng (category "muahang") chọn sẵn sản phẩm — qua lõi mở
 *  ticket dùng chung với panel (trần 1 ticket/người: đã có
 *  ticket thì thẻ sản phẩm được gửi thêm vào ticket cũ). */
export async function handleFlashBoardButton(interaction: ButtonInteraction): Promise<boolean> {
  const productId = parseFlashBuyCustomId(interaction.customId);
  if (productId == null) return false;
  if (!interaction.inGuild() || !interaction.guild) {
    await replyEphemeralSafe(interaction, "Nút này chỉ dùng được trong server.", SCOPE);
    return true;
  }
  await interaction.deferReply({ ephemeral: true }).catch(() => {});
  const respond = async (content: string) => {
    await interaction.editReply({ content }).catch(() => {});
  };

  const cfg = await getTicketConfig(interaction.guildId);
  if (!cfg) {
    await respond("⚠️ Ticket chưa được cấu hình cho server này — báo admin giúp nhé.");
    return true;
  }
  const category = categoryByKey("muahang");
  if (!category) {
    await respond("⚠️ Loại ticket Mua hàng chưa sẵn sàng — báo admin giúp nhé.");
    return true;
  }
  const card = await buildFlashProductCardEmbed(productId).catch(() => null);
  if (!card) {
    await respond("⚠️ Sản phẩm này hiện không còn bán — chọn sản phẩm khác trên board giúp shop nhé.");
    return true;
  }

  const result = await openTicketForUser({
    guild: interaction.guild,
    cfg,
    openerId: interaction.user.id,
    openerTag: interaction.user.tag,
    botUserId: interaction.client.user.id,
    category,
    onChannel: async (channel) => {
      await channel.send({ embeds: [card], allowedMentions: { parse: [] } });
    },
  });
  if (result.status === "opened") {
    await respond(`Đã mở ticket mua hàng cho bạn: <#${result.channelId}> — thông tin sản phẩm đã được gửi vào ticket, bạn vào đó trao đổi với nhân viên nhé.`);
  } else if (result.status === "existing" && result.channelId) {
    await respond(`Bạn đang có ticket đang mở: <#${result.channelId}> — mình đã gửi thêm thông tin sản phẩm vào ticket đó nhé.`);
  } else {
    await respond(result.message);
  }
  return true;
}
