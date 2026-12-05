/**
 * BOT DISCORD BÁN HÀNG — tiến trình riêng (systemd bntshop-bot),
 * cùng codebase + database với web. Khởi động lại web không rớt bot
 * và ngược lại. Bot chỉ xin các intent cần thiết, KHÔNG dùng quyền
 * Administrator cho chính nó.
 *
 * Luồng: /taodon (role admin) -> chọn gói (+ điền trường tuỳ chỉnh
 * nếu gói có) -> tạo ĐƠN THẬT (lib/discord-shop) + phiên thanh toán
 * trực tiếp -> embed thanh toán DM cho khách (QR SePay / USDT BNT
 * Pay, nút nhập mã giảm giá / đổi cổng / huỷ) + thẻ đơn ở kênh quản
 * lý. Webhook tiền thật chạy ở phía web (settle); bot theo dõi DB:
 * phiên EXECUTED -> kích hoạt đơn (lib đã làm) -> báo khách; đơn
 * DELIVERED -> DM nội dung giao; quá hạn -> tự huỷ.
 */
import { readFileSync, existsSync } from "fs";

// Tự nạp .env khi chạy ngoài Next (systemd có EnvironmentFile riêng,
// nhưng nạp tại đây giúp chạy tay ở mọi môi trường).
if (!process.env.DATABASE_URL && existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

import {
  Client, GatewayIntentBits, REST, Routes, EmbedBuilder, ActionRowBuilder,
  StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, ModalBuilder,
  TextInputBuilder, TextInputStyle, PermissionFlagsBits, Events, AttachmentBuilder, Partials, ChannelType,
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags,
  type ChatInputCommandInteraction, type AutocompleteInteraction,
} from "discord.js";
import path from "path";
import { prisma } from "../src/lib/db";
import { getSettings, setSetting, enableSettingsCache } from "../src/lib/settings";
import { moduleOn } from "../src/lib/modules";
import { availableDiscordMethods, type DirectMethodId } from "../src/lib/purchase";
import {
  createDiscordOrder, createDiscordPendingOrder, applyDiscordPromo, switchDiscordMethod, cancelDiscordOrder,
  activateSettledDiscordOrders, expireDiscordOrders, discordMetaOf, saveDiscordMeta,
  createDiscordVouch, getOrCreateDiscordUser,
} from "../src/lib/discord-shop";
import { chooseDiscordGateway, discordGatewaysAvailable, PAY_GATEWAY_LABEL, type PayGateway } from "../src/lib/discord-pay-choice";
import { buildDiscordProfileEmbed } from "../src/lib/discord-profile";
import { buildInvoiceDataForOrder, invoiceEmbedData } from "../src/lib/invoice-send";
import { renderSuccessInvoice, type InvoiceStatus } from "../src/lib/invoice-success";
import {
  invoiceStatusForOrder, buildStatusInvoiceInput, claimInvoiceSurface,
  releaseInvoiceSurface, saveInvoiceSurfaceMsg, ticketChannelIdForOrder,
  invoiceSurfaceState, planInvoiceSync, type InvoiceSurface,
} from "../src/lib/invoice-status";
import { createChannelCode, updateChannelCode, deleteChannelCode, listChannelCodes } from "../src/lib/channel-promo";
import { getSpendBoard, getSpendPosition, boardTitle, updatedAgoLabel, type BoardPeriod } from "../src/lib/spend-board";
import { discordMoneyText, formatVnd } from "../src/lib/discord-money";
import { statConfigOf, getShopStats, statChannelNames, vnNowMinutes, parseHm, formatHm12, isOpenNow, STAT_CHANNEL_KEYS, type StatConfig } from "../src/lib/discord-stats";
import { handleAdminCommandInteraction } from "../src/lib/discord-activity";
import {
  REACTIONS as REACTION_DEFS, REACTION_NAMES, normalizeReactionPrefix, parseReactionCommand,
  reactionKind, reactionText, reactionCooldownRemaining, markReactionUsed, fetchReactionGif,
  BOT_SHORT_NAME,
} from "../src/lib/discord-reactions";
import {
  parseMentionChat, answerMentionChat, buildShopChatContext, chatAiConfigFromSettings,
  parseReplyChatTrigger, collectBoardMessageIds,
} from "../src/lib/discord-chat";
import {
  loadArEngineData, pickAutoresponder, buildArPayload, arRegexBroken, arRowToConfig,
  getArUserStats, getArTotalSent, recordArTrigger, arSelectGate, ArInflightTracker,
  enqueueArPending, getArPendingGateStats, mergeArPendingStats, runArPendingSweep,
  type ArConfig, type ArEngineData, type ArPendingClaim,
} from "../src/lib/autoresponder";

import {
  GIVEAWAY_EMOJI_ID, GIVEAWAY_LEGACY_EMOJI, giveawayEmojiMatches,
  parseGiveawayDuration, pickWinners, giveawayWinnersOf,
  createGiveawayRecord, getGiveawayById, getGiveawayByMessageId, listGiveaways,
  dueGiveaways, finishGiveaway, appendGiveawayWinners, updateGiveaway, deleteGiveaway,
  banFromGiveaways, unbanFromGiveaways, listGiveawayBans, bannedIdSet, isBannedFromGiveaways,
  buildGiveawayEmbedData, buildGiveawayCongratsContent,
  parseGiveawayPrefixCommand, giveawayPrefixUsage, deliverGiveawayCreateConfirm,
  giveawayEntryReactions, fetchReactionUserIds,
} from "../src/lib/discord-giveaway";
import { runDueModRequests, type ModChannelHandle, type ModClientAdapter } from "../src/lib/discord-mod-requests";
import { syncBoardMessage, type BoardChannelLike, type BoardMessageLike } from "../src/lib/discord-board";
import { serverNameFor, SERVER_NAME_FALLBACK } from "../src/lib/discord-server-name";
import {
  createTicketRecord, attachTicketChannel, logTicketEvent,
  renderChannelName, parseIdList, getOrCreateGuildConfig,
} from "../src/lib/tickets";
import { writeAudit } from "../src/lib/audit";
import { parseBoardTpl, boardTplHash, applyBoardTpl, BOARD_CAPS, type BoardTpl } from "../src/lib/discord-board-tpl";
import { getDiscordRankInfo, getDiscordLeaderboard, getDiscordRankPosition, allRankRoleIds, parseDiscordRankTiers, DISCORD_SPEND_STATUSES, type DiscordRankTier } from "../src/lib/discord-rank";
import { RaidGuard } from "../src/lib/discord-mod";
import { buildCatalogGroups, buildCollectionGroups, catalogPage, getCatalogProduct, searchCatalogProducts, stockInfoForProduct, enableCatalogCache } from "../src/lib/discord-catalog";
import { setDefaultAutoSelectFamily } from "node:net";

// BẮT BUỘC trên VPS này: route IPv6 hỏng, mà cơ chế tự chọn họ địa chỉ
// (Happy Eyeballs) mặc định của Node 24 làm MỌI kết nối theo hostname
// treo/timeout dù IPv4 chạy tốt (đã kiểm chứng 2026-11-16 với bot
// Telegram — cùng một lớp lỗi sẽ cắn bot Discord khi đăng nhập). Tắt
// trước mọi kết nối mạng.
setDefaultAutoSelectFamily(false);

const STATUS_LABEL: Record<string, string> = {
  AWAITING_PAYMENT: "Chờ thanh toán",
  PENDING: "Đang xử lý / chờ giao",
  PAID: "Đã thanh toán — chờ giao tay",
  DELIVERED: "Đã giao",
  COMPLETED: "Hoàn thành",
  WARRANTY: "Đang bảo hành",
  CANCELED: "Đã huỷ",
  REFUNDED: "Đã hoàn tiền",
};
const BRAND = 0x3866cc;

/** Hiển thị tiền trong bot Discord (luật Tín 2026-11-20, siết cứng
 * 2026-11-28: bot KHÔNG hiện "$"/"USD" nữa). GĐ3: tiền lõi ĐÃ LÀ VNĐ
 * nguyên — dcVnd() chỉ định dạng qua lib/discord-money, không quy đổi.
 * dcSettings là snapshot cấu hình mới nhất — poller cập nhật mỗi vòng
 * (~20s) cho các hàm dựng embed đồng bộ khác. */
let dcSettings: Record<string, string> = {};
function dcVnd(vndAmount: number): string {
  return discordMoneyText(vndAmount);
}

let client: Client | null = null;
let startedAt: Date | null = null;
let bootNonce = "";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function writeStatus(patch: Record<string, any>) {
  const s = await getSettings().catch(() => null as any);
  let cur: any = {};
  try { cur = s?.discord_bot_status_json ? JSON.parse(s.discord_bot_status_json) : {}; } catch { cur = {}; }
  await setSetting("discord_bot_status_json", JSON.stringify({ ...cur, ...patch, at: new Date().toISOString() })).catch(() => {});
}

function hasRole(interaction: any, roleId: string): boolean {
  if (!roleId) return false;
  const roles = interaction.member?.roles;
  if (!roles) return false;
  if (Array.isArray(roles)) return roles.includes(roleId);
  return !!roles.cache?.has?.(roleId);
}
async function isBotAdmin(interaction: any): Promise<boolean> {
  const s = await getSettings();
  if (s.discord_role_admin && hasRole(interaction, s.discord_role_admin)) return true;
  if (!s.discord_role_admin) {
    // Chưa cấu hình role: chỉ chủ server / người có quyền Administrator mới dùng được lệnh quản trị.
    return !!interaction.memberPermissions?.has?.(PermissionFlagsBits.Administrator);
  }
  return false;
}

async function isBotMod(interaction: any): Promise<boolean> {
  if (await isBotAdmin(interaction)) return true;
  const s = await getSettings();
  if (s.discord_role_mod) return hasRole(interaction, s.discord_role_mod);
  return false;
}

async function postModLog(title: string, description: string, mentionAdmin = false) {
  if (!client) return;
  const s = await getSettings();
  if (!s.discord_ch_modlog) return;
  try {
    const ch: any = await client.channels.fetch(s.discord_ch_modlog);
    if (!ch?.send) return;
    await ch.send({
      content: mentionAdmin && s.discord_role_admin ? `<@&${s.discord_role_admin}>` : undefined,
      embeds: [new EmbedBuilder().setColor(BRAND).setTitle(title).setDescription(description.slice(0, 3500)).setTimestamp(new Date())],
    });
  } catch { /* kênh log lỗi không được làm sập lệnh chính */ }
}

/* ---------------- Banner kèm embed (Tín gửi 2026-11-19) ----------------
 * Mỗi bề mặt có banner riêng trong bot/assets/: giveaway,
 * mã giảm giá, feedback, perks (rank/BXH). Embed gắn ảnh
 * bằng attachment:// nên không phụ thuộc hosting ngoài; thiếu file
 * thì bỏ banner, embed vẫn gửi bình thường. */
const BANNER_FILES = {
  giveaway: "giveaway.jpg",
  maGiamGia: "ma-giam-gia.jpg",
  feedback: "feedback.jpg",
  perks: "perks.jpg",
} as const;

function bannerAttachment(file: string): AttachmentBuilder | null {
  const candidates = [path.join(process.cwd(), "bot", "assets", file), path.join(process.cwd(), "assets", file)];
  const found = candidates.find((p) => existsSync(p));
  if (!found) return null;
  return new AttachmentBuilder(found, { name: file });
}

/** Gắn banner vào embed + trả phần files cần đi kèm payload. */
function withBanner(embed: EmbedBuilder, file: string): { embed: EmbedBuilder; files: AttachmentBuilder[] } {
  const att = bannerAttachment(file);
  if (!att) return { embed, files: [] };
  embed.setImage(`attachment://${file}`);
  return { embed, files: [att] };
}

/** Gửi một payload vào kênh theo ID — dùng cho các kênh công khai
 *  cấu hình trong admin (vouch / giao hàng / rank). Chưa cấu hình
 *  kênh hoặc kênh lỗi đều trả false lặng lẽ, không bao giờ làm hỏng
 *  luồng chính. */
async function sendToChannel(channelId: string, payload: { embeds?: EmbedBuilder[]; content?: string; files?: AttachmentBuilder[] }): Promise<boolean> {
  if (!client || !channelId) return false;
  try {
    const ch: any = await client.channels.fetch(channelId);
    if (!ch?.send) return false;
    await ch.send(payload);
    return true;
  } catch { return false; }
}

/** Câu chữ đi kèm ảnh hoá đơn theo trạng thái (DM cho khách). */
const INVOICE_IMG_TEXT: Record<InvoiceStatus, string> = {
  awaiting: "đang chờ thanh toán",
  processing: "thanh toán đang được xử lý",
  failed: "thanh toán thất bại",
  success: "đã thanh toán thành công",
  canceled: "đã huỷ",
  refunded: "đã hoàn tiền",
};

/**
 * ẢNH HOÁ ĐƠN THEO TRẠNG THÁI (Tín chốt 2026-11-29, đính chính
 * 13:31 EST — mô hình SỬA TIN CŨ): mỗi đơn có ĐÚNG 1 tin ảnh hoá
 * đơn ở kênh ticket của đơn (nếu đơn có ticket) + 1 tin ở DM
 * khách. Đơn mới -> đăng 2 tin đó với ảnh trạng thái hiện tại;
 * mỗi lần đơn đổi trạng thái thật -> SỬA chính 2 tin đã lưu sang
 * ảnh mới (renderer lib/invoice-success, ánh xạ ở
 * lib/invoice-status), TUYỆT ĐỐI không đăng tin mới; tin đã lưu
 * bị xoá khỏi Discord (Unknown Message 10008) -> đăng tin thay
 * thế + cập nhật messageId. Lưu lại trạng thái/webhook bắn lại
 * -> plan "skip", im lặng. Claim CAS theo (đơn + bề mặt + lần
 * chuyển) trong lib; sửa/đăng hỏng thì nhả claim để lượt sau thử
 * lại. Toàn bộ fail-soft: lỗi chỉ ghi log, không bao giờ làm hỏng
 * luồng đổi trạng thái của đơn. Chỉ xử lý lần chuyển còn TƯƠI
 * (<= 2 giờ như các sweep khác) để đơn cũ không bị sửa dồn.
 */
async function syncOrderInvoiceImages(order: any): Promise<void> {
  try {
    if (!client?.isReady() || !order || order.source !== "DISCORD" || !order.discordUserId) return;
    if (Date.now() - new Date(order.updatedAt).getTime() > 2 * 3600 * 1000) return;
    const pp = order.purchasePaymentId
      ? await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId }, select: { status: true } })
      : null;
    const desired = invoiceStatusForOrder(order, pp?.status);
    if (!desired) return;
    const meta = discordMetaOf(order);
    const channelId = await ticketChannelIdForOrder(order).catch(() => null);
    const ticketPlan = channelId ? planInvoiceSync(meta, "ticket", desired) : "skip";
    const dmPlan = planInvoiceSync(meta, "dm", desired);
    if (ticketPlan === "skip" && dmPlan === "skip") return;
    const input = await buildStatusInvoiceInput(order, desired).catch(() => null);
    if (!input) return;
    // Tên shop trên ảnh = tên SERVER động (lệnh Tín 2026-11-29
    // 18:53) — renderer không còn dùng tên cứng "Puni Store".
    input.shopName = await serverNameFor(null, client);
    const buf = await renderSuccessInvoice(input).catch((e) => {
      console.error("[bot] invoice-img render", order.code, desired, e);
      return null;
    });
    if (!buf) return;
    const fileName = `hoa-don-${input.orderCode}.png`;
    if (ticketPlan !== "skip" && channelId) {
      await syncInvoiceSurface(order, "ticket", desired, meta, { channelId, buf, fileName })
        .catch((e) => console.error("[bot] invoice-img ticket", order.code, e));
    }
    if (dmPlan !== "skip") {
      await syncInvoiceSurface(order, "dm", desired, meta, { buf, fileName })
        .catch((e) => console.error("[bot] invoice-img dm", order.code, e));
    }
  } catch (e) { console.error("[bot] invoice-img", order?.code, e); }
}

/** Đồng bộ MỘT bề mặt (ticket | DM) về trạng thái ảnh mong muốn:
 *  claim lần chuyển -> sửa tin đã lưu (hoặc đăng mới/thay thế) ->
 *  lưu messageId mới nếu có. Mọi lỗi đều nhả claim + ghi log. */
async function syncInvoiceSurface(
  order: any,
  surface: InvoiceSurface,
  desired: InvoiceStatus,
  meta: any,
  ctx: { channelId?: string; buf: Buffer; fileName: string },
): Promise<void> {
  if (!client?.isReady()) return;
  const state = invoiceSurfaceState(meta, surface);
  const plan = planInvoiceSync(meta, surface, desired);
  if (plan === "skip") return;
  const claimed = await claimInvoiceSurface(order.id, surface, state.status, desired).catch(() => false);
  if (!claimed) return;
  const release = () => releaseInvoiceSurface(order.id, surface, desired, state.status).catch(() => {});
  const att = () => new AttachmentBuilder(ctx.buf, { name: ctx.fileName });
  try {
    if (surface === "ticket") {
      const ch: any = await client.channels.fetch(ctx.channelId!).catch(() => null);
      if (!ch?.send) { await release(); return; }
      if (plan === "edit" && state.msgId) {
        const m = await ch.messages.fetch(state.msgId).catch((e: any) => {
          if (e?.code === 10008) return null; // tin đã bị xoá -> đăng thay thế bên dưới
          throw e;
        });
        if (m) { await m.edit({ files: [att()] }); return; }
      }
      const sent = await ch.send({ files: [att()] });
      await saveInvoiceSurfaceMsg(order.id, surface, sent.id);
      return;
    }
    // Bề mặt DM — đường chính thức luôn có.
    const user = await client.users.fetch(order.discordUserId).catch(() => null);
    if (!user) { await release(); return; }
    if (plan === "edit" && state.msgId) {
      const dm = await user.createDM().catch(() => null);
      if (!dm) { await release(); return; }
      const m = await dm.messages.fetch(state.msgId).catch((e: any) => {
        if (e?.code === 10008) return null; // tin đã bị xoá -> đăng thay thế bên dưới
        throw e;
      });
      if (m) {
        await m.edit({ content: `Đơn **${order.code}** ${INVOICE_IMG_TEXT[desired]}.`, files: [att()] });
        return;
      }
    }
    const sent = await user.send({ content: `Đơn **${order.code}** ${INVOICE_IMG_TEXT[desired]}.`, files: [att()] }).catch(() => null);
    if (!sent) { await release(); return; }
    await saveInvoiceSurfaceMsg(order.id, surface, sent.id);
  } catch (e) {
    console.error("[bot] invoice-img surface", order.code, surface, desired, e);
    await release();
  }
}

/** Đăng đánh giá của khách lên kênh feedback công khai (nếu đã cấu
 *  hình) — đúng mẫu Tín duyệt 2026-11-19: thẻ "Customer Review •
 *  Order #<id>", trích dẫn nội dung, dòng Rating sao, Customer là
 *  mention, avatar khách làm thumbnail, footer "<Tên server> •
 *  Verified Purchase ✓" + banner Feedback. Đánh giá chỉ tồn tại khi
 *  gắn với một đơn Discord ĐÃ GIAO của chính khách (createDiscordVouch
 *  đã kiểm) nên dấu Verified Purchase luôn đúng sự thật. */
async function postVouchPublic(input: { userId: string; avatarUrl?: string; orderId: number; rating: number; comment?: string }) {
  const s = await getSettings();
  if (!s.discord_ch_vouch) return;
  // Tên trong lời bot = tên SERVER động (lệnh Tín 2026-11-29 18:53),
  // không dùng site_name/"BNT Shop" nữa.
  const serverName = await serverNameFor(s.discord_guild_id, client);
  const rating = Math.max(1, Math.min(5, Math.floor(input.rating) || 5));
  const stars = "⭐".repeat(rating) + "☆".repeat(5 - rating);
  const e = new EmbedBuilder()
    .setColor(0xf0a02c)
    .setTitle(`⭐ Customer Review • Order #${input.orderId}`)
    .setDescription(`> "${(input.comment || "Đánh giá qua Discord").slice(0, 500)}"\n\n**Rating:** ${stars} (${rating}/5)\n**Customer:** <@${input.userId}>`)
    .setFooter({ text: `${serverName} • Verified Purchase ✓` })
    .setTimestamp(new Date());
  if (input.avatarUrl) e.setThumbnail(input.avatarUrl);
  const { files } = withBanner(e, BANNER_FILES.feedback);
  await sendToChannel(s.discord_ch_vouch, { embeds: [e], files });
}

/** Đăng thông báo giao hàng lên kênh công khai (nếu đã cấu hình).
 *  CHỈ gồm mã đơn + sản phẩm + khách — TUYỆT ĐỐI không kèm nội dung
 *  giao (key/tài khoản là bí mật của khách, chỉ đi qua DM). Đơn cũ
 *  quá 24 giờ (vd admin mới điền kênh sau) thì coi như đã thông báo
 *  để khỏi đăng dồn một loạt đơn cũ. Trả true = không cần thử lại. */
async function announceDelivery(order: any): Promise<boolean> {
  const s = await getSettings();
  if (!s.discord_ch_delivery) return false;
  if (Date.now() - new Date(order.updatedAt).getTime() > 24 * 3600 * 1000) return true;
  const { variant, product } = await loadOrderView(order);
  if (!variant || !product) return true;
  const e = new EmbedBuilder().setColor(BRAND).setTitle("Đơn hàng đã giao thành công")
    .addFields(
      { name: "Khách hàng", value: order.discordUserId ? `<@${order.discordUserId}>` : (order.discordName || "—"), inline: true },
      { name: "Mã đơn", value: order.code, inline: true },
      { name: "Sản phẩm", value: `${product.name} — ${variant.name} × ${order.quantity}`.slice(0, 300), inline: false },
    )
    .setTimestamp(new Date());
  return sendToChannel(s.discord_ch_delivery, { embeds: [e] });
}

/** Bảng BXH chi tiêu cố định trong kênh rank: một message duy nhất,
 *  nội dung đổi thì sửa tại chỗ. Chưa cấu hình kênh /
 *  chưa bật rank / chưa có ai chi tiêu thì không đăng gì. */
/** Bọc kênh discord.js vào interface BoardChannelLike của
 *  lib/discord-board — luật Tín 2026-11-20: board chỉ có MỘT embed
 *  duy nhất trong kênh, bot khởi động lại thì sửa embed cũ (hoặc
 *  xoá cũ rồi mới gửi mới), không bao giờ gửi thêm bản sao. */
/** Gom toàn bộ chữ đọc được của một tin (content + embed +
 *  components đệ quy: TextDisplay, nhãn + custom_id của nút) —
 *  dùng cho nhận diện board theo marker (board V2 không embed). */
function boardMessageText(m: any): string {
  const parts: string[] = [];
  const push = (v: unknown) => { if (typeof v === "string" && v) parts.push(v); };
  push(m.content);
  for (const e of m.embeds || []) {
    push(e?.title); push(e?.description); push(e?.footer?.text); push(e?.author?.name);
    for (const f of e?.fields || []) { push(f?.name); push(f?.value); }
  }
  const walk = (node: any, depth: number) => {
    if (!node || depth > 8) return;
    const d = node.data ?? node;
    push(d?.content); push(d?.custom_id ?? d?.customId); push(d?.label);
    const kids = d?.components ?? node.components;
    const arr = Array.isArray(kids) ? kids : (kids && typeof kids.values === "function" ? [...kids.values()] : []);
    for (const k of arr) walk(k, depth + 1);
  };
  for (const c of m.components || []) walk(c, 0);
  return parts.join("\n");
}

function boardChannelAdapter(ch: any): BoardChannelLike {
  const adapt = (m: any): BoardMessageLike => ({
    id: String(m.id),
    authorId: String(m.author?.id || ""),
    embedTitle: m.embeds?.[0]?.title,
    embedHasTimestamp: !!m.embeds?.[0]?.timestamp,
    text: boardMessageText(m),
    edit: async (p: any) => { await m.edit(p); },
    delete: async () => { await m.delete(); },
  });
  return {
    fetchMessage: async (id) => { const m = await ch.messages?.fetch(id).catch(() => null); return m ? adapt(m) : null; },
    fetchRecent: async (limit) => { const c = await ch.messages?.fetch({ limit }).catch(() => null); return c ? [...c.values()].map(adapt) : []; },
    send: async (p) => { const m = await ch.send(p).catch(() => null); return m ? adapt(m) : null; },
  };
}

