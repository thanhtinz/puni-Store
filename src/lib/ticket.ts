// Handler ticket bản ĐƠN GIẢN (đợt 4) — bot ticket riêng phục vụ:
//   /ticketpanel (admin): đăng panel V2 vào kênh panel, sửa tại chỗ.
//   Nút panel tkp:open:*:* -> mở kênh ticket riêng tư (trần 1/người).
//   Nút tk:close trong kênh -> CHỈ staff đóng được (chốt bản cũ).
//   Nút tk:delete (ephemeral của người đóng) -> xác nhận 2 chạm -> xoá kênh,
//   record giữ nguyên (channelId -> null) đúng luật bản cũ.
// Mọi handler đều trả lời rõ ràng — không im lặng (bài học dispatch 2026-11-30).
import * as fs from "fs";
import * as path from "path";
import type { PrismaClient } from "@prisma/client";
import {
  AttachmentBuilder,
  ButtonInteraction,
  ChannelType,
  ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  TextChannel,
  type APIInteractionGuildMember,
  type Client,
  type Guild,
  type GuildMember,
  type MessageCreateOptions,
  type MessageEditOptions,
} from "discord.js";
import { requirePrisma } from "./db";
import { getConfig } from "./env";
import { fetchWebDiscordSpend } from "./web-catalog";
import { error, log } from "./logger";
import { replyEphemeralSafe } from "./interaction";
import { getSetting, setSetting } from "./settings";
import {
  CLOSE_BUTTON_CUSTOM_ID,
  TICKET_BANNER_FILENAME,
  TICKET_PANEL_ACCENT,
  buildChannelName,
  buildChannelOverwrites,
  buildCloseRow,
  buildTicketAiRow,
  buildDeleteConfirmRow,
  buildDeleteRow,
  buildOpenPing,
  buildPanelContainer,
  isStaffMember,
  parseDeleteCustomId,
  parseOpenCustomId,
  parseTicketConfig,
  serializeTicketConfig,
  ticketConfigKey,
  type TicketCategoryDef,
  type TicketGuildConfig,
} from "./ticket-core";
import {
  RANK_TIERS_SETTING_KEY,
  buildRankFieldValue,
  channelOrdersEqual,
  computeOpenerRank,
  parseRankTiers,
  planCategoryOrder,
  type OpenerRankInfo,
  type PriorityTicketRow,
} from "./ticket-priority";

const SCOPE = "ticket";

type Db = PrismaClient;

// ---------- DB (export để harness test bằng DB giả) ----------

export async function getTicketConfig(guildId: string): Promise<TicketGuildConfig | null> {
  const raw = await getSetting(ticketConfigKey(guildId));
  return parseTicketConfig(raw, guildId);
}

export async function findOpenTicket(db: Db, guildId: string, openerId: string) {
  return db.discordTicket.findFirst({
    where: { guildId, openerId, status: "OPEN" },
    orderBy: { createdAt: "asc" },
  });
}

export async function findTicketByChannel(db: Db, channelId: string) {
  return db.discordTicket.findFirst({ where: { channelId } });
}

export async function findTicketById(db: Db, id: string) {
  return db.discordTicket.findUnique({ where: { id } });
}

/** Cấp số ticket tiếp theo của guild — upsert increment là 1 câu lệnh nguyên tử. */
export async function claimTicketNumber(db: Db, guildId: string): Promise<number> {
  const counter = await db.ticketCounter.upsert({
    where: { guildId },
    create: { guildId, value: 1 },
    update: { value: { increment: 1 } },
  });
  return counter.value;
}

export async function createTicketRecord(
  db: Db,
  data: {
    guildId: string;
    /** Kênh Discord của ticket; null khi record tạo trước kênh (job tạo ticket gắn kênh sau). */
    channelId: string | null;
    openerId: string;
    category: string;
    number: number;
    topic: string;
  },
) {
  return db.discordTicket.create({
    data: {
      guildId: data.guildId,
      channelId: data.channelId,
      openerId: data.openerId,
      category: data.category,
      number: data.number,
      topic: data.topic,
      status: "OPEN",
    },
  });
}

