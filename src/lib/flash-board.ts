// BOARD FLASH SALE trên Discord — PHÍA BOT (Tín lệnh 2026-12-05
// 19:36 EST + bắt lỗi 20:50: board là tin COMPONENTS V2 đúng
// khuôn mẫu đăng giá — KHÔNG embed cổ điển): đăng board vào
// kênh, SỬA TẠI CHỖ khi dữ liệu đổi theo vân tay; mỗi sản phẩm
// trong đợt đang chạy có 1 nút — bấm nút = MỞ TICKET MUA HÀNG
// với sản phẩm chọn sẵn (lib/ticket openTicketForUser, trần
// 1 ticket/người như panel) và thẻ sản phẩm kèm giá sale được
// gửi vào kênh ticket cho staff tạo đơn bằng /taodon.
// LUẬT TẬP BOARD (Tín chốt 22:02 EST 2026-12-05): TỐI ĐA 3
// SẢN PHẨM/BOARD — 1 đợt có cả một TẬP board nối tiếp trong
// cùng kênh; poller tạo đủ board theo số sản phẩm, sản phẩm
// rút thì các board dồn lại (board thừa bị XOÁ), đợt kết
// thúc thì khép toàn bộ tập board đúng 1 lần (board đầu ->
// trạng thái kết thúc, các board phụ xoá hẳn).
// Kênh board lấy từ Setting flash_board_channel_id (DB bot) —
// CHƯA cấu hình thì poller bỏ qua vòng + ghi log rõ, không
// hardcode kênh. Giá/lượt trên board đọc từ DB web qua
// lib/web-catalog (fetchFlashBoardData) — CÙNG engine với web:
// hết lượt thì sản phẩm biến khỏi board (giá đã về giá thường).
// Đợt kết thúc/đổi đợt: board của đợt cũ được sửa thành trạng
// thái "Đã kết thúc" (không nút) đúng 1 lần theo vân tay.
// CHỦ BOARD (Tín bắt lỗi 23:33 EST 2026-12-05 "sao lại là puni
// ticket đăng bài"): board BÁN HÀNG phải do BOT BÁN HÀNG đăng —
// poller + handler nút chạy trong tiến trình bot bán hàng
// (src/bot), KHÔNG còn chạy trong bot ticket. State board lưu
// kèm chủ sở hữu (FLASH_BOARD_OWNER_SETTING_KEY): tin do bot
// ticket đăng trước đây bot bán hàng không sửa/xoá được nên
// khi chuyển chủ, state cũ bị bỏ (tin cũ giữ nguyên trên kênh)
// và board mới được đăng lại từ đầu bởi bot bán hàng.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  TextDisplayBuilder,
  type ButtonInteraction,
  type Client,
  type TextChannel,
} from "discord.js";
import {
  FLASH_BOARD_CHANNEL_SETTING_KEY,
  FLASH_BOARD_LAST_SALE_SETTING_KEY,
  FLASH_BOARD_OWNER_SETTING_KEY,
  buildFlashBoardEndedView,
  buildFlashBoardViews,
  flashBoardCountKey,
  flashBoardFingerprint,
  flashBoardHashKey,
  flashBoardLegacyHashKey,
  flashBoardLegacyMessageKey,
  flashBoardMessageKey,
  parseFlashBuyCustomId,
  type FlashBoardView,
} from "./flash-board-core";
import { getConfig } from "./env";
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
  /** User id của bot đang chạy poller (chủ board). Tuỳ chọn để
   *  deps giả cũ vẫn chạy; adapter thật luôn truyền — khi chủ
   *  lưu trong Setting khác với bot hiện tại (chuyển board từ
   *  bot ticket sang bot bán hàng) thì state cũ bị bỏ an toàn
   *  (không sửa/xoá tin của bot khác), board đăng lại từ đầu. */
  getOwnerId?: () => Promise<string | null>;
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
  /** Xoá hẳn 1 tin board (board thừa khi số sản phẩm giảm
   *  hoặc các board phụ khi đợt kết thúc — dồn cho gọn). */
  deleteMessage: (channelId: string, messageId: string) => Promise<void>;
}