/* ---------------- BXH chi tiêu Discord (mẫu Tín gửi 2026-11-20) ----------------
 * Board cố định trong kênh rank: top 20 chi tiêu THÁNG NÀY của khách
 * Discord, tự cập nhật mỗi 10 phút (hash chứa ô 10 phút nên kể cả khi
 * dữ liệu không đổi board vẫn được sửa lại để footer "cập nhật …"
 * luôn tươi). 4 nút dưới board: Tháng này / Tháng trước / Từ trước
 * tới nay / Hạng của tôi — bấm thì trả TIN NHẮN ẨN chỉ người bấm xem
 * được, board chính không đổi. Khách không còn trong server (không
 * fetch được member) hiện là "Khách ẩn danh". */

const bxhMemberCache = new Map<string, { ok: boolean; at: number }>();
async function bxhMemberExists(s: any, discordId: string): Promise<boolean> {
  const hit = bxhMemberCache.get(discordId);
  if (hit && Date.now() - hit.at < 600_000) return hit.ok;
  let ok = false;
  try {
    if (client && s.discord_guild_id) {
      const guild = await client.guilds.fetch(s.discord_guild_id);
      ok = !!(await guild.members.fetch(discordId).catch(() => null));
    }
  } catch { ok = false; }
  bxhMemberCache.set(discordId, { ok, at: Date.now() });
  return ok;
}

function bxhButtons() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("bxh:month").setLabel("Tháng này").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("bxh:prev").setLabel("Tháng trước").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("bxh:all").setLabel("Từ trước tới nay").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("bxh:me").setLabel("Hạng của tôi").setStyle(ButtonStyle.Primary),
  );
}

async function buildSpendBoardEmbed(s: any, period: BoardPeriod): Promise<{ embed: EmbedBuilder; hashCore: string; total: number } | null> {
  const { rows, totalCustomers } = await getSpendBoard("DISCORD", period, 20);
  if (!rows.length) return null;
  const lines: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const badge = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `**${i + 1}.**`;
    const who = (await bxhMemberExists(s, r.key)) ? `<@${r.key}>` : "Khách ẩn danh";
    lines.push(`${badge} ${who} — **${discordMoneyText(r.spendVnd)}**`);
  }
  const embed = new EmbedBuilder()
    .setColor(BRAND)
    .setTitle(boardTitle(period))
    .setDescription(lines.join("\n"));
  return { embed, hashCore: rows.map((r) => `${r.key}:${r.spendVnd}`).join("|") + `#${totalCustomers}`, total: totalCustomers };
}

async function syncRankBoard(s: any) {
  if (!client?.isReady() || !s.discord_ch_rank) return;
  const built = await buildSpendBoardEmbed(s, "month");
  if (!built) return;
  // Ô 10 phút trong hash: board tự làm mới tối đa mỗi 10 phút đúng
  // mẫu Tín gửi, kể cả khi thứ hạng chưa đổi (footer luôn tươi).
  const bucket = Math.floor(Date.now() / 600_000);
  const hash = `${built.hashCore}|bxh-v2|${bucket}`;
  const unchanged = hash === s.discord_rank_hash && !!s.discord_rank_msg_id;
  const prevAt = s.discord_rank_board_at ? new Date(s.discord_rank_board_at) : null;
  built.embed
    .setFooter({ text: `${built.total} khách · cập nhật ${prevAt ? updatedAgoLabel(prevAt) : "vừa xong"}` })
    .setTimestamp(new Date());
  // Mẫu ghi đè của board BXH: chỉ màu (tiêu đề/footer/danh sách đều
  // tự sinh theo tháng + số liệu) — hash có ô 10 phút nên thay đổi tự
  // áp dụng ở lần làm mới kế tiếp.
  const rankTpl = parseBoardTpl(s.discord_board_tpl_rank);
  if (rankTpl.color !== undefined) built.embed.setColor(rankTpl.color);
  const payload = { embeds: [built.embed], components: [bxhButtons()], files: [] as any[] };
  const ch: any = await client.channels.fetch(s.discord_ch_rank).catch(() => null);
  if (!ch?.send) return;
  const r = await syncBoardMessage(boardChannelAdapter(ch), {
    botUserId: client.user.id,
    boardTitle: "Bảng xếp hạng chi tiêu",
    titlePrefix: true,
    storedMsgId: s.discord_rank_msg_id || undefined,
    unchanged,
    payload,
    saveMsgId: (id) => setSetting("discord_rank_msg_id", id),
  });
  if (r !== "failed") {
    await setSetting("discord_rank_hash", hash);
    if (r !== "unchanged") await setSetting("discord_rank_board_at", new Date().toISOString());
  }
}

/** Nút BXH trên board: trả tin nhắn ẨN (ephemeral) cho người bấm —
 *  xem kỳ khác hoặc hạng của chính mình, board chính không đổi. */
async function handleBxhButton(interaction: any) {
  const kind = String(interaction.customId).split(":")[1] as BoardPeriod | "me";
  const s = await getSettings();
  if (kind === "me") {
    const mine = await getSpendPosition("DISCORD", interaction.user.id, "month");
    if (!mine) {
      await interaction.reply({ content: "Bạn chưa có chi tiêu nào qua Discord trong tháng này. Đặt đơn đầu tiên để lên bảng xếp hạng nhé!", ephemeral: true });
      return;
    }
    await interaction.reply({
      content: `Hạng của bạn trong tháng này: **#${mine.position}** / ${mine.totalCustomers} khách — tổng chi tiêu **${discordMoneyText(mine.spendVnd)}**.`,
      ephemeral: true,
    });
    return;
  }
  const built = await buildSpendBoardEmbed(s, kind);
  if (!built) {
    await interaction.reply({ content: "Kỳ này chưa có khách nào có chi tiêu qua Discord.", ephemeral: true });
    return;
  }
  built.embed.setFooter({ text: `${built.total} khách · chỉ mình bạn xem được tin này` });
  await interaction.reply({ embeds: [built.embed], ephemeral: true });
}

/* ---------------- Embeds ---------------- */

function paymentEmbed(order: any, variant: any, product: any, pp: any, payData: any) {
  const e = new EmbedBuilder()
    .setColor(BRAND)
    .setTitle(`Thanh toán đơn ${order.code}`)
    .addFields(
      { name: "Sản phẩm", value: `${product.name} — ${variant.name} × ${order.quantity}`, inline: false },
      { name: "Tổng tiền", value: dcVnd(order.total), inline: true },
      { name: "Trạng thái", value: STATUS_LABEL[order.status] || order.status, inline: true },
    );
  if (order.promoCode) e.addFields({ name: "Mã giảm giá", value: `${order.promoCode} (−${dcVnd(order.promoDiscount)})`, inline: true });
  if (pp.method === "SEPAY") {
    e.addFields(
      { name: "Ngân hàng", value: String(payData.bankName || ""), inline: true },
      { name: "Số tài khoản", value: String(payData.accountNumber || ""), inline: true },
      { name: "Chủ tài khoản", value: String(payData.holder || ""), inline: true },
      { name: "Số tiền chuyển", value: `${Number(payData.vndAmount || 0).toLocaleString("vi-VN")}đ`, inline: true },
      { name: "Nội dung chuyển khoản (ghi đúng)", value: `\`${payData.content || ""}\``, inline: false },
    );
    if (payData.qr) e.setImage(payData.qr);
    e.setDescription("Quét mã QR hoặc chuyển khoản đúng số tiền và đúng nội dung. Đơn chỉ được xác nhận khi hệ thống nhận được tiền thật.");
  } else {
    e.addFields(
      { name: "Số USDT", value: String(payData.cryptoAmount || ""), inline: true },
      { name: "Mạng", value: String(payData.network || ""), inline: true },
      { name: "Địa chỉ ví", value: `\`${payData.paymentAddress || ""}\``, inline: false },
    );
    e.setDescription("Gửi đúng số USDT trên đúng mạng tới địa chỉ ví. Đơn chỉ được xác nhận khi hệ thống nhận được tiền thật.");
  }
  if (pp.expiresAt) e.setFooter({ text: `Mã đơn ${order.code} · Phiên ${pp.code} · Hết hạn ${new Date(pp.expiresAt).toLocaleString("vi-VN")}` });
  return e;
}

async function paymentButtons(order: any, pp: any, payData: any, methods: { id: string }[]) {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`pay_promo:${order.code}`).setLabel("Nhập mã giảm giá").setStyle(ButtonStyle.Primary),
  );
  // Phase C: đơn đã KHOÁ cổng (payChoice còn hạn) thì nút đổi cổng
  // thay bằng nhãn khoá (disabled) — đổi cổng chỉ mở lại khi intent
  // hết hạn, qua nút chọn cổng ở tin nhắn chọn cổng.
  const choice = discordMetaOf(order).payChoice;
  const choiceAlive = !!choice && new Date(choice.expiresAt).getTime() > Date.now();
  if (choiceAlive) {
    row.addComponents(new ButtonBuilder().setCustomId(`pay_locked:${order.code}`).setLabel(`Đang chờ thanh toán qua ${PAY_GATEWAY_LABEL[choice!.gateway]}`).setStyle(ButtonStyle.Secondary).setDisabled(true));
  } else {
    const other = methods.find((m) => m.id !== pp.method);
    if (other) {
      row.addComponents(new ButtonBuilder().setCustomId(`pay_method:${order.code}:${other.id}`).setLabel(other.id === "SEPAY" ? "Đổi sang QR ngân hàng" : "Đổi sang Crypto").setStyle(ButtonStyle.Secondary));
    }
  }
  row.addComponents(new ButtonBuilder().setCustomId(`pay_cancel:${order.code}`).setLabel("Huỷ đơn").setStyle(ButtonStyle.Danger));
  const rows: ActionRowBuilder<ButtonBuilder>[] = [row];
  // Phase I: ví Discord đã bỏ — đơn chỉ trả trực tiếp qua cổng đã
  // khoá ở trên, không còn nút thanh toán qua ví.
  if (pp.method === "BNTPAY" && payData.checkoutUrl) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setURL(String(payData.checkoutUrl)).setLabel("Mở trang thanh toán").setStyle(ButtonStyle.Link),
    ));
  }
  return rows;
}

/** Màu viền trái của thẻ quản lý đơn theo trạng thái (mẫu Tín duyệt
 *  2026-11-16): chờ trả = xám, đã trả chờ giao = vàng,
 *  đã giao = xanh lá, huỷ/hoàn = đỏ. */
const MGMT_STATUS_COLOR: Record<string, number> = {
  AWAITING_PAYMENT: 0x64748b,
  PAID: 0xd97706,
  PENDING: 0xd97706,
  DELIVERED: 0x059669,
  COMPLETED: 0x059669,
  CANCELED: 0xe11d48,
  REFUNDED: 0xe11d48,
};

function mgmtEmbed(order: any, variant: any, product: any) {
  return new EmbedBuilder()
    .setColor(MGMT_STATUS_COLOR[order.status] ?? BRAND)
    .setTitle(`Đơn Discord ${order.code}`)
    .addFields(
      { name: "Sản phẩm", value: `${product.name} — ${variant.name} × ${order.quantity}`, inline: false },
      { name: "Khách", value: `${order.discordName || ""} (<@${order.discordUserId}>)`, inline: true },
      { name: "Tổng tiền", value: dcVnd(order.total), inline: true },
      { name: "Trạng thái", value: STATUS_LABEL[order.status] || order.status, inline: true },
      ...(order.buyerInfo ? [{ name: "Thông tin khách điền", value: String(order.buyerInfo).slice(0, 1000), inline: false }] : []),
      ...(order.deliveryData ? [{ name: "Nội dung đã giao", value: String(order.deliveryData).slice(0, 1000), inline: false }] : []),
    )
    .setFooter({ text: `Nguồn: Discord · Mã đơn ${order.code}` })
    .setTimestamp(order.updatedAt ? new Date(order.updatedAt) : new Date());
}

function mgmtButtons(order: any, fulfillment: string) {
  if (order.status === "AWAITING_PAYMENT") {
    return [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`mgmt_cancel:${order.code}`).setLabel("Huỷ đơn").setStyle(ButtonStyle.Danger),
    )];
  }
  if ((order.status === "PAID" || order.status === "PENDING") && fulfillment === "MANUAL") {
    return [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`mgmt_delivered:${order.code}`).setLabel("Đã giao").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`mgmt_cancel_paid:${order.code}`).setLabel("Huỷ đơn").setStyle(ButtonStyle.Danger),
    )];
  }
  return [];
}

async function loadOrderView(order: any) {
  const variant = await prisma.premiumVariant.findUnique({ where: { id: order.variantId }, include: { product: true } });
  return { variant, product: variant?.product };
}

async function postMgmtCard(order: any) {
  const s = await getSettings();
  if (!client || !s.discord_ch_orders) return;
  try {
    const ch: any = await client.channels.fetch(s.discord_ch_orders);
    if (!ch?.isTextBased()) return;
    const { variant, product } = await loadOrderView(order);
    if (!variant || !product) return;
    const msg = await ch.send({ embeds: [mgmtEmbed(order, variant, product)], components: mgmtButtons(order, product.fulfillment) });
    await saveDiscordMeta(order.id, { mgmtMessageId: msg.id });
  } catch (e) { console.error("[bot] postMgmtCard", order.code, e); }
}

async function refreshMgmtCard(order: any) {
  const s = await getSettings();
  const meta = discordMetaOf(order);
  if (!client || !s.discord_ch_orders || !meta.mgmtMessageId) return;
  try {
    const ch: any = await client.channels.fetch(s.discord_ch_orders);
    const msg = await ch?.messages?.fetch(meta.mgmtMessageId).catch(() => null);
    if (!msg) return;
    const { variant, product } = await loadOrderView(order);
    if (!variant || !product) return;
    await msg.edit({ embeds: [mgmtEmbed(order, variant, product)], components: mgmtButtons(order, product.fulfillment) });
  } catch (e) { console.error("[bot] refreshMgmtCard", order.code, e); }
}

async function dmBuyer(order: any, content: { embeds?: EmbedBuilder[]; components?: any[]; text?: string; files?: any[] }) {
  if (!client || !order.discordUserId) return null;
  try {
    const user = await client.users.fetch(order.discordUserId);
    return await user.send({ content: content.text, embeds: content.embeds, components: content.components, files: content.files });
  } catch { return null; }
}

async function sendPaymentEmbed(order: any, pp: any, payData: any, fallbackChannelId?: string) {
  const { variant, product } = await loadOrderView(order);
  if (!variant || !product) return;
  const methods = await availableDiscordMethods().catch(() => []);
  const payload = { embeds: [paymentEmbed(order, variant, product, pp, payData)], components: await paymentButtons(order, pp, payData, methods) };
  let msg = await dmBuyer(order, payload);
  let channelId = "DM";
  if (!msg && fallbackChannelId && client) {
    try {
      const ch: any = await client.channels.fetch(fallbackChannelId);
      msg = await ch.send({ content: `<@${order.discordUserId}>`, ...payload });
      channelId = fallbackChannelId;
    } catch { /* bỏ qua */ }
  }
  if (msg) await saveDiscordMeta(order.id, { payChannelId: channelId === "DM" ? msg.channelId : channelId, payMessageId: msg.id });
}

/* ---- Phase C: tin nhắn CHỌN CỔNG cho đơn chờ thanh toán ----
 * Đơn mới tạo chưa có phiên cổng: DM cho khách một embed kèm 2 nút
 * chọn cổng (chỉ hiện cổng đã cấu hình). Bấm nút nào trước thì đơn
 * KHOÁ cổng đó (lib/discord-pay-choice) và embed thanh toán của
 * cổng đó mới được gửi. Ví + mã giảm + huỷ luôn sẵn như cũ. */
function paymentChoiceEmbed(order: any, variant: any, product: any) {
  const e = new EmbedBuilder()
    .setColor(BRAND)
    .setTitle(`Thanh toán đơn ${order.code}`)
    .addFields(
      { name: "Sản phẩm", value: `${product.name} — ${variant.name} × ${order.quantity}`, inline: false },
      { name: "Tổng tiền", value: dcVnd(order.total), inline: true },
      { name: "Trạng thái", value: STATUS_LABEL[order.status] || order.status, inline: true },
    )
    .setDescription("Chọn cách thanh toán bên dưới. Đơn sẽ khoá theo cổng bạn chọn đầu tiên — cổng còn lại không dùng cho đơn này được nữa.");
  if (order.promoCode) e.addFields({ name: "Mã giảm giá", value: `${order.promoCode} (−${dcVnd(order.promoDiscount)})`, inline: true });
  return e;
}

async function paymentChoiceButtons(order: any, methods: { id: string }[]) {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  const gateRow = new ActionRowBuilder<ButtonBuilder>();
  for (const m of methods) {
    gateRow.addComponents(new ButtonBuilder()
      .setCustomId(`pay_choose:${order.code}:${m.id}`)
      .setLabel(m.id === "SEPAY" ? PAY_GATEWAY_LABEL.SEPAY : PAY_GATEWAY_LABEL.BNTPAY)
      .setStyle(m.id === "SEPAY" ? ButtonStyle.Primary : ButtonStyle.Success));
  }
  if (gateRow.components.length) rows.push(gateRow);
  rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`pay_promo:${order.code}`).setLabel("Nhập mã giảm giá").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`pay_cancel:${order.code}`).setLabel("Huỷ đơn").setStyle(ButtonStyle.Danger),
  ));
  return rows;
}

async function sendPaymentChoice(order: any, fallbackChannelId?: string) {
  const { variant, product } = await loadOrderView(order);
  if (!variant || !product) return;
  const methods = await availableDiscordMethods().catch(() => []);
  const payload = { embeds: [paymentChoiceEmbed(order, variant, product)], components: await paymentChoiceButtons(order, methods) };
  let msg = await dmBuyer(order, payload);
  let channelId = "DM";
  if (!msg && fallbackChannelId && client) {
    try {
      const ch: any = await client.channels.fetch(fallbackChannelId);
      msg = await ch.send({ content: `<@${order.discordUserId}>`, ...payload });
      channelId = fallbackChannelId;
    } catch { /* bỏ qua */ }
  }
  if (msg) await saveDiscordMeta(order.id, { payChannelId: channelId === "DM" ? msg.channelId : channelId, payMessageId: msg.id });
}

async function deleteOldPaymentMessage(order: any) {
  const meta = discordMetaOf(order);
  if (!client || !meta.payMessageId) return;
  try {
    if (meta.payChannelId && meta.payChannelId !== "DM") {
      const ch: any = await client.channels.fetch(meta.payChannelId);
      await ch?.messages?.delete(meta.payMessageId).catch(() => {});
    } else if (order.discordUserId) {
      const user = await client.users.fetch(order.discordUserId);
      const dm = await user.createDM();
      await dm.messages.delete(meta.payMessageId).catch(() => {});
    }
  } catch { /* tin cũ xoá không được thì thôi — embed mới vẫn đúng */ }
}

/* ---------------- Rank chi tiêu: đồng bộ role ---------------- */

/** Gắn/gỡ role Discord theo rank chi tiêu hiện tại của member: gỡ mọi
 *  role rank khác, gắn role của bậc đang đạt. Trả gained=true khi
 *  member vừa LÊN một bậc cao hơn bậc role đang giữ (để poller DM
 *  chúc mừng đúng một lần tại thời điểm lên rank). Mọi lỗi Discord
 *  (thiếu quyền Manage Roles, member rời server...) đều nuốt lặng —
 *  role chỉ là lớp hiển thị, không bao giờ chặn luồng bán hàng. */
async function syncRankRoles(discordId: string): Promise<{ tier: DiscordRankTier | null; gained: boolean } | null> {
  if (!client?.isReady() || !discordId) return null;
  const s = await getSettings();
  const guild = s.discord_guild_id ? client.guilds.cache.get(s.discord_guild_id) : client.guilds.cache.first();
  if (!guild) return null;
  const info = await getDiscordRankInfo(discordId, s);
  const roleIds = allRankRoleIds(info.tiers);
  if (!roleIds.length) return { tier: info.tier, gained: false };
  const member = await guild.members.fetch(discordId).catch(() => null);
  if (!member) return null;
  const desired = info.tier?.roleId || "";
  const held = roleIds.filter((id) => member.roles.cache.has(id));
  const tierIdx = (roleId: string) => info.tiers.findIndex((t) => t.roleId === roleId);
  const gained = !!desired && !held.includes(desired) && held.every((id) => tierIdx(id) < tierIdx(desired));
  for (const id of held) {
    if (id !== desired) await member.roles.remove(id).catch(() => {});
  }
  if (desired && !member.roles.cache.has(desired)) await member.roles.add(desired).catch(() => {});
  return { tier: info.tier, gained };
}

/** Admin bấm "Gửi lại ..." trên web: setting mang dấu thời gian mới
 * -> bot CHỈ CẬP NHẬT LẠI EMBED TẠI CHỖ trong vòng poller này (lệnh
 * Tín 2026-11-21: gửi lại không xoá tin đăng tin mới — xoá hash đã
 * lưu để sync ép sửa tin nhắn hiện có; tin bị xoá tay thì sync tự
 * đăng lại đúng một tin như luật một board duy nhất). */
let handledResendRank = "";
async function handleBoardResends() {
  if (!client?.isReady()) return;
  const s = await getSettings();
  if (s.discord_board_resend_rank && s.discord_board_resend_rank !== handledResendRank) {
    handledResendRank = s.discord_board_resend_rank;
    if (s.discord_ch_rank) {
      // Chỉ xoá hash -> sync sửa embed TẠI CHỖ, giữ nguyên tin nhắn.
      await setSetting("discord_rank_hash", "");
      await syncRankBoard(await getSettings());
      console.log("[bot] đã cập nhật lại bảng xếp hạng theo yêu cầu admin");
    }
  }
}

/* ---------------- Lệnh ---------------- */