/** Đóng nguyên tử: chỉ thắng khi ticket còn OPEN — bên thua không gây hiệu ứng phụ. */
export async function closeTicketRecord(db: Db, ticketId: string, closedById: string): Promise<boolean> {
  const r = await db.discordTicket.updateMany({
    where: { id: ticketId, status: "OPEN" },
    data: { status: "CLOSED", closedAt: new Date(), closedById },
  });
  return r.count === 1;
}

/** Đánh dấu đã xoá kênh nguyên tử: chỉ khi đang CLOSED và chưa xoá. Record giữ nguyên. */
export async function markTicketDeleted(db: Db, ticketId: string, deletedById: string): Promise<boolean> {
  const r = await db.discordTicket.updateMany({
    where: { id: ticketId, status: "CLOSED", deletedAt: null },
    data: { deletedAt: new Date(), deletedById, channelId: null },
  });
  return r.count === 1;
}

// ---------- Ưu tiên theo rank (Tín lệnh 2026-11-30 19:07) ----------
// Ticket của khách rank CAO nằm TRÊN ticket rank thấp trong category
// Khu hỗ trợ; cùng rank thì ticket mở trước nằm trước. Rank lấy từ
// nguồn dùng chung với web (Setting discord_rank_tiers + tổng chi
// tiêu Discord từ PremiumOrder của DB WEB — định nghĩa
// getDiscordSpendVnd của web, đọc qua lib/web-catalog) — xem
// src/lib/ticket-priority.ts.

/** Nguồn đọc JSON bộ bậc rank — mặc định là Setting dùng chung;
 *  test tiêm nguồn giả (đúng pattern deps của recruitment). */
export type LoadRankTiersRaw = () => Promise<string | null>;
const defaultLoadRankTiersRaw: LoadRankTiersRaw = () => getSetting(RANK_TIERS_SETTING_KEY);

/** Nguồn tổng chi tiêu Discord của khách — mặc định đọc
 *  PremiumOrder của DB WEB qua WEB_CATALOG_DATABASE_URL (định
 *  nghĩa getDiscordSpendVnd của web; xem lib/web-catalog). Bảng
 *  Order của DB bot không còn đơn mới từ khi hợp nhất catalog
 *  nên KHÔNG đọc nữa. Trả null = chưa cấu hình/lỗi đọc -> caller
 *  coi chi tiêu 0 (fail-soft như trước). Test tiêm nguồn giả. */
export type LoadDiscordSpend = (discordIds: string[]) => Promise<Map<string, number> | null>;
const defaultLoadDiscordSpend: LoadDiscordSpend = (ids) => fetchWebDiscordSpend(ids);

/** Rank của người mở ticket. Mọi lỗi tra cứu (Setting hỏng, lỗi
 *  đọc chi tiêu) -> rank thường: FAIL-OPEN cho việc mở ticket,
 *  không bao giờ chặn ticket vì lỗi tra rank. */
export async function getOpenerRankInfo(
  openerId: string,
  loadTiersRaw: LoadRankTiersRaw = defaultLoadRankTiersRaw,
  loadSpend: LoadDiscordSpend = defaultLoadDiscordSpend,
): Promise<OpenerRankInfo> {
  try {
    const tiers = parseRankTiers(await loadTiersRaw().catch(() => null));
    if (!tiers.length) return computeOpenerRank(tiers, 0);
    const spend = await loadSpend([openerId]);
    // Không đọc được nguồn chi tiêu (chưa cấu hình/lỗi) -> coi như
    // lỗi tra cứu: rơi xuống catch -> không rank (fail-open như
    // bản cũ), KHÔNG tự gán chi tiêu 0 rồi phong bậc oan.
    if (!spend) throw new Error("Không đọc được chi tiêu Discord từ DB web");
    return computeOpenerRank(tiers, spend.get(openerId) ?? 0);
  } catch (e) {
    error(SCOPE, `Tra rank của ${openerId} lỗi — coi như bậc thường, ticket vẫn mở`, e);
    return computeOpenerRank([], 0);
  }
}

/** Mọi ticket ĐANG MỞ của guild kèm chỉ số rank của người mở — đọc
 *  bộ bậc 1 lần + tổng chi tiêu từ DB web 1 lần cho mọi người mở
 *  (không N+1). Ticket mất kênh (channelId null) bị loại. */