export type FlashBoardSyncResult = "unconfigured" | "posted" | "edited" | "unchanged" | "ended" | "idle" | "unreadable";

/** Số board hiện tại đã lưu của 1 đợt (đọc khoá count; thiếu
 *  khoá thì suy từ bản board-đơn cũ: có tin legacy = 1). */
async function storedBoardCount(deps: FlashBoardDeps, saleId: number): Promise<number> {
  const raw = (await deps.getStored(flashBoardCountKey(saleId)))?.trim();
  const n = raw ? Number(raw) : NaN;
  if (Number.isInteger(n) && n >= 0) return n;
  const legacy = (await deps.getStored(flashBoardLegacyMessageKey(saleId)))?.trim();
  return legacy ? 1 : 0;
}

/** ID tin của board thứ `index` (board 0 đọc lùi khoá legacy
 *  của bản board-đơn cũ nếu chưa có khoá theo index). */
async function storedBoardMessageId(
  deps: FlashBoardDeps,
  saleId: number,
  index: number,
): Promise<string | null> {
  const v = (await deps.getStored(flashBoardMessageKey(saleId, index)))?.trim();
  if (v) return v;
  if (index === 0) {
    return (await deps.getStored(flashBoardLegacyMessageKey(saleId)))?.trim() || null;
  }
  return null;
}

/** Vân tay đã lưu của board thứ `index` (board 0 đọc lùi
 *  khoá legacy như trên). */
async function storedBoardHash(
  deps: FlashBoardDeps,
  saleId: number,
  index: number,
): Promise<string | null> {
  const v = await deps.getStored(flashBoardHashKey(saleId, index));
  if (v) return v;
  if (index === 0) return deps.getStored(flashBoardLegacyHashKey(saleId));
  return null;
}

/** Xoá hẳn tin của board thứ `index` (nếu còn trên Discord)
 *  + dọn 2 khoá lưu của board đó. */
async function removeBoardAt(
  deps: FlashBoardDeps,
  channelId: string,
  saleId: number,
  index: number,
): Promise<void> {
  const msgId = await storedBoardMessageId(deps, saleId, index);
  if (msgId) {
    const existing = await deps.fetchMessage(channelId, msgId);
    if (existing) await deps.deleteMessage(channelId, msgId);
  }
  await deps.setStored(flashBoardMessageKey(saleId, index), "");
  await deps.setStored(flashBoardHashKey(saleId, index), "");
}

/** Khép TOÀN BỘ board của 1 đợt đúng 1 lần: board đầu được
 *  sửa thành trạng thái "Đã kết thúc" (không nút), các board
 *  còn lại XOÁ hẳn cho gọn. Vân tay view kết thúc khớp ở
 *  board đầu + không còn board phụ = đã khép, bỏ qua. */
async function closeBoardsForSale(
  deps: FlashBoardDeps,
  channelId: string,
  saleId: number,
): Promise<boolean> {
  const sale = await deps.fetchSaleById(saleId);
  if (!sale) return false;
  const count = await storedBoardCount(deps, saleId);
  const view = buildFlashBoardEndedView(sale);
  const fp = flashBoardFingerprint(view);
  const hashKey0 = flashBoardHashKey(saleId, 0);
  if ((await storedBoardHash(deps, saleId, 0)) === fp && count <= 1) return false;
  const msg0 = await storedBoardMessageId(deps, saleId, 0);
  if (msg0) {
    const existing = await deps.fetchMessage(channelId, msg0);
    if (existing && (await storedBoardHash(deps, saleId, 0)) !== fp) {
      await deps.editMessage(channelId, msg0, view);
    }
  }
  await deps.setStored(hashKey0, fp);
  for (let i = 1; i < count; i++) {
    await removeBoardAt(deps, channelId, saleId, i);
  }
  await deps.setStored(flashBoardCountKey(saleId), "1");
  return true;
}