const COMMANDS = [
  {
    name: "taodon", description: "Create a sales order for a customer (bot admins only)",
    options: [
      { name: "customer", description: "Customer buying (Discord user)", type: 6, required: true },
      { name: "product", description: "Search for a product", type: 3, required: true, autocomplete: true },
      { name: "quantity", description: "Quantity (default 1)", type: 4, required: false, min_value: 1, max_value: 100 },
    ],
  },
  { name: "promo", description: "Áp mã giảm giá cho đơn đang chờ thanh toán của bạn",
    options: [
      { name: "code", description: "Promo code", type: 3, required: true },
      { name: "order", description: "Order code (leave empty = your latest pending order)", type: 3, required: false },
    ] },
  { name: "myorders", description: "Xem các đơn hàng của bạn" },
  { name: "reaction", description: "Gửi GIF tương tác (kiss, hug, slap…) tới một thành viên",
    options: [
      { name: "reaction", description: "Loại tương tác (gõ để tìm: kiss, hug, pat, slap…)", type: 3, required: true, autocomplete: true },
      { name: "user", description: "Người nhận (bỏ trống = làm một mình)", type: 6, required: false },
    ] },
  // Phase I: lệnh /deposit ĐÃ GỠ (bỏ ví Discord — Tín lệnh 2026-11-28).
  { name: "huydon", description: "Cancel an order awaiting payment (bot admins only)",
    options: [{ name: "order", description: "Order code", type: 3, required: true }] },
  { name: "feedback", description: "Đánh giá sản phẩm của đơn đã giao",
    options: [
      { name: "stars", description: "Star rating 1–5", type: 4, required: true, min_value: 1, max_value: 5 },
      { name: "comment", description: "Comment (optional)", type: 3, required: false },
      { name: "order", description: "Order code (leave empty = your latest delivered order)", type: 3, required: false },
    ] },
  { name: "clear", description: "Bulk-delete the most recent messages in the channel (bot mods/admins only)",
    options: [{ name: "count", description: "Number of messages to delete (1–100)", type: 4, required: true, min_value: 1, max_value: 100 }] },
  { name: "nuke", description: "Refresh the channel: clone it clean, then delete the old one (bot admins only)" },
  { name: "sticky", description: "Set a sticky message that stays at the bottom of the channel (bot mods/admins only)",
    options: [
      { name: "kind", description: "Sticky type: plain message or embed", type: 3, required: false, choices: [
        { name: "Message (plain text)", value: "message" },
        { name: "Embed (configure in a popup)", value: "embed" },
      ] },
      { name: "content", description: "Sticky content (for Message type)", type: 3, required: false },
      { name: "off", description: "Choose True to turn off this channel's sticky", type: 5, required: false },
    ] },
  { name: "rank", description: "Xem hạng chi tiêu của bạn" },
  { name: "profile", description: "Xem thẻ thành viên của bạn" },
  { name: "statsetup", description: "Create the locked shop-stat voice channels (bot admins only)",
    options: [
      { name: "role", description: "Staff role — a holder online means staff on duty", type: 8, required: true },
      { name: "open", description: "Opening time, VN time HH:mm (default 08:00)", type: 3, required: false },
      { name: "close", description: "Closing time, VN time HH:mm (default 00:00)", type: 3, required: false },
    ] },
  { name: "statconfig", description: "View/change the shop-stat channels' hours (bot admins only)",
    options: [
      { name: "open", description: "Opening time, VN time HH:mm", type: 3, required: false },
      { name: "close", description: "Closing time, VN time HH:mm", type: 3, required: false },
    ] },
  { name: "admin", description: "Mở Mini App quản trị của shop (chỉ admin)" },
  { name: "leaderboard", description: "Bảng xếp hạng chi tiêu của server" },
  { name: "giveaway", description: "Quà tặng: bấm emoji bên dưới embed để tham gia (tạo/sửa/xoá/kết thúc do mod chạy)",
    options: [
      { type: 1, name: "create", description: "Create a new giveaway (bot mods/admins only)", options: [
        { type: 3, name: "prize", description: "Prize", required: true },
        { type: 3, name: "duration", description: "Duration: 30m, 2h, 1d, 1d12h, 1h30m… (max 30 days)", required: true },
        { type: 4, name: "winners", description: "Number of winners (default 1, max 20)", required: false },
        { type: 7, name: "channel", description: "Channel to post the giveaway in (default: current channel)", required: false },
        { type: 8, name: "role", description: "Role required to join (not selected = everyone can join)", required: false },
        { type: 3, name: "requirement", description: "Join requirement text shown in the embed (optional)", required: false },
        { type: 3, name: "sponsor", description: "Sponsor shown in the embed (default: the host)", required: false },
      ] },
      { type: 1, name: "edit", description: "Edit a running giveaway (bot mods/admins only)", options: [
        { type: 4, name: "id", description: "Giveaway ID (see /giveaway list)", required: true },
        { type: 3, name: "prize", description: "New prize", required: false },
        { type: 4, name: "winners", description: "New number of winners", required: false },
        { type: 3, name: "duration", description: "Reset the duration from now (30m, 2h, 1d…)", required: false },
      ] },
      { type: 1, name: "delete", description: "Delete a giveaway and its message (bot mods/admins only)", options: [
        { type: 4, name: "id", description: "Giveaway ID", required: true },
      ] },
      { type: 1, name: "end", description: "End a giveaway now and draw winners (bot mods/admins only)", options: [
        { type: 4, name: "id", description: "Giveaway ID", required: true },
      ] },
      { type: 1, name: "reroll", description: "Draw more new winners for an ended giveaway (bot mods/admins only)", options: [
        { type: 4, name: "id", description: "Giveaway ID", required: true },
        { type: 4, name: "count", description: "Extra winners to draw (default = original winner count)", required: false },
      ] },
      { type: 1, name: "list", description: "List giveaways in this server" },
      { type: 1, name: "ban", description: "Ban a member from all giveaways (bot mods/admins only)", options: [
        { type: 6, name: "user", description: "Member to ban", required: true },
        { type: 3, name: "reason", description: "Ban reason", required: false },
      ] },
      { type: 1, name: "unban", description: "Remove a giveaway ban from a member (bot mods/admins only)", options: [
        { type: 6, name: "user", description: "Member to unban", required: true },
      ] },
      { type: 1, name: "banlist", description: "List members currently banned from giveaways (bot mods/admins only)" },
    ] },
  { name: "coupon", description: "Mã giảm giá Discord — kho mã riêng của server này (tạo/sửa/xoá do mod chạy)",
    options: [
      { type: 1, name: "create", description: "Create a Discord promo code (bot mods/admins only)", options: [
        { type: 3, name: "code", description: "Code text, e.g. BNT10", required: true },
        { type: 3, name: "kind", description: "Discount kind", required: true, choices: [
          { name: "Percent %", value: "PERCENT" },
          { name: "Fixed amount (cents)", value: "FIXED" },
        ] },
        { type: 4, name: "value", description: "Percent 1-100, or fixed amount in cents", required: true },
        { type: 4, name: "min_order", description: "Minimum order in cents (0 = none)", required: false },
        { type: 4, name: "max_discount", description: "Max discount for percent codes, in cents (0 = no cap)", required: false },
        { type: 4, name: "usage_limit", description: "Max number of uses (0 = unlimited)", required: false },
        { type: 4, name: "days", description: "Valid for this many days from now (0 = never expires)", required: false },
        { type: 5, name: "public", description: "Show a ticket in the promo channel (default: yes)", required: false },
      ] },
      { type: 1, name: "edit", description: "Edit a Discord promo code (bot mods/admins only)", options: [
        { type: 3, name: "code", description: "Code to edit", required: true },
        { type: 4, name: "value", description: "New percent / fixed cents", required: false },
        { type: 4, name: "min_order", description: "New minimum order in cents", required: false },
        { type: 4, name: "max_discount", description: "New max discount in cents", required: false },
        { type: 4, name: "usage_limit", description: "New max number of uses (0 = unlimited)", required: false },
        { type: 4, name: "days", description: "Reset expiry to N days from now (0 = never expires)", required: false },
        { type: 5, name: "active", description: "Turn the code on/off", required: false },
        { type: 5, name: "public", description: "Show a ticket in the promo channel", required: false },
      ] },
      { type: 1, name: "delete", description: "Delete a Discord promo code (bot mods/admins only)", options: [
        { type: 3, name: "code", description: "Code to delete", required: true },
      ] },
      { type: 1, name: "list", description: "List Discord promo codes" },
    ] },
];

/** Lệnh ADMIN/MOD: ẩn với người thường (lệnh Tín 2026-11-21) —
 *  default_member_permissions "0" nghĩa là mặc định không thành
 *  viên nào thấy/dùng được ngoài admin của server; chủ server cấp
 *  thêm cho role mod trong Cài đặt server → Tích hợp → bot → từng
 *  lệnh. Lớp chặn role trong handler (isBotAdmin/isBotMod) vẫn giữ
 *  nguyên — ẩn chỉ là lớp ngoài. */
const ADMIN_COMMANDS = new Set([
  "taodon", "huydon",
  "clear", "nuke", "sticky", "statsetup", "statconfig",
  // /admin mở Mini App quản trị (2026-11-28): ẩn như các lệnh admin
  // khác; handler còn kiểm allowlist Mini App ở tầng 2.
  "admin",
  // Giveaway là lệnh của admin/mod (Tín chốt 2026-11-21) — khách tham
  // gia bằng reaction 🎉 trên embed, không cần thấy lệnh.
  "giveaway",
]);

async function registerCommands(s: any) {
  if (!client?.user || !s.discord_bot_token || !s.discord_guild_id) return;
  const rest = new REST({ version: "10" }).setToken(s.discord_bot_token);
  const body = COMMANDS.map((c: any) => ADMIN_COMMANDS.has(c.name) ? { ...c, default_member_permissions: "0" } : c);
  await rest.put(Routes.applicationGuildCommands(client.user.id, s.discord_guild_id), { body });
}

async function handleCreateOrder(interaction: ChatInputCommandInteraction) {
  if (!(await isBotAdmin(interaction))) {
    await interaction.reply({ content: "Bạn không có quyền dùng lệnh này.", ephemeral: true });
    return;
  }
  const buyer = interaction.options.getUser("customer", true);
  const productId = parseInt(interaction.options.getString("product", true)) || 0;
  const qty = interaction.options.getInteger("quantity") || 1;
  const product = await prisma.premiumProduct.findUnique({ where: { id: productId } });
  if (!product || !product.active) { await interaction.reply({ content: "Sản phẩm không tồn tại hoặc đã ngưng bán.", ephemeral: true }); return; }
  const variants = await prisma.premiumVariant.findMany({
    where: { productId, active: true, NOT: { providerGroup: { startsWith: "telegram_" } } },
    orderBy: { sort: "asc" }, take: 25,
  });
  if (!variants.length) { await interaction.reply({ content: "Sản phẩm chưa có gói đang bán.", ephemeral: true }); return; }
  // Hàng kho tự động: nhãn gói kèm tồn kho thật, hết hàng ghi rõ
  // (tạo đơn cũng bị chặn ở máy chủ nếu kho không đủ).
  const stock = await stockInfoForProduct(productId);
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`tdv:${buyer.id}:${qty}`)
    .setPlaceholder("Chọn gói")
    .addOptions(variants.map((v) => {
      let label = `${v.name} — ${dcVnd(v.price)}`;
      if (stock.isStock) {
        const n = stock.counts.get(v.id) || 0;
        label = n > 0 ? `${label} · còn ${n}` : `${v.name} — Hết hàng`;
      }
      return { label: label.slice(0, 100), value: String(v.id) };
    }));
  await interaction.reply({ content: `Tạo đơn **${product.name}** cho <@${buyer.id}> — chọn gói:`, components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], ephemeral: true });
}

async function startOrderWithMethod(interaction: any, buyerId: string, buyerName: string, variantId: number, qty: number) {
  const methods = await availableDiscordMethods().catch(() => [] as any[]);
  if (!methods.length) { await interaction.followUp({ content: "Cổng thanh toán Discord chưa được cấu hình — báo admin web mở cổng Discord ở Admin → Discord Bot trước.", ephemeral: true }); return; }
  try {
    // Phase C: đơn tạo TRƯỚC ở trạng thái chờ, CHƯA gắn cổng — khách
    // bấm nút chọn cổng trên tin nhắn thanh toán thì mới khoá cổng +
    // tạo phiên của cổng đó (chooseDiscordGateway).
    const order = await createDiscordPendingOrder({ discordId: buyerId, discordName: buyerName, variantId, qty, viaBot: true });
    await postMgmtCard(order);
    await sendPaymentChoice(order, interaction.channelId);
    await interaction.followUp({ content: `Đã tạo đơn **${order.code}** (${dcVnd(order.total)}) và gửi tin nhắn chọn cách thanh toán cho <@${buyerId}>.`, ephemeral: true });
  } catch (e: any) {
    await interaction.followUp({ content: `Không tạo được đơn: ${String(e?.message || e).slice(0, 300)}`, ephemeral: true });
  }
}

/* ---------------- GĐ3: Chống raid ---------------- */

let raidGuard: RaidGuard | null = null;
let raidCfgKey = "";

function ensureRaidGuard(s: any): RaidGuard {
  const limit = Math.max(1, parseInt(s.discord_raid_join_limit || "10") || 10);
  const windowSec = Math.max(5, parseInt(s.discord_raid_join_window_sec || "60") || 60);
  const key = `${limit}:${windowSec}`;
  if (!raidGuard || raidCfgKey !== key) { raidGuard = new RaidGuard(limit, windowSec * 1000); raidCfgKey = key; }
  return raidGuard;
}

async function handleMemberJoin(member: any) {
  try {
    const s = await getSettings();
    if (s.discord_guild_id && member.guild.id !== s.discord_guild_id) return;
    const guard = ensureRaidGuard(s);
    const wasRaid = guard.inRaid;
    const r = guard.recordJoin(Date.now());
    if (r.kick) {
      await member.kick("Server đang chống raid — vui lòng quay lại sau ít phút.").catch(() => {});
      if (!wasRaid) {
        await postModLog("CHỐNG RAID ĐÃ BẬT", `Lượt vào vượt ngưỡng (${r.count} lượt trong cửa sổ). Mọi lượt vào mới sẽ bị kick cho tới khi yên ắng.`, true);
      }
    }
  } catch (e) { console.error("[bot] raid join", e); }
}

/* ---------------- Giveaway (Tín lệnh 2026-11-19) ----------------
 * Một giveaway = một message embed (KHÔNG ảnh/banner — lệnh Tín
 * 2026-11-29 17:45 bỏ hẳn ảnh giveaway) trong kênh;
 * member thả reaction emoji "button" là tham gia (trước 2026-11-29
 * là 🎉 — giveaway cũ vẫn được tính cả 🎉). Người trúng được fetch
 * từ reaction THẬT lúc kết thúc. Role bắt buộc + danh sách ban được
 * chặn ngay từ lúc thả reaction (cổng MessageReactionAdd) và lọc
 * lại lần nữa lúc quay — hai lớp. Hai cửa lệnh, MỘT lõi:
 * /giveaway create|edit|delete|end|reroll|list|ban|unban|banlist
 * và lệnh prefix pga|peditga|pdelga|pendga|prerollga|plistga|
 * pbanga|punbanga (parser ở lib, handler handleGiveawayPrefixMessage).
 * Riêng tin XÁC NHẬN TẠO của đường prefix không đăng vào kênh mà
 * gửi DM cho người tạo (deliverGiveawayCreateConfirm ở lib). */

type GiveawayRow = NonNullable<Awaited<ReturnType<typeof getGiveawayById>>>;

/** Embed giveaway theo mẫu Discohook Tín gửi 2026-11-29: dữ liệu
 *  nằm ở buildGiveawayEmbedData (lib, có test) — hàm này chỉ bọc
 *  thành EmbedBuilder. KHÔNG setTimestamp: đồng hồ ở chân embed
 *  từng bị đọc nhầm thành giờ kết thúc. */
function giveawayEmbed(
  g: Pick<GiveawayRow, "id" | "prize" | "winnerCount" | "requiredRoleId" | "sponsor" | "requirement" | "hostId" | "status" | "endsAt" | "endedAt" | "winners">,
  opts?: { totalEntries?: number; siteName?: string },
) {
  const d = buildGiveawayEmbedData(g, opts);
  return new EmbedBuilder()
    .setColor(d.color)
    .setTitle(d.title)
    .setDescription(d.description)
    .addFields(d.fields)
    .setFooter({ text: d.footer });
}

async function fetchGiveawayEntries(g: GiveawayRow): Promise<string[]> {
  if (!client) return [];
  const ch: any = await client.channels.fetch(g.channelId).catch(() => null);
  const msg: any = await ch?.messages?.fetch(g.messageId).catch(() => null);
  if (!msg) return [];
  // Cả emoji mới ("button") lẫn 🎉 cũ: giveaway tạo trước đợt đổi
  // diện vẫn giữ nguyên lượt tham gia đã thả bằng 🎉.
  // giveawayEntryReactions duyệt .values() của Collection — duyệt
  // thẳng Collection cho ra cặp [key, value] làm reaction.users
  // undefined (sự cố kẹt giveaway 2026-11-29).
  const ids: string[] = [];
  for (const reaction of giveawayEntryReactions(msg)) {
    ids.push(...await fetchReactionUserIds(reaction));
  }
  return ids;
}

async function filterEntriesByRole(g: GiveawayRow, ids: string[]): Promise<string[]> {
  if (!g.requiredRoleId || !client) return ids;
  const guild: any = client.guilds.cache.get(g.guildId) || (await client.guilds.fetch(g.guildId).catch(() => null));
  if (!guild) return [];
  const kept: string[] = [];
  for (const id of ids) {
    const member: any = await guild.members.fetch(id).catch(() => null);
    if (member?.roles?.cache?.has(g.requiredRoleId)) kept.push(id);
  }
  return kept;
}

/** Quay + chốt một giveaway. mode "end": giveaway đang RUNNING ->
 *  ENDED. mode "reroll": giveaway đã ENDED, quay thêm `count` người
 *  mới (loại hết người đã trúng). Trả về danh sách trúng của lượt
 *  này; null nếu trạng thái không cho phép. */
async function concludeGiveaway(g: GiveawayRow, mode: "end" | "reroll", count: number): Promise<string[] | null> {
  if (mode === "end" && g.status !== "RUNNING") return null;
  if (mode === "reroll" && g.status !== "ENDED") return null;
  const prev = giveawayWinnersOf(g);
  const banned = await bannedIdSet(g.guildId);
  const rawEntries = await fetchGiveawayEntries(g);
  const totalEntries = new Set(rawEntries).size; // tổng lượt tham gia hiện trong embed kết thúc
  let pool = rawEntries.filter((id) => !banned.has(id));
  pool = await filterEntriesByRole(g, pool);
  const winners = pickWinners(pool, {
    count: Math.max(1, Math.min(20, count || 1)),
    bannedIds: banned,
    excludeIds: new Set(mode === "reroll" ? prev : []),
  });
  if (mode === "end") {
    const ok = await finishGiveaway(g.id, winners);
    if (!ok) return null; // tiến trình khác đã kết thúc trước
  } else {
    if (!winners.length) return winners;
    await appendGiveawayWinners(g.id, winners);
  }
  const fresh = (await getGiveawayById(g.id)) || g;
  // Tên trong DM chúc mừng = tên SERVER của guild chứa giveaway,
  // lấy động (lệnh Tín 2026-11-29 18:53) — bỏ site_name/"BNT Shop".
  const serverName = await serverNameFor(g.guildId, client);
  // Vẽ lại embed (trạng thái kết thúc + danh sách trúng đầy đủ)
  try {
    const ch: any = await client?.channels.fetch(g.channelId).catch(() => null);
    const msg: any = await ch?.messages?.fetch(g.messageId).catch(() => null);
    if (msg) {
      const e = giveawayEmbed(fresh, { totalEntries });
      // attachments: [] — gỡ luôn banner còn dính trên tin tạo trước
      // đợt bỏ ảnh (2026-11-29); tin mới vốn không có file.
      await msg.edit({ embeds: [e], attachments: [] }).catch(() => {});
      // Công bố bằng tin REPLY vào chính tin giveaway (lệnh Tín
      // 2026-11-29) — một tin chúc mừng duy nhất; reply lỗi thì lùi
      // về gửi thường vào kênh để không mất công bố.
      const announce = async (content: string) => {
        await msg.reply({ content }).catch(async () => { await ch.send({ content }).catch(() => {}); });
      };
      if (winners.length) {
        await announce(mode === "reroll"
          ? `Quay lại Giveaway #${g.id}: ${buildGiveawayCongratsContent(winners, g.prize)}`
          : buildGiveawayCongratsContent(winners, g.prize));
      } else if (mode === "end") {
        await announce(`Giveaway #${g.id} (**${g.prize}**) đã kết thúc nhưng không có người tham gia hợp lệ.`);
      }
    }
  } catch (err) { console.error("[bot] giveaway conclude announce", err); }
  if (winners.length) {
    for (const id of winners) {
      await client?.users.fetch(id)
        .then((u) => u.send(`Chúc mừng! Bạn đã trúng giveaway **${g.prize}** tại ${serverName}. Hãy liên hệ đội ngũ hỗ trợ của shop để nhận quà nhé.`).catch(() => {}))
        .catch(() => {});
    }
  }
  return winners;
}

/** Lõi tạo giveaway dùng chung cho /giveaway create, lệnh prefix
 *  pga và hàng đợi dashboard/Mini App: đăng embed nháp -> tạo record
 *  -> vẽ lại embed có mã -> thả emoji tham gia. Ném Error khi không
 *  đăng được tin (điểm gọi tự báo lỗi theo cách của mình). */
async function launchGiveaway(target: any, fields: {
  guildId: string; prize: string; winnerCount: number; requiredRoleId: string | null;
  sponsor?: string | null; requirement?: string | null;
  hostId: string; hostName?: string; endsAt: Date;
}): Promise<GiveawayRow> {
  const draft = {
    id: 0, prize: fields.prize, winnerCount: fields.winnerCount, requiredRoleId: fields.requiredRoleId,
    sponsor: fields.sponsor || null, requirement: fields.requirement || null,
    hostId: fields.hostId, status: "RUNNING", endsAt: fields.endsAt, endedAt: null, winners: "[]",
  };
  const e = giveawayEmbed(draft);
  const msg: any = await target.send({ embeds: [e] }).catch(() => null);
  if (!msg) throw new Error("không đăng được tin giveaway");
  const g = await createGiveawayRecord({
    guildId: fields.guildId, channelId: target.id, messageId: msg.id, prize: fields.prize, winnerCount: fields.winnerCount,
    requiredRoleId: fields.requiredRoleId, hostId: fields.hostId, hostName: fields.hostName, endsAt: fields.endsAt,
    sponsor: fields.sponsor, requirement: fields.requirement,
  });
  const e2 = giveawayEmbed(g);
  await msg.edit({ embeds: [e2], attachments: [] }).catch(() => {});
  await msg.react(GIVEAWAY_EMOJI_ID).catch(() => {});
  return g;
}

/** Lõi xoá giveaway (slash + prefix dùng chung): xoá tin trên
 *  Discord (best effort) rồi xoá record. */
async function deleteGiveawayFlow(g: GiveawayRow): Promise<void> {
  try {
    const ch: any = await client?.channels.fetch(g.channelId).catch(() => null);
    const msg: any = await ch?.messages?.fetch(g.messageId).catch(() => null);
    await msg?.delete().catch(() => {});
  } catch { /* tin nhắn mất rồi vẫn xoá record */ }
  await deleteGiveaway(g.id);
}

/** Lõi sửa giveaway đang chạy (slash + prefix dùng chung): cập
 *  nhật record rồi vẽ lại embed trên tin gốc. */
async function applyGiveawayEdit(g: GiveawayRow, patch: { prize?: string; winnerCount?: number; endsAt?: Date }): Promise<GiveawayRow> {
  const updated = await updateGiveaway(g.id, patch);
  try {
    const ch: any = await client?.channels.fetch(updated.channelId).catch(() => null);
    const msg: any = await ch?.messages?.fetch(updated.messageId).catch(() => null);
    if (msg) {
      const e = giveawayEmbed(updated);
      await msg.edit({ embeds: [e], attachments: [] }).catch(() => {});
    }
  } catch { /* embed cũ vẫn đúng phần lớn nội dung */ }
  return updated;
}

/** Một dòng danh sách giveaway (slash /giveaway list + plistga dùng chung). */
function giveawayListLine(g: GiveawayRow): string {
  const w = giveawayWinnersOf(g);
  return `#${g.id} — **${g.prize}** — ${g.status === "RUNNING" ? `đang chạy, kết thúc <t:${Math.floor(new Date(g.endsAt).getTime() / 1000)}:R>` : `đã kết thúc (${w.length} người trúng)`} — <#${g.channelId}>`;
}

async function pollDueGiveaways() {
  const due = await dueGiveaways();
  for (const g of due) {
    await concludeGiveaway(g, "end", g.winnerCount).catch((e) => console.error("[bot] giveaway auto-end", e));
  }
}

/** Hàng đợi giveaway từ DASHBOARD (discord.bntshop.com): dashboard
 *  không có gateway Discord nên ghi yêu cầu vào setting; bot lấy ra
 *  thực thi bằng ĐÚNG luồng của lệnh /giveaway (đăng tin + react +
 *  createGiveawayRecord cho tạo mới; concludeGiveaway cho reroll).
 *  Yêu cầu lỗi quá 3 lần thì bỏ để không kẹt hàng đợi. */
type GiveawayRequest = {
  prize: string; winnerCount: number; requiredRoleId: string | null;
  channelId: string; durationMs: number; hostId: string; hostName: string; at: string; tries?: number;
  sponsor?: string | null; requirement?: string | null;
  /** Mini App ghi tên field là roleId — đọc tương thích cả hai. */
  roleId?: string | null;
};

/* Dọn kênh từ Mini App (Tín lệnh 2026-11-28): poller nhặt yêu cầu
 * DiscordModRequest (web ghi, vì Mini App không có client
 * Discord) và thực thi bằng client của bot. Adapter bọc channel
 * discord.js vào interface tối thiểu của lib discord-mod-requests;
 * clone dùng ĐÚNG tuỳ chọn của lệnh /nuke. Xong mỗi yêu cầu bot
 * ghi mod-log như lệnh slash. */
function modChannelHandle(ch: any): ModChannelHandle {
  return {
    id: String(ch.id),
    name: String(ch.name || ch.id),
    bulkDelete: async (count: number) => {
      const deleted = await ch.bulkDelete(count, true);
      return deleted?.size ?? 0;
    },
    cloneForNuke: async (reason: string) => {
      const clone = await ch.clone({
        name: ch.name,
        topic: ch.topic ?? undefined,
        parent: ch.parentId ?? undefined,
        permissionOverwrites: ch.permissionOverwrites?.cache,
        position: ch.position,
        rateLimitPerUser: ch.rateLimitPerUser ?? 0,
        nsfw: !!ch.nsfw,
        reason,
      });
      return modChannelHandle(clone);
    },
    sendNotice: async (text: string) => { await ch.send({ content: text }); },
    deleteChannel: async (reason: string) => { await ch.delete(reason); },
  };
}