export async function listOpenTicketsByPriority(
  db: Db,
  guildId: string,
  loadTiersRaw: LoadRankTiersRaw = defaultLoadRankTiersRaw,
  loadSpend: LoadDiscordSpend = defaultLoadDiscordSpend,
): Promise<PriorityTicketRow[]> {
  const rows = await db.discordTicket.findMany({
    where: { guildId, status: "OPEN", channelId: { not: null } },
    orderBy: { createdAt: "asc" },
  });
  if (!rows.length) return [];
  const tiers = parseRankTiers(await loadTiersRaw().catch(() => null));
  const spendByUser = new Map<string, number>();
  if (tiers.length) {
    const openerIds = [...new Set(rows.map((r) => r.openerId))];
    const spend = await loadSpend(openerIds).catch(() => null);
    if (spend) for (const [id, vnd] of spend) spendByUser.set(id, vnd);
  }
  return rows.flatMap((r) =>
    r.channelId
      ? [
          {
            channelId: r.channelId,
            rankIndex: computeOpenerRank(tiers, spendByUser.get(r.openerId) ?? 0).tierIndex,
            createdAt: r.createdAt,
            number: r.number,
          },
        ]
      : [],
  );
}

// Hình tối thiểu của guild/category mà engine sắp xếp cần — để test
// bằng guild giả, không phải dựng cả discord.js.
export interface ReorderChannelLike {
  id: string;
  position: number;
}
export interface ReorderCategoryLike {
  children: { cache: ReadonlyMap<string, ReorderChannelLike> };
}
export interface ReorderGuildLike {
  channels: {
    fetch(id: string): Promise<unknown>;
    setPositions(positions: { channel: string; position: number }[]): Promise<unknown>;
  };
}

/** Sắp lại vị trí kênh trong category theo ưu tiên rank — 1 lượt.
 *  Trả true khi ĐÃ gọi API đổi vị trí; false khi thứ tự đã đúng /
 *  không đủ dữ kiện (category trống, chưa có ticket mở). Lỗi Discord
 *  API ném ra cho tầng gọi ghi log — không nuốt tại đây. */
export async function reorderTicketChannelsOnce(
  db: Db,
  guild: ReorderGuildLike,
  cfg: TicketGuildConfig,
  loadTiersRaw: LoadRankTiersRaw = defaultLoadRankTiersRaw,
  loadSpend: LoadDiscordSpend = defaultLoadDiscordSpend,
): Promise<boolean> {
  const fetched = await guild.channels.fetch(cfg.parentCategoryId).catch(() => null);
  const category = fetched as ReorderCategoryLike | null;
  if (!category || !category.children) return false;
  const current = [...category.children.cache.values()]
    .map((ch) => ({ channelId: ch.id, position: ch.position }))
    .sort((a, b) => a.position - b.position);
  if (current.length < 2) return false;
  const openRows = await listOpenTicketsByPriority(db, cfg.guildId, loadTiersRaw, loadSpend);
  if (!openRows.length) return false;
  const closedRows = await db.discordTicket.findMany({
    where: { guildId: cfg.guildId, status: "CLOSED", channelId: { not: null } },
    select: { channelId: true },
  });
  const closedIds = new Set(
    closedRows.map((r) => r.channelId).filter((x): x is string => typeof x === "string" && x.length > 0),
  );
  const desired = planCategoryOrder(current, openRows, closedIds);
  if (channelOrdersEqual(desired, current.map((c) => c.channelId))) return false;
  const base = Math.min(...current.map((c) => c.position));
  await guild.channels.setPositions(
    desired.map((channelId, i) => ({ channel: channelId, position: base + i })),
  );
  log(SCOPE, `Đã sắp lại ${desired.length} kênh trong category ${cfg.parentCategoryId} theo ưu tiên rank`);
  return true;
}

// Chốt chống gọi API dồn dập: nhiều sự kiện mở/đóng liên tiếp gộp
// thành 1 lượt chạy; 2 lượt chạy cách nhau tối thiểu 30s/guild.
export const TICKET_REORDER_DEBOUNCE_MS = 3_000;
export const TICKET_REORDER_MIN_INTERVAL_MS = 30_000;
/** Nhịp quét định kỳ toàn bộ guild có cấu hình ticket. */
export const TICKET_PRIORITY_SWEEP_MS = 5 * 60_000;

interface ReorderState {
  timer: NodeJS.Timeout | null;
  running: boolean;
  queued: boolean;
  lastRunAt: number;
}
const reorderStates = new Map<string, ReorderState>();