/** Một vòng đồng bộ board: quản CẢ TẬP board của đợt đang
 *  chạy (tối đa 3 sản phẩm/board) — tạo đủ số board theo số
 *  sản phẩm, sửa tại chỗ board nào có vân tay đổi, XOÁ các
 *  board thừa khi sản phẩm rút (dồn lại cho gọn); khép toàn
 *  bộ board của đợt cũ khi đợt đổi hoặc đã kết thúc. */
export async function syncFlashBoard(deps: FlashBoardDeps): Promise<FlashBoardSyncResult> {
  const channelId = (await deps.getChannelId())?.trim();
  if (!channelId) return "unconfigured";

  // CHUYỂN CHỦ BOARD: state đã lưu thuộc về bot nào thì chỉ bot
  // đó sửa/xoá được các tin board (Discord không cho sửa tin của
  // bot khác). Poller chạy dưới bot KHÁC với chủ đã lưu (board
  // chuyển từ bot ticket sang bot bán hàng theo lệnh Tín 23:33
  // EST 2026-12-05) -> BỎ state cũ mà KHÔNG đụng tới các tin cũ
  // trên kênh (chúng giữ nguyên, không nhân đôi xử lý), rồi
  // vòng này tiếp tục như board chưa từng đăng: đợt đang chạy
  // sẽ được bot mới đăng lại từ đầu.
  const ownerId = deps.getOwnerId ? (await deps.getOwnerId().catch(() => null))?.trim() || null : null;
  if (ownerId) {
    const storedOwner = (await deps.getStored(FLASH_BOARD_OWNER_SETTING_KEY))?.trim() || null;
    if (storedOwner !== ownerId) {
      if (storedOwner) {
        const prevSaleRaw = (await deps.getStored(FLASH_BOARD_LAST_SALE_SETTING_KEY))?.trim();
        const prevSaleId = prevSaleRaw ? Number(prevSaleRaw) : null;
        if (prevSaleId) {
          const prevCount = await storedBoardCount(deps, prevSaleId);
          for (let i = 0; i < prevCount; i++) {
            await deps.setStored(flashBoardMessageKey(prevSaleId, i), "");
            await deps.setStored(flashBoardHashKey(prevSaleId, i), "");
          }
          await deps.setStored(flashBoardLegacyMessageKey(prevSaleId), "");
          await deps.setStored(flashBoardLegacyHashKey(prevSaleId), "");
          await deps.setStored(flashBoardCountKey(prevSaleId), "0");
        }
        await deps.setStored(FLASH_BOARD_LAST_SALE_SETTING_KEY, "");
        warn(
          SCOPE,
          `Board đổi chủ (${storedOwner} -> ${ownerId}): bỏ state board cũ — tin board do bot trước đăng giữ nguyên trên kênh, bot mới sẽ đăng lại board của đợt đang chạy`,
        );
      }
      await deps.setStored(FLASH_BOARD_OWNER_SETTING_KEY, ownerId);
    }
  }

  const data = await deps.fetchData();
  const lastSaleRaw = (await deps.getStored(FLASH_BOARD_LAST_SALE_SETTING_KEY))?.trim();
  const lastSaleId = lastSaleRaw ? Number(lastSaleRaw) : null;

  if (!data) {
    // Không có đợt đang chạy: chỉ khép board cũ khi ĐỌC ĐƯỢC dữ
    // kiện (chắc chắn hết đợt); đọc lỗi -> giữ nguyên board.
    if (!(await deps.dataReadable())) return "unreadable";
    if (lastSaleId) {
      await closeBoardsForSale(deps, channelId, lastSaleId);
      await deps.setStored(FLASH_BOARD_LAST_SALE_SETTING_KEY, "");
      return "ended";
    }
    return "idle";
  }

  if (lastSaleId && lastSaleId !== data.saleId) {
    await closeBoardsForSale(deps, channelId, lastSaleId);
  }

  const views = buildFlashBoardViews(data);
  const prevCount = await storedBoardCount(deps, data.saleId);
  let anyPosted = false;
  let anyChanged = false;
  for (let i = 0; i < views.length; i++) {
    const view = views[i];
    const fp = flashBoardFingerprint(view);
    const msgKey = flashBoardMessageKey(data.saleId, i);
    const hashKey = flashBoardHashKey(data.saleId, i);
    const storedMsgId = await storedBoardMessageId(deps, data.saleId, i);
    if (storedMsgId) {
      const existing = await deps.fetchMessage(channelId, storedMsgId);
      if (existing) {
        if ((await storedBoardHash(deps, data.saleId, i)) === fp) continue;
        await deps.editMessage(channelId, storedMsgId, view);
        await deps.setStored(hashKey, fp);
        anyChanged = true;
        continue;
      }
      // Tin đã bị xoá khỏi Discord -> đăng 1 tin thay thế.
    }
    const sent = await deps.sendMessage(channelId, view);
    await deps.setStored(msgKey, sent.id);
    await deps.setStored(hashKey, fp);
    anyPosted = true;
  }
  // Dồn gọn: số sản phẩm giảm -> số board cần ít hơn -> xoá
  // các board thừa ở cuối tập.
  for (let i = views.length; i < prevCount; i++) {
    await removeBoardAt(deps, channelId, data.saleId, i);
    anyChanged = true;
  }
  await deps.setStored(flashBoardCountKey(data.saleId), String(views.length));
  await deps.setStored(FLASH_BOARD_LAST_SALE_SETTING_KEY, String(data.saleId));
  if (anyPosted) return "posted";
  if (anyChanged) return "edited";
  return "unchanged";
}