const modClientAdapter: ModClientAdapter = {
  fetchTextChannel: async (channelId: string) => {
    if (!client) return null;
    const ch: any = await client.channels.fetch(channelId).catch(() => null);
    if (!ch?.isTextBased?.() || !ch?.send) return null;
    return modChannelHandle(ch);
  },
};

async function processModRequests() {
  if (!client?.isReady()) return;
  await runDueModRequests(modClientAdapter, { log: (m) => console.log(m) });
}

async function processGiveawayRequests() {
  if (!client?.isReady()) return;
  const s = await getSettings();
  let queue: GiveawayRequest[] = [];
  try { queue = JSON.parse(s.discord_giveaway_requests || "[]"); } catch { queue = []; }
  if (!Array.isArray(queue) || !queue.length) return;
  const guildId = s.discord_guild_id || client.guilds.cache.first()?.id || "";
  const remaining: GiveawayRequest[] = [];
  for (const req of queue) {
    try {
      const target: any = await client.channels.fetch(req.channelId).catch(() => null);
      if (!target?.send) throw new Error("kênh đích không gửi được");
      const endsAt = new Date(Date.now() + Math.max(60_000, req.durationMs || 0));
      const g = await launchGiveaway(target, {
        guildId, prize: req.prize, winnerCount: req.winnerCount,
        requiredRoleId: req.requiredRoleId ?? req.roleId ?? null,
        sponsor: req.sponsor, requirement: req.requirement,
        hostId: req.hostId, hostName: req.hostName, endsAt,
      });
      console.log(`[bot] giveaway từ dashboard: đã tạo #${g.id} (${req.prize})`);
    } catch (err) {
      const tries = (req.tries || 0) + 1;
      console.error(`[bot] giveaway từ dashboard lỗi (lần ${tries})`, err);
      if (tries < 3) remaining.push({ ...req, tries });
    }
  }
  await setSetting("discord_giveaway_requests", JSON.stringify(remaining));
}

async function processGiveawayRerolls() {
  if (!client?.isReady()) return;
  const s = await getSettings();
  let queue: { id: number; count: number; by: string; at: string }[] = [];
  try { queue = JSON.parse(s.discord_giveaway_rerolls || "[]"); } catch { queue = []; }
  if (!Array.isArray(queue) || !queue.length) return;
  for (const item of queue) {
    try {
      const g = await getGiveawayById(item.id);
      if (g && g.status === "ENDED") {
        const winners = await concludeGiveaway(g, "reroll", item.count || g.winnerCount);
        console.log(`[bot] giveaway reroll từ dashboard #${item.id}: ${winners?.length ?? 0} người trúng thêm`);
      }
    } catch (e) { console.error("[bot] giveaway reroll từ dashboard", e); }
  }
  await setSetting("discord_giveaway_rerolls", "[]");
}

/** Gỡ reaction tham gia (emoji "button" + 🎉 cũ) của một user khỏi
 *  mọi giveaway đang chạy trong guild (dùng khi ban — best effort,
 *  lỗi lặng). */
async function removeUserFromRunningGiveaways(guildId: string, userId: string) {
  if (!client) return;
  const rows = await listGiveaways(guildId, 50);
  for (const g of rows) {
    if (g.status !== "RUNNING") continue;
    try {
      const ch: any = await client.channels.fetch(g.channelId).catch(() => null);
      const msg: any = await ch?.messages?.fetch(g.messageId).catch(() => null);
      // Cùng mẫu duyệt Collection như fetchGiveawayEntries — phải
      // qua .values() (trước đây duyệt cặp [key, value] nên
      // reaction?.users luôn undefined và thao tác gỡ lặng lẽ
      // không chạy).
      for (const reaction of giveawayEntryReactions(msg)) {
        await reaction?.users?.remove(userId).catch(() => {});
      }
    } catch { /* bỏ qua từng giveaway lỗi */ }
  }
}

/** /coupon — quản kho mã giảm giá DISCORD ngay trên bot (luật tách
 *  kênh 2026-11-20): list ai cũng xem được (ẩn), tạo/sửa/xoá chỉ
 *  mod/admin bot. Sau mỗi thay đổi, board vé trong kênh mã giảm giá
 *  được đồng bộ lại ngay. */