function reorderStateFor(guildId: string): ReorderState {
  let st = reorderStates.get(guildId);
  if (!st) {
    st = { timer: null, running: false, queued: false, lastRunAt: 0 };
    reorderStates.set(guildId, st);
  }
  return st;
}

/** Hẹn sắp xếp sau một khoảng ngắn (gộp các sự kiện liên tiếp). */
export function scheduleTicketReorder(
  guild: Guild,
  cfg: TicketGuildConfig,
  delayMs: number = TICKET_REORDER_DEBOUNCE_MS,
): void {
  const st = reorderStateFor(cfg.guildId);
  if (st.timer) return;
  st.timer = setTimeout(() => {
    st.timer = null;
    void runTicketReorder(guild, cfg);
  }, delayMs);
  st.timer.unref?.();
}

/** Chạy sắp xếp ngay — có chốt chống chạy trùng + khoảng cách tối
 *  thiểu giữa 2 lượt. Lỗi chỉ ghi log, không ném ra ngoài. */
export async function runTicketReorder(guild: Guild, cfg: TicketGuildConfig): Promise<void> {
  const st = reorderStateFor(cfg.guildId);
  if (st.running) {
    st.queued = true;
    return;
  }
  const wait = TICKET_REORDER_MIN_INTERVAL_MS - (Date.now() - st.lastRunAt);
  if (wait > 0) {
    scheduleTicketReorder(guild, cfg, wait);
    return;
  }
  st.running = true;
  st.lastRunAt = Date.now();
  try {
    const db = requirePrisma();
    await reorderTicketChannelsOnce(db, guild as unknown as ReorderGuildLike, cfg);
  } catch (e) {
    error(SCOPE, "Sắp xếp kênh ticket theo rank lỗi (bỏ qua — lượt quét sau thử lại)", e);
  } finally {
    st.running = false;
    if (st.queued) {
      st.queued = false;
      scheduleTicketReorder(guild, cfg);
    }
  }
}

let prioritySweeperStarted = false;

/** Quét định kỳ: sắp lại category của MỌI guild có cấu hình ticket —
 *  bắt cả ticket do bot bán hàng tạo (Bảo hành / Tuyển
 *  dụng mở kênh trong cùng category). Chỉ gọi API khi thứ tự thật
 *  sự thay đổi (trong reorderTicketChannelsOnce). */
export function startTicketPrioritySweeper(client: Client): void {
  if (prioritySweeperStarted) return;
  prioritySweeperStarted = true;
  const tick = async () => {
    try {
      const db = requirePrisma();
      const prefix = ticketConfigKey("");
      const rows = await db.setting.findMany({ where: { key: { startsWith: prefix } } });
      for (const row of rows) {
        const guildId = row.key.slice(prefix.length);
        const cfg = parseTicketConfig(row.value, guildId);
        if (!cfg) continue;
        const guild =
          client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
        if (guild) await runTicketReorder(guild, cfg);
      }
    } catch (e) {
      error(SCOPE, "Vòng quét ưu tiên ticket lỗi", e);
    }
  };
  setTimeout(() => void tick(), 20_000);
  setInterval(() => void tick(), TICKET_PRIORITY_SWEEP_MS);
  log(SCOPE, `Quét ưu tiên ticket theo rank đã chạy (mỗi ${TICKET_PRIORITY_SWEEP_MS / 60_000} phút)`);
}

// ---------- Tiện ích ----------

function memberRoleIds(interaction: ButtonInteraction): string[] {
  const m = interaction.member as GuildMember | APIInteractionGuildMember | null;
  if (!m) return [];
  if (Array.isArray((m as APIInteractionGuildMember).roles)) {
    return [...(m as APIInteractionGuildMember).roles];
  }
  return [...(m as GuildMember).roles.cache.keys()];
}

// Khoá theo người mở: 2 lần bấm liên tiếp không tạo 2 kênh (idempotent ở tầng tiến trình,
// cộng với kiểm trần trong DB bên dưới).
const openerLocks = new Map<string, Promise<unknown>>();
function withOpenerLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = openerLocks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  openerLocks.set(
    key,
    next.then(
      () => undefined,
      () => undefined,
    ),
  );
  return next;
}

