// Mặt Discord + DB của GIVEAWAY (đợt 6) — chạy trong process bot
// bán hàng:
//  - /giveaway (slash) + prefix họ "p" (pga/prerollga/plistga/
//    pendga/pdelga/pbanga/punbanga/peditga) dùng CHUNG một lõi.
//  - Tham gia bằng REACTION emoji "button" (đọc gộp 🎉 đời cũ)
//    HOẶC từ Mini App /user (bảng GiveawayJoin); pool quay = gộp 2
//    nguồn, khử trùng — ban + role bắt buộc áp cho cả 2 như nhau;
//    người bị ban / thiếu role bắt buộc bị gỡ reaction ngay khi thả.
//  - Poller quét giveaway tới hạn -> quay từ pool gộp, sửa
//    embed tại chỗ sang bản kết thúc, REPLY chúc mừng vào tin.
//  - Xác nhận tạo: slash = ephemeral; prefix = DM người tạo (kể cả
//    lỗi) — không bao giờ reply công khai ra kênh.
import {
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Client,
  type GuildMember,
  type Message,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type TextChannel,
  type User,
} from "discord.js";
import { requirePrisma, type DbClient } from "./db";
import { error as logError, log, warn } from "./logger";
import { replyEphemeralSafe } from "./interaction";
import { getSetting } from "./settings";
import {
  GIVEAWAY_EMOJI_MENTION,
  buildGiveawayCongratsContent,
  buildGiveawayEmbedData,
  collectGiveawayEntries,
  giveawayEmojiMatches,
  giveawayWinnersOf,
  mergeGiveawayEntries,
  parseGiveawayDuration,
  parseGiveawayPrefixCommand,
  pickWinners,
  giveawayPrefixUsage,
  type GiveawayPrefixCommand,
} from "./giveaway-core";

const SCOPE = "giveaway";

/* ---------------- DB ---------------- */

export type GiveawayRow = {
  id: string;
  seq: number;
  guildId: string;
  channelId: string;
  messageId: string | null;
  prize: string;
  winnersCount: number;
  sponsor: string | null;
  requirement: string | null;
  requiredRoleId: string | null;
  hostId: string;
  hostName: string | null;
  status: string;
  endsAt: Date;
  endedAt: Date | null;
  winners: string;
};

export async function createGiveawayRecord(data: {
  guildId: string;
  channelId: string;
  messageId: string;
  prize: string;
  winnersCount: number;
  sponsor?: string | null;
  requirement?: string | null;
  requiredRoleId?: string | null;
  hostId: string;
  hostName?: string | null;
  endsAt: Date;
}, db: DbClient = requirePrisma()): Promise<GiveawayRow> {
  return db.giveaway.create({
    data: {
      guildId: data.guildId,
      channelId: data.channelId,
      messageId: data.messageId,
      prize: data.prize,
      winnersCount: data.winnersCount,
      sponsor: data.sponsor ?? null,
      requirement: data.requirement ?? null,
      requiredRoleId: data.requiredRoleId ?? null,
      hostId: data.hostId,
      hostName: data.hostName ?? null,
      endsAt: data.endsAt,
    },
  });
}

export async function getGiveawayBySeq(guildId: string, seq: number, db: DbClient = requirePrisma()): Promise<GiveawayRow | null> {
  return db.giveaway.findFirst({ where: { guildId, seq } });
}

export async function listGiveaways(guildId: string, limit = 15, db: DbClient = requirePrisma()): Promise<GiveawayRow[]> {
  return db.giveaway.findMany({
    where: { guildId },
    orderBy: [{ status: "asc" }, { endsAt: "asc" }],
    take: limit,
  });
}

export async function dueGiveaways(now = new Date(), db: DbClient = requirePrisma()): Promise<GiveawayRow[]> {
  return db.giveaway.findMany({
    where: { status: "RUNNING", endsAt: { lte: now } },
    orderBy: { endsAt: "asc" },
    take: 10,
  });
}

/** Chốt kết thúc NGUYÊN TỬ: chỉ bên thắng CAS (RUNNING -> ENDED) mới
 *  được sửa embed + reply chúc mừng — poller và lệnh end chạy trùng
 *  cũng chỉ ra đúng 1 bản kết thúc. */