/** Lắp tin Components V2 từ view thuần — ĐÚNG khuôn mẫu đăng
 *  giá Tín gửi + 3 chỉnh của Tín 21:00: Container(accent tím
 *  thương hiệu) [ TextDisplay tiêu đề -> thân (khi có) -> từng
 *  sản phẩm 2 TextDisplay (tên + dòng giá khuôn mẫu) — KHÔNG
 *  Section, KHÔNG Thumbnail/ảnh sản phẩm -> ghi chú cắt bớt
 *  (khi có) -> TextDisplay trạng thái/thời gian -> subtext ->
 *  các ActionRow NẰM TRONG container ở cuối (1 nút/sản phẩm,
 *  icon animeahhhhh — Tín chốt 23:20 EST 2026-12-05) ]. Tin chỉ gồm
 *  đúng 1 container. Số component đã được kẹp ở lõi thuần. */
export function buildFlashBoardComponents(
  view: FlashBoardView,
): [ContainerBuilder] {
  const container = new ContainerBuilder().setAccentColor(view.accentColor);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(view.headerText));
  if (view.bodyText) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(view.bodyText));
  }
  for (const p of view.products) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(p.nameText),
      new TextDisplayBuilder().setContent(p.priceText),
    );
  }
  if (view.noteText) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(view.noteText));
  }
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(view.statusText),
    new TextDisplayBuilder().setContent(`-# ${view.footerText}`),
  );
  for (const row of view.buttonRows) {
    container.addActionRowComponents(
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
  }
  return [container];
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
    getOwnerId: async () => client.user?.id ?? null,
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
    deleteMessage: async (channelId, messageId) => {
      const channel = await fetchChannel(channelId);
      await channel.messages.delete(messageId).catch((e) => {
        // 10008 = tin đã bị xoá trước đó -> coi như đã dọn xong.
        if ((e as { code?: number })?.code !== 10008) throw e;
      });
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

  // Handler này chạy ở BOT BÁN HÀNG (bot đăng board) nhưng kênh
  // ticket mở ra vẫn phải cho BOT TICKET thấy để nó chạy nút
  // Đóng/AI/thông báo thanh toán trong kênh — cùng mẫu job bảo
  // hành/tuyển dụng: cấp thêm overwrite cho bot ticket theo
  // client id đã cấu hình.
  const ticketBotId = getConfig().ticketClientId;
  const result = await openTicketForUser({
    guild: interaction.guild,
    cfg,
    openerId: interaction.user.id,
    openerTag: interaction.user.tag,
    botUserId: interaction.client.user.id,
    extraBotUserIds: ticketBotId && ticketBotId !== interaction.client.user.id ? [ticketBotId] : [],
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