// ---------- Mở ticket (nút trên panel + board Flash Sale) ----------

export interface OpenTicketResult {
  status: "opened" | "existing" | "error";
  /** Câu trả lời mặc định cho người bấm (giữ nguyên văn panel). */
  message: string;
  channelId?: string;
  channelName?: string;
}

/** LÕI MỞ TICKET DÙNG CHUNG — tách từ handler nút panel để board
 *  Flash Sale (lib/flash-board) mở ticket Mua hàng chọn sẵn sản
 *  phẩm qua ĐÚNG một đường: trần 1 ticket/người (đã có ticket mở
 *  thì trả về kênh cũ thay vì tạo mới), kiểm cấu hình fail-closed,
 *  kênh riêng tư chỉ người mở + staff + bot thấy, tin chào + ping
 *  staff, hẹn sắp xếp theo rank. `onChannel` (tuỳ chọn) được gọi
 *  với kênh ticket ở CẢ hai trường hợp mở mới / đã có — lỗi trong
 *  callback chỉ ghi log, không làm hỏng việc mở ticket. */
export async function openTicketForUser(args: {
  guild: Guild;
  cfg: TicketGuildConfig;
  openerId: string;
  openerTag: string;
  botUserId: string;
  /** Bot phụ được cấp quyền vào kênh mới mở (xem
   *  buildChannelOverwrites) — board Flash Sale do bot bán
   *  hàng mở ticket thì truyền bot ticket vào đây. */
  extraBotUserIds?: readonly string[];
  category: TicketCategoryDef;
  onChannel?: (channel: TextChannel) => Promise<void>;
}): Promise<OpenTicketResult> {
  const { guild, cfg, category } = args;
  const db = requirePrisma();
  return withOpenerLock(`${cfg.guildId}:${args.openerId}`, async (): Promise<OpenTicketResult> => {
    const existing = await findOpenTicket(db, cfg.guildId, args.openerId);
    if (existing) {
      if (existing.channelId && args.onChannel) {
        const ch = await guild.channels.fetch(existing.channelId).catch(() => null);
        if (ch && ch.type === ChannelType.GuildText) {
          await args.onChannel(ch as TextChannel).catch((e) =>
            error(SCOPE, "Callback vào ticket đang mở thất bại", e),
          );
        }
      }
      return {
        status: "existing",
        channelId: existing.channelId ?? undefined,
        message: existing.channelId
          ? `Bạn đang có 1 ticket đang mở: <#${existing.channelId}> — đóng ticket đó trước khi mở ticket mới nhé.`
          : "Bạn đang có 1 ticket đang mở — đóng ticket đó trước khi mở ticket mới nhé.",
      };
    }

    const parent = await guild.channels.fetch(cfg.parentCategoryId).catch(() => null);
    if (!parent || parent.type !== ChannelType.GuildCategory) {
      return { status: "error", message: "⚠️ Danh mục chứa ticket trong cấu hình không còn đúng — báo admin giúp nhé." };
    }
    const roles = await guild.roles.fetch().catch(() => null);
    const staffRoles = cfg.staffRoleIds.filter((id) => roles?.has(id));
    if (!roles?.has(cfg.pingRoleId) || staffRoles.length === 0) {
      return { status: "error", message: "⚠️ Role nhân viên trong cấu hình không còn đúng — báo admin giúp nhé." };
    }

    const number = await claimTicketNumber(db, cfg.guildId);
    const name = buildChannelName(number);
    let channel: TextChannel;
    try {
      channel = await guild.channels.create({
        name,
        type: ChannelType.GuildText,
        parent: parent.id,
        topic: `Ticket ${category.label} — mở bởi ${args.openerTag}`,
        permissionOverwrites: buildChannelOverwrites({
          everyoneRoleId: guild.id,
          openerId: args.openerId,
          staffRoleIds: staffRoles,
          botUserId: args.botUserId,
          extraBotUserIds: args.extraBotUserIds,
        }),
      });
    } catch (e) {
      error(SCOPE, "Tạo kênh ticket thất bại", e);
      return { status: "error", message: "❌ Chưa tạo được kênh ticket — thử lại sau ít phút nhé." };
    }

    try {
      await createTicketRecord(db, {
        guildId: cfg.guildId,
        channelId: channel.id,
        openerId: args.openerId,
        category: category.key,
        number,
        topic: category.label,
      });
    } catch (e) {
      error(SCOPE, "Ghi record ticket thất bại — xoá kênh vừa tạo để không mồ côi", e);
      await channel.delete("Ghi record ticket thất bại").catch(() => {});
      return { status: "error", message: "❌ Có lỗi khi mở ticket — thử lại sau ít phút nhé." };
    }

    // Rank của khách hiện ngay trong tin mở để staff nhận biết mức
    // ưu tiên (tra cứu lỗi -> không hiện field, ticket vẫn mở).
    const rankFieldValue = buildRankFieldValue(await getOpenerRankInfo(args.openerId));
    const embed = new EmbedBuilder()
      .setColor(TICKET_PANEL_ACCENT)
      .setTitle(`🎫 ${name} — ${category.label}`)
      .setDescription(
        `Xin chào <@${args.openerId}>! Đây là kênh hỗ trợ riêng của bạn cho mục **${category.label}**.\n` +
          "Hãy mô tả nhu cầu của bạn — đội ngũ hỗ trợ sẽ vào xử lý ngay.\n\n" +
          "Chỉ nhân viên mới đóng được ticket; khi xong việc, nhân viên sẽ bấm **Đóng ticket** ở tin này.",
      );
    if (rankFieldValue) embed.addFields({ name: "Rank của khách", value: rankFieldValue });
    await channel
      .send({ embeds: [embed], components: [buildCloseRow(), buildTicketAiRow()], allowedMentions: { parse: [] } })
      .catch((e) => error(SCOPE, "Gửi tin chào ticket thất bại", e));
    await channel
      .send({
        content: buildOpenPing(category, cfg.pingRoleId),
        allowedMentions: { parse: [], roles: [cfg.pingRoleId], users: [] },
      })
      .catch((e) => error(SCOPE, "Gửi tin ping staff thất bại", e));

    if (args.onChannel) {
      await args.onChannel(channel).catch((e) => error(SCOPE, "Callback sau mở ticket thất bại", e));
    }

    // Ticket mới mở -> hẹn sắp lại hàng đợi theo ưu tiên rank.
    scheduleTicketReorder(guild, cfg);
    log(SCOPE, `Mở ticket ${name} (${category.key}) cho ${args.openerTag} — kênh ${channel.id}`);
    return { status: "opened", channelId: channel.id, channelName: name, message: `Đã mở ticket ${name}: <#${channel.id}>` };
  });
}