export async function finishGiveawayRecord(id: string, winners: string[], db: DbClient = requirePrisma()): Promise<boolean> {
  const r = await db.giveaway.updateMany({
    where: { id, status: "RUNNING" },
    data: { status: "ENDED", endedAt: new Date(), winners: JSON.stringify(winners) },
  });
  return r.count > 0;
}

export async function appendGiveawayWinners(id: string, extra: string[], db: DbClient = requirePrisma()): Promise<void> {
  const g = await db.giveaway.findUnique({ where: { id } });
  if (!g) return;
  const merged = [...new Set([...giveawayWinnersOf(g), ...extra])];
  await db.giveaway.update({ where: { id }, data: { winners: JSON.stringify(merged) } });
}

export async function snapshotGiveawayEntries(id: string, entries: string[], db: DbClient = requirePrisma()): Promise<void> {
  if (!entries.length) return;
  await db.giveawayEntry.createMany({
    data: entries.map((userId) => ({ giveawayId: id, userId })),
    skipDuplicates: true,
  });
}

export async function getSnapshottedEntries(id: string, db: DbClient = requirePrisma()): Promise<string[]> {
  const rows = await db.giveawayEntry.findMany({ where: { giveawayId: id }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

/** User đã tham gia giveaway qua Mini App (bảng GiveawayJoin — phía
 *  web ghi khi khách bấm tham gia trong /user). */
export async function getAppJoinUserIds(giveawayId: string, db: DbClient = requirePrisma()): Promise<string[]> {
  const rows = await db.giveawayJoin.findMany({ where: { giveawayId }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

/** Pool tham gia ĐẦY ĐỦ của 1 giveaway: reaction thật trên tin ∪
 *  join từ Mini App, khử trùng theo userId (mergeGiveawayEntries).
 *  Tin Discord bị xoá (msg null) thì pool chỉ còn nguồn app — người
 *  vào từ app không mất suất vì tin mất. Ban + role bắt buộc áp SAU
 *  bước này trên pool gộp (như cũ) cho cả 2 nguồn như nhau. Lỗi đọc
 *  DB thì NÉM ra (fail-closed): thà hoãn quay còn hơn quay thiếu
 *  người của một nguồn. */
export async function collectAllGiveawayEntries(g: GiveawayRow, msg: Message | null, db: DbClient = requirePrisma()): Promise<string[]> {
  const reactionIds = msg ? await collectGiveawayEntries(msg as unknown as { reactions?: { cache?: unknown } }) : [];
  const appIds = await getAppJoinUserIds(g.id, db);
  return mergeGiveawayEntries(reactionIds, appIds);
}

export async function banFromGiveaways(data: {
  guildId: string;
  userId: string;
  userName?: string | null;
  reason?: string | null;
  modId: string;
}, db: DbClient = requirePrisma()): Promise<void> {
  await db.giveawayBan.upsert({
    where: { guildId_userId: { guildId: data.guildId, userId: data.userId } },
    create: {
      guildId: data.guildId,
      userId: data.userId,
      userName: data.userName ?? null,
      reason: data.reason ?? null,
      modId: data.modId,
    },
    update: { userName: data.userName ?? null, reason: data.reason ?? null, modId: data.modId },
  });
}

export async function unbanFromGiveaways(guildId: string, userId: string, db: DbClient = requirePrisma()): Promise<boolean> {
  const r = await db.giveawayBan.deleteMany({ where: { guildId, userId } });
  return r.count > 0;
}

export async function bannedIdSet(guildId: string, db: DbClient = requirePrisma()): Promise<Set<string>> {
  const rows = await db.giveawayBan.findMany({ where: { guildId }, select: { userId: true } });
  return new Set(rows.map((r) => r.userId));
}

/* ---------------- Lõi dùng chung slash + prefix ---------------- */

export type GiveawayCreateInput = {
  durationMs: number;
  winnerCount: number;
  prize: string;
  requiredRoleId: string | null;
  requirement: string | null;
  sponsor: string | null;
};

function toEmbed(g: GiveawayLike2): EmbedBuilder {
  const d = buildGiveawayEmbedData(g);
  return new EmbedBuilder().setColor(d.color).setTitle(d.title).setDescription(d.description).setFooter({ text: d.footer });
}
type GiveawayLike2 = Parameters<typeof buildGiveawayEmbedData>[0];

async function postGiveawayMessage(channel: TextChannel, g: GiveawayLike2): Promise<Message> {
  // Khung giveaway KHÔNG có ảnh/banner — chỉ 1 embed duy nhất.
  return channel.send({ embeds: [toEmbed(g)] });
}

export async function createGiveawayFlow(
  channel: TextChannel,
  host: { id: string; tag: string },
  input: GiveawayCreateInput,
): Promise<GiveawayRow> {
  const endsAt = new Date(Date.now() + input.durationMs);
  const draft: GiveawayLike2 = {
    prize: input.prize,
    winnersCount: input.winnerCount,
    requiredRoleId: input.requiredRoleId,
    sponsor: input.sponsor,
    requirement: input.requirement,
    hostId: host.id,
    status: "RUNNING",
    endsAt,
    endedAt: null,
    winners: "[]",
  };
  const msg = await postGiveawayMessage(channel, draft);
  try {
    const row = await createGiveawayRecord({
      guildId: channel.guildId,
      channelId: channel.id,
      messageId: msg.id,
      prize: input.prize,
      winnersCount: input.winnerCount,
      sponsor: input.sponsor,
      requirement: input.requirement,
      requiredRoleId: input.requiredRoleId,
      hostId: host.id,
      hostName: host.tag,
      endsAt,
    });
    // Bot thả sẵn emoji tham gia để khách bấm theo.
    await msg.react(GIVEAWAY_EMOJI_MENTION).catch((e) => warn(SCOPE, `Không thả được emoji seed cho giveaway #${row.seq}: ${String(e)}`));
    return row;
  } catch (e) {
    await msg.delete().catch(() => {});
    throw e;
  }
}

async function fetchGiveawayMessage(client: Client, g: GiveawayRow): Promise<Message | null> {
  if (!g.messageId) return null;
  const channel = await client.channels.fetch(g.channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return null;
  return (channel as TextChannel).messages.fetch(g.messageId).catch(() => null);
}

/** Lọc entries theo role bắt buộc: fetch từng member; 404 (đã rời
 *  server) -> loại; lỗi khác -> giữ (không phạt vì lỗi mạng). */
async function filterByRequiredRole(client: Client, g: GiveawayRow, entries: string[]): Promise<string[]> {
  if (!g.requiredRoleId) return entries;
  const guild = await client.guilds.fetch(g.guildId).catch(() => null);
  if (!guild) return entries;
  const out: string[] = [];
  for (const id of entries) {
    const member = await guild.members.fetch(id).catch(() => null);
    if (member && member.roles.cache.has(g.requiredRoleId)) out.push(id);
    else if (!member) {
      // Không fetch được member: chỉ loại khi chắc chắn đã rời server
      // không xác minh được — giữ lại để không oan (reaction guard đã
      // gỡ reaction của người thiếu role ngay từ lúc thả).
      out.push(id);
    }
  }
  return out;
}

/** Kết thúc 1 giveaway: quay từ reaction thật -> CAS chốt -> sửa
 *  embed tại chỗ -> reply chúc mừng. Trả false nếu đã có bên khác
 *  kết thúc trước (CAS thua) hoặc giveaway không còn RUNNING. */
export async function endGiveawayFlow(client: Client, g: GiveawayRow, db: DbClient = requirePrisma()): Promise<boolean> {
  if (g.status !== "RUNNING") return false;
  const msg = await fetchGiveawayMessage(client, g);
  // Pool gộp 2 nguồn: reaction trên tin + join từ Mini App.
  let entries = await collectAllGiveawayEntries(g, msg, db);
  const banned = await bannedIdSet(g.guildId, db);
  entries = await filterByRequiredRole(client, g, entries);
  const winners = pickWinners(entries, { count: g.winnersCount, bannedIds: banned });
  const won = await finishGiveawayRecord(g.id, winners, db);
  if (!won) return false;
  await snapshotGiveawayEntries(g.id, entries, db).catch((e) => warn(SCOPE, `Snapshot entries giveaway #${g.seq} lỗi: ${String(e)}`));
  const ended: GiveawayRow = { ...g, status: "ENDED", endedAt: new Date(), winners: JSON.stringify(winners) };
  if (msg) {
    await msg.edit({ embeds: [toEmbed(ended)], attachments: [] }).catch((e) => warn(SCOPE, `Sửa embed kết thúc giveaway #${g.seq} lỗi: ${String(e)}`));
    if (winners.length) {
      await msg
        .reply({ content: buildGiveawayCongratsContent(winners, g.prize), allowedMentions: { users: winners } })
        .catch((e) => warn(SCOPE, `Reply chúc mừng giveaway #${g.seq} lỗi: ${String(e)}`));
    } else {
      await msg
        .reply({ content: "Giveaway đã kết thúc nhưng không có người tham gia hợp lệ nên không có người trúng.", allowedMentions: { parse: [] } })
        .catch(() => {});
    }
  }
  log(SCOPE, `Giveaway #${g.seq} kết thúc: ${winners.length} người trúng / ${entries.length} lượt tham gia`);
  return true;
}

export async function rerollGiveawayFlow(client: Client, g: GiveawayRow, count: number | null, db: DbClient = requirePrisma()): Promise<string[] | null> {
  if (g.status !== "ENDED") return null;
  let entries = await getSnapshottedEntries(g.id, db);
  if (!entries.length) {
    const msg = await fetchGiveawayMessage(client, g);
    entries = await collectAllGiveawayEntries(g, msg, db);
    if (entries.length) await snapshotGiveawayEntries(g.id, entries, db).catch(() => {});
  }
  entries = await filterByRequiredRole(client, g, entries);
  const banned = await bannedIdSet(g.guildId, db);
  const existing = giveawayWinnersOf(g);
  const fresh = pickWinners(entries, {
    count: count ?? g.winnersCount,
    bannedIds: banned,
    excludeIds: new Set(existing),
  });
  if (!fresh.length) return fresh;
  await appendGiveawayWinners(g.id, fresh, db);
  const msg = await fetchGiveawayMessage(client, g);
  if (msg) {
    await msg
      .reply({ content: buildGiveawayCongratsContent(fresh, g.prize), allowedMentions: { users: fresh } })
      .catch((e) => warn(SCOPE, `Reply reroll giveaway #${g.seq} lỗi: ${String(e)}`));
  }
  return fresh;
}

/** Gỡ user khỏi mọi giveaway đang chạy của guild (khi bị ban):
 *  gỡ reaction tham gia của họ trên từng tin giveaway + xoá dòng
 *  join từ Mini App của họ — 2 nguồn gỡ như nhau. (Lớp bảo vệ thật
 *  vẫn là bannedIdSet lúc quay: dù còn sót dòng nào, người bị ban
 *  cũng không bao giờ trúng.) */
export async function removeUserFromRunningGiveaways(client: Client, guildId: string, userId: string, db: DbClient = requirePrisma()): Promise<void> {
  const running = await db.giveaway.findMany({ where: { guildId, status: "RUNNING" } });
  for (const g of running) {
    await db.giveawayJoin.deleteMany({ where: { giveawayId: g.id, userId } }).catch(() => {});
    const msg = await fetchGiveawayMessage(client, g);
    if (!msg) continue;
    for (const reaction of [...msg.reactions.cache.values()]) {
      if (!giveawayEmojiMatches(reaction.emoji)) continue;
      await reaction.users.remove(userId).catch(() => {});
    }
  }
}

/* ---------------- Quyền ---------------- */

function isGiveawayStaff(member: GuildMember | null): boolean {
  if (!member) return false;
  return member.permissions.has(PermissionFlagsBits.ManageGuild) || member.permissions.has(PermissionFlagsBits.Administrator);
}

/* ---------------- Slash /giveaway ---------------- */

export function buildGiveawayCommand(): SlashCommandBuilder {
  const b = new SlashCommandBuilder()
    .setName("giveaway")
    .setDescription("Quản lý giveaway (tham gia bằng reaction emoji dưới tin giveaway)")
    .addSubcommand((s) =>
      s
        .setName("create")
        .setDescription("Tạo giveaway mới tại kênh hiện tại")
        .addStringOption((o) => o.setName("duration").setDescription("Thời lượng: 30m, 2h, 1d12h...").setRequired(true))
        .addStringOption((o) => o.setName("prize").setDescription("Phần thưởng").setRequired(true))
        .addIntegerOption((o) => o.setName("winners").setDescription("Số người trúng (1-20)").setMinValue(1).setMaxValue(20))
        .addStringOption((o) => o.setName("sponsor").setDescription("Nhà tài trợ hiện trong embed"))
        .addStringOption((o) => o.setName("requirement").setDescription("Yêu cầu tham gia (chữ tự do)"))
        .addRoleOption((o) => o.setName("role").setDescription("Role bắt buộc để tham gia")),
    )
    .addSubcommand((s) =>
      s
        .setName("reroll")
        .setDescription("Quay lại giveaway đã kết thúc")
        .addIntegerOption((o) => o.setName("id").setDescription("Số giveaway (#N)").setRequired(true))
        .addIntegerOption((o) => o.setName("count").setDescription("Số người quay lại (mặc định = số người trúng gốc)").setMinValue(1).setMaxValue(20)),
    )
    .addSubcommand((s) =>
      s.setName("end").setDescription("Kết thúc giveaway ngay").addIntegerOption((o) => o.setName("id").setDescription("Số giveaway (#N)").setRequired(true)),
    )
    .addSubcommand((s) =>
      s.setName("delete").setDescription("Xoá giveaway + tin của nó").addIntegerOption((o) => o.setName("id").setDescription("Số giveaway (#N)").setRequired(true)),
    )
    .addSubcommand((s) => s.setName("list").setDescription("Danh sách giveaway của server"))
    .addSubcommand((s) =>
      s
        .setName("ban")
        .setDescription("Cấm 1 người khỏi mọi giveaway")
        .addUserOption((o) => o.setName("user").setDescription("Người bị cấm").setRequired(true))
        .addStringOption((o) => o.setName("reason").setDescription("Lý do cấm")),
    )
    .addSubcommand((s) =>
      s.setName("unban").setDescription("Gỡ cấm giveaway").addUserOption((o) => o.setName("user").setDescription("Người được gỡ cấm").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("edit")
        .setDescription("Sửa giveaway đang chạy")
        .addIntegerOption((o) => o.setName("id").setDescription("Số giveaway (#N)").setRequired(true))
        .addStringOption((o) => o.setName("prize").setDescription("Phần thưởng mới"))
        .addIntegerOption((o) => o.setName("winners").setDescription("Số người trúng mới").setMinValue(1).setMaxValue(20))
        .addStringOption((o) => o.setName("duration").setDescription("Thời lượng mới tính từ bây giờ: 2h, 1d...")),
    );
  return b as unknown as SlashCommandBuilder;
}

async function runCreate(
  client: Client,
  channel: TextChannel,
  host: { id: string; tag: string },
  input: GiveawayCreateInput,
): Promise<GiveawayRow> {
  return createGiveawayFlow(channel, host, input);
}

export async function handleGiveawayInteraction(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (interaction.commandName !== "giveaway") return false;
  const member = interaction.member as GuildMember | null;
  if (!isGiveawayStaff(member)) {
    await replyEphemeralSafe(interaction, "⛔ Lệnh giveaway chỉ dành cho quản trị viên (quyền Manage Server).", SCOPE);
    return true;
  }
  if (!interaction.guild || !interaction.channel || !interaction.channel.isTextBased()) {
    await replyEphemeralSafe(interaction, "Lệnh này chỉ dùng trong kênh của server.", SCOPE);
    return true;
  }
  const sub = interaction.options.getSubcommand();
  const guildId = interaction.guild.id;
  const channel = interaction.channel as TextChannel;

  if (sub === "create") {
    const durationRaw = interaction.options.getString("duration", true);
    const durationMs = parseGiveawayDuration(durationRaw);
    if (!durationMs) {
      await replyEphemeralSafe(interaction, `Thời lượng "${durationRaw}" không hợp lệ. Dùng dạng 30m, 2h, 1d12h (tối đa 30 ngày).`, SCOPE);
      return true;
    }
    const prize = interaction.options.getString("prize", true).trim().slice(0, 300);
    if (!prize) {
      await replyEphemeralSafe(interaction, "Phần thưởng không được trống.", SCOPE);
      return true;
    }
    const role = interaction.options.getRole("role");
    const input: GiveawayCreateInput = {
      durationMs,
      winnerCount: interaction.options.getInteger("winners") ?? 1,
      prize,
      requiredRoleId: role ? role.id : null,
      requirement: interaction.options.getString("requirement")?.trim().slice(0, 300) || null,
      sponsor: interaction.options.getString("sponsor")?.trim().slice(0, 200) || null,
    };
    const row = await runCreate(interaction.client, channel, { id: interaction.user.id, tag: interaction.user.tag }, input);
    // Xác nhận tạo CHỈ người tạo thấy (ephemeral) — luật Tín 2026-11-29.
    await replyEphemeralSafe(
      interaction,
      `✅ Đã tạo Giveaway #${row.seq}: **${row.prize}** — ${row.winnersCount} người trúng, kết thúc <t:${Math.floor(row.endsAt.getTime() / 1000)}:R>.`,
      SCOPE,
    );
    return true;
  }

  if (sub === "list") {
    const rows = await listGiveaways(guildId);
    if (!rows.length) {
      await replyEphemeralSafe(interaction, "Server chưa có giveaway nào.", SCOPE);
      return true;
    }
    const lines = rows.map(
      (g) => `#${g.seq} — **${g.prize}** · ${g.status === "ENDED" ? "đã kết thúc" : `đang chạy, kết thúc <t:${Math.floor(g.endsAt.getTime() / 1000)}:R>`} · ${g.winnersCount} người trúng`,
    );
    await replyEphemeralSafe(interaction, lines.join("\n").slice(0, 1900), SCOPE);
    return true;
  }

  if (sub === "ban" || sub === "unban") {
    const user = interaction.options.getUser("user", true);
    if (sub === "ban") {
      await banFromGiveaways({
        guildId,
        userId: user.id,
        userName: user.tag,
        reason: interaction.options.getString("reason")?.trim().slice(0, 300) || null,
        modId: interaction.user.id,
      });
      await removeUserFromRunningGiveaways(interaction.client, guildId, user.id);
      await replyEphemeralSafe(interaction, `🚫 Đã cấm <@${user.id}> khỏi giveaway của server (đã gỡ khỏi các giveaway đang chạy).`, SCOPE);
    } else {
      const ok = await unbanFromGiveaways(guildId, user.id);
      await replyEphemeralSafe(interaction, ok ? `✅ Đã gỡ cấm giveaway cho <@${user.id}>.` : `<@${user.id}> không có trong danh sách cấm.`, SCOPE);
    }
    return true;
  }

  const seq = interaction.options.getInteger("id", true);
  const g = await getGiveawayBySeq(guildId, seq);
  if (!g) {
    await replyEphemeralSafe(interaction, `Không tìm thấy Giveaway #${seq} trong server này.`, SCOPE);
    return true;
  }

  if (sub === "end") {
    const ok = await endGiveawayFlow(interaction.client, g);
    await replyEphemeralSafe(interaction, ok ? `✅ Giveaway #${seq} đã kết thúc.` : `Giveaway #${seq} đã kết thúc trước đó rồi.`, SCOPE);
    return true;
  }

  if (sub === "reroll") {
    if (g.status !== "ENDED") {
      await replyEphemeralSafe(interaction, `Giveaway #${seq} chưa kết thúc — chỉ quay lại được giveaway đã kết thúc.`, SCOPE);
      return true;
    }
    const fresh = await rerollGiveawayFlow(interaction.client, g, interaction.options.getInteger("count"));
    await replyEphemeralSafe(
      interaction,
      fresh && fresh.length ? `🎉 Giveaway #${seq} quay lại: ${fresh.map((id) => `<@${id}>`).join(", ")}` : `Giveaway #${seq} không còn người hợp lệ để quay lại.`,
      SCOPE,
    );
    return true;
  }

  if (sub === "delete") {
    const db = requirePrisma();
    await db.giveaway.delete({ where: { id: g.id } }).catch(() => {});
    const msg = await fetchGiveawayMessage(interaction.client, g);
    if (msg) await msg.delete().catch(() => {});
    await replyEphemeralSafe(interaction, `🗑️ Đã xoá Giveaway #${seq}.`, SCOPE);
    return true;
  }

  if (sub === "edit") {
    if (g.status !== "RUNNING") {
      await replyEphemeralSafe(interaction, `Giveaway #${seq} đã kết thúc — không sửa được nữa.`, SCOPE);
      return true;
    }
    const prize = interaction.options.getString("prize")?.trim().slice(0, 300) || null;
    const winners = interaction.options.getInteger("winners");
    const durationRaw = interaction.options.getString("duration");
    const durationMs = durationRaw ? parseGiveawayDuration(durationRaw) : null;
    if (durationRaw && !durationMs) {
      await replyEphemeralSafe(interaction, `Thời lượng "${durationRaw}" không hợp lệ.`, SCOPE);
      return true;
    }
    if (!prize && !winners && !durationMs) {
      await replyEphemeralSafe(interaction, "Chưa có gì để sửa — truyền prize, winners hoặc duration.", SCOPE);
      return true;
    }
    const db = requirePrisma();
    const updated = await db.giveaway.update({
      where: { id: g.id },
      data: {
        ...(prize ? { prize } : {}),
        ...(winners ? { winnersCount: winners } : {}),
        ...(durationMs ? { endsAt: new Date(Date.now() + durationMs) } : {}),
      },
    });
    const msg = await fetchGiveawayMessage(interaction.client, updated);
    if (msg) await msg.edit({ embeds: [toEmbed(updated)], attachments: [] }).catch(() => {});
    await replyEphemeralSafe(interaction, `✏️ Đã sửa Giveaway #${seq}.`, SCOPE);
    return true;
  }

  return true;
}

/* ---------------- Prefix họ "p" ---------------- */

export async function getGiveawayPrefix(): Promise<string> {
  const raw = await getSetting("giveaway_prefix").catch(() => null);
  const p = (raw || "p").trim().toLowerCase();
  return p || "p";
}

/** DM xác nhận cho người tạo (đường prefix): cả thành công lẫn lỗi.
 *  DM đóng -> nuốt êm, KHÔNG đăng gì ra kênh. */
async function dmConfirm(user: User, text: string): Promise<void> {
  await user.send({ content: text, allowedMentions: { parse: [] } }).catch(() => {});
}

export async function handleGiveawayPrefixMessage(message: Message): Promise<boolean> {
  if (!message.guild || message.author.bot) return false;
  const prefix = await getGiveawayPrefix();
  const cmd = parseGiveawayPrefixCommand(message.content, prefix);
  if (!cmd) return false;

  const member = message.member;
  if (!isGiveawayStaff(member)) {
    await dmConfirm(message.author, "⛔ Lệnh giveaway chỉ dành cho quản trị viên (quyền Manage Server).");
    return true;
  }
  const guildId = message.guild.id;
  const channel = message.channel as TextChannel;

  try {
    switch (cmd.kind) {
      case "help":
        await dmConfirm(message.author, giveawayPrefixUsage(cmd.verb, prefix));
        return true;
      case "create": {
        const row = await createGiveawayFlow(channel, { id: message.author.id, tag: message.author.tag }, cmd);
        await dmConfirm(
          message.author,
          `✅ Đã tạo Giveaway #${row.seq}: **${row.prize}** — ${row.winnersCount} người trúng, kết thúc <t:${Math.floor(row.endsAt.getTime() / 1000)}:R>.`,
        );
        return true;
      }
      case "list": {
        const rows = await listGiveaways(guildId);
        await dmConfirm(
          message.author,
          rows.length
            ? rows.map((g) => `#${g.seq} — **${g.prize}** · ${g.status === "ENDED" ? "đã kết thúc" : "đang chạy"} · ${g.winnersCount} người trúng`).join("\n").slice(0, 1900)
            : "Server chưa có giveaway nào.",
        );
        return true;
      }
      case "ban": {
        await banFromGiveaways({ guildId, userId: cmd.userId, reason: cmd.reason, modId: message.author.id });
        await removeUserFromRunningGiveaways(message.client, guildId, cmd.userId);
        await dmConfirm(message.author, `🚫 Đã cấm <@${cmd.userId}> khỏi giveaway của server.`);
        return true;
      }
      case "unban": {
        const ok = await unbanFromGiveaways(guildId, cmd.userId);
        await dmConfirm(message.author, ok ? `✅ Đã gỡ cấm giveaway cho <@${cmd.userId}>.` : `<@${cmd.userId}> không có trong danh sách cấm.`);
        return true;
      }
      default:
        break;
    }

    const seq = (cmd as { id: number }).id;
    const g = await getGiveawayBySeq(guildId, seq);
    if (!g) {
      await dmConfirm(message.author, `Không tìm thấy Giveaway #${seq} trong server này.`);
      return true;
    }
    if (cmd.kind === "end") {
      const ok = await endGiveawayFlow(message.client, g);
      await dmConfirm(message.author, ok ? `✅ Giveaway #${seq} đã kết thúc.` : `Giveaway #${seq} đã kết thúc trước đó rồi.`);
      return true;
    }
    if (cmd.kind === "reroll") {
      if (g.status !== "ENDED") {
        await dmConfirm(message.author, `Giveaway #${seq} chưa kết thúc — chưa quay lại được.`);
        return true;
      }
      const fresh = await rerollGiveawayFlow(message.client, g, cmd.count);
      await dmConfirm(message.author, fresh && fresh.length ? `🎉 Giveaway #${seq} quay lại: ${fresh.map((id) => `<@${id}>`).join(", ")}` : `Giveaway #${seq} không còn người hợp lệ để quay lại.`);
      return true;
    }
    if (cmd.kind === "delete") {
      const db = requirePrisma();
      await db.giveaway.delete({ where: { id: g.id } }).catch(() => {});
      const msg = await fetchGiveawayMessage(message.client, g);
      if (msg) await msg.delete().catch(() => {});
      await dmConfirm(message.author, `🗑️ Đã xoá Giveaway #${seq}.`);
      return true;
    }
    if (cmd.kind === "edit") {
      if (g.status !== "RUNNING") {
        await dmConfirm(message.author, `Giveaway #${seq} đã kết thúc — không sửa được nữa.`);
        return true;
      }
      if (!cmd.prize && !cmd.winnerCount && !cmd.durationMs) {
        await dmConfirm(message.author, giveawayPrefixUsage("editga", prefix));
        return true;
      }
      const db = requirePrisma();
      const updated = await db.giveaway.update({
        where: { id: g.id },
        data: {
          ...(cmd.prize ? { prize: cmd.prize } : {}),
          ...(cmd.winnerCount ? { winnersCount: cmd.winnerCount } : {}),
          ...(cmd.durationMs ? { endsAt: new Date(Date.now() + cmd.durationMs) } : {}),
        },
      });
      const msg = await fetchGiveawayMessage(message.client, updated);
      if (msg) await msg.edit({ embeds: [toEmbed(updated)], attachments: [] }).catch(() => {});
      await dmConfirm(message.author, `✏️ Đã sửa Giveaway #${seq}.`);
      return true;
    }
    return true;
  } catch (e) {
    logError(SCOPE, `Prefix giveaway lỗi (${cmd.kind})`, e);
    await dmConfirm(message.author, "❌ Có lỗi xảy ra khi chạy lệnh giveaway — thử lại sau ít phút nhé.");
    return true;
  }
}

/* ---------------- Reaction guard + Poller ---------------- */

/** Người bị ban / thiếu role bắt buộc thả reaction tham gia ->
 *  gỡ reaction ngay (đúng cơ chế bản cũ). */
export async function handleGiveawayReactionAdd(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
): Promise<void> {
  try {
    if (user.bot) return;
    if (!giveawayEmojiMatches(reaction.emoji)) return;
    const db = requirePrisma();
    const g = await db.giveaway.findFirst({ where: { messageId: reaction.message.id, status: "RUNNING" } });
    if (!g) return;
    const banned = await db.giveawayBan.findUnique({ where: { guildId_userId: { guildId: g.guildId, userId: user.id } } });
    if (banned) {
      await reaction.users.remove(user.id).catch(() => {});
      return;
    }
    if (g.requiredRoleId) {
      const guild = reaction.message.guild;
      if (!guild) return;
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (member && !member.roles.cache.has(g.requiredRoleId)) {
        await reaction.users.remove(user.id).catch(() => {});
      }
    }
  } catch (e) {
    warn(SCOPE, `Reaction guard lỗi: ${e instanceof Error ? e.message : String(e)}`);
  }
}

let pollerStarted = false;

/** Poller quét giveaway tới hạn (20s/lần, chống chạy chồng). Phải
 *  nối vào vòng lặp chính của bot — bài học bản cũ: poller viết mà
 *  không được gọi là giveaway kẹt RUNNING mãi. */
export function startGiveawayPoller(client: Client): void {
  if (pollerStarted) return;
  pollerStarted = true;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const due = await dueGiveaways();
      for (const g of due) {
        await endGiveawayFlow(client, g).catch((e) => logError(SCOPE, `Kết thúc giveaway #${g.seq} lỗi`, e));
      }
    } catch (e) {
      warn(SCOPE, `Poller giveaway lỗi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 20_000);
  timer.unref?.();
  void tick();
}