async function handleCouponCommand(interaction: ChatInputCommandInteraction) {
  const sub = interaction.options.getSubcommand();
  const s = await getSettings();
  const describe = (c: any) =>
    `\`${c.code}\` — ${c.type === "PERCENT" ? `giảm ${c.value}%` : `giảm ${discordMoneyText(c.value)}`}` +
    `${c.usedCount}${c.usageLimit ? `/${c.usageLimit}` : ""} lượt · ${c.active ? "đang bật" : "ĐÃ TẮT"}${c.isPublic ? "" : " · không công khai"}` +
    `${c.endsAt ? ` · HSD ${new Date(c.endsAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}` : ""}`;
  if (sub === "list") {
    const rows = await listChannelCodes("DISCORD");
    if (!rows.length) { await interaction.reply({ content: "Kho mã Discord chưa có mã nào. Mod dùng /coupon create để tạo.", ephemeral: true }); return; }
    await interaction.reply({ content: `**Mã giảm giá của Discord (${rows.length})**\n${rows.map(describe).join("\n")}`.slice(0, 1900), ephemeral: true });
    return;
  }
  if (!(await isBotMod(interaction))) {
    await interaction.reply({ content: "Lệnh này chỉ dành cho mod/admin của bot.", ephemeral: true });
    return;
  }
  try {
    if (sub === "create") {
      const row = await createChannelCode("DISCORD", {
        code: interaction.options.getString("code", true),
        type: (interaction.options.getString("kind", true) as "PERCENT" | "FIXED"),
        value: interaction.options.getInteger("value", true),
        minOrder: interaction.options.getInteger("min_order") ?? undefined,
        maxDiscount: interaction.options.getInteger("max_discount") ?? undefined,
        usageLimit: interaction.options.getInteger("usage_limit") ?? undefined,
        days: interaction.options.getInteger("days") ?? undefined,
        isPublic: interaction.options.getBoolean("public") ?? undefined,
      });
      await interaction.reply({ content: `Đã tạo mã Discord: ${describe(row)}`, ephemeral: true });
    } else if (sub === "edit") {
      const row = await updateChannelCode("DISCORD", interaction.options.getString("code", true), {
        value: interaction.options.getInteger("value") ?? undefined,
        minOrder: interaction.options.getInteger("min_order") ?? undefined,
        maxDiscount: interaction.options.getInteger("max_discount") ?? undefined,
        usageLimit: interaction.options.getInteger("usage_limit") ?? undefined,
        days: interaction.options.getInteger("days") ?? undefined,
        active: interaction.options.getBoolean("active") ?? undefined,
        isPublic: interaction.options.getBoolean("public") ?? undefined,
      });
      await interaction.reply({ content: `Đã sửa mã Discord: ${describe(row)}`, ephemeral: true });
    } else if (sub === "delete") {
      const row = await deleteChannelCode("DISCORD", interaction.options.getString("code", true));
      await interaction.reply({ content: `Đã xoá mã Discord \`${row.code}\`.`, ephemeral: true });
    }
  } catch (e: any) {
    await interaction.reply({ content: `Không làm được: ${String(e?.message || e).slice(0, 300)}`, ephemeral: true });
  }
}

async function handleGiveawayCommand(interaction: ChatInputCommandInteraction) {
  const sub = interaction.options.getSubcommand();
  const guildId = interaction.guildId || "";
  if (sub === "list") {
    const rows = await listGiveaways(guildId);
    if (!rows.length) { await interaction.reply({ content: "Server chưa có giveaway nào.", ephemeral: true }); return; }
    const lines = rows.map(giveawayListLine);
    await interaction.reply({ content: lines.join("\n").slice(0, 1900), ephemeral: true });
    return;
  }
  // Mọi subcommand còn lại đều là việc của mod/admin bot.
  if (!(await isBotMod(interaction))) {
    await interaction.reply({ content: "Lệnh này chỉ dành cho mod/admin của bot.", ephemeral: true });
    return;
  }
  if (sub === "banlist") {
    const bans = await listGiveawayBans(guildId);
    if (!bans.length) { await interaction.reply({ content: "Chưa có ai bị cấm giveaway.", ephemeral: true }); return; }
    const lines = bans.map((b) => `<@${b.discordUserId}>${b.reason ? ` — ${b.reason}` : ""} (bởi <@${b.modId}>)`);
    await interaction.reply({ content: lines.join("\n").slice(0, 1900), ephemeral: true });
    return;
  }
  if (sub === "ban") {
    const user = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason") || undefined;
    await banFromGiveaways({ guildId, discordUserId: user.id, discordName: user.username, reason, modId: interaction.user.id });
    await removeUserFromRunningGiveaways(guildId, user.id);
    await interaction.reply({ content: `Đã cấm <@${user.id}> tham gia mọi giveaway trong server${reason ? ` — lý do: ${reason}` : ""}. Reaction của họ ở các giveaway đang chạy đã bị gỡ.`, ephemeral: true });
    return;
  }
  if (sub === "unban") {
    const user = interaction.options.getUser("user", true);
    const ok = await unbanFromGiveaways(guildId, user.id);
    await interaction.reply({ content: ok ? `Đã gỡ cấm giveaway cho <@${user.id}>.` : `<@${user.id}> không nằm trong danh sách cấm.`, ephemeral: true });
    return;
  }
  if (sub === "create") {
    const prize = (interaction.options.getString("prize", true) || "").trim().slice(0, 300);
    const ms = parseGiveawayDuration(interaction.options.getString("duration", true));
    if (!prize) { await interaction.reply({ content: "Giải thưởng không được để trống.", ephemeral: true }); return; }
    if (!ms) { await interaction.reply({ content: "Thời lượng không hợp lệ. Dùng dạng 30m, 2h, 1d, 1d12h, 1h30m… (tối đa 30 ngày).", ephemeral: true }); return; }
    const winnerCount = Math.max(1, Math.min(20, interaction.options.getInteger("winners") || 1));
    const role = interaction.options.getRole("role");
    const requirement = (interaction.options.getString("requirement") || "").trim().slice(0, 300) || null;
    const sponsor = (interaction.options.getString("sponsor") || "").trim().slice(0, 200) || null;
    const chOpt: any = interaction.options.getChannel("channel");
    const target: any = chOpt || interaction.channel;
    if (!target?.send) { await interaction.reply({ content: "Kênh đích không gửi được tin nhắn.", ephemeral: true }); return; }
    const endsAt = new Date(Date.now() + ms);
    const g = await launchGiveaway(target, {
      guildId, prize, winnerCount, requiredRoleId: role?.id || null,
      sponsor, requirement, hostId: interaction.user.id, hostName: interaction.user.username, endsAt,
    }).catch(() => null);
    if (!g) { await interaction.reply({ content: "Không đăng được giveaway vào kênh đã chọn (kiểm tra quyền của bot).", ephemeral: true }); return; }
    await interaction.reply({ content: `Đã tạo Giveaway #${g.id} tại <#${target.id}> — giải **${prize}**, ${winnerCount} người trúng${role ? `, yêu cầu role <@&${role.id}>` : ""}, kết thúc <t:${Math.floor(endsAt.getTime() / 1000)}:R>.`, ephemeral: true });
    return;
  }
  // edit / delete / end / reroll đều cần một giveaway trong server này
  const id = interaction.options.getInteger("id", true);
  const g = await getGiveawayById(id);
  if (!g || g.guildId !== guildId) { await interaction.reply({ content: `Không tìm thấy giveaway #${id} trong server này.`, ephemeral: true }); return; }
  if (sub === "delete") {
    await deleteGiveawayFlow(g);
    await interaction.reply({ content: `Đã xoá Giveaway #${g.id} (**${g.prize}**).`, ephemeral: true });
    return;
  }
  if (sub === "edit") {
    if (g.status !== "RUNNING") { await interaction.reply({ content: "Chỉ sửa được giveaway đang chạy.", ephemeral: true }); return; }
    const patch: { prize?: string; winnerCount?: number; endsAt?: Date } = {};
    const prize = interaction.options.getString("prize");
    if (prize?.trim()) patch.prize = prize.trim().slice(0, 300);
    const wc = interaction.options.getInteger("winners");
    if (wc) patch.winnerCount = Math.max(1, Math.min(20, wc));
    const dur = interaction.options.getString("duration");
    if (dur) {
      const ms = parseGiveawayDuration(dur);
      if (!ms) { await interaction.reply({ content: "Thời lượng không hợp lệ. Dùng dạng 30m, 2h, 1d, 1d12h… (tối đa 30 ngày).", ephemeral: true }); return; }
      patch.endsAt = new Date(Date.now() + ms);
    }
    if (!Object.keys(patch).length) { await interaction.reply({ content: "Chưa có thay đổi nào — hãy nhập ít nhất một trường cần sửa.", ephemeral: true }); return; }
    await applyGiveawayEdit(g, patch);
    await interaction.reply({ content: `Đã sửa Giveaway #${g.id}.`, ephemeral: true });
    return;
  }
  if (sub === "end") {
    if (g.status !== "RUNNING") { await interaction.reply({ content: "Giveaway này đã kết thúc rồi. Dùng /giveaway reroll để quay thêm người trúng.", ephemeral: true }); return; }
    await interaction.deferReply({ ephemeral: true });
    const winners = await concludeGiveaway(g, "end", g.winnerCount);
    await interaction.editReply({ content: winners === null ? "Giveaway đã được kết thúc bởi tiến trình khác." : `Đã kết thúc Giveaway #${g.id} — ${winners.length} người trúng: ${winners.map((x) => `<@${x}>`).join(", ") || "không có người tham gia hợp lệ"}.` });
    return;
  }
  if (sub === "reroll") {
    if (g.status !== "ENDED") { await interaction.reply({ content: "Giveaway còn đang chạy — hãy kết thúc nó trước khi quay lại.", ephemeral: true }); return; }
    await interaction.deferReply({ ephemeral: true });
    const count = Math.max(1, Math.min(20, interaction.options.getInteger("count") || g.winnerCount));
    const winners = await concludeGiveaway(g, "reroll", count);
    await interaction.editReply({ content: winners && winners.length ? `Đã quay thêm ${winners.length} người trúng cho Giveaway #${g.id}: ${winners.map((x) => `<@${x}>`).join(", ")}.` : "Không còn người tham gia hợp lệ nào để quay thêm." });
    return;
  }
}

/* ---------------- Lệnh PREFIX giveaway (lệnh Tín 2026-11-29) ----------------
 * Cùng họ prefix với lệnh reaction (setting discord_reaction_prefix,
 * mặc định "p"; parser thuần ở lib/discord-giveaway). Mọi nhánh gọi
 * ĐÚNG lõi của /giveaway: tạo = launchGiveaway, kết thúc/quay lại =
 * concludeGiveaway, xoá = deleteGiveawayFlow, sửa = applyGiveawayEdit,
 * cấm/gỡ cấm = banFromGiveaways/unbanFromGiveaways +
 * removeUserFromRunningGiveaways. Quyền: plistga ai cũng dùng được
 * (như /giveaway list); còn lại phải là mod/admin bot — kiểm bằng
 * isBotMod trên vỏ member của chính tin nhắn. Không khớp lệnh ->
 * im lặng tuyệt đối để các handler khác xử lý tiếp. */
async function handleGiveawayPrefixMessage(message: any) {
  try {
    if (!message || message.author?.bot || !message.guild || !message.channel?.send) return;
    const content = String(message.content || "");
    if (!content.trim()) return;
    const s = await getSettings();
    const prefix = normalizeReactionPrefix(s.discord_reaction_prefix);
    const cmd = parseGiveawayPrefixCommand(content, prefix);
    if (!cmd) return;
    const guildId = message.guild.id;
    const reply = async (text: string) => { await message.reply({ content: text.slice(0, 1900) }).catch(() => {}); };
    if (cmd.kind === "help") { await reply(giveawayPrefixUsage(cmd.verb, prefix)); return; }
    if (cmd.kind === "list") {
      const rows = await listGiveaways(guildId);
      await reply(rows.length ? rows.map(giveawayListLine).join("\n") : "Server chưa có giveaway nào.");
      return;
    }
    // Mọi lệnh còn lại là việc của mod/admin bot (như slash).
    const asInteraction: any = { member: message.member, memberPermissions: message.member?.permissions, guild: message.guild, user: message.author };
    if (!(await isBotMod(asInteraction))) { await reply("Lệnh này chỉ dành cho mod/admin của bot."); return; }
    if (cmd.kind === "create") {
      const endsAt = new Date(Date.now() + cmd.durationMs);
      const g = await launchGiveaway(message.channel, {
        guildId, prize: cmd.prize, winnerCount: cmd.winnerCount, requiredRoleId: cmd.requiredRoleId,
        sponsor: cmd.sponsor, requirement: cmd.requirement,
        hostId: message.author.id, hostName: message.author.username, endsAt,
      }).catch(() => null);
      // Xác nhận tạo CHỈ người tạo thấy (lệnh Tín 2026-11-29
      // 17:44): prefix không có ephemeral nên gửi DM cho người
      // tạo qua tầng logic gửi ở lib — KHÔNG đăng gì vào kênh.
      const dmConfirm = (text: string) => deliverGiveawayCreateConfirm("prefix", text, {
        dmSend: async (t) => { await message.author.send({ content: t }).catch(() => {}); },
      });
      if (!g) { await dmConfirm("Không đăng được giveaway vào kênh này (kiểm tra quyền của bot)."); return; }
      await dmConfirm(`Đã tạo Giveaway #${g.id} — giải **${cmd.prize}**, ${cmd.winnerCount} người trúng${cmd.requiredRoleId ? `, yêu cầu role <@&${cmd.requiredRoleId}>` : ""}, kết thúc <t:${Math.floor(endsAt.getTime() / 1000)}:R>.`);
      return;
    }
    if (cmd.kind === "ban") {
      const u: any = await client?.users.fetch(cmd.userId).catch(() => null);
      await banFromGiveaways({ guildId, discordUserId: cmd.userId, discordName: u?.username, reason: cmd.reason || undefined, modId: message.author.id });
      await removeUserFromRunningGiveaways(guildId, cmd.userId);
      await reply(`Đã cấm <@${cmd.userId}> tham gia mọi giveaway trong server${cmd.reason ? ` — lý do: ${cmd.reason}` : ""}. Reaction của họ ở các giveaway đang chạy đã bị gỡ.`);
      return;
    }
    if (cmd.kind === "unban") {
      const ok = await unbanFromGiveaways(guildId, cmd.userId);
      await reply(ok ? `Đã gỡ cấm giveaway cho <@${cmd.userId}>.` : `<@${cmd.userId}> không nằm trong danh sách cấm.`);
      return;
    }
    const g = await getGiveawayById(cmd.id);
    if (!g || g.guildId !== guildId) { await reply(`Không tìm thấy giveaway #${cmd.id} trong server này.`); return; }
    if (cmd.kind === "delete") {
      await deleteGiveawayFlow(g);
      await reply(`Đã xoá Giveaway #${g.id} (**${g.prize}**).`);
      return;
    }
    if (cmd.kind === "edit") {
      if (g.status !== "RUNNING") { await reply("Chỉ sửa được giveaway đang chạy."); return; }
      const patch: { prize?: string; winnerCount?: number; endsAt?: Date } = {};
      if (cmd.prize) patch.prize = cmd.prize;
      if (cmd.winnerCount) patch.winnerCount = cmd.winnerCount;
      if (cmd.durationMs) patch.endsAt = new Date(Date.now() + cmd.durationMs);
      await applyGiveawayEdit(g, patch);
      await reply(`Đã sửa Giveaway #${g.id}.`);
      return;
    }
    if (cmd.kind === "end") {
      if (g.status !== "RUNNING") { await reply("Giveaway này đã kết thúc rồi. Dùng lệnh quay lại để quay thêm người trúng."); return; }
      const winners = await concludeGiveaway(g, "end", g.winnerCount);
      await reply(winners === null ? "Giveaway đã được kết thúc bởi tiến trình khác." : `Đã kết thúc Giveaway #${g.id} — ${winners.length} người trúng: ${winners.map((x) => `<@${x}>`).join(", ") || "không có người tham gia hợp lệ"}.`);
      return;
    }
    if (cmd.kind === "reroll") {
      if (g.status !== "ENDED") { await reply("Giveaway còn đang chạy — hãy kết thúc nó trước khi quay lại."); return; }
      const winners = await concludeGiveaway(g, "reroll", cmd.count || g.winnerCount);
      await reply(winners && winners.length ? `Đã quay thêm ${winners.length} người trúng cho Giveaway #${g.id}: ${winners.map((x) => `<@${x}>`).join(", ")}.` : "Không còn người tham gia hợp lệ nào để quay thêm.");
      return;
    }
  } catch (e) { console.error("[bot] giveaway prefix", e); }
}

/** Cổng reaction của giveaway: người bị ban hoặc thiếu role bắt
 *  buộc thả emoji tham gia vào giveaway đang chạy -> gỡ reaction
 *  ngay + DM lý do. Chạy trên event MessageReactionAdd (cần intent
 *  GuildMessageReactions + partials — xem startBot). */
async function handleGiveawayReaction(reaction: any, user: any) {
  try {
    if (!user || user.bot) return;
    if (reaction?.partial) await reaction.fetch().catch(() => null);
    if (reaction?.message?.partial) await reaction.message.fetch().catch(() => null);
    if (!giveawayEmojiMatches(reaction?.emoji)) return;
    const messageId = reaction?.message?.id;
    if (!messageId) return;
    const g = await getGiveawayByMessageId(messageId);
    if (!g || g.status !== "RUNNING") return;
    let why = "";
    if (await isBannedFromGiveaways(g.guildId, user.id)) {
      why = "Bạn đang bị cấm tham gia giveaway trong server này.";
    } else if (g.requiredRoleId) {
      const member: any = await reaction.message.guild?.members?.fetch(user.id).catch(() => null);
      if (!member?.roles?.cache?.has(g.requiredRoleId)) why = `Giveaway này yêu cầu role nhất định mới được tham gia (xem trong embed giveaway).`;
    }
    if (!why) return;
    await reaction.users.remove(user.id).catch(() => {});
    await client?.users.fetch(user.id)
      .then((u) => u.send(`Reaction của bạn ở giveaway **${g.prize}** đã bị gỡ. ${why}`).catch(() => {}))
      .catch(() => {});
  } catch (e) { console.error("[bot] giveaway reaction gate", e); }
}

/** Kênh feedback: khách nhắn "+legit <nội dung>" (thêm số sao 1–5 ở
 *  đầu nếu muốn) -> bot xoá tin nhắn gốc và đăng lại thành thẻ
 *  Customer Review (postVouchPublic). Đánh giá chỉ được tạo khi
 *  khách có đơn Discord ĐÃ GIAO (createDiscordVouch kiểm) — sai cú
 *  pháp/chưa có đơn thì bot DM hướng dẫn, kênh giữ sạch. */
/* ---------------- Sticky kênh (lệnh /sticky) ---------------- */

/** Sticky có 2 thể loại (lệnh Tín 2026-11-20): message thường hoặc
 *  embed cấu hình được (tiêu đề/nội dung/màu/ảnh/dòng cuối). Bản ghi
 *  cũ chỉ có content -> tự hiểu là loại message. */
type StickyEmbedCfg = { title: string; description: string; color?: number; image?: string; footer?: string };
type StickyEntry = { kind?: "message" | "embed"; content?: string; embed?: StickyEmbedCfg; msgId: string; off?: boolean };
type StickyMap = Record<string, StickyEntry>;

/** Dựng payload gửi sticky từ bản ghi đã lưu. */
function stickyPayload(st: StickyEntry): any {
  if (st.kind === "embed" && st.embed) {
    const e = new EmbedBuilder()
      .setColor(st.embed.color ?? BRAND)
      .setTitle(st.embed.title.slice(0, 256))
      .setDescription(st.embed.description.slice(0, 4000));
    if (st.embed.image) e.setImage(st.embed.image);
    if (st.embed.footer) e.setFooter({ text: st.embed.footer.slice(0, 200) });
    return { embeds: [e] };
  }
  return { content: String(st.content || "").slice(0, 1000) };
}

/** Màu embed từ chuỗi hex khách nhập (#3178fc / 3178fc) -> số, sai thì null. */
function parseStickyColor(raw: string): number | null {
  const m = raw.trim().match(/^#?([0-9a-fA-F]{6})$/);
  return m ? parseInt(m[1], 16) : null;
}

async function getStickies(): Promise<StickyMap> {
  const s = await getSettings();
  try {
    const m = JSON.parse(s.discord_stickies || "{}");
    return m && typeof m === "object" ? (m as StickyMap) : {};
  } catch { return {}; }
}

async function saveStickies(map: StickyMap) {
  stickyCache = { at: Date.now(), map };
  await setSetting("discord_stickies", JSON.stringify(map));
}

let stickyCache: { at: number; map: StickyMap } | null = null;
async function getStickiesCached(): Promise<StickyMap> {
  if (stickyCache && Date.now() - stickyCache.at < 30_000) return stickyCache.map;
  const map = await getStickies();
  stickyCache = { at: Date.now(), map };
  return map;
}

/* ---------------- Autoresponder (lib/autoresponder) ----------------
 * Tự động phản hồi theo từ khoá — cấu hình TOÀN BỘ ở Mini App admin,
 * KHÔNG có lệnh quản lý. Cache cấu hình theo guild nạp lại tối đa
 * mỗi 30 giây (như sticky): Mini App sửa là bot ăn theo, không cần
 * restart. Một tin chỉ bắn tối đa MỘT responder (priority cao nhất
 * thắng — pickAutoresponder). Tin @mention bot thuộc đường Chat AI
 * nên engine không chen (chống trả lời đôi); tin webhook, tin hệ
 * thống và tin của chính bot luôn bị bỏ qua. */

let arCache: { at: number; byGuild: Map<string, ArEngineData> } | null = null;
const arBrokenRegexLogged = new Set<string>();
/** Lượt đã pick nhưng chưa ghi log (audit A3): cộng vào stats khi xét
 *  cổng để cooldown/limit/trần tổng không bị vượt trong cửa sổ chờ
 *  gửi (delaySec) và khi nhiều tin đến cùng lúc. */
const arInflight = new ArInflightTracker();
/** Chuỗi tuần tự hoá phần pick theo guild (audit A3): hai tin đến
 *  cùng lúc không được cùng đọc stats cũ rồi cùng qua cổng — pick +
 *  đăng ký lượt đang bay phải là một bước không bị chen ngang. */
const arPickChains = new Map<string, Promise<void>>();

async function getArEngineDataCached(guildId: string): Promise<ArEngineData> {
  if (!arCache || Date.now() - arCache.at >= 30_000) {
    arCache = { at: Date.now(), byGuild: new Map() };
  }
  const hit = arCache.byGuild.get(guildId);
  if (hit) return hit;
  const data = await loadArEngineData(guildId);
  arCache.byGuild.set(guildId, data);
  return data;
}

/** Gửi NGAY một response của autoresponder (đường delaySec = 0):
 *  retry 1 lần sau 2s, ghi log SENT/FAILED + tăng đếm ở lib.
 *  deleteTrigger chạy sau khi gửi thành công; thiếu quyền xoá thì
 *  bỏ qua êm (ghi journal). Lượt có delay KHÔNG đi đường này nữa —
 *  chúng vào hàng đợi bền AutoresponderPending và do sweep giao
 *  (đợt O1: setTimeout trong bộ nhớ mất lượt khi bot restart). */
async function deliverAutoresponse(args: {
  message: any;
  responder: ArConfig;
  responseIndex: number;
  triggerText: string;
  /** Gọi đúng 1 lần khi lượt gửi kết thúc hẳn (audit A3: settle tracker). */
  onSettled?: () => void;
}): Promise<void> {
  const { message, responder: r } = args;
  try {
    const resp = r.responses[args.responseIndex];
    if (!resp) return;
    const payload = buildArPayload(resp, {
      responderId: r.id,
      userId: String(message.author.id),
      channelId: String(message.channelId),
      guildName: String(message.guild?.name || ""),
    });
    const base = { responderId: r.id, guildId: String(message.guild.id), userId: String(message.author.id), channelId: String(message.channelId), triggerText: args.triggerText };
    try {
      const attempt = async () => {
        if (r.dmMode) return await message.author.send(payload);
        if (r.replyMode) {
          return await message.reply({
            ...payload,
            allowedMentions: { ...payload.allowedMentions, repliedUser: payload.allowedMentions.users.length > 0 },
          });
        }
        return await message.channel.send(payload);
      };
      try { await attempt(); }
      catch { await new Promise((res) => setTimeout(res, 2000)); await attempt(); }
      await recordArTrigger({ ...base, status: "SENT" }).catch((e) => console.error("[bot] autoresponder log", e));
      if (r.deleteTrigger) {
        await message.delete().catch((e: unknown) => console.error("[bot] autoresponder xoá tin kích hoạt lỗi:", e instanceof Error ? e.message : e));
      }
    } catch (e) {
      await recordArTrigger({ ...base, status: "FAILED", error: e instanceof Error ? e.message : String(e) })
        .catch((err) => console.error("[bot] autoresponder log", err));
    }
  } finally {
    args.onSettled?.();
  }
}

/* ---------------- Hàng đợi bền delay (đợt O1) ----------------
 * Sweep mỗi 5 giây + chạy ngay khi bot ready (xử lý hàng quá hạn
 * sau restart): nhận việc nguyên tử ở lib (CAS claimId — không giao
 * trùng), giao bằng snapshot payload đã chốt lúc pick. Hàng quá hạn
 * xa (bot chết nhiều giờ) vẫn giao khi bot sống lại, trừ responder
 * đã tắt/xoá (lib chốt SKIPPED / cascade). */

let arSweepRunning = false;
let arSweepTimer: ReturnType<typeof setInterval> | null = null;

async function fetchArChannel(guildId: string, channelId: string): Promise<any> {
  if (!client) return null;
  const guild: any = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) return null;
  const channel: any = await guild.channels.fetch(channelId).catch(() => null);
  return channel && typeof channel.send === "function" ? channel : null;
}

/** Giao một lượt pending: đúng ngữ nghĩa đường gửi ngay (dmMode
 *  thắng, replyMode bám tin kích hoạt — tin đã bị xoá thì gửi
 *  thường vào kênh, không lỗi), retry 1 lần sau 2s, deleteTrigger
 *  thực hiện tại thời điểm giao sau khi gửi thành công. Ném lỗi ra
 *  ngoài khi hết retry để lib chốt FAILED + ghi log. */
async function deliverArPendingRow(row: ArPendingClaim & { payload: NonNullable<ArPendingClaim["payload"]> }): Promise<void> {
  const payload = row.payload;
  const attempt = async () => {
    if (row.dmMode) {
      if (!client) throw new Error("Bot chưa sẵn sàng.");
      const user: any = await client.users.fetch(row.userId);
      return await user.send(payload);
    }
    const channel = await fetchArChannel(row.guildId, row.channelId);
    if (!channel) throw new Error("Kênh không còn tồn tại hoặc bot không gửi được vào kênh.");
    if (row.replyMode) {
      const msg: any = await channel.messages.fetch(row.messageId).catch(() => null);
      if (msg) {
        return await msg.reply({
          ...payload,
          allowedMentions: { ...payload.allowedMentions, repliedUser: payload.allowedMentions.users.length > 0 },
        });
      }
      // Tin kích hoạt đã bị xoá -> gửi thường vào kênh, không lỗi.
    }
    return await channel.send(payload);
  };
  try { await attempt(); }
  catch { await sleep(2000); await attempt(); }
  if (row.deleteTrigger) {
    try {
      const channel = await fetchArChannel(row.guildId, row.channelId);
      const msg: any = channel ? await channel.messages.fetch(row.messageId).catch(() => null) : null;
      if (msg) await msg.delete();
    } catch (e) {
      console.error("[bot] autoresponder xoá tin kích hoạt (hàng đợi) lỗi:", e instanceof Error ? e.message : e);
    }
  }
}

async function sweepArPendingOnce(): Promise<void> {
  if (arSweepRunning) return;
  arSweepRunning = true;
  try {
    const res = await runArPendingSweep({ deliver: deliverArPendingRow });
    if (res.claimed > 0) {
      console.log(`[bot] autoresponder hàng đợi: ${res.sent} SENT, ${res.failed} FAILED, ${res.skipped} SKIPPED (nhận ${res.claimed})`);
    }
  } catch (e) {
    console.error("[bot] autoresponder sweep", e);
  } finally {
    arSweepRunning = false;
  }
}

function startArPendingSweep(): void {
  if (arSweepTimer) return;
  void sweepArPendingOnce(); // xử lý ngay hàng quá hạn sau restart
  arSweepTimer = setInterval(() => { void sweepArPendingOnce(); }, 5000);
}

async function handleAutoresponderMessage(message: any) {
  try {
    if (!message || !message.guild || !message.channel?.send) return;
    const botId = client?.user?.id;
    if (!botId) return;
    if (message.webhookId || message.system) return;
    if (!message.author || message.author.id === botId) return;
    const content = String(message.content || "");
    // @mention bot shop -> đường Chat AI sở hữu, engine không chen.
    if (content && parseMentionChat(content, botId).mentioned) return;
    const guildId = String(message.guild.id);
    // Phần pick chạy TUẦN TỰ theo guild (audit A3): pick + đăng ký
    // lượt đang bay là một bước không chen ngang, nên hai tin đến
    // cùng lúc không thể cùng qua cổng giới hạn bằng stats cũ.
    const prev = arPickChains.get(guildId) || Promise.resolve();
    const task = prev.then(() => arPickAndDeliver(message, content, guildId));
    arPickChains.set(guildId, task.catch(() => {}));
    await task;
  } catch (e) { console.error("[bot] autoresponder", e); }
}

/** Phần pick + bắn của engine (chạy trong chuỗi tuần tự theo guild). */
async function arPickAndDeliver(message: any, content: string, guildId: string): Promise<void> {
  const data = await getArEngineDataCached(guildId);
  if (!data.responders.length) return;
  const authorIsBot = !!message.author.bot;
  if (authorIsBot && !data.responders.some((r) => !r.ignoreBots)) return;
  if (!content && !data.responders.some((r) => r.matchType === "ANY")) return;
  for (const r of data.responders) {
    const broken = arRegexBroken(r);
    if (broken && !arBrokenRegexLogged.has(`${r.id}:${broken}`)) {
      arBrokenRegexLogged.add(`${r.id}:${broken}`);
      console.error(`[bot] autoresponder #${r.id}: regex không biên dịch được, responder bị bỏ qua: ${broken}`);
    }
  }
  // Member chỉ fetch khi có responder cần role/staff (đỡ tốn API).
  const needsMember = data.responders.some((r) => r.roleIds.length > 0 || r.ignoreStaff);
  let member = message.member ?? null;
  if (!member && needsMember) {
    member = await message.guild.members.fetch(message.author.id).catch(() => null);
  }
  const memberRoleIds: string[] = member?.roles?.cache ? [...member.roles.cache.keys()] : [];
  const perms = member?.permissions;
  const isStaff = !!(
    perms?.has?.(PermissionFlagsBits.Administrator) ||
    perms?.has?.(PermissionFlagsBits.ManageGuild) ||
    memberRoleIds.some((id) => data.staffRoleIds.includes(id))
  );
  const authorId = String(message.author.id);
  const pick = await pickAutoresponder(
    data.responders,
    {
      content,
      channelId: String(message.channelId),
      isTicketChannel: data.ticketChannelIds.has(String(message.channelId)),
      memberRoleIds,
      isStaff,
      authorIsBot,
      now: new Date(),
    },
    async (responderId) => {
      const [stats, totalSent, pending] = await Promise.all([
        getArUserStats(responderId, authorId),
        getArTotalSent(responderId),
        getArPendingGateStats(responderId, authorId),
      ]);
      // Cộng lượt đang bay (đã pick, chưa ghi log) — audit A3 — và
      // lượt chờ trong hàng đợi bền (đợt O1). Một lượt nằm ở đúng
      // một trong hai nơi nên cộng cả hai không đếm trùng.
      const merged = arInflight.mergeStats(responderId, authorId, stats, totalSent);
      return mergeArPendingStats(merged.stats, merged.totalSent, pending);
    },
  );
  if (!pick) return;
  const excerpt = content.slice(0, 200);
  const triggerText = pick.matchedTrigger
    ? `${pick.matchedTrigger} — ${excerpt}`.slice(0, 255)
    : excerpt || "(tin không có chữ)";
  const r = pick.responder;
  if (r.delaySec > 0) {
    // Hàng đợi BỀN (đợt O1): ghi pending kèm snapshot payload đã
    // render chốt NGAY trong chuỗi tuần tự — pick kế tiếp thấy ngay
    // qua stats hàng đợi, bot restart không mất lượt. Không đăng ký
    // tracker đang bay cho đường này (tránh đếm trùng).
    const resp = r.responses[pick.responseIndex];
    if (!resp) return;
    const payload = buildArPayload(resp, {
      responderId: r.id,
      userId: authorId,
      channelId: String(message.channelId),
      guildName: String(message.guild?.name || ""),
    });
    await enqueueArPending({
      responderId: r.id,
      guildId,
      channelId: String(message.channelId),
      userId: authorId,
      messageId: String(message.id),
      responseIndex: pick.responseIndex,
      payload,
      triggerText,
      replyMode: r.replyMode,
      dmMode: r.dmMode,
      deleteTrigger: r.deleteTrigger,
      deliverAt: new Date(Date.now() + Math.min(r.delaySec, 60) * 1000),
    });
    return;
  }
  // Đường gửi ngay: đăng ký lượt đang bay NGAY trong chuỗi tuần tự,
  // trước khi bắn nền (audit A3).
  arInflight.register(r.id, authorId, Date.now());
  void deliverAutoresponse({
    message, responder: r, responseIndex: pick.responseIndex, triggerText,
    onSettled: () => arInflight.settle(r.id, authorId),
  });
}

/** Select menu trong response (customId `ar:<responderId>`, value =
 *  responseIndex): gửi response tương ứng của CHÍNH responder đó.
 *  Không kích hoạt lại engine (là interaction, không phải tin nhắn);
 *  vẫn ghi log SENT với triggerText "(menu)". */
async function handleAutoresponderSelect(interaction: any) {
  const responderId = parseInt(String(interaction.customId).split(":")[1] || "") || 0;
  const idx = Number(interaction.values?.[0]);
  const fail = async (msg: string) => { await interaction.reply({ content: msg, ephemeral: true }).catch(() => {}); };
  if (!responderId || !Number.isInteger(idx)) return fail("Lựa chọn này không còn hợp lệ.");
  const row = await prisma.autoresponder.findUnique({ where: { id: responderId } });
  if (!row || !row.enabled || row.guildId !== String(interaction.guildId || "")) {
    return fail("Nội dung này đã bị tắt hoặc gỡ bỏ.");
  }
  const cfg = arRowToConfig(row as never);
  const resp = cfg.responses[idx];
  if (!resp) return fail("Lựa chọn này không còn hợp lệ.");
  // Cổng điều kiện + giới hạn (audit 2026-11-29, A2): lượt chọn menu
  // phải qua đúng cổng như tin nhắn thường — kênh áp dụng, role yêu
  // cầu, khung giờ, ticketOnly, cooldown (có sàn riêng cho menu),
  // perUserLimit, maxTriggers. Trước đây handler gửi ngay không kiểm
  // gì: ai cũng bấm không giới hạn, mỗi lần bot đăng 1 tin công khai.
  const guildId = String(interaction.guildId || "");
  const data = await getArEngineDataCached(guildId).catch(() => null);
  const member: any = interaction.member ?? null;
  const memberRoleIds: string[] = member?.roles?.cache
    ? [...member.roles.cache.keys()]
    : Array.isArray(member?.roles) ? member.roles.map(String) : [];
  let isStaff = memberRoleIds.some((id) => (data?.staffRoleIds || []).includes(id));
  const perms: any = member?.permissions;
  if (!isStaff && perms) {
    if (typeof perms.has === "function") {
      isStaff = !!(perms.has(PermissionFlagsBits.Administrator) || perms.has(PermissionFlagsBits.ManageGuild));
    } else if (typeof perms === "string" || typeof perms === "bigint" || typeof perms === "number") {
      const bits = BigInt(perms as any);
      isStaff = (bits & BigInt(PermissionFlagsBits.Administrator)) !== BigInt(0) || (bits & BigInt(PermissionFlagsBits.ManageGuild)) !== BigInt(0);
    }
  }
  const [menuStats, menuTotal] = await Promise.all([
    getArUserStats(responderId, String(interaction.user.id)),
    getArTotalSent(responderId),
  ]);
  const gateOk = arSelectGate(cfg, {
    content: "",
    channelId: String(interaction.channelId || ""),
    isTicketChannel: data?.ticketChannelIds.has(String(interaction.channelId || "")) ?? false,
    memberRoleIds,
    isStaff,
    authorIsBot: !!interaction.user.bot,
    now: new Date(),
  }, menuStats, menuTotal);
  if (!gateOk) return fail("Bạn chưa thể chọn mục này (giới hạn của Autoresponder).");
  const payload = buildArPayload(resp, {
    responderId,
    userId: String(interaction.user.id),
    channelId: String(interaction.channelId || ""),
    guildName: String(interaction.guild?.name || ""),
  });
  const base = {
    responderId, guildId: String(interaction.guildId || ""),
    userId: String(interaction.user.id), channelId: String(interaction.channelId || ""),
    triggerText: "(menu)",
  };
  try {
    await interaction.reply(payload);
    await recordArTrigger({ ...base, status: "SENT" }).catch((e) => console.error("[bot] autoresponder log", e));
  } catch (e) {
    await recordArTrigger({ ...base, status: "FAILED", error: e instanceof Error ? e.message : String(e) })
      .catch((err) => console.error("[bot] autoresponder log", err));
    return fail("Chưa gửi được nội dung này, thử lại sau nhé.");
  }
}

const stickyLastAt = new Map<string, number>();
/** Giữ tin sticky ở cuối kênh: có tin mới chen vào thì xoá bản sticky cũ
 * và đăng lại ở đáy (chống spam bằng nhịp tối thiểu 5 giây/kênh). */
async function handleStickyMessage(message: any) {
  try {
    if (!message || message.author?.bot || !message.guild || !message.channelId) return;
    const stickies = await getStickiesCached();
    const st = stickies[message.channelId];
    // off = admin tắt tạm ở Mini App/dashboard: giữ entry nhưng
    // không ghim lại cho tới khi bật lại (lib/discord-sticky).
    if (!st || st.off || message.id === st.msgId) return;
    const now = Date.now();
    if (now - (stickyLastAt.get(message.channelId) || 0) < 5000) return;
    stickyLastAt.set(message.channelId, now);
    const ch = message.channel;
    if (!ch?.send) return;
    if (st.msgId) {
      const old = await ch.messages.fetch(st.msgId).catch(() => null);
      if (old) await old.delete().catch(() => {});
    }
    const sent = await ch.send(stickyPayload(st)).catch(() => null);
    if (sent) {
      st.msgId = sent.id;
      await saveStickies(stickies);
    }
  } catch { /* sticky lỗi không được làm phiền luồng chính */ }
}

async function handleLegitMessage(message: any) {
  try {
    if (!message || message.author?.bot || !message.guild) return;
    const content = String(message.content || "").trim();
    if (!/^\+legit(\s|$)/i.test(content)) return;
    const s = await getSettings();
    if (!s.discord_ch_vouch || message.channelId !== s.discord_ch_vouch) return;
    const rest = content.replace(/^\+legit/i, "").trim();
    await message.delete().catch(() => {});
    let rating = 5;
    let comment = rest;
    const m = rest.match(/^([1-5])(?:\s+([\s\S]*))?$/);
    if (m) { rating = parseInt(m[1]); comment = (m[2] || "").trim(); }
    if (!comment) {
      await message.author.send("Cú pháp feedback: nhắn `+legit <nội dung>` ngay trong kênh feedback. Muốn chấm sao thì thêm số 1–5 ở đầu, ví dụ: `+legit 5 giao hàng siêu nhanh`.").catch(() => {});
      return;
    }
    const r = await createDiscordVouch({ discordId: message.author.id, rating, comment });
    if (!r.ok) {
      await message.author.send(`Chưa đăng được feedback: ${r.error}`).catch(() => {});
      return;
    }
    await postVouchPublic({ userId: message.author.id, avatarUrl: message.author.displayAvatarURL(), orderId: r.orderId, rating, comment });
  } catch (e) { console.error("[bot] legit message", e); }
}

/* ---------------- Lệnh tương tác GIF (lib/discord-reactions) ----------------
 * Hai cửa vào, MỘT lõi: (1) lệnh PREFIX trong tin nhắn thường
 * (mặc định "p": pkiss @user / pkiss — cần MESSAGE CONTENT INTENT,
 * xem ghi chú ở buildClient/startBot); (2) lệnh gộp /reaction.
 * Cooldown 4 giây/người dùng dùng chung cả hai cửa (lib giữ dấu). */

/** Dựng payload (câu chữ + embed GIF) cho một lần tương tác. API
 *  GIF lỗi → vẫn gửi câu chữ kèm ghi chú ngắn, không crash. */
async function buildReactionPayload(reaction: string, senderId: string, targetId: string | null) {
  const kind = reactionKind(senderId, targetId, client?.user?.id ?? null);
  const text = reactionText(reaction, kind, {
    sender: `<@${senderId}>`,
    target: targetId ? `<@${targetId}>` : undefined,
    // Tên bot TỰ XƯNG trong câu trả lời chỉ là "Puni" (lệnh Tín
    // 2026-11-28 18:48) — KHÔNG dùng username đầy đủ "Puni bán hàng".
    botName: BOT_SHORT_NAME,
  });
  const gif = await fetchReactionGif(reaction);
  if (!gif) return { content: `${text}\n(API GIF đang bận, chưa tải được ảnh — thử lại sau nhé 😅)` };
  const embed = new EmbedBuilder().setColor(BRAND).setImage(gif).setFooter({ text: "GIF · OtakuGIFs" });
  return { content: text, embeds: [embed] };
}

/** Cửa PREFIX: tin nhắn "p<reaction> [@user]". Không khớp mẫu /
 *  đang cooldown → im lặng tuyệt đối (không spam lỗi vào kênh). */
async function handleReactionMessage(message: any) {
  try {
    if (!message || message.author?.bot || !message.guild || !message.channel?.send) return;
    const content = String(message.content || "");
    if (!content.trim()) return;
    const s = await getSettings();
    const prefix = normalizeReactionPrefix(s.discord_reaction_prefix);
    const parsed = parseReactionCommand(content, prefix);
    if (!parsed) return;
    if (reactionCooldownRemaining(message.author.id) > 0) return;
    markReactionUsed(message.author.id);
    const payload = await buildReactionPayload(parsed.reaction, message.author.id, parsed.targetId);
    await message.channel.send(payload).catch(() => {});
  } catch (e) { console.error("[bot] reaction message", e); }
}

/* ---------------- Chat với Puni khi @mention (lib/discord-chat) ----------------
 * "@Puni" trống -> câu chào dựng sẵn; "@Puni <câu hỏi>" -> AI trả
 * lời (persona Puni + ngữ cảnh shop thật). AI tắt/chưa cấu hình ->
 * mention kèm câu hỏi = im lặng. Chỉ kênh guild, chỉ mention TRỰC
 * TIẾP bot trong chính tin đó (reply tới người khác không mention
 * bot thì bỏ qua), không giành tin với lệnh reaction prefix
 * ("pkiss @Puni" là câu tag bot của hệ reaction). */
async function handleMentionChatMessage(message: any) {
  try {
    if (!message || message.author?.bot || !message.guild || !message.channel?.send) return;
    const botId = client?.user?.id;
    if (!botId) return;
    const content = String(message.content || "");
    const parsed = parseMentionChat(content, botId);
    if (!parsed.mentioned) return;
    const s = await getSettings();
    const prefix = normalizeReactionPrefix(s.discord_reaction_prefix);
    if (parseReactionCommand(content, prefix)) return;
    if (parseGiveawayPrefixCommand(content, prefix)) return;
    // Ngữ cảnh shop chỉ dựng khi AI thật sự sẽ chạy (đỡ tốn query
    // cho mention trống / lúc AI đang tắt).
    let contextText = "";
    if (parsed.question && chatAiConfigFromSettings(s).configured) {
      const groups = await buildCatalogGroups().catch(() => [] as Awaited<ReturnType<typeof buildCatalogGroups>>);
      contextText = buildShopChatContext({
        settings: s, groups, ticketChannelId: s.discord_ch_ticket || "",
      });
    }
    const outcome = await answerMentionChat({
      settings: s, question: parsed.question, userId: message.author.id, contextText,
      // Lỗi AI phải vào journal (member chỉ thấy câu dự phòng):
      // không có dòng này thì sự cố như key dán nhầm loại là mù tịt.
      onError: (e) => console.error("[bot] mention chat AI lỗi:", e instanceof Error ? e.message : e),
    });
    if (outcome.action === "silent") return;
    // parse: [] = nội dung AI sinh không ping trúng ai (chống lạm
    // dụng @everyone/@role trong câu trả lời); chỉ ping người hỏi.
    await message
      .reply({ content: outcome.text, allowedMentions: { parse: [], repliedUser: true } })
      .catch(() => {});
  } catch (e) { console.error("[bot] mention chat", e); }
}

/* ---------------- Chat với Puni khi REPLY vào tin của bot ----------------
 * Kiểu kích hoạt thứ hai (lệnh Tín 2026-11-28 22:08): khách reply
 * (Discord reply) vào một tin nhắn DO BOT gửi -> nội dung reply
 * là câu hỏi cho CÙNG đường AI của lib/discord-chat (cùng ngữ
 * cảnh shop, khoá phạm vi, cooldown THEO USER dùng chung với
 * đường mention — đều qua answerMentionChat). Chốt biên nằm ở
 * parseReplyChatTrigger (thuần, có test): tin gốc phải của bot,
 * không phải board đứng (msgId lưu settings — chốt rẻ TRƯỚC khi
 * fetch tin gốc), reply đồng thời @mention bot thì đường mention
 * thắng (hàm này tự rút), reply không có chữ -> bỏ qua, không có
 * nhánh chào riêng (có chữ là vào thẳng AI; AI tắt -> im lặng).
 * Trả lời bằng reply Discord vào chính tin của khách. */
async function handleReplyChatMessage(message: any) {
  try {
    if (!message || message.author?.bot || message.webhookId || !message.guild || !message.channel?.send) return;
    const botId = client?.user?.id;
    if (!botId) return;
    const referenceMessageId = message.reference?.messageId ? String(message.reference.messageId) : "";
    if (!referenceMessageId) return;
    const content = String(message.content || "");
    // @mention bot trong cùng tin -> đường mention xử lý, hàm này
    // rút ngay để không bao giờ trả lời trùng hai lần.
    if (parseMentionChat(content, botId).mentioned) return;
    const s = await getSettings();
    // Board đứng: đối chiếu msgId đã lưu trong settings TRƯỚC,
    // khỏi tốn lượt fetch tin gốc cho các reply vào board.
    const boardIds = collectBoardMessageIds(s);
    if (boardIds.has(referenceMessageId)) return;
    // Không giành tin với lệnh reaction prefix (như đường mention:
    // "pkiss @user" reply vào tin bot vẫn là lệnh reaction).
    const prefix = normalizeReactionPrefix(s.discord_reaction_prefix);
    if (parseReactionCommand(content, prefix)) return;
    if (parseGiveawayPrefixCommand(content, prefix)) return;
    // Fetch tin gốc để đối chiếu tác giả (tin đã xoá/không đọc
    // được -> bỏ qua). Chỉ fetch khi đã qua mọi chốt rẻ ở trên.
    const referenced = await message.fetchReference().catch(() => null);
    if (!referenced) return;
    const trig = parseReplyChatTrigger({
      content,
      referenceMessageId,
      referencedAuthorId: referenced.author?.id ?? null,
      botId,
      boardMessageIds: boardIds,
    });
    if (!trig.trigger) return;
    // Ngữ cảnh shop chỉ dựng khi AI thật sự sẽ chạy (như mention).
    let contextText = "";
    if (chatAiConfigFromSettings(s).configured) {
      const groups = await buildCatalogGroups().catch(() => [] as Awaited<ReturnType<typeof buildCatalogGroups>>);
      contextText = buildShopChatContext({
        settings: s, groups, ticketChannelId: s.discord_ch_ticket || "",
      });
    }
    const outcome = await answerMentionChat({
      settings: s, question: trig.question, userId: message.author.id, contextText,
      onError: (e) => console.error("[bot] reply chat AI lỗi:", e instanceof Error ? e.message : e),
    });
    if (outcome.action === "silent") return;
    await message
      .reply({ content: outcome.text, allowedMentions: { parse: [], repliedUser: true } })
      .catch(() => {});
  } catch (e) { console.error("[bot] reply chat", e); }
}

/** Cửa SLASH /reaction: cùng lõi với prefix; reaction lạ → báo
 *  ephemeral; đang cooldown → báo ephemeral số giây còn lại. */
async function handleReactionSlash(interaction: any) {
  const reaction = String(interaction.options.getString("reaction", true)).toLowerCase().trim();
  if (!REACTION_DEFS[reaction]) {
    await interaction.reply({ content: `Không có tương tác "${reaction}". Gõ vài chữ trong ô reaction để chọn từ danh sách gợi ý nhé.`, ephemeral: true });
    return;
  }
  const remain = reactionCooldownRemaining(interaction.user.id);
  if (remain > 0) {
    await interaction.reply({ content: `Chậm lại chút — chờ ${Math.ceil(remain / 1000)} giây nữa mới dùng tiếp được nhé 😅`, ephemeral: true });
    return;
  }
  markReactionUsed(interaction.user.id);
  const target = interaction.options.getUser("user");
  await interaction.deferReply();
  const payload = await buildReactionPayload(reaction, interaction.user.id, target?.id ?? null);
  await interaction.editReply(payload);
}

function productPickerPayload(groups: any[], groupKey: string, page: number) {
  const g = groups.find((x) => x.key === groupKey);
  if (!g || !g.products.length) return null;
  const pg = catalogPage(g.products, page);
  const embed = new EmbedBuilder()
    .setColor(BRAND)
    .setTitle(g.label)
    .setDescription(
      (pg.pages > 1 ? `Trang ${pg.page + 1}/${pg.pages} — ` : "") +
      "Chọn một sản phẩm để xem chi tiết và các gói:\n" +
      pg.items.map((x: any) => `• ${x.name} — từ ${dcVnd(x.min)}`).join("\n"),
    );
  const select = new StringSelectMenuBuilder()
    .setCustomId(`prodpick:${g.key}:${pg.page}`)
    .setPlaceholder("Chọn sản phẩm để xem giá và mua")
    .addOptions(pg.items.map((x: any) => ({
      label: x.name.slice(0, 100),
      value: String(x.id),
      description: `từ ${dcVnd(x.min)}`.slice(0, 100),
    })));
  const components: any[] = [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)];
  if (pg.pages > 1) {
    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`prodpage:${g.key}:${pg.page - 1}`).setLabel("Trang trước").setStyle(ButtonStyle.Secondary).setDisabled(pg.page <= 0),
      new ButtonBuilder().setCustomId(`prodpage:${g.key}:${pg.page + 1}`).setLabel("Trang sau").setStyle(ButtonStyle.Secondary).setDisabled(pg.page >= pg.pages - 1),
    ));
  }
  return { embeds: [embed], components };
}