export async function handleTicketOpenButton(interaction: ButtonInteraction): Promise<boolean> {
  const parsed = parseOpenCustomId(interaction.customId);
  if (!parsed) return false;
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

  // Bot BÁN HÀNG cũng được cấp quyền vào kênh: nó cần gửi thẻ
  // sản phẩm vào ticket đang mở khi khách bấm nút mua trên
  // board Flash Sale (board do bot bán hàng đăng/xử lý).
  const shopBotId = getConfig().shopClientId;
  const result = await openTicketForUser({
    guild: interaction.guild,
    cfg,
    openerId: interaction.user.id,
    openerTag: interaction.user.tag,
    botUserId: interaction.client.user.id,
    extraBotUserIds: shopBotId && shopBotId !== interaction.client.user.id ? [shopBotId] : [],
    category: parsed.category,
  });
  await respond(result.message);
  return true;
}

// ---------- Đóng ticket (nút trong kênh) ----------

export async function handleTicketCloseButton(interaction: ButtonInteraction): Promise<boolean> {
  if (interaction.customId !== CLOSE_BUTTON_CUSTOM_ID) return false;
  if (!interaction.inGuild()) {
    await replyEphemeralSafe(interaction, "Nút này chỉ dùng được trong server.", SCOPE);
    return true;
  }
  const cfg = await getTicketConfig(interaction.guildId);
  if (!cfg) {
    await replyEphemeralSafe(interaction, "⚠️ Ticket chưa được cấu hình cho server này.", SCOPE);
    return true;
  }
  // Cổng quyền đóng: CHỈ staff (chốt bản cũ — khách bấm nhận đúng câu này).
  if (!isStaffMember(memberRoleIds(interaction), cfg.staffRoleIds)) {
    await replyEphemeralSafe(interaction, "Chỉ nhân viên mới có thể đóng ticket.", SCOPE);
    return true;
  }
  const db = requirePrisma();
  const ticket = await findTicketByChannel(db, interaction.channelId);
  if (!ticket) {
    await replyEphemeralSafe(interaction, "Kênh này không gắn với ticket nào trong hệ thống.", SCOPE);
    return true;
  }
  if (ticket.status === "CLOSED") {
    await replyEphemeralSafe(interaction, "Ticket này đã đóng rồi.", SCOPE);
    return true;
  }
  const won = await closeTicketRecord(db, ticket.id, interaction.user.id);
  if (!won) {
    await replyEphemeralSafe(interaction, "Ticket vừa được đóng bởi người khác.", SCOPE);
    return true;
  }

  // Sau đóng: thu quyền xem của người mở — chỉ staff còn thấy kênh.
  const channel = interaction.channel as TextChannel | null;
  if (channel && typeof channel.permissionOverwrites?.delete === "function") {
    await channel.permissionOverwrites.delete(ticket.openerId).catch(() => {});
    await channel
      .send({
        content: `🔒 Ticket đã đóng bởi <@${interaction.user.id}>.`,
        allowedMentions: { parse: [] },
      })
      .catch(() => {});
  }
  log(SCOPE, `Đóng ticket ${buildChannelName(ticket.number)} (kênh ${ticket.channelId}) bởi ${interaction.user.tag}`);
  // Ticket vừa đóng -> hẹn sắp lại hàng đợi theo ưu tiên rank.
  if (interaction.guild) scheduleTicketReorder(interaction.guild, cfg);
  // Nút Xoá chỉ gắn vào tin ephemeral của CHÍNH người đóng (chốt bản cũ).
  await interaction
    .reply({
      content: "Đã đóng ticket. Nếu cần dọn kênh, bấm nút bên dưới (chỉ bạn thấy nút này).",
      components: [buildDeleteRow(ticket.id)],
      ephemeral: true,
    })
    .catch(() => {});
  return true;
}

