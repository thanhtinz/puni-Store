// Engine AUTORESPONDER (đợt 6) — chạy trong process bot bán hàng,
// Ở CUỐI pipeline messageCreate (tin @mention bot thuộc Chat AI,
// không vào đây). Mỗi tin chỉ chạy 1 responder priority cao nhất.
// Cấu hình do Mini App ghi vào DB puni_store; engine cache 30s.
// delaySec đi qua HÀNG ĐỢI BỀN AutoresponderPending: snapshot
// payload chốt lúc pick, sweep 5s CAS claim, SENDING quá hạn 120s
// nhận lại, responder tắt -> SKIPPED, xoá -> cascade.
import { randomUUID } from "crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type Client,
  type GuildMember,
  type Message,
  type MessageCreateOptions,
  type StringSelectMenuInteraction,
  type TextChannel,
} from "discord.js";
import { requirePrisma, type DbClient } from "./db";
import { error as logError, log, warn } from "./logger";
import { replyEphemeralSafe } from "./interaction";
import { getTicketConfig } from "./ticket";
import {
  arPassesDynamicConditions,
  arPassesStaticConditions,
  arPickResponseIndex,
  arTriggerText,
  buildArPayload,
  matchArTrigger,
  parseArPayloadSnapshot,
  parseArResponses,
  parseArSnowflakes,
  parseArTriggers,
  type ArConfig,
  type ArPayload,
  type ArUserStats,
} from "./autoresponder-core";

const SCOPE = "autoresponder";
const CONFIG_TTL_MS = 30_000;
const DELAY_CAP_SEC = 60;
const STALE_SENDING_MS = 120_000;

/* ---------------- Mapping + cache cấu hình ---------------- */