/** Bấm dropdown/nút trên BOARD CÔNG KHAI thì trả lời bằng TIN ẨN
 *  cho riêng người bấm — board giữ nguyên cho mọi người (lệnh Tín
 *  2026-11-21: "khi chọn dropdown là gửi tin nhắn ẩn"). Bấm trong
 *  một tin ẩn sẵn (luồng xem chi tiết) thì cập nhật chính tin đó. */
async function updateOrEphemeral(interaction: any, payload: any) {
  const isEphemeralMsg = ((interaction.message?.flags?.bitfield ?? 0) & 64) === 64;
  if (isEphemeralMsg) { await interaction.update(payload); return; }
  if (typeof payload === "string") { await interaction.reply({ content: payload, ephemeral: true }); return; }
  await interaction.reply({ ...payload, ephemeral: true });
}

async function productDetailPayload(p: any, groupKey: string, page: number, selected: any = null, pkgPage: number = 0, serverName?: string) {
  const embed = new EmbedBuilder().setColor(BRAND).setTitle(p.name.slice(0, 250));
  if (p.tagline) embed.setDescription(String(p.tagline).slice(0, 300));
  // Ảnh sản phẩm: Top-Up / Gift Card / Game Key / Steam Gift /
  // Dịch vụ thủ công hiện LOGO ở ảnh NHỎ (thumbnail góc phải) —
  // lệnh Tín 2026-11-21; các khu khác giữ banner lớn như lệnh
  // 2026-11-20. p.imageUrl đã là logo ưu tiên (getCatalogProduct:
  // logoUrl trước, imageUrl sau).
  if (p.imageUrl && /^https?:\/\//.test(p.imageUrl)) {
    if (["topups", "giftcards", "gamekeys", "steam_gift", "manual"].includes(groupKey)) embed.setThumbnail(p.imageUrl);
    else embed.setImage(p.imageUrl);
  }
  const pk = catalogPage(p.variants, pkgPage);
  // Tồn kho thật CHỈ cho hàng kho tự động (đợt ví + kho 2026-11-20,
  // mẫu bot đối thủ): từng gói hiện "còn N" / "Hết hàng".
  const stock = await stockInfoForProduct(p.id);
  const stockTail = (v: any) => {
    if (!stock.isStock) return "";
    const n = stock.counts.get(v.id) || 0;
    return n > 0 ? ` · còn ${n}` : " · **Hết hàng**";
  };
  // KHÔNG liệt kê toàn bộ gói thành dòng chữ trong embed (lệnh Tín
  //  2026-11-21: màn chi tiết chỉ hiện thông tin game, gói nằm trong
  //  dropdown chọn gói — chọn gói nào mới hiện thông tin gói đó;
  //  giá + tồn kho đã có sẵn trong mô tả của từng lựa chọn).
  embed.addFields(
    { name: "Danh mục", value: p.groupLabel, inline: true },
    { name: "Đánh giá", value: p.ratingCount ? `${p.ratingAvg.toFixed(1)}/5 (${p.ratingCount} lượt)` : "Chưa có đánh giá", inline: true },
    { name: "Đã bán", value: String(p.sold), inline: true },
  );
  if (selected) {
    embed.addFields({ name: `Thông tin gói — ${selected.name}`.slice(0, 250), value: String(selected.detail || "Gói này chưa có thông tin chi tiết.").slice(0, 1024) });
  }
  if (p.buyNote) embed.addFields({ name: "Lưu ý khi mua", value: String(p.buyNote).slice(0, 1024) });
  if (p.warrantyInfo) embed.addFields({ name: "Bảo hành", value: String(p.warrantyInfo).slice(0, 1024) });
  if (p.usageGuide) embed.addFields({ name: "Hướng dẫn sử dụng", value: String(p.usageGuide).slice(0, 1024) });
  embed.setFooter({ text: `Giá tự cập nhật từ ${serverName || SERVER_NAME_FALLBACK} — chọn gói bên dưới để xem thông tin gói` });
  const select = new StringSelectMenuBuilder()
    .setCustomId(`pkgpick:${p.id}:${groupKey}:${page}:${pk.page}`)
    .setPlaceholder("Chọn gói để xem thông tin gói…")
    .addOptions(pk.items.map((v: any) => ({
      label: v.name.slice(0, 100),
      value: String(v.id),
      description: (dcVnd(v.price) + (v.warrantyDays > 0 ? ` · bảo hành ${v.warrantyDays} ngày` : "") + stockTail(v)).slice(0, 100),
    })));
  const buttons = [new ButtonBuilder().setCustomId(`prodpage:${groupKey}:${page}`).setLabel("Chọn sản phẩm khác").setStyle(ButtonStyle.Secondary)];
  if (pk.pages > 1) {
    buttons.push(new ButtonBuilder().setCustomId(`pkgpage:${p.id}:${groupKey}:${page}:${pk.page - 1}`).setLabel("Gói trước").setStyle(ButtonStyle.Secondary).setDisabled(pk.page <= 0));
    buttons.push(new ButtonBuilder().setCustomId(`pkgpage:${p.id}:${groupKey}:${page}:${pk.page + 1}`).setLabel("Gói sau").setStyle(ButtonStyle.Secondary).setDisabled(pk.page >= pk.pages - 1));
  }
  // Nút "Mua tự động" ở màn chi tiết đã GỠ HẲN (Tín lệnh
  // 2026-11-28: Mini App chỉ dành cho admin qua lệnh /admin).
  const sDetail = await getSettings();
  // Nút LINK mở kênh ticket để order (lệnh Tín 2026-11-21) — chỉ
  // hiện khi admin đã cấu hình kênh ticket và guild.
  if (sDetail.discord_ch_ticket && sDetail.discord_guild_id) {
    buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Vui lòng mở ticket để order").setURL(`https://discord.com/channels/${sDetail.discord_guild_id}/${sDetail.discord_ch_ticket}`));
  }
  const components: any[] = [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select),
    new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons),
  ];
  return { embeds: [embed], components };
}

/* ---------------- Kênh thống kê shop (lệnh Tín 2026-11-21) ---------------- */

/* (mốc nhịp làm mới kênh thống kê khai báo ở refreshStatChannels) */

/** Có nhân viên nào giữ role cấu hình đang online không (online/idle/
 *  dnd đều tính là đang trực). Cần PRESENCE INTENT; thiếu intent thì
 *  presence rỗng -> coi như đang nghỉ. */
async function staffOnlineNow(guild: any, roleId: string): Promise<boolean> {
  if (!roleId) return false;
  try {
    const members = await guild.members.fetch();
    for (const m of members.values()) {
      if (m.user.bot) continue;
      if (m.roles.cache.has(roleId) && m.presence && m.presence.status !== "offline") return true;
    }
  } catch { /* thiếu intent/quyền -> coi như không ai trực */ }
  return false;
}

const STAT_LOCK_OVERWRITES = (guild: any) => [
  { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] },
];

/** Hai nhịp làm mới (lệnh Tín 2026-11-21): nhóm NHANH (nhân viên
 *  trực ca, đã bán, đánh giá, trạng thái mở cửa) mỗi 1 PHÚT; nhóm
 *  CHẬM (khách hàng, giờ Open) mỗi 5 phút. Tên kênh chỉ đổi khi nội
 *  dung thật sự thay đổi nên nhịp 1 phút không chạm giới hạn đổi tên
 *  của Discord (2 lần/10 phút/kênh) trong vận hành thường. */
const STAT_FAST_KEYS = ["staff", "sold", "reviews", "status"] as const;
const STAT_SLOW_KEYS = ["customers", "open"] as const;
let lastStatFast = 0;
let lastStatSlow = 0;

/** Làm mới tên các kênh thống kê tới hạn; kênh bị xoá tay thì tạo
 *  lại trong category (tự lành như các board). Poller gọi mỗi vòng,
 *  /statsetup + /statconfig gọi ép (force) cả hai nhóm. */
async function refreshStatChannels(force = false) {
  if (!client?.isReady()) return;
  const nowMs = Date.now();
  const fastDue = force || nowMs - lastStatFast >= 60 * 1000;
  const slowDue = force || nowMs - lastStatSlow >= 5 * 60 * 1000;
  if (!fastDue && !slowDue) return;
  const s = await getSettings();
  const cfg = statConfigOf(s);
  if (!Object.keys(cfg.channels).length) return;
  const guild: any = s.discord_guild_id ? client.guilds.cache.get(s.discord_guild_id) : client.guilds.cache.first();
  if (!guild) return;
  if (fastDue) lastStatFast = nowMs;
  if (slowDue) lastStatSlow = nowMs;
  const stats = await getShopStats();
  const online = await staffOnlineNow(guild, cfg.roleId);
  const names = statChannelNames(cfg, stats, online, vnNowMinutes());
  const keys = [
    ...(fastDue ? STAT_FAST_KEYS : []),
    ...(slowDue ? STAT_SLOW_KEYS : []),
  ] as string[];
  let changed = false;
  for (const key of keys) {
    const id = (cfg.channels as any)[key];
    if (!id) continue;
    let ch: any = await client.channels.fetch(id).catch(() => null);
    if (!ch) {
      ch = await guild.channels.create({
        name: (names as any)[key], type: ChannelType.GuildVoice, parent: cfg.categoryId || undefined,
        permissionOverwrites: STAT_LOCK_OVERWRITES(guild),
      }).catch(() => null);
      if (ch) { (cfg.channels as any)[key] = ch.id; changed = true; }
      continue;
    }
    if (ch.name !== (names as any)[key]) await ch.setName((names as any)[key]).catch(() => {});
  }
  if (changed) await setSetting("discord_stat_channels", JSON.stringify(cfg.channels));
}