// ---------- Xoá kênh (2 chạm, từ ephemeral của người đóng) ----------

export async function handleTicketDeleteButton(interaction: ButtonInteraction): Promise<boolean> {
  const parsed = parseDeleteCustomId(interaction.customId);
  if (!parsed) return false;
  if (!interaction.inGuild()) {
    await replyEphemeralSafe(interaction, "Nút này chỉ dùng được trong server.", SCOPE);
    return true;
  }
  const cfg = await getTicketConfig(interaction.guildId);
  if (!cfg) {
    await replyEphemeralSafe(interaction, "⚠️ Ticket chưa được cấu hình cho server này.", SCOPE);
    return true;
  }
  // Kiểm quyền staff ở CẢ 2 chạm (chốt bản cũ).
  if (!isStaffMember(memberRoleIds(interaction), cfg.staffRoleIds)) {
    await replyEphemeralSafe(interaction, "Chỉ nhân viên mới có thể xoá ticket.", SCOPE);
    return true;
  }
  const db = requirePrisma();
  const ticket = await findTicketById(db, parsed.ticketId);
  if (!ticket || ticket.guildId !== interaction.guildId) {
    await replyEphemeralSafe(interaction, "Không tìm thấy ticket này.", SCOPE);
    return true;
  }

  if (!parsed.confirm) {
    if (ticket.status !== "CLOSED" || ticket.deletedAt || !ticket.channelId) {
      await replyEphemeralSafe(
        interaction,
        "Ticket này chưa đóng hoặc kênh đã bị xoá — không xoá được.",
        SCOPE,
      );
      return true;
    }
    await interaction
      .reply({
        content: `Xoá hẳn kênh <#${ticket.channelId}>? Kênh sẽ biến mất, không khôi phục được (hồ sơ ticket vẫn giữ).`,
        components: [buildDeleteConfirmRow(ticket.id)],
        ephemeral: true,
      })
      .catch(() => {});
    return true;
  }

  // Chạm xác nhận: chốt nguyên tử trước, xoá kênh sau.
  if (!ticket.channelId) {
    await replyEphemeralSafe(interaction, "Kênh của ticket này đã bị xoá rồi.", SCOPE);
    return true;
  }
  const channelId = ticket.channelId;
  const won = await markTicketDeleted(db, ticket.id, interaction.user.id);
  if (!won) {
    await replyEphemeralSafe(
      interaction,
      "Ticket đã bị xoá hoặc đã đổi trạng thái — không xoá nữa.",
      SCOPE,
    );
    return true;
  }
  const ch = await interaction.guild?.channels.fetch(channelId).catch(() => null);
  if (ch) await ch.delete("Ticket đã đóng — nhân viên xoá kênh").catch(() => {});
  log(SCOPE, `Xoá kênh ticket ${buildChannelName(ticket.number)} (kênh ${channelId}) bởi ${interaction.user.tag}`);
  await interaction
    .update({ content: "Đã xoá kênh ticket.", components: [] })
    .catch(async () => {
      await replyEphemeralSafe(interaction, "Đã xoá kênh ticket.", SCOPE);
    });
  return true;
}