type ArRow = {
  id: string;
  guildId: string;
  name: string;
  enabled: boolean;
  priority: number;
  matchType: string;
  triggers: string;
  caseSensitive: boolean;
  responses: string;
  randomResponse: boolean;
  channelIds: string;
  ticketOnly: boolean;
  roleIds: string;
  ignoreStaff: boolean;
  ignoreBots: boolean;
  perUserLimit: number;
  cooldownSec: number;
  activeFrom: string | null;
  activeTo: string | null;
  maxTriggers: number;
  delaySec: number;
  deleteTrigger: boolean;
  replyMode: boolean;
  dmMode: boolean;
  triggerCount: number;
  lastTriggeredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function arRowToConfig(row: ArRow): ArConfig {
  const mt = (["EXACT", "CONTAINS", "STARTS_WITH", "ENDS_WITH", "REGEX", "ANY"] as const).includes(row.matchType as ArConfig["matchType"])
    ? (row.matchType as ArConfig["matchType"])
    : "CONTAINS";
  return {
    id: row.id,
    guildId: row.guildId,
    name: row.name,
    enabled: row.enabled,
    priority: row.priority,
    matchType: mt,
    triggers: parseArTriggers(row.triggers),
    caseSensitive: row.caseSensitive,
    responses: parseArResponses(row.responses),
    randomResponse: row.randomResponse,
    channelIds: parseArSnowflakes(row.channelIds),
    ticketOnly: row.ticketOnly,
    roleIds: parseArSnowflakes(row.roleIds),
    ignoreStaff: row.ignoreStaff,
    ignoreBots: row.ignoreBots,
    perUserLimit: row.perUserLimit,
    cooldownSec: row.cooldownSec,
    activeFrom: row.activeFrom,
    activeTo: row.activeTo,
    maxTriggers: row.maxTriggers,
    delaySec: row.delaySec,
    deleteTrigger: row.deleteTrigger,
    replyMode: row.replyMode,
    dmMode: row.dmMode,
    triggerCount: row.triggerCount,
    lastTriggeredAt: row.lastTriggeredAt ? row.lastTriggeredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type GuildEngineData = {
  configs: ArConfig[];
  ticketChannelIds: Set<string>;
  staffRoleIds: string[];
  at: number;
};
const engineCache = new Map<string, GuildEngineData>();

export async function loadArEngineData(guildId: string): Promise<GuildEngineData> {
  const hit = engineCache.get(guildId);
  if (hit && Date.now() - hit.at < CONFIG_TTL_MS) return hit;
  const db = requirePrisma();
  const rows = await db.autoresponder.findMany({
    where: { guildId, enabled: true },
    orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
  });
  const ticketRows = await db.discordTicket.findMany({
    where: { guildId, channelId: { not: null } },
    select: { channelId: true },
  });
  const ticketCfg = await getTicketConfig(guildId).catch(() => null);
  const data: GuildEngineData = {
    configs: rows.map((r) => arRowToConfig(r as ArRow)),
    ticketChannelIds: new Set(ticketRows.map((r) => r.channelId).filter((x): x is string => !!x)),
    staffRoleIds: ticketCfg?.staffRoleIds ?? [],
    at: Date.now(),
  };
  engineCache.set(guildId, data);
  return data;
}

export function clearArEngineCache(): void {
  engineCache.clear();
}

/* ---------------- Thống kê cổng (gộp pending) ---------------- */

/** Lượt của 1 user với 1 responder: SENT đã ghi log + lượt đang nằm
 *  trong hàng đợi bền (PENDING/SENDING) — đếm cả pending, không
 *  trùng tracker (log chỉ sinh khi giao thật). */
export async function getArUserStats(responderId: string, userId: string, db: DbClient = requirePrisma()): Promise<ArUserStats> {
  const [sentCount, lastLog, pendingCount, lastPending] = await Promise.all([
    db.autoresponderLog.count({ where: { responderId, userId, status: "SENT" } }),
    db.autoresponderLog.findFirst({
      where: { responderId, userId, status: "SENT" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
    db.autoresponderPending.count({ where: { responderId, userId, status: { in: ["PENDING", "SENDING"] } } }),
    db.autoresponderPending.findFirst({
      where: { responderId, userId, status: { in: ["PENDING", "SENDING"] } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);
  const times = [lastLog?.createdAt?.getTime(), lastPending?.createdAt?.getTime()].filter((x): x is number => typeof x === "number");
  return { sentCount: sentCount + pendingCount, lastSentAt: times.length ? Math.max(...times) : null };
}

export async function getArTotalSent(config: ArConfig, db: DbClient = requirePrisma()): Promise<number> {
  const pending = await db.autoresponderPending.count({
    where: { responderId: config.id, status: { in: ["PENDING", "SENDING"] } },
  });
  return config.triggerCount + pending;
}

async function recordArLog(input: {
  responderId: string;
  guildId: string;
  userId: string;
  channelId: string;
  triggerText: string;
  status: "SENT" | "FAILED";
  error?: string | null;
}, db: DbClient = requirePrisma()): Promise<void> {
  await db.autoresponderLog.create({
    data: {
      responderId: input.responderId,
      guildId: input.guildId,
      userId: input.userId,
      channelId: input.channelId,
      triggerText: input.triggerText.slice(0, 255),
      status: input.status,
      error: input.error ? input.error.slice(0, 300) : null,
    },
  });
  if (input.status === "SENT") {
    await db.autoresponder.update({
      where: { id: input.responderId },
      data: { triggerCount: { increment: 1 }, lastTriggeredAt: new Date() },
    });
  }
}

/* ---------------- Dựng tin Discord từ payload snapshot ---------------- */

export function payloadToSendOptions(payload: ArPayload, responderId: string): MessageCreateOptions {
  const opts: MessageCreateOptions = {
    allowedMentions: {
      parse: [],
      users: payload.allowedMentions?.users ?? [],
      roles: payload.allowedMentions?.roles ?? [],
    },
  };
  if (payload.content) opts.content = payload.content;
  if (payload.embed) {
    const e = new EmbedBuilder();
    if (payload.embed.title) e.setTitle(payload.embed.title);
    if (payload.embed.description) e.setDescription(payload.embed.description);
    if (typeof payload.embed.color === "number") e.setColor(payload.embed.color);
    if (payload.embed.imageUrl) e.setImage(payload.embed.imageUrl);
    if (payload.embed.thumbnailUrl) e.setThumbnail(payload.embed.thumbnailUrl);
    if (payload.embed.footer) e.setFooter({ text: payload.embed.footer });
    opts.embeds = [e];
  }
  const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  if (payload.buttons?.length) {
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (const b of payload.buttons.slice(0, 5)) {
      row.addComponents(new ButtonBuilder().setLabel(b.label).setStyle(ButtonStyle.Link).setURL(b.url));
    }
    rows.push(row);
  }
  if (payload.select && payload.select.options.length) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`ar:${responderId}`)
      .setPlaceholder(payload.select.placeholder || "Chọn để xem thêm...")
      .addOptions(
        payload.select.options.slice(0, 25).map((o) =>
          new StringSelectMenuOptionBuilder().setLabel(o.label).setValue(String(o.responseIndex)),
        ),
      );
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu));
  }
  if (rows.length) opts.components = rows as MessageCreateOptions["components"];
  return opts;
}

/* ---------------- Giao payload ---------------- */

type DeliverTarget = {
  channelId: string;
  userId: string;
  messageId: string;
  replyMode: boolean;
  dmMode: boolean;
  deleteTrigger: boolean;
};

async function deliverArPayload(client: Client, target: DeliverTarget, payload: ArPayload, responderId: string): Promise<void> {
  const opts = payloadToSendOptions(payload, responderId);
  if (target.dmMode) {
    const user = await client.users.fetch(target.userId);
    await user.send(opts as Parameters<typeof user.send>[0]);
  } else {
    const channel = await client.channels.fetch(target.channelId);
    if (!channel || !channel.isTextBased()) throw new Error("Kênh không còn tồn tại hoặc không gửi tin được.");
    const tc = channel as TextChannel;
    let sent = false;
    if (target.replyMode && target.messageId) {
      const triggerMsg = await tc.messages.fetch(target.messageId).catch(() => null);
      if (triggerMsg) {
        await triggerMsg.reply(opts as Parameters<typeof triggerMsg.reply>[0]);
        sent = true;
      }
    }
    if (!sent) await tc.send(opts);
  }
  if (target.deleteTrigger && target.messageId && !target.dmMode) {
    const channel = await client.channels.fetch(target.channelId).catch(() => null);
    if (channel && channel.isTextBased()) {
      const triggerMsg = await (channel as TextChannel).messages.fetch(target.messageId).catch(() => null);
      if (triggerMsg) await triggerMsg.delete().catch(() => {});
    }
  }
}

/* ---------------- Đánh giá 1 tin nhắn ---------------- */

function isStaffMember(member: GuildMember | null, staffRoleIds: string[]): boolean {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  return staffRoleIds.some((id) => member.roles.cache.has(id));
}

/** Điểm vào CUỐI pipeline messageCreate. Trả true nếu đã "tiêu thụ"
 *  tin (đã bắn 1 responder hoặc đã xếp hàng đợi) — hiện tại pipeline
 *  không còn handler nào sau nó nên giá trị trả về chỉ để log/test. */
export async function handleAutoresponderMessage(client: Client, message: Message): Promise<boolean> {
  try {
    if (!message.guild) return false;
    // Tin @mention bot thuộc Chat AI — autoresponder không chen vào.
    if (client.user && message.mentions.users.has(client.user.id)) return false;
    const data = await loadArEngineData(message.guild.id);
    if (!data.configs.length) return false;

    const member = message.member;
    const ctx = {
      channelId: message.channelId,
      userId: message.author.id,
      memberRoleIds: member ? [...member.roles.cache.keys()] : [],
      isStaff: isStaffMember(member, data.staffRoleIds),
      isBot: message.author.bot,
      isTicketChannel: data.ticketChannelIds.has(message.channelId),
    };
    const now = new Date();
    const content = message.content || "";

    for (const config of data.configs) {
      if (!config.responses.length) continue;
      if (!arPassesStaticConditions(config, ctx, now)) continue;
      const matched = matchArTrigger(config.matchType, config.triggers, content, config.caseSensitive);
      if (matched === null) continue;
      const stats = await getArUserStats(config.id, message.author.id);
      const total = await getArTotalSent(config);
      if (!arPassesDynamicConditions(config, stats, total, now)) continue;

      // Đã pick: responder này thắng, các responder sau không xét nữa.
      const responseIndex = arPickResponseIndex(config);
      const resp = config.responses[responseIndex];
      if (!resp) return false;
      const payload = buildArPayload(resp, {
        userId: message.author.id,
        username: message.author.username,
        channelId: message.channelId,
        guildName: message.guild.name,
      });
      const triggerText = arTriggerText(matched, content);
      const delay = Math.min(Math.max(config.delaySec, 0), DELAY_CAP_SEC);
      if (delay > 0) {
        const db = requirePrisma();
        await db.autoresponderPending.create({
          data: {
            responderId: config.id,
            guildId: message.guild.id,
            channelId: message.channelId,
            userId: message.author.id,
            messageId: message.id,
            responseIndex,
            payload: JSON.stringify(payload),
            triggerText,
            replyMode: config.replyMode,
            dmMode: config.dmMode,
            deleteTrigger: config.deleteTrigger,
            deliverAt: new Date(Date.now() + delay * 1000),
          },
        });
        log(SCOPE, `Đã xếp hàng đợi responder "${config.name}" (delay ${delay}s) cho ${message.author.tag}`);
        return true;
      }
      try {
        await deliverArPayload(
          client,
          {
            channelId: message.channelId,
            userId: message.author.id,
            messageId: message.id,
            replyMode: config.replyMode,
            dmMode: config.dmMode,
            deleteTrigger: config.deleteTrigger,
          },
          payload,
          config.id,
        );
        await recordArLog({
          responderId: config.id,
          guildId: message.guild.id,
          userId: message.author.id,
          channelId: message.channelId,
          triggerText,
          status: "SENT",
        });
      } catch (e) {
        await recordArLog({
          responderId: config.id,
          guildId: message.guild.id,
          userId: message.author.id,
          channelId: message.channelId,
          triggerText,
          status: "FAILED",
          error: e instanceof Error ? e.message : String(e),
        }).catch(() => {});
        warn(SCOPE, `Gửi responder "${config.name}" lỗi: ${e instanceof Error ? e.message : String(e)}`);
      }
      return true;
    }
    return false;
  } catch (e) {
    warn(SCOPE, `Đánh giá tin lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

/* ---------------- Select menu ar:<id> ---------------- */

export async function handleArSelectInteraction(interaction: StringSelectMenuInteraction): Promise<boolean> {
  if (!interaction.customId.startsWith("ar:")) return false;
  const responderId = interaction.customId.slice(3);
  try {
    const db = requirePrisma();
    const row = await db.autoresponder.findUnique({ where: { id: responderId } });
    if (!row || !row.enabled || !interaction.guild) {
      await replyEphemeralSafe(interaction, "Responder này đã tắt hoặc bị xoá.", SCOPE);
      return true;
    }
    const config = arRowToConfig(row as ArRow);
    const idx = Number(interaction.values[0]);
    const resp = Number.isInteger(idx) ? config.responses[idx] : undefined;
    if (!resp) {
      await replyEphemeralSafe(interaction, "Tuỳ chọn này không còn hợp lệ.", SCOPE);
      return true;
    }
    const stats = await getArUserStats(config.id, interaction.user.id);
    const total = await getArTotalSent(config);
    if (!arPassesDynamicConditions(config, stats, total, new Date())) {
      await replyEphemeralSafe(interaction, "Bạn đã đạt giới hạn của responder này — thử lại sau nhé.", SCOPE);
      return true;
    }
    const payload = buildArPayload(resp, {
      userId: interaction.user.id,
      username: interaction.user.username,
      channelId: interaction.channelId,
      guildName: interaction.guild.name,
    });
    const opts = payloadToSendOptions(payload, config.id);
    await interaction.reply(opts as Parameters<typeof interaction.reply>[0]);
    await recordArLog({
      responderId: config.id,
      guildId: interaction.guild.id,
      userId: interaction.user.id,
      channelId: interaction.channelId,
      triggerText: "(menu)",
      status: "SENT",
    });
  } catch (e) {
    logError(SCOPE, "Select menu autoresponder lỗi", e);
    await replyEphemeralSafe(interaction, "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.", SCOPE);
  }
  return true;
}

/* ---------------- Hàng đợi bền: sweep ---------------- */

type PendingRow = {
  id: string;
  responderId: string;
  guildId: string;
  channelId: string;
  userId: string;
  messageId: string;
  payload: string;
  triggerText: string;
  replyMode: boolean;
  dmMode: boolean;
  deleteTrigger: boolean;
  status: string;
  claimId: string | null;
  claimedAt: Date | null;
};

/** Nhận việc nguyên tử bằng CAS theo claimId: chỉ sweep thắng
 *  updateMany (đúng status cũ) mới được giao dòng đó. */
export async function claimDueArPending(now: Date, limit = 20, db: DbClient = requirePrisma()): Promise<PendingRow[]> {
  const staleBefore = new Date(now.getTime() - STALE_SENDING_MS);
  const candidates = await db.autoresponderPending.findMany({
    where: {
      OR: [
        { status: "PENDING", deliverAt: { lte: now } },
        { status: "SENDING", claimedAt: { lt: staleBefore } },
      ],
    },
    orderBy: { deliverAt: "asc" },
    take: limit,
  });
  const claimed: PendingRow[] = [];
  for (const row of candidates) {
    const claimId = randomUUID();
    const where =
      row.status === "PENDING"
        ? { id: row.id, status: "PENDING" }
        : { id: row.id, status: "SENDING", claimedAt: { lt: staleBefore } };
    const r = await db.autoresponderPending.updateMany({
      where,
      data: { status: "SENDING", claimId, claimedAt: now },
    });
    if (r.count > 0) claimed.push({ ...row, status: "SENDING", claimId, claimedAt: now } as PendingRow);
  }
  return claimed;
}

async function finalizePending(id: string, claimId: string, status: string, errorText: string | undefined, db: DbClient): Promise<void> {
  await db.autoresponderPending.updateMany({
    where: { id, claimId, status: "SENDING" },
    data: { status, error: errorText ? errorText.slice(0, 300) : null },
  });
}

export async function runArPendingSweep(client: Client, now = new Date(), db: DbClient = requirePrisma()): Promise<number> {
  const claimed = await claimDueArPending(now, 20, db);
  let done = 0;
  for (const row of claimed) {
    const claimId = row.claimId as string;
    try {
      const responder = await db.autoresponder.findUnique({ where: { id: row.responderId } });
      if (!responder) {
        // Bị xoá thì cascade đã xoá dòng — tới đây được nghĩa là dữ
        // liệu lệch; chốt SKIPPED cho an toàn, không gửi.
        await finalizePending(row.id, claimId, "SKIPPED", undefined, db);
        continue;
      }
      if (!responder.enabled) {
        await finalizePending(row.id, claimId, "SKIPPED", undefined, db);
        continue;
      }
      const payload = parseArPayloadSnapshot(row.payload);
      if (!payload) {
        await finalizePending(row.id, claimId, "FAILED", "Payload snapshot hỏng", db);
        continue;
      }
      try {
        await deliverArPayload(
          client,
          {
            channelId: row.channelId,
            userId: row.userId,
            messageId: row.messageId,
            replyMode: row.replyMode,
            dmMode: row.dmMode,
            deleteTrigger: row.deleteTrigger,
          },
          payload,
          row.responderId,
        );
        await finalizePending(row.id, claimId, "SENT", undefined, db);
        await recordArLog({
          responderId: row.responderId,
          guildId: row.guildId,
          userId: row.userId,
          channelId: row.channelId,
          triggerText: row.triggerText,
          status: "SENT",
        }, db);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await finalizePending(row.id, claimId, "FAILED", msg, db);
        await recordArLog({
          responderId: row.responderId,
          guildId: row.guildId,
          userId: row.userId,
          channelId: row.channelId,
          triggerText: row.triggerText,
          status: "FAILED",
          error: msg,
        }, db).catch(() => {});
      }
      done++;
    } catch (e) {
      warn(SCOPE, `Sweep pending ${row.id} lỗi: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return done;
}

let sweepStarted = false;

/** Sweep 5s + chạy ngay khi bot ready: hàng đợi bền sống sót qua
 *  restart — enqueue trước restart vẫn được giao đúng 1 lần. */
export function startArPendingSweep(client: Client): void {
  if (sweepStarted) return;
  sweepStarted = true;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runArPendingSweep(client);
    } catch (e) {
      warn(SCOPE, `Sweep lỗi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 5_000);
  timer.unref?.();
  void tick();
}