async function setupStatChannels(interaction: any) {
  if (!(await isBotAdmin(interaction))) { await interaction.reply({ content: "Bạn không có quyền dùng lệnh này.", ephemeral: true }); return; }
  const role = interaction.options.getRole("role", true);
  const s0 = await getSettings();
  const cfg0 = statConfigOf(s0);
  // Không điền giờ = giữ giờ đang cấu hình (không đè về mặc định)
  const openIn = interaction.options.getString("open") || cfg0.open;
  const closeIn = interaction.options.getString("close") || cfg0.close;
  if (parseHm(openIn) === null || parseHm(closeIn) === null) {
    await interaction.reply({ content: "Giờ phải đúng định dạng HH:mm (vd 08:00, 00:00).", ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  const guild: any = interaction.guild;
  const s = s0;
  const cfg = cfg0;
  let category: any = cfg.categoryId ? await interaction.client.channels.fetch(cfg.categoryId).catch(() => null) : null;
  if (!category) {
    category = await guild.channels.create({ name: "THÔNG TIN SHOP", type: ChannelType.GuildCategory });
    cfg.categoryId = category.id;
  }
  const newCfg: StatConfig = { ...cfg, open: openIn, close: closeIn, roleId: role.id };
  const stats = await getShopStats();
  const online = await staffOnlineNow(guild, role.id);
  const names = statChannelNames(newCfg, stats, online, vnNowMinutes());
  for (const key of STAT_CHANNEL_KEYS) {
    const existing: any = cfg.channels[key] ? await interaction.client.channels.fetch(cfg.channels[key]!).catch(() => null) : null;
    if (existing) {
      if (existing.name !== names[key]) await existing.setName(names[key]).catch(() => {});
      if (existing.parentId !== category.id) await existing.setParent(category.id).catch(() => {});
    } else {
      const ch = await guild.channels.create({
        name: names[key], type: ChannelType.GuildVoice, parent: category.id,
        permissionOverwrites: STAT_LOCK_OVERWRITES(guild),
      });
      cfg.channels[key] = ch.id;
    }
  }
  await setSetting("discord_stat_open", openIn);
  await setSetting("discord_stat_close", closeIn);
  await setSetting("discord_stat_role", role.id);
  await setSetting("discord_stat_category", cfg.categoryId);
  await setSetting("discord_stat_channels", JSON.stringify(cfg.channels));
  lastStatFast = Date.now();
  lastStatSlow = Date.now();
  await interaction.editReply({ content: `Đã tạo nhóm kênh thống kê trong mục **THÔNG TIN SHOP** — kênh voice bị khoá Connect, khách chỉ xem chứ không vào được.\n• Giờ hoạt động: **${openIn} – ${closeIn}** (giờ VN) · Role nhân viên: <@&${role.id}>\n• Nhân viên trực ca / đã bán / đánh giá / trạng thái mở cửa tự cập nhật mỗi 1 phút; khách hàng và giờ Open mỗi 5 phút (số liệu lấy từ hệ thống).\n• Đổi giờ + role: Admin → Discord Bot (mục Kênh thống kê) hoặc /statconfig ngay trên bot.` });
}

async function configStatChannels(interaction: any) {
  if (!(await isBotAdmin(interaction))) { await interaction.reply({ content: "Bạn không có quyền dùng lệnh này.", ephemeral: true }); return; }
  const openIn = interaction.options.getString("open");
  const closeIn = interaction.options.getString("close");
  if ((openIn && parseHm(openIn) === null) || (closeIn && parseHm(closeIn) === null)) {
    await interaction.reply({ content: "Giờ phải đúng định dạng HH:mm (vd 08:00, 00:00).", ephemeral: true });
    return;
  }
  if (openIn) await setSetting("discord_stat_open", openIn);
  if (closeIn) await setSetting("discord_stat_close", closeIn);
  const cfg = statConfigOf(await getSettings());
  const openNow = isOpenNow(parseHm(cfg.open) ?? 480, parseHm(cfg.close) ?? 0, vnNowMinutes());
  await interaction.reply({
    content: `Giờ hoạt động: **${cfg.open} – ${cfg.close}** (giờ VN, hiển thị trên kênh: Open: ${formatHm12(parseHm(cfg.open) ?? 480)} - ${formatHm12(parseHm(cfg.close) ?? 0)}) — shop đang **${openNow ? "mở cửa" : "đóng cửa"}**.\nRole nhân viên: ${cfg.roleId ? `<@&${cfg.roleId}>` : "chưa đặt — chạy /statsetup trước"}.`,
    ephemeral: true,
  });
  void refreshStatChannels(true).catch(() => {});
}

/* ---------------- Vòng đời ---------------- */

/** Dựng client + gắn mọi handler. Intent nâng cao (GuildMessages +
 *  MessageContent + GuildMessageReactions) phục vụ kênh feedback
 *  "+legit", lệnh PREFIX tương tác GIF (pkiss…, lib/discord-
 *  reactions) và cổng reaction của giveaway — chúng là intent ĐẶC
 *  QUYỀN, phải bật trong Discord Developer Portal (Privileged
 *  Gateway Intents). startBot thử intent nâng cao trước; nếu Discord
 *  từ chối (chưa bật ở Portal) thì tự lùi về intent cơ bản để bot bán
 *  hàng vẫn sống, các tính năng trên chỉ tạm tắt. */
function buildClient(intents: GatewayIntentBits[], partials?: Partials[]) {
  const c = new Client({ intents, ...(partials ? { partials } : {}) });
  c.once(Events.ClientReady, async (ready) => {
    startedAt = new Date();
    const s = await getSettings();
    const guild = s.discord_guild_id ? ready.guilds.cache.get(s.discord_guild_id) : ready.guilds.cache.first();
    await writeStatus({ online: true, botTag: ready.user.tag, guildName: guild?.name || "", memberCount: guild?.memberCount ?? null, since: startedAt.toISOString() });
    startArPendingSweep();
    await registerCommands(s).catch((e) => console.error("[bot] registerCommands", e));
    console.log(`[bot] online: ${ready.user.tag}`);
  });
  c.on("interactionCreate", (interaction) => { void handleInteraction(interaction); });
  c.on(Events.GuildMemberAdd, (member) => { void handleMemberJoin(member); });
  c.on(Events.MessageCreate, (message) => { void handleLegitMessage(message); void handleStickyMessage(message); void handleReactionMessage(message); void handleGiveawayPrefixMessage(message); void handleMentionChatMessage(message); void handleReplyChatMessage(message); void handleAutoresponderMessage(message); });
  c.on(Events.MessageReactionAdd, (reaction, user) => { void handleGiveawayReaction(reaction, user); });
  c.on("error", (e) => console.error("[bot] client error", e));
  return c;
}

async function startBot() {
  const s = await getSettings();
  const token = s.discord_bot_token;
  bootNonce = s.discord_bot_restart_nonce || "0";
  const advanced = [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildPresences, // trạng thái online của nhân viên cho kênh thống kê trực ca
  ];
  try {
    client = buildClient(advanced, [Partials.Message, Partials.Reaction, Partials.User, Partials.Channel]);
    await client.login(token);
  } catch (e) {
    console.error("[bot] login với intent nâng cao thất bại — lùi về intent cơ bản. Để bật +legit, cổng reaction giveaway và kênh thống kê trực ca: vào Discord Developer Portal > Bot > Privileged Gateway Intents, bật SERVER MEMBERS INTENT, MESSAGE CONTENT INTENT và PRESENCE INTENT.", e);
    const failedClient = client;
    try { await failedClient?.destroy(); } catch { /* client chưa kịp sống */ }
    client = buildClient([GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.DirectMessages]);
    await client.login(token);
  }
}

async function handleInteraction(interaction: any) {
  try {
    if (interaction.isAutocomplete()) {
      if (interaction.commandName === "reaction") {
        const q = (interaction.options.getString("reaction") || "").toLowerCase();
        const list = REACTION_NAMES.filter((n) => n.includes(q)).slice(0, 25);
        await interaction.respond(list.map((n) => ({ name: n, value: n })));
        return;
      }
      const q = interaction.options.getString("product") || "";
      const products = await prisma.premiumProduct.findMany({
        where: { active: true, name: { contains: q, mode: "insensitive" }, variants: { some: { active: true, NOT: { providerGroup: { startsWith: "telegram_" } } } } },
        orderBy: { name: "asc" }, take: 25, select: { id: true, name: true },
      });
      await interaction.respond(products.map((p) => ({ name: p.name.slice(0, 100), value: String(p.id) })));
      return;
    }
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "taodon") return void (await handleCreateOrder(interaction));
      if (interaction.commandName === "reaction") return void (await handleReactionSlash(interaction));
      if (interaction.commandName === "myorders") {
        const orders = await prisma.premiumOrder.findMany({ where: { source: "DISCORD", discordUserId: interaction.user.id }, orderBy: { id: "desc" }, take: 10, include: { variant: { include: { product: true } } } });
        if (!orders.length) { await interaction.reply({ content: "Bạn chưa có đơn nào.", ephemeral: true }); return; }
        const lines = orders.map((o) => `**${o.code}** — ${o.variant.product.name} (${o.variant.name}) × ${o.quantity} — ${dcVnd(o.total)} — ${STATUS_LABEL[o.status] || o.status}`);
        await interaction.reply({ content: lines.join("\n"), ephemeral: true });
        return;
      }
      if (interaction.commandName === "promo") {
        const code = interaction.options.getString("code", true);
        let orderCode = interaction.options.getString("order") || "";
        if (!orderCode) {
          const latest = await prisma.premiumOrder.findFirst({ where: { source: "DISCORD", discordUserId: interaction.user.id, status: "AWAITING_PAYMENT" }, orderBy: { id: "desc" } });
          if (!latest) { await interaction.reply({ content: "Bạn không có đơn nào đang chờ thanh toán.", ephemeral: true }); return; }
          orderCode = latest.code;
        }
        await interaction.deferReply({ ephemeral: true });
        try {
          const before = await prisma.premiumOrder.findUnique({ where: { code: orderCode } });
          const bundle = await applyDiscordPromo(orderCode, code, interaction.user.id);
          if (before) await deleteOldPaymentMessage(before);
          await sendPaymentEmbed(bundle.order, bundle.pp, bundle.payData);
          await interaction.editReply({ content: `Đã áp mã **${code.toUpperCase()}**: giảm ${dcVnd(bundle.discount)}, còn phải trả **${dcVnd(bundle.order.total)}**. Thông tin thanh toán cũ đã bị huỷ — dùng thông tin MỚI vừa gửi.` });
        } catch (e: any) {
          await interaction.editReply({ content: String(e?.message || e).slice(0, 300) });
        }
        return;
      }
      if (interaction.commandName === "huydon") {
        if (!(await isBotAdmin(interaction))) { await interaction.reply({ content: "Bạn không có quyền dùng lệnh này.", ephemeral: true }); return; }
        const code = interaction.options.getString("order", true).trim().toUpperCase();
        const ok = await cancelDiscordOrder(code);
        if (ok) {
          const order = await prisma.premiumOrder.findUnique({ where: { code } });
          if (order) await refreshMgmtCard(order);
          await interaction.reply({ content: `Đã huỷ đơn **${code}**.`, ephemeral: true });
        } else {
          await interaction.reply({ content: "Đơn không tồn tại hoặc không còn ở trạng thái chờ thanh toán.", ephemeral: true });
        }
        return;
      }

      if (interaction.commandName === "feedback") {
        const rating = interaction.options.getInteger("stars") || 5;
        const comment = interaction.options.getString("comment") || undefined;
        const orderCode = interaction.options.getString("order") || undefined;
        const r = await createDiscordVouch({ discordId: interaction.user.id, orderCode, rating, comment });
        await interaction.reply({
          content: r.ok ? `Cảm ơn bạn! Đánh giá ${rating} sao cho **${r.productName}** đã hiện lên trang sản phẩm trên web.` : r.error,
          ephemeral: true,
        });
        if (r.ok) await postVouchPublic({ userId: interaction.user.id, avatarUrl: interaction.user.displayAvatarURL(), orderId: r.orderId, rating, comment }).catch(() => {});
        return;
      }
      if (interaction.commandName === "deposit") {
        // Phase I: /deposit đã gỡ khỏi danh sách lệnh đăng ký — chỉ
        // còn stub này cho client Discord cũ chưa làm mới lệnh.
        await interaction.reply({ content: "Ví Discord đã ngừng hoạt động — shop không còn nạp ví. Mua hàng bây giờ thanh toán trực tiếp theo từng đơn (QR ngân hàng hoặc Crypto) ngay trong tin nhắn đặt hàng.", ephemeral: true });
        return;
      }

      /* ----- Tiện ích kênh cho mod: clear / nuke / sticky ----- */
      if (["clear", "nuke", "sticky"].includes(interaction.commandName)) {
        if (!(await isBotMod(interaction))) { await interaction.reply({ content: "Bạn không có quyền dùng lệnh này.", ephemeral: true }); return; }
        const channel: any = interaction.channel;
        if (!channel?.isTextBased?.() || !channel?.send) { await interaction.reply({ content: "Lệnh này chỉ dùng được trong kênh chữ.", ephemeral: true }); return; }

        if (interaction.commandName === "clear") {
          const n = interaction.options.getInteger("count", true);
          await interaction.deferReply({ ephemeral: true });
          const deleted = await channel.bulkDelete(n, true).catch(() => null);
          if (!deleted) {
            await interaction.editReply({ content: "Không xoá được — bot cần quyền Manage Messages, và tin nhắn quá 14 ngày không xoá hàng loạt được." });
            return;
          }
          await interaction.editReply({ content: `Đã xoá ${deleted.size} tin nhắn gần nhất trong kênh.` });
          await postModLog("Clear kênh", `<@${interaction.user.id}> đã xoá ${deleted.size} tin nhắn trong <#${channel.id}>`);
          return;
        }

        if (interaction.commandName === "nuke") {
          if (!(await isBotAdmin(interaction))) { await interaction.reply({ content: "Lệnh nuke chỉ dành cho admin của bot.", ephemeral: true }); return; }
          await interaction.deferReply({ ephemeral: true });
          const old: any = channel;
          let clone: any = null;
          try {
            clone = await old.clone({
              name: old.name,
              topic: old.topic ?? undefined,
              parent: old.parentId ?? undefined,
              permissionOverwrites: old.permissionOverwrites?.cache,
              position: old.position,
              rateLimitPerUser: old.rateLimitPerUser ?? 0,
              nsfw: !!old.nsfw,
              reason: `Nuke bởi ${interaction.user.tag || interaction.user.username}`,
            });
          } catch { /* clone lỗi -> báo ở dưới */ }
          if (!clone) { await interaction.editReply({ content: "Không nhân bản được kênh — bot cần quyền Manage Channels." }); return; }
          // Kênh vừa nuke là kênh bot đang dùng (đơn/flash…) thì
          // trỏ cấu hình sang kênh mới ngay, tránh bot mất kênh.
          const sN = await getSettings();
          const chKeys = ["discord_ch_flash", "discord_ch_orders", "discord_ch_modlog", "discord_ch_vouch", "discord_ch_delivery", "discord_ch_rank"] as const;
          for (const k of chKeys) {
            if (sN[k] === old.id) await setSetting(k, clone.id);
          }
          // Sticky thuộc về kênh cũ — kênh mới bắt đầu sạch.
          const stickies = await getStickies();
          if (stickies[old.id]) { delete stickies[old.id]; await saveStickies(stickies); }
          const notice = new EmbedBuilder().setColor(BRAND).setTitle("Kênh đã được làm mới")
            .setDescription(`Toàn bộ tin nhắn cũ đã bị xoá (nuke bởi <@${interaction.user.id}>).`);
          await clone.send({ embeds: [notice] }).catch(() => {});
          await old.delete(`Nuke bởi ${interaction.user.tag || interaction.user.username}`).catch(() => {});
          await postModLog("Nuke kênh", `<@${interaction.user.id}> đã nuke kênh **${old.name}** — kênh mới: <#${clone.id}>`);
          await interaction.editReply({ content: `Đã nuke kênh — kênh mới: <#${clone.id}>` }).catch(() => {});
          return;
        }

        // sticky
        const off = interaction.options.getBoolean("off") || false;
        const kind = interaction.options.getString("kind") || "message";
        const text = String(interaction.options.getString("content") || "").trim();
        const stickies = await getStickies();
        if (off) {
          const cur = stickies[channel.id];
          if (cur?.msgId) {
            const m = await channel.messages.fetch(cur.msgId).catch(() => null);
            if (m) await m.delete().catch(() => {});
          }
          delete stickies[channel.id];
          await saveStickies(stickies);
          await interaction.reply({ content: "Đã tắt sticky trong kênh này.", ephemeral: true });
          return;
        }
        if (kind === "embed") {
          // Thể loại EMBED: mở popup cho mod tự cấu hình embed
          // (tiêu đề / nội dung / màu / ảnh / dòng cuối) — việc lưu +
          // đăng sticky nằm ở handler stickymodal: bên dưới.
          const modal = new ModalBuilder().setCustomId(`stickymodal:${channel.id}`).setTitle("Cấu hình embed sticky");
          modal.addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder().setCustomId("title").setLabel("Tiêu đề embed").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(256)),
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder().setCustomId("desc").setLabel("Nội dung embed").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(4000)),
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder().setCustomId("color").setLabel("Màu viền hex (vd #3178fc, trống = mặc định)").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(7)),
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder().setCustomId("image").setLabel("Link ảnh lớn (https://… — không bắt buộc)").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(500)),
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder().setCustomId("footer").setLabel("Dòng cuối embed (không bắt buộc)").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200)),
          );
          await interaction.showModal(modal);
          return;
        }
        if (!text) { await interaction.reply({ content: "Nhập nội dung sticky (loại Message), chọn loại Embed để cấu hình embed, hoặc bật tuỳ chọn Tắt để gỡ sticky.", ephemeral: true }); return; }
        const content = text.slice(0, 1000);
        const cur = stickies[channel.id];
        if (cur?.msgId) {
          const m = await channel.messages.fetch(cur.msgId).catch(() => null);
          if (m) await m.delete().catch(() => {});
        }
        const sent = await channel.send({ content });
        stickies[channel.id] = { kind: "message", content, msgId: sent.id };
        await saveStickies(stickies);
        await interaction.reply({ content: "Đã đặt sticky — bot sẽ giữ tin này ở cuối kênh.", ephemeral: true });
        return;
      }

      if (interaction.commandName === "rank") {
        await interaction.deferReply({ ephemeral: true });
        const info = await getDiscordRankInfo(interaction.user.id);
        if (!info.tiers.length) { await interaction.editReply({ content: "Hệ thống rank chi tiêu chưa được bật." }); return; }
        await syncRankRoles(interaction.user.id).catch(() => null);
        const e = new EmbedBuilder().setColor(BRAND).setTitle("Rank chi tiêu của bạn");
        e.addFields({ name: "Tổng chi tiêu", value: dcVnd(info.spendVnd), inline: true });
        if (info.tier) {
          e.addFields({ name: "Rank hiện tại", value: `**${info.tier.name}**`, inline: false });
        } else {
          e.addFields({ name: "Rank hiện tại", value: "Chưa đạt rank nào", inline: false });
        }
        if (info.nextTier) {
          e.addFields({ name: "Rank tiếp theo", value: `**${info.nextTier.name}** — còn thiếu ${dcVnd(info.nextTier.minSpendVnd - info.spendVnd)} chi tiêu`, inline: false });
        } else if (info.tier) {
          e.addFields({ name: "Rank tiếp theo", value: "Bạn đang ở rank cao nhất.", inline: false });
        }
        const rankBanner = withBanner(e, BANNER_FILES.perks);
        await interaction.editReply({ embeds: [e], files: rankBanner.files });
        return;
      }

      if (interaction.commandName === "statsetup") { await setupStatChannels(interaction); return; }
      if (interaction.commandName === "statconfig") { await configStatChannels(interaction); return; }
      if (interaction.commandName === "admin") { await handleAdminCommandInteraction(interaction); return; }

      if (interaction.commandName === "profile") {
        // Hồ sơ thành viên: EMBED CHỮ với đúng dữ liệu thật của khách
        // mà trước đây ghép lên ảnh thẻ (lib/discord-profile) — lệnh
        // Tín 2026-11-28: bỏ ảnh thẻ, bot trả embed. Đăng CÔNG KHAI
        // trong kênh như trước.
        await interaction.deferReply();
        try {
          const s = await getSettings();
          const member: any = interaction.member;
          const displayName = String(
            member?.displayName || interaction.user.globalName || interaction.user.username || "Thành viên",
          ).slice(0, 26);
          const user = await getOrCreateDiscordUser(interaction.user.id, interaction.user.username);
          const info = await getDiscordRankInfo(interaction.user.id, s);
          const orders = await prisma.premiumOrder.count({
            where: {
              source: "DISCORD",
              discordUserId: interaction.user.id,
              status: { in: [...DISCORD_SPEND_STATUSES] },
            },
          });
          const created = new Date(user.createdAt);
          const data = buildDiscordProfileEmbed({
            displayName,
            memberNo: String(user.id).padStart(4, "0"),
            memberSince: `${String(created.getUTCMonth() + 1).padStart(2, "0")}/${created.getUTCFullYear()}`,
            spendText: discordMoneyText(info.spendVnd),
            ordersText: String(orders),
            progressPct: info.nextTier
              ? info.spendVnd / info.nextTier.minSpendVnd
              : info.tier
                ? 1
                : 0,
            remainText: info.nextTier
              ? discordMoneyText(info.nextTier.minSpendVnd - info.spendVnd)
              : null,
            nextRankName: info.nextTier?.name ?? null,
            maxRank: !!info.tier && !info.nextTier,
            avatarUrl: interaction.user.displayAvatarURL({ size: 256 }),
          });
          const e = new EmbedBuilder().setColor(BRAND).setTitle(data.title);
          if (data.thumbnail) e.setThumbnail(data.thumbnail);
          e.addFields(data.fields);
          await interaction.editReply({ embeds: [e] });
        } catch (e) {
          console.error("[bot] profile", e);
          await interaction.editReply({ content: "Không tải được hồ sơ thành viên lúc này, bạn thử lại sau ít phút nhé." }).catch(() => null);
        }
        return;
      }

      if (interaction.commandName === "giveaway") return void (await handleGiveawayCommand(interaction));
      if (interaction.commandName === "coupon") return void (await handleCouponCommand(interaction));
      if (interaction.commandName === "leaderboard") {
        // Cùng board tháng này như kênh rank, trả ẨN cho người hỏi
        // (không setTimestamp để tin này không bị nhận nhầm là board).
        const s = await getSettings();
        const built = await buildSpendBoardEmbed(s, "month");
        if (!built) { await interaction.reply({ content: "Tháng này chưa có ai có chi tiêu qua Discord.", ephemeral: true }); return; }
        built.embed.setFooter({ text: `${built.total} khách · chỉ mình bạn xem được tin này` });
        await interaction.reply({ embeds: [built.embed], ephemeral: true });
        return;
      }
    }
    if (interaction.isButton() && interaction.customId === "search:open") {
      const modal = new ModalBuilder().setCustomId("search:modal").setTitle("Tìm kiếm sản phẩm");
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("q").setLabel("Tên sản phẩm (vd: capcut, netflix)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100),
      ));
      await interaction.showModal(modal);
      return;
    }
    if (interaction.isModalSubmit() && interaction.customId === "search:modal") {
      const q = interaction.fields.getTextInputValue("q").trim();
      const groups = await buildCatalogGroups();
      const hits = searchCatalogProducts(groups, q, 10);
      if (!hits.length) {
        await interaction.reply({ content: `Không tìm thấy sản phẩm nào với từ khoá “${q.slice(0, 100)}”. Thử từ khoá ngắn hơn nhé.`, ephemeral: true });
        return;
      }
      const embed = new EmbedBuilder().setColor(BRAND).setTitle(`Kết quả tìm kiếm “${q.slice(0, 80)}”`)
        .setDescription(hits.map((h) => `• ${h.name} — ${h.groupLabel} — từ **${dcVnd(h.min)}**`).join("\n"));
      const select = new StringSelectMenuBuilder().setCustomId("searchpick").setPlaceholder("Chọn sản phẩm để xem chi tiết…")
        .addOptions(hits.map((h) => ({ label: h.name.slice(0, 100), value: String(h.id), description: `${h.groupLabel} — từ ${dcVnd(h.min)}`.slice(0, 100) })));
      await interaction.reply({ embeds: [embed], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)], ephemeral: true });
      return;
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith("stickymodal:")) {
      if (!(await isBotMod(interaction))) { await interaction.reply({ content: "Bạn không có quyền dùng lệnh này.", ephemeral: true }); return; }
      const channelId = interaction.customId.split(":")[1];
      let ch: any = interaction.channelId === channelId ? interaction.channel : null;
      if (!ch && client) ch = await client.channels.fetch(channelId).catch(() => null);
      if (!ch?.send) { await interaction.reply({ content: "Không tìm thấy kênh của sticky này.", ephemeral: true }); return; }
      const title = interaction.fields.getTextInputValue("title").trim();
      const description = interaction.fields.getTextInputValue("desc").trim();
      const colorRaw = interaction.fields.getTextInputValue("color").trim();
      const image = interaction.fields.getTextInputValue("image").trim();
      const footer = interaction.fields.getTextInputValue("footer").trim();
      let color: number | undefined;
      if (colorRaw) {
        const c = parseStickyColor(colorRaw);
        if (c === null) { await interaction.reply({ content: "Màu không hợp lệ — nhập dạng hex như #3178fc hoặc bỏ trống.", ephemeral: true }); return; }
        color = c;
      }
      if (image && !/^https?:\/\//i.test(image)) { await interaction.reply({ content: "Link ảnh phải bắt đầu bằng http:// hoặc https:// — hoặc bỏ trống.", ephemeral: true }); return; }
      const stickies = await getStickies();
      const cur = stickies[channelId];
      if (cur?.msgId) {
        const m = await ch.messages.fetch(cur.msgId).catch(() => null);
        if (m) await m.delete().catch(() => {});
      }
      const entry: StickyEntry = {
        kind: "embed",
        embed: { title, description, ...(color !== undefined ? { color } : {}), ...(image ? { image } : {}), ...(footer ? { footer } : {}) },
        msgId: "",
      };
      const sent = await ch.send(stickyPayload(entry));
      entry.msgId = sent.id;
      stickies[channelId] = entry;
      await saveStickies(stickies);
      await interaction.reply({ content: "Đã đặt sticky dạng EMBED — bot sẽ giữ embed này ở cuối kênh.", ephemeral: true });
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("ar:")) {
      await handleAutoresponderSelect(interaction);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId === "searchpick") {
      const productId = parseInt(interaction.values[0]) || 0;
      const p = await getCatalogProduct(productId);
      if (!p) { await interaction.update({ content: "Sản phẩm này vừa ngừng bán.", embeds: [], components: [] }); return; }
      const groups = await buildCatalogGroups();
      const g = groups.find((x) => x.products.some((pr) => pr.id === productId));
      await interaction.update(await productDetailPayload(p, g?.key || "premium", 0, null, 0, await serverNameFor(interaction.guildId, client)));
      return;
    }
    if (interaction.isStringSelectMenu() && (interaction.customId === "colpick" || interaction.customId.startsWith("colpick:"))) {
      // Board Trang trí Discord: chọn BỘ SƯU TẬP -> gửi TIN ẨN danh
      // sách sản phẩm của bộ sưu tập đó cho riêng người bấm.
      const cols = await buildCollectionGroups();
      const payload = productPickerPayload(cols as any, interaction.values[0], 0);
      if (!payload) { await updateOrEphemeral(interaction, "Bộ sưu tập này hiện không có sản phẩm nào đang bán."); return; }
      await updateOrEphemeral(interaction, payload);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("prodpick:")) {
      const [, groupKey, pageStr] = interaction.customId.split(":");
      const p = await getCatalogProduct(parseInt(interaction.values[0]) || 0);
      if (!p) { await updateOrEphemeral(interaction, { content: "Sản phẩm này vừa ngừng bán.", embeds: [], components: [] }); return; }
      await updateOrEphemeral(interaction, await productDetailPayload(p, groupKey, parseInt(pageStr) || 0, null, 0, await serverNameFor(interaction.guildId, client)));
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("pkgpick:")) {
      const [, productId, groupKey, pageStr, pkgPageStr] = interaction.customId.split(":");
      const p = await getCatalogProduct(parseInt(productId) || 0);
      if (!p) { await updateOrEphemeral(interaction, { content: "Sản phẩm này vừa ngừng bán.", embeds: [], components: [] }); return; }
      const selected = p.variants.find((v: any) => v.id === (parseInt(interaction.values[0]) || 0)) || null;
      await updateOrEphemeral(interaction, await productDetailPayload(p, groupKey, parseInt(pageStr) || 0, selected, parseInt(pkgPageStr) || 0, await serverNameFor(interaction.guildId, client)));
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith("bxh:")) {
      await handleBxhButton(interaction);
      return;
    }
    // Nút "Mua tự động" (shopopen:/shopbuy:) đã GỠ HẲN khỏi bảng
    // giá + màn chi tiết (Tín lệnh 2026-11-28) — không còn dispatch;
    // board cũ còn sót nút bấm vào sẽ rơi xuống xử lý mặc định
    // (không khớp custom_id nào) và board được đồng bộ lại không
    // nút ở vòng poller kế.
    if (interaction.isButton() && interaction.customId.startsWith("pkgpage:")) {
      const [, productId, groupKey, pageStr, pkgPageStr] = interaction.customId.split(":");
      const p = await getCatalogProduct(parseInt(productId) || 0);
      if (!p) { await updateOrEphemeral(interaction, { content: "Sản phẩm này vừa ngừng bán.", embeds: [], components: [] }); return; }
      await updateOrEphemeral(interaction, await productDetailPayload(p, groupKey, parseInt(pageStr) || 0, null, parseInt(pkgPageStr) || 0, await serverNameFor(interaction.guildId, client)));
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith("prodpage:")) {
      const [, groupKey, pageStr] = interaction.customId.split(":");
      // Trang sản phẩm của một BỘ SƯU TẬP Trang trí (key ss:<id>)
      // tra ở nhóm bộ sưu tập, còn lại tra ở nhóm danh mục thường.
      const groups = groupKey.startsWith("ss:") ? await buildCollectionGroups() : await buildCatalogGroups();
      const payload = productPickerPayload(groups as any, groupKey, parseInt(pageStr) || 0);
      if (!payload) { await updateOrEphemeral(interaction, { content: "Danh mục này hiện không có sản phẩm nào đang bán.", embeds: [], components: [] }); return; }
      await updateOrEphemeral(interaction, payload);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("vouchstar:")) {
      const code = interaction.customId.split(":")[1];
      const order = await prisma.premiumOrder.findUnique({ where: { code } });
      if (!order || order.discordUserId !== interaction.user.id) { await interaction.reply({ content: "Đơn này không phải của bạn.", ephemeral: true }); return; }
      const rating = interaction.values[0];
      const modal = new ModalBuilder().setCustomId(`vouchmodal:${code}:${rating}`).setTitle(`Đánh giá ${rating} sao`);
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("comment").setLabel("Nhận xét (tuỳ chọn)").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000),
      ));
      await interaction.showModal(modal);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("tdv:")) {
      const [, buyerId, qtyStr] = interaction.customId.split(":");
      const variantId = parseInt(interaction.values[0]) || 0;
      const variant = await prisma.premiumVariant.findUnique({ where: { id: variantId }, include: { product: true } });
      if (!variant) { await interaction.update({ content: "Gói không còn bán.", components: [] }); return; }
      // Trường tuỳ chỉnh ĐÃ GỠ (lệnh Tín 2026-11-28): chọn gói là tạo
      // đơn ngay, không còn modal bắt khách điền thêm thông tin.
      const buyerUser = await client!.users.fetch(buyerId).catch(() => null);
      const buyerName = buyerUser?.username || buyerId;
      await interaction.update({ content: "Đang tạo đơn…", components: [] });
      await startOrderWithMethod(interaction, buyerId, buyerName, variantId, parseInt(qtyStr) || 1);
      return;
    }
    if (interaction.isModalSubmit() && interaction.customId === "depositmodal") {
      // Phase I: modal nạp ví chỉ còn trên client cũ — ví đã bỏ.
      await interaction.reply({ content: "Ví Discord đã ngừng hoạt động — shop không còn nạp ví. Mua hàng bây giờ thanh toán trực tiếp theo từng đơn (QR ngân hàng hoặc Crypto) ngay trong tin nhắn đặt hàng.", ephemeral: true });
      return;
    }
    if (interaction.isButton()) {
      const [kind, code, arg] = interaction.customId.split(":");
      const order = await prisma.premiumOrder.findUnique({ where: { code } });
      if (!order || order.source !== "DISCORD") { await interaction.reply({ content: "Không tìm thấy đơn.", ephemeral: true }); return; }
      if (kind === "pay_promo") {
        if (interaction.user.id !== order.discordUserId) { await interaction.reply({ content: "Nút này chỉ dành cho chủ đơn.", ephemeral: true }); return; }
        const modal = new ModalBuilder().setCustomId(`promomodal:${code}`).setTitle("Nhập mã giảm giá");
        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId("code").setLabel("Mã giảm giá").setStyle(TextInputStyle.Short).setRequired(true),
        ));
        await interaction.showModal(modal);
        return;
      }
      if (kind === "pay_choose") {
        if (interaction.user.id !== order.discordUserId) { await interaction.reply({ content: "Nút này chỉ dành cho chủ đơn.", ephemeral: true }); return; }
        // Phase E: defer TRƯỚC khi chọn cổng — tạo phiên cổng (nhất là
        // Crypto/BNT Pay gọi API ngoài) có thể chậm hơn cửa 3 giây của
        // Discord; báo lỗi khoá cổng chuyển sang followUp ẩn, nội dung
        // và tính chất chỉ-chủ-đơn-thấy giữ nguyên.
        await interaction.deferUpdate();
        const r = await chooseDiscordGateway(code, arg as PayGateway, interaction.user.id);
        if (!r.ok) {
          // Đã khoá cổng khác -> chỉ báo cho người bấm (ephemeral).
          await interaction.followUp({ content: r.message, ephemeral: true });
          return;
        }
        await deleteOldPaymentMessage(order);
        // Kênh dự phòng cũ là kênh ticket của đơn Stock Sale
        // (meta.stockTicketChannelId) — cơ chế Stock Sale đã xoá
        // 2026-12-04 nên không còn đơn nào mang trường đó; truyền
        // undefined như mọi đơn thường trước đây.
        await sendPaymentEmbed(r.order, r.pp, r.payData, undefined);
        return;
      }
      if (kind === "pay_method") {
        if (interaction.user.id !== order.discordUserId) { await interaction.reply({ content: "Nút này chỉ dành cho chủ đơn.", ephemeral: true }); return; }
        await interaction.deferUpdate();
        try {
          const bundle = await switchDiscordMethod(code, arg as DirectMethodId, interaction.user.id);
          await deleteOldPaymentMessage(order);
          await sendPaymentEmbed(bundle.order, bundle.pp, bundle.payData);
        } catch (e: any) {
          await interaction.followUp({ content: String(e?.message || e).slice(0, 300), ephemeral: true });
        }
        return;
      }
      if (kind === "pay_wallet") {
        // Phase I: nút trả bằng ví chỉ còn trên tin nhắn cũ — ví đã
        // bỏ, đơn này trả trực tiếp bằng nút chọn cổng ở tin nhắn
        // thanh toán mới (hoặc huỷ đơn và tạo đơn mới).
        await interaction.reply({ content: "Thanh toán qua ví đã ngừng (shop bỏ ví Discord). Đơn này hãy thanh toán trực tiếp: bấm nút chọn cổng QR ngân hàng / Crypto ở tin nhắn thanh toán, hoặc huỷ đơn và đặt đơn mới.", ephemeral: true });
        return;
      }
      if (kind === "pay_cancel") {
        if (interaction.user.id !== order.discordUserId) { await interaction.reply({ content: "Nút này chỉ dành cho chủ đơn.", ephemeral: true }); return; }
        const ok = await cancelDiscordOrder(code);
        if (ok) {
          await deleteOldPaymentMessage(order);
          const fresh = await prisma.premiumOrder.findUnique({ where: { code } });
          if (fresh) await refreshMgmtCard(fresh);
          // Ảnh hoá đơn "đã huỷ" vào ticket của đơn (nếu có) + DM.
          if (fresh) await syncOrderInvoiceImages(fresh);
          await interaction.update({ content: `Đơn **${code}** đã huỷ.`, embeds: [], components: [] });
        } else {
          await interaction.reply({ content: "Đơn không còn huỷ được (đã thanh toán hoặc đã xử lý).", ephemeral: true });
        }
        return;
      }
      if (kind === "vouch") {
        if (interaction.user.id !== order.discordUserId) { await interaction.reply({ content: "Nút này chỉ dành cho chủ đơn.", ephemeral: true }); return; }
        const menu = new StringSelectMenuBuilder()
          .setCustomId(`vouchstar:${code}`)
          .setPlaceholder("Chọn số sao")
          .addOptions([1, 2, 3, 4, 5].map((n) => ({ label: `${n} sao`, value: String(n) })));
        await interaction.reply({ content: `Đánh giá đơn **${code}**:`, components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], ephemeral: true });
        return;
      }
      if (kind === "mgmt_partial") {
        // TOMBSTONE (Tín lệnh 2026-11-29): trạng thái "Giao một phần"
        // (PARTIAL) đã bỏ khỏi hệ — nút này chỉ còn trên thẻ quản lý
        // đăng từ trước. Giao đủ thì bấm "Đã giao".
        await interaction.reply({ content: "Không còn giao một phần nữa — khi giao đủ nội dung hãy bấm nút Đã giao.", ephemeral: true });
        return;
      }
      if (kind === "mgmt_delivered") {
        if (!(await isBotAdmin(interaction))) { await interaction.reply({ content: "Bạn không có quyền.", ephemeral: true }); return; }
        const modal = new ModalBuilder().setCustomId(`mgmtdo:${kind}:${code}`).setTitle("Giao hàng");
        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId("delivery").setLabel("Nội dung giao cho khách").setStyle(TextInputStyle.Paragraph).setRequired(true),
        ));
        await interaction.showModal(modal);
        return;
      }
      if (kind === "mgmt_cancel" || kind === "mgmt_cancel_paid") {
        if (!(await isBotAdmin(interaction))) { await interaction.reply({ content: "Bạn không có quyền.", ephemeral: true }); return; }
        if (kind === "mgmt_cancel") {
          const ok = await cancelDiscordOrder(code);
          await interaction.reply({ content: ok ? `Đã huỷ đơn **${code}**.` : "Đơn không còn huỷ được.", ephemeral: true });
          if (ok) { const fresh = await prisma.premiumOrder.findUnique({ where: { code } }); if (fresh) await refreshMgmtCard(fresh); }
        } else {
          await interaction.reply({ content: "Đơn đã thanh toán không huỷ tại đây — xử lý hoàn tiền ở trang admin web.", ephemeral: true });
        }
        return;
      }
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith("promomodal:")) {
      const code = interaction.customId.split(":")[1];
      const promo = interaction.fields.getTextInputValue("code");
      await interaction.deferReply({ ephemeral: true });
      try {
        const before = await prisma.premiumOrder.findUnique({ where: { code } });
        const bundle = await applyDiscordPromo(code, promo, interaction.user.id);
        if (before) await deleteOldPaymentMessage(before);
        if (bundle.pp) {
          await sendPaymentEmbed(bundle.order, bundle.pp, bundle.payData);
          await interaction.editReply({ content: `Đã áp mã: giảm ${dcVnd(bundle.discount)}, còn phải trả **${dcVnd(bundle.order.total)}**. Dùng thông tin thanh toán MỚI vừa gửi.` });
        } else {
          // Đơn chưa chọn cổng (Phase C): gửi lại tin nhắn chọn cổng với tổng mới.
          await sendPaymentChoice(bundle.order);
          await interaction.editReply({ content: `Đã áp mã: giảm ${dcVnd(bundle.discount)}, còn phải trả **${dcVnd(bundle.order.total)}**. Chọn cách thanh toán trong tin nhắn vừa gửi.` });
        }
      } catch (e: any) {
        await interaction.editReply({ content: String(e?.message || e).slice(0, 300) });
      }
      return;
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith("vouchmodal:")) {
      const [, code, ratingStr] = interaction.customId.split(":");
      const comment = interaction.fields.getTextInputValue("comment") || undefined;
      const r = await createDiscordVouch({ discordId: interaction.user.id, orderCode: code, rating: parseInt(ratingStr) || 0, comment });
      await interaction.reply({
        content: r.ok ? `Cảm ơn bạn! Đánh giá ${ratingStr} sao cho **${r.productName}** đã hiện lên trang sản phẩm trên web.` : r.error,
        ephemeral: true,
      });
      if (r.ok) await postVouchPublic({ userId: interaction.user.id, avatarUrl: interaction.user.displayAvatarURL(), orderId: r.orderId, rating: parseInt(ratingStr) || 0, comment }).catch(() => {});
      return;
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith("stkdeliver:")) {
      // TOMBSTONE (Tín lệnh 2026-11-29): modal giao hàng của đơn
      // stock đã gỡ cùng hàng nút staff — giao hàng làm ở Mini App.
      // Modal mở từ trước lúc gỡ mà nộp sau thì trả lời lịch sự.
      await interaction.reply({ content: "Thao tác đơn hàng thực hiện trong Mini App.", ephemeral: true });
      return;
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith("mgmtdo:")) {
      const [, kind, code] = interaction.customId.split(":");
      if (!(await isBotAdmin(interaction))) { await interaction.reply({ content: "Bạn không có quyền.", ephemeral: true }); return; }
      const order = await prisma.premiumOrder.findUnique({ where: { code } });
      if (!order) { await interaction.reply({ content: "Không tìm thấy đơn.", ephemeral: true }); return; }
      const delivery = interaction.fields.getTextInputValue("delivery").trim();
      // Chỉ còn một đường giao: DELIVERED (PARTIAL đã bỏ — modal "giao
      // một phần" mở từ thẻ cũ nộp về đây thì chặn fail-closed).
      if (kind !== "mgmt_delivered") { await interaction.reply({ content: "Không còn hỗ trợ giao một phần — đơn giữ nguyên trạng thái.", ephemeral: true }); return; }
      const status = "DELIVERED";
      const merged = delivery;
      await prisma.premiumOrder.update({ where: { id: order.id }, data: { status: status as any, deliveryData: merged } });
      const fresh = await prisma.premiumOrder.findUnique({ where: { code } });
      if (fresh) await refreshMgmtCard(fresh);
      await interaction.reply({ content: `Đơn **${code}**: ${STATUS_LABEL[status]}. Nội dung đã được gửi cho khách.`, ephemeral: true });
      return;
    }
  } catch (e) {
    console.error("[bot] interaction", e);
    try { if (interaction.isRepliable() && !interaction.replied) await interaction.reply({ content: "Có lỗi xảy ra, thử lại sau.", ephemeral: true }); } catch { /* noop */ }
  }
}