/** Route mọi nút của hệ ticket. Trả false khi custom_id không thuộc hệ ticket. */
export async function handleTicketButton(interaction: ButtonInteraction): Promise<boolean> {
  if (interaction.customId.startsWith("tkp:open:")) return handleTicketOpenButton(interaction);
  if (interaction.customId === CLOSE_BUTTON_CUSTOM_ID) return handleTicketCloseButton(interaction);
  if (interaction.customId.startsWith("tk:delete")) return handleTicketDeleteButton(interaction);
  return false;
}

// ---------- Lệnh /ticketpanel (admin đặt panel) ----------

export function buildTicketPanelCommand(): SlashCommandBuilder {
  return new SlashCommandBuilder()
    .setName("ticketpanel")
    .setDescription("Đăng hoặc cập nhật panel Ticket hỗ trợ vào kênh panel (chỉ admin)")
    // "0" = ẩn khỏi thành viên thường; handler vẫn dựa vào cấu hình + kênh panel cố định.
    .setDefaultMemberPermissions(0);
}

export async function handleTicketPanelCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.inGuild() || !interaction.guild) {
    await replyEphemeralSafe(interaction, "Lệnh này chỉ dùng được trong server.", SCOPE);
    return;
  }
  await interaction.deferReply({ ephemeral: true }).catch(() => {});
  const respond = async (content: string) => {
    await interaction.editReply({ content }).catch(() => {});
  };
  const cfg = await getTicketConfig(interaction.guildId);
  if (!cfg) {
    await respond("⚠️ Server này chưa có cấu hình ticket — nạp cấu hình trước rồi chạy lại lệnh.");
    return;
  }
  const channel = await interaction.guild.channels.fetch(cfg.panelChannelId).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) {
    await respond("⚠️ Kênh panel trong cấu hình không còn đúng — kiểm tra lại cấu hình ticket.");
    return;
  }
  const bannerPath = path.resolve(__dirname, "../../assets", TICKET_BANNER_FILENAME);
  if (!fs.existsSync(bannerPath)) {
    await respond("⚠️ Thiếu file banner panel trong repo (assets) — chưa đăng được panel.");
    return;
  }
  const payload: MessageCreateOptions = {
    components: [buildPanelContainer()],
    flags: MessageFlags.IsComponentsV2,
    files: [new AttachmentBuilder(bannerPath, { name: TICKET_BANNER_FILENAME })],
    allowedMentions: { parse: [] },
  };

  // Có message id đã lưu + tin còn đó và là của bot -> SỬA TẠI CHỖ (không đăng trùng).
  if (cfg.panelMessageId) {
    const existing = await channel.messages.fetch(cfg.panelMessageId).catch(() => null);
    if (existing && existing.author.id === interaction.client.user.id) {
      await existing.edit(payload as MessageEditOptions);
      log(SCOPE, `Cập nhật panel tại chỗ (message ${existing.id}) ở kênh ${channel.id}`);
      await respond(`Đã cập nhật panel Ticket hỗ trợ tại chỗ: ${existing.url}`);
      return;
    }
  }
  const sent = await channel.send(payload);
  cfg.panelMessageId = sent.id;
  await setSetting(ticketConfigKey(cfg.guildId), serializeTicketConfig(cfg));
  log(SCOPE, `Đăng panel Ticket hỗ trợ mới (message ${sent.id}) ở kênh ${channel.id}`);
  await respond(`Đã đăng panel Ticket hỗ trợ: ${sent.url}`);
}