/* ---------------- Poller ---------------- */

async function poller() {
  // Kích hoạt đơn đã trả + huỷ đơn quá hạn — chạy cả khi bot chưa login
  // (web vẫn settle được; phần nhắn tin chờ bot lên sẽ xử lý tiếp).
  try {
    const activated = await activateSettledDiscordOrders();
    for (const order of activated) {
      await refreshMgmtCard(order);
      const meta = discordMetaOf(order);
      if (!meta.dmPaid) {
        const msg = await dmBuyer(order, { text: `Đơn **${order.code}** đã thanh toán thành công (${dcVnd(order.total)}).` });
        if (msg) await saveDiscordMeta(order.id, { dmPaid: true });
      }
      // Ảnh hoá đơn "thành công" vào ticket của đơn (nếu có) + DM.
      await syncOrderInvoiceImages(order);
      // Rank chi tiêu: đơn vừa trả tiền có thể đã đẩy khách lên rank —
      // đồng bộ role ngay và DM chúc mừng khi lên bậc. Kênh BXH chỉ
      // đăng bảng xếp hạng (luật Tín 2026-11-20) — tin lên rank KHÔNG
      // đăng vào kênh nữa, chỉ DM cho chính khách.
      if (order.discordUserId) {
        const rs = await syncRankRoles(order.discordUserId).catch(() => null);
        if (rs?.gained && rs.tier) {
          await dmBuyer(order, { text: `Chúc mừng! Bạn vừa đạt rank **${rs.tier.name}**${rs.tier.roleId ? " — role của rank đã được gắn cho bạn trong server" : ""}. Dùng lệnh /hang để xem chi tiết.` });
        }
      }
    }
  } catch (e) { console.error("[bot] activate", e); }
  try {
    const expired = await expireDiscordOrders();
    for (const order of expired) {
      const fresh = await prisma.premiumOrder.findUnique({ where: { id: order.id } });
      if (fresh) await refreshMgmtCard(fresh);
      await dmBuyer(order, { text: `Đơn **${order.code}** đã hết hạn thanh toán và tự huỷ.` });
      // Ảnh hoá đơn "đã huỷ" vào ticket của đơn (nếu có) + DM.
      if (fresh) await syncOrderInvoiceImages(fresh);
    }
  } catch (e) { console.error("[bot] expire", e); }
  // DM nội dung giao khi đơn DELIVERED mà chưa gửi (hoặc nội dung đổi).
  try {
    const delivered = await prisma.premiumOrder.findMany({
      where: { source: "DISCORD", status: { in: ["DELIVERED"] }, deliveryData: { not: null } },
      orderBy: { updatedAt: "desc" }, take: 30,
    });
    for (const order of delivered) {
      const meta = discordMetaOf(order);
      const marker = `${order.status}:${(order.deliveryData || "").length}`;
      if (meta.dmDeliveredFor !== marker) {
        const vouchRow = order.status === "DELIVERED"
          ? [new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder().setCustomId(`vouch:${order.code}`).setLabel("Đánh giá sản phẩm").setStyle(ButtonStyle.Primary),
            )]
          : undefined;
        const msg = await dmBuyer(order, { text: `Đơn **${order.code}** — ${STATUS_LABEL[order.status]}:\n${order.deliveryData}`, components: vouchRow });
        if (msg) await saveDiscordMeta(order.id, { dmDeliveredFor: marker });
        // Đăng thông báo giao hàng lên kênh công khai đúng một lần cho
        // mỗi đợt giao (marker riêng, độc lập với DM cho khách).
        if (meta.announcedDeliveryFor !== marker) {
          const announced = await announceDelivery(order).catch(() => false);
          if (announced) await saveDiscordMeta(order.id, { announcedDeliveryFor: marker });
        }
        // Cập nhật lại thẻ quản lý nếu trạng thái lệch với lần hiện gần nhất.
        await refreshMgmtCard(order);
      }
      // Hoá đơn thanh toán: đơn giao XONG (DELIVERED) thì DM thêm hoá
      // đơn đúng một lần (cờ invoiceSentFor trong discordMeta) để
      // khách giữ làm bằng chứng bảo hành — lệnh Tín 2026-11-20. Từ
      // 2026-11-28 hoá đơn đi dạng EMBED CHỮ (invoiceEmbedData, cùng
      // bộ số liệu với ảnh hoá đơn trên web), KHÔNG gửi ảnh nữa.
      if (order.status === "DELIVERED" && meta.invoiceSentFor !== order.code) {
        try {
          const inv = await buildInvoiceDataForOrder(order, (c) => discordMoneyText(c));
          if (inv) {
            const emb = invoiceEmbedData(inv);
            const e = new EmbedBuilder().setColor(BRAND).setTitle(emb.title)
              .addFields(emb.fields)
              .setFooter({ text: emb.footer });
            const sent = await dmBuyer(order, {
              text: `Hoá đơn thanh toán của đơn **${order.code}** — giữ lại để được hỗ trợ bảo hành nhanh nhé.`,
              embeds: [e],
            });
            if (sent) await saveDiscordMeta(order.id, { invoiceSentFor: order.code });
          }
        } catch (e) { console.error("[bot] invoice", order.code, e); }
      }
    }
  } catch (e) { console.error("[bot] deliver-watch", e); }
  // Thẻ quản lý cho đơn KHÔNG đi qua luồng embed thanh toán của bot
  // (đơn Mini App GĐ1 trả ví ngay trong API nên không có bước nào
  // gọi postMgmtCard): quét đơn DISCORD đã thu tiền trong 2 giờ gần
  // nhất mà chưa có thẻ -> đăng bổ sung. Đơn của bot đã có thẻ lúc
  // tạo (mgmtMessageId trong meta) nên bị bỏ qua; postMgmtCard tự
  // no-op khi chưa cấu hình kênh quản lý. Đây là cách ít xâm lấn
  // hơn tách postMgmtCard về lib (nó phụ thuộc client + EmbedBuilder
  // của tiến trình bot).
  try {
    const cardless = await prisma.premiumOrder.findMany({
      where: {
        source: "DISCORD",
        status: { in: ["PAID", "PENDING", "DELIVERED", "COMPLETED"] },
        createdAt: { gte: new Date(Date.now() - 2 * 3600 * 1000) },
      },
      orderBy: { id: "asc" },
      take: 20,
    });
    for (const o of cardless) {
      if (!discordMetaOf(o).mgmtMessageId) await postMgmtCard(o);
    }
  } catch (e) { console.error("[bot] mgmt-sweep", e); }
  // Đơn do ADMIN tạo từ Mini App (meta needsPayChoice — lib
  // activity-admin createActivityOrder): lúc tạo chưa có tiến trình
  // Discord nào gửi tin cho khách. Quét đơn chờ thanh toán trong 2
  // giờ gần nhất còn cờ: đăng thẻ quản lý + gửi tin CHỌN CỔNG cho
  // khách đúng như đơn bot tạo (startOrderWithMethod), gửi được
  // (có payMessageId) mới gỡ cờ — DM lỗi thì lượt poll sau thử lại.
  try {
    if (client?.isReady()) {
      const fresh = await prisma.premiumOrder.findMany({
        where: {
          source: "DISCORD",
          status: "AWAITING_PAYMENT",
          createdAt: { gte: new Date(Date.now() - 2 * 3600 * 1000) },
        },
        orderBy: { id: "asc" },
        take: 10,
      });
      for (const o of fresh) {
        const meta = discordMetaOf(o);
        if (!meta.needsPayChoice) continue;
        if (!meta.mgmtMessageId) await postMgmtCard(o);
        await sendPaymentChoice(o);
        const after = await prisma.premiumOrder.findUnique({ where: { id: o.id }, select: { discordMeta: true } });
        if (after && discordMetaOf(after).payMessageId) {
          await saveDiscordMeta(o.id, { needsPayChoice: false });
        }
      }
    }
  } catch (e) { console.error("[bot] miniapp-order-sweep", e); }
  // Ảnh hoá đơn theo trạng thái: quét đơn Discord vừa cập nhật để
  // bắt MỌI đường chuyển trạng thái mà các điểm gọi trực tiếp trong
  // bot không thấy — webhook cổng settle ở phía web, admin thao
  // tác trong Mini App (giao hàng/hoàn tất/huỷ/hoàn tiền), cờ
  // chờ đối soát payManualReview, phiên cổng hết hạn. Mỗi đơn chỉ
  // có ĐÚNG 1 tin hoá đơn ở mỗi bề mặt — lib/invoice-status sửa
  // chính tin đó khi trạng thái đổi (mô hình sửa tin cũ), lượt
  // quét chạy lại bao nhiêu lần cũng không sửa/đăng trùng.
  try {
    if (client?.isReady()) {
      const recent = await prisma.premiumOrder.findMany({
        where: {
          source: "DISCORD",
          discordUserId: { not: null },
          updatedAt: { gte: new Date(Date.now() - 2 * 3600 * 1000) },
        },
        orderBy: { updatedAt: "desc" },
        take: 40,
      });
      for (const o of recent) await syncOrderInvoiceImages(o);
    }
  } catch (e) { console.error("[bot] invoice-img-watch", e); }
  // Giveaway: chốt các giveaway tới hạn (hàm này trước đây được định
  // nghĩa mà không nơi nào gọi — nối vào poller để kết thúc đúng hạn
  // và kết thúc sớm từ dashboard chạy thật) + hàng đợi tạo/reroll từ
  // dashboard. Chỉ chạy khi bot đang online.
  if (client?.isReady()) {
    await pollDueGiveaways().catch((e) => console.error("[bot] giveaway due", e));
    await processGiveawayRequests().catch((e) => console.error("[bot] giveaway requests", e));
    await processGiveawayRerolls().catch((e) => console.error("[bot] giveaway rerolls", e));
    await processModRequests().catch((e) => console.error("[bot] mod requests", e));
  }
  // Heartbeat + reset nonce + module/token thay đổi.
  try {
    const s = await getSettings();
    dcSettings = s;
    if (client?.isReady() && startedAt) {
      const guild = s.discord_guild_id ? client.guilds.cache.get(s.discord_guild_id) : client.guilds.cache.first();
      await writeStatus({ online: true, botTag: client.user?.tag, guildName: guild?.name || "", memberCount: guild?.memberCount ?? null, since: startedAt.toISOString() });
    }
    await syncRankBoard(s).catch(() => {});
    await refreshStatChannels().catch((e) => console.error("[bot] stat-channels", e));
    await handleBoardResends().catch((e) => console.error("[bot] resend board", e));
    if (raidGuard) {
      const ended = raidGuard.poll(Date.now());
      if (ended.ended) await postModLog("Chống raid đã tắt", `Server yên ắng trở lại. Tổng số lượt vào bị kick trong đợt raid: ${ended.kicks}.`);
    }
    if ((s.discord_bot_restart_nonce || "0") !== bootNonce && client) {
      console.log("[bot] nhận lệnh reset từ admin — thoát để systemd khởi động lại");
      await writeStatus({ online: false });
      process.exit(0);
    }
  } catch (e) { console.error("[bot] heartbeat", e); }
}

/* Độ tin cậy tiến trình (Phase E 2026-11-28): promise phụ trôi nổi
 * (DM, ghi trạng thái, đồng bộ role...) lỡ reject mà không có nơi hứng
 * thì Node mặc định NÉM và giết tiến trình — nay ghi log và GIỮ bot
 * sống. Lỗi đồng bộ ngoài dự đoán (uncaughtException) thì trạng thái
 * có thể đã hỏng: ghi log rồi thoát để systemd khởi động lại sạch —
 * board tự đồng bộ lại đúng một bản nhờ syncBoardMessage idempotent. */
process.on("unhandledRejection", (e) => { console.error("[bot] unhandledRejection (đã hứng, bot chạy tiếp)", e); });
process.on("uncaughtException", (e) => { console.error("[bot] uncaughtException — thoát để systemd khởi động lại", e); process.exit(1); });

async function main() {
  console.log("[bot] khởi động tiến trình bot Discord");
  // Phase E: bật cache settings (5s) + catalog (15s) cho RIÊNG tiến
  // trình bot — nơi gọi getSettings/buildCatalogGroups dày đặc theo
  // vòng poller 20s và từng tương tác. Web/test không bật nên hành vi
  // của chúng không đổi; ghi cấu hình qua setSetting trong tiến trình
  // này tự xoá cache settings nên bot tự thấy ngay thay đổi của mình.
  enableSettingsCache(5_000);
  enableCatalogCache(15_000);
  for (;;) {
    try {
      const s = await getSettings();
      const on = await moduleOn("discord");
      if (on && s.discord_bot_token && !client) {
        await startBot().catch(async (e) => {
          console.error("[bot] login lỗi", e);
          client = null;
          await writeStatus({ online: false });
        });
      }
      if ((!on || !s.discord_bot_token) && client) {
        await client.destroy().catch(() => {});
        client = null; startedAt = null;
        await writeStatus({ online: false });
      }
    } catch (e) { console.error("[bot] main loop", e); }
    await poller().catch(() => {});
    await sleep(20_000);
  }
}

void main();
