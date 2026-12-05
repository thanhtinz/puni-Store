/**
 * Logic BOT TICKET (chạy trong process riêng bot/ticket-index.ts bằng
 * token bot ticket). Mọi nghiệp vụ ghi qua lib/tickets (dùng chung
 * với dashboard) — file này chỉ lo Discord: interactions, channel,
 * modal, sweep automation. Kiểm quyền server-side ở TỪNG handler
 * theo role phân giải từ role Discord thật (PRD §2/§9), không dựa
 * vào việc ẩn nút.
 */
import {
  Client, GatewayIntentBits, REST, Routes, EmbedBuilder, ActionRowBuilder,
  StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, ModalBuilder,
  TextInputBuilder, TextInputStyle, PermissionFlagsBits, ChannelType,
  SlashCommandBuilder, Partials,
  type ChatInputCommandInteraction, type ButtonInteraction, type StringSelectMenuInteraction,
  type ModalSubmitInteraction, type GuildMember, type TextChannel, type AutocompleteInteraction,
} from "discord.js";
import { prisma } from "../src/lib/db";
import { getSettings } from "../src/lib/settings";
import {
  getOrCreateGuildConfig, logTicketEvent, createTicketRecord, attachTicketChannel,
  assignTicket, unclaimTicket, setTicketStatus, addTicketNote, recordFeedbackOnce,
  getTicketByChannel, getTicketScoped, effectivePolicy, automationDue, parseIdList,
  resolveTicketRole, canHandleTicket, canManageConfig, renderChannelName, buildOpenPing,
  validateFormAnswers, parseFormSchema, ticketOverview, closeLogChannelOf, markTicketChannelDeleted, type TicketRole,
} from "../src/lib/tickets";
import { saveTranscript, transcriptPublicUrl } from "../src/lib/ticket-transcript";
import { buildTicketClosedEmbed, buildTicketClosedComponents, transcriptUrlFromComponents, buildTicketDeleteComponents, buildTicketDeleteConfirmComponents } from "../src/lib/ticket-discord";

const BRAND = 0x3866cc;

async function cfg(guildId: string) { return getOrCreateGuildConfig(guildId); }

async function roleOf(guildId: string, member: GuildMember | null, category?: any): Promise<TicketRole> {
  if (!member) return "NONE";
  const c = await cfg(guildId);
  const staff = new Set<string>(parseIdList(c.staffRoleIds));
  if (category) for (const r of parseIdList(category.staffRoleIds)) staff.add(r);
  return resolveTicketRole({
    isGuildOwner: member.guild.ownerId === member.id,
    memberRoleIds: [...member.roles.cache.keys()],
    adminRoleIds: parseIdList(c.adminRoleIds),
    managerRoleIds: parseIdList(c.managerRoleIds),
    staffRoleIds: [...staff],
  });
}

/** Staff của category = member có bất kỳ role phụ trách nào của category
 *  (hoặc role staff mặc định của guild). */
async function categoryStaffMembers(guild: any, category: any, c: any): Promise<GuildMember[]> {
  const roleIds = new Set<string>([...parseIdList(category?.staffRoleIds), ...parseIdList(c.staffRoleIds)]);
  if (!roleIds.size) return [];
  const members = await guild.members.fetch().catch(() => null);
  if (!members) return [];
  return [...members.values()].filter((m: GuildMember) => !m.user.bot && [...roleIds].some((r) => m.roles.cache.has(r)));
}

function ticketEmbed(ticket: any, extra?: string) {
  const e = new EmbedBuilder()
    .setColor(BRAND)
    .setTitle(`Ticket #${String(ticket.number).padStart(4, "0")} — ${ticket.categoryName}`)
    .setDescription(extra || null)
    .addFields(
      { name: "Người mở", value: `<@${ticket.openerId}>`, inline: true },
      { name: "Trạng thái", value: ticket.status, inline: true },
      { name: "Ưu tiên", value: ticket.priority, inline: true },
    );
  if (ticket.assigneeId) e.addFields({ name: "Phụ trách", value: `<@${ticket.assigneeId}>`, inline: true });
  return e;
}

function channelButtons(ticket: any) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`tk:claim:${ticket.id}`).setLabel("Nhận xử lý").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`tk:close:${ticket.id}`).setLabel("Đóng ticket").setStyle(ButtonStyle.Danger),
  );
}

/** Chuyển hàng nút JSON thuần (lib/ticket-discord) sang builder của
 *  discord.js để gửi trong process bot. */
function rowsFromJson(rows: any[]) {
  return (rows || []).map((r) => {
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (const c of r.components || []) {
      const b = new ButtonBuilder().setLabel(String(c.label || ""));
      if (c.style === 5) { b.setStyle(ButtonStyle.Link); if (c.url) b.setURL(c.url); }
      else { b.setStyle(c.style as ButtonStyle); if (c.custom_id) b.setCustomId(c.custom_id); if (c.disabled) b.setDisabled(true); }
      if (c.emoji?.name) b.setEmoji(c.emoji.name);
      row.addComponents(b);
    }
    return row;
  });
}

/** Cổng quyền ĐÓNG ticket (Tín chốt 2026-11-29): CHỈ staff (theo role
 *  của guild + staff role của category) mới đóng được — người mở bấm
 *  đóng bị từ chối ngay, KHÔNG bật modal. Mọi đường đóng (lệnh, nút,
 *  submit modal) đều qua cổng này trước. */
async function guardClose(interaction: any, ticket: any): Promise<boolean> {
  const member = interaction.member as GuildMember | null;
  const category = ticket?.categoryId ? await prisma.discordTicketCategory.findUnique({ where: { id: ticket.categoryId } }) : null;
  const role = await roleOf(ticket.guildId, member, category);
  if (!canHandleTicket(role)) {
    await interaction.reply({ content: "Chỉ nhân viên mới có thể đóng ticket.", ephemeral: true });
    return false;
  }
  return true;
}

/** Cổng quyền XOÁ kênh ticket: CÙNG cổng staff với guardClose (role
 *  của guild + staff role của category, canHandleTicket), chỉ khác
 *  câu từ chối. Kiểm lại ở CẢ hai chạm: bấm nút "Xoá ticket" và bấm
 *  "Xác nhận xoá" (role có thể đã đổi giữa hai lần bấm). */
async function guardDelete(interaction: any, ticket: any): Promise<boolean> {
  const member = interaction.member as GuildMember | null;
  const category = ticket?.categoryId ? await prisma.discordTicketCategory.findUnique({ where: { id: ticket.categoryId } }) : null;
  const role = await roleOf(ticket.guildId, member, category);
  if (!canHandleTicket(role)) {
    await interaction.reply({ content: "Chỉ nhân viên mới có thể xoá ticket.", ephemeral: true });
    return false;
  }
  return true;
}

/** Modal xác nhận đóng + ô lý do (không bắt buộc — để trống thì bản
 *  tóm tắt đóng ghi "Không có lý do"). */
async function showCloseModal(interaction: any, ticket: any) {
  const modal = new ModalBuilder().setCustomId(`tkc:close:${ticket.id}`).setTitle(`Đóng ticket #${String(ticket.number).padStart(4, "0")}`);
  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
    new TextInputBuilder().setCustomId("reason").setLabel("Lý do đóng (không bắt buộc)")
      .setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000)
      .setPlaceholder("Để trống nếu không có lý do")));
  await interaction.showModal(modal);
}

// ---------------- Tạo ticket ----------------

interface OpenArgs {
  guildId: string;
  category: any;
  opener: GuildMember;
  answers: Record<string, string>;
  idempotencyKey: string;
  sourcePanelId?: number | null;
}

export async function openTicketChannel(client: Client, args: OpenArgs): Promise<{ ok: boolean; message: string; channelId?: string }> {
  const guild = await client.guilds.fetch(args.guildId).catch(() => null);
  if (!guild) return { ok: false, message: "Không tìm thấy server." };
  const formErr = validateFormAnswers(parseFormSchema(args.category.form?.schemaJson), args.answers);
  if (formErr) return { ok: false, message: formErr };

  const res = await createTicketRecord({
    guildId: args.guildId, category: args.category, openerId: args.opener.id,
    openerName: args.opener.user.username, formAnswers: args.answers,
    idempotencyKey: args.idempotencyKey, sourcePanelId: args.sourcePanelId ?? null,
  });
  if (res.limitError) return { ok: false, message: res.limitError };
  const ticket = res.ticket;
  if (!res.created) {
    return ticket.channelId
      ? { ok: false, message: `Ticket đã được tạo: <#${ticket.channelId}>`, channelId: ticket.channelId }
      : { ok: false, message: "Ticket đang được tạo, thử lại sau ít giây." };
  }

  const c = await cfg(args.guildId);
  const staffRoleIds = [...new Set([...parseIdList(args.category.staffRoleIds), ...parseIdList(c.staffRoleIds)])];
  const overwrites: any[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: args.opener.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
    { id: client.user!.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ManageChannels] },
    ...staffRoleIds.map((r) => ({ id: r, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] })),
  ];
  let channel: TextChannel;
  try {
    channel = await guild.channels.create({
      name: renderChannelName(args.category.nameTemplate, { number: ticket.number, opener: args.opener.user.username, category: args.category.name }),
      type: ChannelType.GuildText,
      parent: args.category.parentChannelId || undefined,
      permissionOverwrites: overwrites,
      topic: `Ticket #${ticket.number} · ${args.category.name} · opener ${args.opener.id}`,
    }) as TextChannel;
  } catch (e: any) {
    await setTicketStatus(ticket, "CANCELLED", { id: "system" }, `Tạo channel thất bại: ${e?.message || e}`).catch(() => {});
    return { ok: false, message: "Bot không tạo được channel ticket — kiểm tra quyền Manage Channels của bot ticket rồi thử lại." };
  }
  await attachTicketChannel(ticket.id, channel.id);
  ticket.channelId = channel.id;
  await logTicketEvent({
    guildId: args.guildId, ticketId: ticket.id, actorId: args.opener.id, actorName: args.opener.user.username,
    eventType: "TICKET_CREATED", metadata: { categoryId: args.category.id, sourcePanelId: args.sourcePanelId ?? null, channelId: channel.id },
  });

  const answers = args.answers || {};
  const answerLines = parseFormSchema(args.category.form?.schemaJson)
    .filter((f) => answers[f.key]).map((f) => `**${f.label}:** ${answers[f.key]}`).join("\n");
  const welcome = [args.category.welcomeMessage || "Cảm ơn bạn đã liên hệ hỗ trợ. Đội ngũ sẽ phản hồi sớm nhất.", answerLines].filter(Boolean).join("\n\n");
  await channel.send({ content: `<@${args.opener.id}>`, embeds: [ticketEmbed(ticket, welcome)], components: [channelButtons(ticket)] }).catch(() => {});

  // Tin ping theo category (cấu hình openMessage): đăng ngay sau tin
  // chào, allowedMentions tường minh theo role trích từ nội dung để
  // ping NỔ thật và không ping lan (user/everyone bị khoá).
  const ping = buildOpenPing(args.category);
  if (ping) {
    await channel.send({ content: ping.content, allowedMentions: { parse: [], roles: ping.roleIds, users: [] } }).catch(() => {});
  }

  // Auto-assign round-robin theo workload (PRD §5) nếu policy bật.
  const policy = effectivePolicy(c, args.category);
  if (policy.autoAssignEnabled) {
    const staff = await categoryStaffMembers(guild, args.category, c);
    if (staff.length) {
      const counts = await prisma.discordTicket.groupBy({ by: ["assigneeId"], where: { guildId: args.guildId, assigneeId: { in: staff.map((m) => m.id) }, status: { in: ["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "WAITING_STAFF", "REOPENED"] as any } }, _count: true });
      const cmap = new Map(counts.map((r) => [r.assigneeId, r._count]));
      staff.sort((a, b) => (cmap.get(a.id) || 0) - (cmap.get(b.id) || 0));
      const pick = staff[0];
      const updated = await assignTicket(ticket, { id: pick.id, name: pick.user.username }, "AUTO", "system");
      await channel.send({ embeds: [ticketEmbed(updated, `Đã tự động phân công cho <@${pick.id}>.`)] }).catch(() => {});
    }
  }
  return { ok: true, message: `Đã tạo ticket: <#${channel.id}>`, channelId: channel.id };
}

// ---------------- Đóng / mở lại ----------------

async function buildTranscriptFor(client: Client, ticket: any) {
  if (!ticket.channelId) return null;
  const channel = await client.channels.fetch(ticket.channelId).catch(() => null) as TextChannel | null;
  if (!channel || !("messages" in channel)) return null;
  const fetched: any[] = [];
  let before: string | undefined;
  while (fetched.length < 500) {
    const page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!page || !page.size) break;
    fetched.push(...page.values());
    before = page.last()?.id;
    if (page.size < 100) break;
  }
  const messages = fetched.reverse().map((m: any) => ({
    id: m.id, authorName: m.author?.username || "?", authorId: m.author?.id || "", isBot: !!m.author?.bot,
    content: m.content || "", createdAt: m.createdAt, editedAt: m.editedTimestamp ? new Date(m.editedTimestamp) : null,
    attachments: [...m.attachments.values()].map((a: any) => ({ name: a.name, url: a.url, contentType: a.contentType || null })),
  }));
  const c = await cfg(ticket.guildId);
  return saveTranscript(ticket, messages, c.transcriptRetentionDays);
}

/** Đóng ticket: transcript TRƯỚC → đổi trạng thái (ghi lý do + người
 *  đóng) → archive channel → LOG đóng vào kênh cấu hình của guild →
 *  DM tóm tắt cho người mở kèm nút transcript + hàng sao đánh giá
 *  (mẫu Tickets v2, Tín lệnh 2026-11-29). Đóng tay và auto-close đều
 *  qua đường này nên đều có DM + log.
 *  Nút "Xoá ticket" (xoá hẳn kênh): đóng TAY thì người đóng nhận nút
 *  qua tin ephemeral của interaction đóng (tầng handler gắn vào
 *  editReply — KHÔNG đăng công khai trong kênh); AUTO-CLOSE không có
 *  người bấm nên caller truyền opts.deleteButtonInChannel=true để
 *  nút đăng ngay trong kênh vừa đóng (sau archive chỉ staff còn
 *  thấy kênh). */
export async function closeTicketFlow(client: Client, ticket: any, actor: { id: string; name?: string }, reason?: string, opts?: { deleteButtonInChannel?: boolean }) {
  const transcriptRow = await buildTranscriptFor(client, ticket).catch((e) => { console.error("[ticket-bot] transcript", e); return null; });
  const updated = await setTicketStatus(ticket, "CLOSED", actor, reason);
  const c = await cfg(ticket.guildId);
  if (ticket.channelId) {
    const channel = await client.channels.fetch(ticket.channelId).catch(() => null) as TextChannel | null;
    if (channel) {
      const overwrites = [...channel.permissionOverwrites.cache.values()].map((o: any) => ({
        id: o.id, type: o.type, allow: o.allow,
        deny: o.id === ticket.openerId ? o.deny.add(PermissionFlagsBits.ViewChannel) : o.deny,
      }));
      await channel.permissionOverwrites.set(overwrites).catch(() => {});
      await channel.setName(`closed-${String(ticket.number).padStart(4, "0")}`).catch(() => {});
      if (c.archiveCategoryId) await channel.setParent(c.archiveCategoryId, { lockPermissions: false }).catch(() => {});
    }
  }
  const category = ticket.categoryId ? await prisma.discordTicketCategory.findUnique({ where: { id: ticket.categoryId } }) : null;
  const transcriptUrl = (transcriptRow as any)?.accessToken ? transcriptPublicUrl((transcriptRow as any).accessToken) : null;
  const guild = await client.guilds.fetch(ticket.guildId).catch(() => null);
  const guildName = guild?.name || null;

  // LOG đóng ticket → kênh cấu hình của guild (closeLogChannelId).
  const logChannelId = closeLogChannelOf(c);
  if (logChannelId) {
    const lc = await client.channels.fetch(logChannelId).catch(() => null) as TextChannel | null;
    if (lc && "send" in lc) {
      await lc.send({
        embeds: [new EmbedBuilder(buildTicketClosedEmbed(updated, { forLog: true, guildName }))],
        components: rowsFromJson(buildTicketClosedComponents(updated, { transcriptUrl, stars: false })),
      }).catch((e) => console.error("[ticket-bot] close log", e));
    }
  }

  // DM cho người mở: tóm tắt đóng + nút Xem transcript + hàng sao
  // (sao chỉ khi policy feedback bật; DM vẫn gửi để báo đã đóng).
  const opener = await client.users.fetch(ticket.openerId).catch(() => null);
  if (opener) {
    const stars = effectivePolicy(c, category).feedbackEnabled;
    await opener.send({
      embeds: [new EmbedBuilder(buildTicketClosedEmbed(updated, { guildName }))],
      components: rowsFromJson(buildTicketClosedComponents(updated, { transcriptUrl, stars })),
    }).catch(() => {});
  }

  // Auto-close: đăng nút "Xoá ticket" trong chính kênh vừa đóng.
  // Quyền kênh SAU archive (bước archive ở trên): @everyone vốn đã
  // bị deny ViewChannel từ lúc tạo kênh, người mở vừa bị gỡ
  // ViewChannel, chỉ còn role staff của category/guild + bot thấy
  // được kênh → nút này thực tế chỉ staff thấy và bấm được (handler
  // vẫn kiểm quyền staff lại khi bấm).
  if (opts?.deleteButtonInChannel && ticket.channelId) {
    const ch = await client.channels.fetch(ticket.channelId).catch(() => null) as TextChannel | null;
    if (ch) {
      await ch.send({
        content: "Ticket đã đóng. Nhân viên bấm nút dưới đây nếu muốn xoá hẳn kênh ticket này (hồ sơ ticket và bản transcript vẫn được giữ lại).",
        components: rowsFromJson(buildTicketDeleteComponents(updated)),
      }).catch((e) => console.error("[ticket-bot] delete-button post", e));
    }
  }
  return updated;
}

/** Xoá HẲN kênh Discord của ticket ĐÃ ĐÓNG (nút "Xoá ticket"): xoá
 *  kênh trước → đánh dấu record (deletedAt/deletedById, gỡ
 *  channelId) + audit TICKET_CHANNEL_DELETED. Record và transcript
 *  KHÔNG bị xoá nên link transcript trong DM/log vẫn mở được sau
 *  khi kênh biến mất. Kênh đã bị xoá tay từ trước (Unknown Channel
 *  10003) coi như đạt mục đích, vẫn đánh dấu; lỗi Discord khác thì
 *  dừng hẳn, không đánh dấu. */
export async function deleteTicketChannelFlow(client: Client, ticket: any, actor: { id: string; name?: string }) {
  if (ticket.deletedAt) throw new Error("Kênh ticket này đã được xoá rồi.");
  if (ticket.status !== "CLOSED") throw new Error("Ticket không còn ở trạng thái đã đóng nên không xoá được.");
  const channelId: string | null = ticket.channelId || null;
  if (channelId) {
    const channel = await client.channels.fetch(channelId).catch((e: any) => {
      if (e?.code === 10003) return null; // Unknown Channel: đã bị xoá từ trước
      throw e;
    }) as TextChannel | null;
    if (channel) await channel.delete(`Ticket #${ticket.number} đã đóng — ${actor.name || actor.id} xoá kênh ticket`);
  }
  return markTicketChannelDeleted(ticket, actor, channelId);
}

async function reopenTicketFlow(client: Client, ticket: any, actor: { id: string; name?: string }) {
  const updated = await setTicketStatus(ticket, "REOPENED", actor);
  if (ticket.channelId) {
    const channel = await client.channels.fetch(ticket.channelId).catch(() => null) as TextChannel | null;
    if (channel) {
      await channel.permissionOverwrites.edit(ticket.openerId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }).catch(() => {});
      const category = ticket.categoryId ? await prisma.discordTicketCategory.findUnique({ where: { id: ticket.categoryId } }) : null;
      if (category?.parentChannelId) await channel.setParent(category.parentChannelId, { lockPermissions: false }).catch(() => {});
      if (category) await channel.setName(renderChannelName(category.nameTemplate, { number: ticket.number, opener: ticket.openerName || "user", category: category.name })).catch(() => {});
      await channel.send({ embeds: [ticketEmbed(updated, `Ticket đã được mở lại bởi <@${actor.id}>.`)] }).catch(() => {});
    }
  }
  return updated;
}

// ---------------- Slash commands ----------------

function ticketCommand() {
  return new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Hệ thống ticket hỗ trợ")
    .addSubcommand((s) => s.setName("create").setDescription("Mở ticket mới").addStringOption((o) => o.setName("category").setDescription("Loại yêu cầu").setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName("close").setDescription("Staff: đóng ticket hiện tại (hỏi lý do)"))
    .addSubcommand((s) => s.setName("reopen").setDescription("Mở lại ticket đã đóng"))
    .addSubcommand((s) => s.setName("claim").setDescription("Staff: nhận xử lý ticket này"))
    .addSubcommand((s) => s.setName("unclaim").setDescription("Staff: bỏ nhận ticket này"))
    .addSubcommand((s) => s.setName("add").setDescription("Thêm thành viên vào ticket").addUserOption((o) => o.setName("user").setDescription("Thành viên").setRequired(true)))
    .addSubcommand((s) => s.setName("remove").setDescription("Gỡ thành viên khỏi ticket").addUserOption((o) => o.setName("user").setDescription("Thành viên").setRequired(true)))
    .addSubcommand((s) => s.setName("assign").setDescription("Gán staff phụ trách").addUserOption((o) => o.setName("user").setDescription("Staff").setRequired(true)))
    .addSubcommand((s) => s.setName("transfer").setDescription("Chuyển ticket cho staff khác").addUserOption((o) => o.setName("user").setDescription("Staff").setRequired(true)))
    .addSubcommand((s) => s.setName("rename").setDescription("Đổi tên channel ticket").addStringOption((o) => o.setName("name").setDescription("Tên mới").setRequired(true)))
    .addSubcommand((s) => s.setName("priority").setDescription("Đổi mức ưu tiên").addStringOption((o) => o.setName("level").setDescription("Mức ưu tiên").setRequired(true).addChoices(
      { name: "LOW", value: "LOW" }, { name: "NORMAL", value: "NORMAL" }, { name: "HIGH", value: "HIGH" }, { name: "URGENT", value: "URGENT" })))
    .addSubcommand((s) => s.setName("transcript").setDescription("Tạo transcript của ticket hiện tại"))
    .addSubcommand((s) => s.setName("note").setDescription("Staff: thêm ghi chú nội bộ (khách không thấy)"))
    .addSubcommand((s) => s.setName("stats").setDescription("Staff: thống kê ticket"));
}

async function ticketInChannel(interaction: { guildId: string | null; channelId: string }) {
  if (!interaction.guildId) return null;
  return getTicketByChannel(interaction.guildId, interaction.channelId);
}

async function guardStaff(interaction: ChatInputCommandInteraction, ticket: any): Promise<TicketRole | null> {
  const member = interaction.member as GuildMember;
  const category = ticket?.categoryId ? await prisma.discordTicketCategory.findUnique({ where: { id: ticket.categoryId } }) : null;
  const role = await roleOf(interaction.guildId!, member, category);
  if (!canHandleTicket(role)) {
    await interaction.reply({ content: "Bạn không có quyền staff để làm việc này.", ephemeral: true });
    return null;
  }
  return role;
}

// Form đang điền dở (select fields) — giữ trong RAM 10 phút.
const pendingForms = new Map<string, { answers: Record<string, string>; panelId: number | null; at: number }>();
const pendingKey = (userId: string, categoryId: number) => `${userId}:${categoryId}`;

async function beginOpenFlow(interaction: ButtonInteraction | StringSelectMenuInteraction, category: any, panelId: number | null) {
  const fields = parseFormSchema(category.form?.schemaJson);
  const member = interaction.member as GuildMember;
  if (!fields.length) {
    await interaction.deferReply({ ephemeral: true });
    const res = await openTicketChannel(interaction.client, {
      guildId: interaction.guildId!, category, opener: member, answers: {},
      idempotencyKey: `ix:${interaction.id}`, sourcePanelId: panelId,
    });
    await interaction.editReply({ content: res.message });
    return;
  }
  const selectFields = fields.filter((f) => f.type === "SELECT");
  if (selectFields.length) {
    pendingForms.set(pendingKey(interaction.user.id, category.id), { answers: {}, panelId, at: Date.now() });
    const rows: any[] = selectFields.map((f) => new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder().setCustomId(`tkf:sel:${category.id}:${f.key}`).setPlaceholder(f.label)
        .addOptions((f.options || []).map((o) => ({ label: o, value: o }))),
    ));
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`tkf:go:${category.id}`).setLabel("Tiếp tục").setStyle(ButtonStyle.Primary)));
    await interaction.reply({ content: `Điền thông tin cho mục **${category.name}**:`, components: rows, ephemeral: true });
    return;
  }
  await showFormModal(interaction, category, panelId, {});
}

async function showFormModal(interaction: any, category: any, panelId: number | null, preset: Record<string, string>) {
  const fields = parseFormSchema(category.form?.schemaJson).filter((f) => f.type !== "SELECT");
  if (!fields.length) {
    await interaction.deferReply({ ephemeral: true });
    const res = await openTicketChannel(interaction.client, {
      guildId: interaction.guildId, category, opener: interaction.member as GuildMember, answers: preset,
      idempotencyKey: `ix:${interaction.id}`, sourcePanelId: panelId,
    });
    await interaction.editReply({ content: res.message });
    return;
  }
  const modal = new ModalBuilder().setCustomId(`tkf:modal:${category.id}:${panelId || 0}`).setTitle(category.name.slice(0, 45));
  for (const f of fields) {
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder().setCustomId(f.key).setLabel(f.label.slice(0, 45))
        .setStyle(f.type === "PARAGRAPH" ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setRequired(f.required)
        .setMaxLength(Math.min(4000, f.maxLength || (f.type === "PARAGRAPH" ? 2000 : 200)))
        .setPlaceholder(f.placeholder || "")));
  }
  // preset (đáp án select đã chọn) nhét vào customId không đủ chỗ — lưu RAM.
  pendingForms.set(pendingKey(interaction.user.id, category.id), { answers: preset, panelId, at: Date.now() });
  await interaction.showModal(modal);
}

// ---------------- Sweep automation + SLA ----------------

async function sweepGuild(client: Client, guildId: string) {
  const c = await cfg(guildId);
  const tickets = await prisma.discordTicket.findMany({
    where: { guildId, status: { in: ["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "WAITING_STAFF", "REOPENED"] as any } },
    take: 200, orderBy: { lastActivityAt: "asc" },
  });
  if (!tickets.length) return;
  const cats = await prisma.discordTicketCategory.findMany({ where: { guildId } });
  const catMap = new Map(cats.map((x) => [x.id, x]));
  const now = new Date();
  for (const t of tickets) {
    const policy = effectivePolicy(c, t.categoryId ? catMap.get(t.categoryId) : null);
    const due = automationDue(t, policy, now);
    const channel = t.channelId ? (await client.channels.fetch(t.channelId).catch(() => null) as TextChannel | null) : null;
    const logTo = async (text: string) => {
      if (!c.logChannelId) return;
      const lc = await client.channels.fetch(c.logChannelId).catch(() => null) as TextChannel | null;
      if (lc) await lc.send({ content: text }).catch(() => {});
    };
    try {
      if (due.reminder && channel) {
        const target = t.assigneeId || t.openerId;
        await channel.send({ content: `<@${target}> — ticket #${String(t.number).padStart(4, "0")} đang chờ phản hồi. Nhắc tự động từ hệ thống hỗ trợ.` }).catch(() => {});
        await prisma.discordTicket.update({ where: { id: t.id }, data: { reminderSentAt: now } });
        await logTicketEvent({ guildId, ticketId: t.id, actorId: "system", eventType: "AUTOMATION_REMINDER", metadata: {} });
      }
      if (due.autoCloseWarn && channel) {
        await channel.send({ content: `Ticket này sẽ tự đóng sau ${policy.autoCloseWarnMinutes} phút nữa nếu không có phản hồi.` }).catch(() => {});
        await prisma.discordTicket.update({ where: { id: t.id }, data: { autoCloseWarnedAt: now } });
        await logTicketEvent({ guildId, ticketId: t.id, actorId: "system", eventType: "AUTOMATION_AUTOCLOSE_WARN", metadata: {} });
      }
      if (due.slaFirstWarn || due.slaFirstBreach || due.slaResWarn || due.slaResBreach) {
        const kind = due.slaFirstBreach || due.slaResBreach ? "đã VI PHẠM SLA" : "sắp vi phạm SLA";
        await logTo(`⚠️ Ticket #${String(t.number).padStart(4, "0")} ${kind} — phụ trách: ${t.assigneeId ? `<@${t.assigneeId}>` : "chưa có"} ${t.channelId ? `· <#${t.channelId}>` : ""}`);
        await prisma.discordTicket.update({
          where: { id: t.id },
          data: {
            ...(due.slaFirstWarn ? { slaFirstWarnedAt: now } : {}),
            ...(due.slaFirstBreach ? { slaFirstBreachedAt: now } : {}),
            ...(due.slaResWarn ? { slaResWarnedAt: now } : {}),
            ...(due.slaResBreach ? { slaResBreachedAt: now } : {}),
          },
        });
        await logTicketEvent({ guildId, ticketId: t.id, actorId: "system", eventType: "SLA_ALERT", metadata: { due } });
      }
      if (due.autoClose) {
        await closeTicketFlow(client, t, { id: "system" }, "Tự động đóng do không hoạt động.", { deleteButtonInChannel: true });
        await logTicketEvent({ guildId, ticketId: t.id, actorId: "system", eventType: "AUTOMATION_AUTOCLOSE", metadata: {} });
      }
    } catch (e) {
      console.error("[ticket-bot] sweep ticket", t.id, e);
    }
  }
}

// ---------------- Bootstrap ----------------

export async function startTicketBot(token: string, onStatus: (s: any) => Promise<void>) {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers],
    partials: [Partials.Channel, Partials.Message],
  });

  // Nhịp tim dashboard (ticket_bot_status_json): dashboard coi mốc `at`
  // quá 3 phút là "Bot chưa kết nối" — ghi 1 lần lúc login là báo sai
  // vĩnh viễn dù bot vẫn chạy. Ghi lại mỗi 60s chừng nào client còn
  // ready; disconnect thì dừng hẳn (mốc cũ tự hết hạn = báo đúng mất
  // kết nối), resume thì chạy lại. Process chết thì interval chết theo.
  const writeStatus = async () => {
    await onStatus({ botTag: client.user?.tag, username: client.user?.username, at: new Date().toISOString() }).catch(() => {});
  };
  let heartbeat: NodeJS.Timeout | null = null;
  const startHeartbeat = () => {
    if (heartbeat) return;
    heartbeat = setInterval(() => { if (client.isReady()) void writeStatus(); }, 60000);
  };
  const stopHeartbeat = () => {
    if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
  };
  client.on("shardDisconnect", stopHeartbeat);
  client.on("shardResume", startHeartbeat);

  client.once("ready", async () => {
    console.log(`[ticket-bot] online: ${client.user?.tag}`);
    await writeStatus();
    startHeartbeat();
    try {
      const s = await getSettings();
      const guildId = s.discord_guild_id;
      if (guildId) {
        const rest = new REST({ version: "10" }).setToken(token);
        await rest.put(Routes.applicationGuildCommands(client.user!.id, guildId), { body: [ticketCommand().toJSON()] });
        console.log(`[ticket-bot] đã đăng ký /ticket cho guild ${guildId} (app ${client.user!.id})`);
      }
    } catch (e) { console.error("[ticket-bot] registerCommands", e); }
    setInterval(() => {
      void (async () => {
        const s = await getSettings();
        if (s.discord_guild_id) await sweepGuild(client, s.discord_guild_id).catch((e) => console.error("[ticket-bot] sweep", e));
      })();
    }, 60000);
  });

  // Theo dõi hoạt động + first response (SLA) trong channel ticket.
  client.on("messageCreate", async (msg) => {
    try {
      if (!msg.guild || msg.author.id === client.user?.id) return;
      const ticket = await getTicketByChannel(msg.guild.id, msg.channel.id);
      if (!ticket) return;
      const member = msg.member;
      let isStaff = false;
      if (member) {
        const category = ticket.categoryId ? await prisma.discordTicketCategory.findUnique({ where: { id: ticket.categoryId } }) : null;
        isStaff = canHandleTicket(await roleOf(msg.guild.id, member, category));
      }
      const data: any = { lastActivityAt: new Date(), autoCloseWarnedAt: null };
      if (isStaff) {
        data.lastStaffAt = new Date();
        if (!ticket.firstResponseAt && msg.author.id !== ticket.openerId) data.firstResponseAt = new Date();
        if (ticket.status === "WAITING_STAFF") data.status = "IN_PROGRESS";
      } else if (msg.author.id === ticket.openerId) {
        data.lastCustomerAt = new Date();
        if (ticket.status === "WAITING_CUSTOMER") data.status = "IN_PROGRESS";
      }
      await prisma.discordTicket.update({ where: { id: ticket.id }, data });
    } catch (e) { console.error("[ticket-bot] messageCreate", e); }
  });

  client.on("messageUpdate", async (_old, msg) => {
    try {
      if (!msg.guild) return;
      const c = await cfg(msg.guild.id);
      if (!c.recordMessageEdits) return;
      const ticket = await getTicketByChannel(msg.guild.id, msg.channel.id);
      if (ticket) await logTicketEvent({ guildId: msg.guild.id, ticketId: ticket.id, actorId: msg.author?.id || null, eventType: "MESSAGE_EDITED", metadata: { messageId: msg.id } });
    } catch { /* bỏ qua */ }
  });
  client.on("messageDelete", async (msg) => {
    try {
      if (!msg.guild) return;
      const c = await cfg(msg.guild.id);
      if (!c.recordMessageEdits) return;
      const ticket = await getTicketByChannel(msg.guild.id, msg.channel.id);
      if (ticket) await logTicketEvent({ guildId: msg.guild.id, ticketId: ticket.id, actorId: msg.author?.id || null, eventType: "MESSAGE_DELETED", metadata: { messageId: msg.id } });
    } catch { /* bỏ qua */ }
  });

  client.on("interactionCreate", async (interaction) => {
    try {
      if (interaction.isAutocomplete()) return void (await handleAutocomplete(interaction));
      if (interaction.isStringSelectMenu()) return void (await handleSelect(interaction));
      if (interaction.isButton()) return void (await handleButton(interaction));
      if (interaction.isModalSubmit()) return void (await handleModal(interaction));
      if (interaction.isChatInputCommand() && interaction.commandName === "ticket") return void (await handleCommand(interaction));
    } catch (e) {
      console.error("[ticket-bot] interaction", e);
      const anyIx: any = interaction as any;
      if (anyIx.isRepliable?.() && !anyIx.replied && !anyIx.deferred) await anyIx.reply({ content: "Có lỗi xảy ra — thử lại sau.", ephemeral: true }).catch(() => {});
      else if (anyIx.deferred) await anyIx.editReply({ content: "Có lỗi xảy ra — thử lại sau." }).catch(() => {});
    }
  });

  await client.login(token);
  return client;
}

async function handleAutocomplete(interaction: AutocompleteInteraction) {
  if (interaction.commandName !== "ticket") return;
  const cats = await prisma.discordTicketCategory.findMany({
    where: { guildId: interaction.guildId!, enabled: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: 25,
  });
  const q = interaction.options.getFocused().toLowerCase();
  await interaction.respond(cats.filter((c) => c.name.toLowerCase().includes(q)).map((c) => ({ name: c.name, value: String(c.id) }))).catch(() => {});
}

async function handleSelect(interaction: StringSelectMenuInteraction) {
  const id = interaction.customId;
  if (id.startsWith("tkp:open:")) {
    const panelId = parseInt(id.split(":")[2], 10);
    const categoryId = parseInt(interaction.values[0], 10);
    const category = await prisma.discordTicketCategory.findFirst({ where: { id: categoryId, guildId: interaction.guildId!, enabled: true }, include: { form: true } });
    if (!category) return void (await interaction.reply({ content: "Mục hỗ trợ không còn khả dụng.", ephemeral: true }));
    return void (await beginOpenFlow(interaction, category, panelId));
  }
  if (id.startsWith("tkf:sel:")) {
    const [, , categoryIdRaw, fieldKey] = id.split(":");
    const key = pendingKey(interaction.user.id, parseInt(categoryIdRaw, 10));
    const pending = pendingForms.get(key);
    if (pending) pending.answers[fieldKey] = interaction.values[0];
    return void (await interaction.reply({ content: `Đã chọn: **${interaction.values[0]}** — bấm "Tiếp tục" khi xong.`, ephemeral: true }));
  }
}

async function handleButton(interaction: ButtonInteraction) {
  const id = interaction.customId;
  if (id.startsWith("tkp:open:")) {
    const [, , panelIdRaw, categoryIdRaw] = id.split(":");
    const category = await prisma.discordTicketCategory.findFirst({ where: { id: parseInt(categoryIdRaw, 10), guildId: interaction.guildId!, enabled: true }, include: { form: true } });
    if (!category) return void (await interaction.reply({ content: "Mục hỗ trợ không còn khả dụng.", ephemeral: true }));
    return void (await beginOpenFlow(interaction, category, parseInt(panelIdRaw, 10)));
  }
  if (id.startsWith("tkf:go:")) {
    const categoryId = parseInt(id.split(":")[2], 10);
    const category = await prisma.discordTicketCategory.findFirst({ where: { id: categoryId, guildId: interaction.guildId!, enabled: true }, include: { form: true } });
    if (!category) return void (await interaction.reply({ content: "Mục hỗ trợ không còn khả dụng.", ephemeral: true }));
    const pending = pendingForms.get(pendingKey(interaction.user.id, categoryId));
    const fields = parseFormSchema(category.form?.schemaJson);
    const missing = fields.filter((f) => f.type === "SELECT" && f.required && !(pending?.answers || {})[f.key]);
    if (missing.length) return void (await interaction.reply({ content: `Chưa chọn: ${missing.map((f) => f.label).join(", ")}`, ephemeral: true }));
    return void (await showFormModal(interaction, category, pending?.panelId ?? null, pending?.answers || {}));
  }
  if (id.startsWith("tkfb:rate:")) {
    const [, , ticketIdRaw, ratingRaw] = id.split(":");
    const rating = parseInt(ratingRaw, 10);
    const ticket = await getTicketScoped(interaction.guildId || "", parseInt(ticketIdRaw, 10)).catch(() => null);
    const t = ticket || await prisma.discordTicket.findUnique({ where: { id: parseInt(ticketIdRaw, 10) } });
    if (!t || t.openerId !== interaction.user.id) return void (await interaction.reply({ content: "Chỉ người mở ticket mới đánh giá được.", ephemeral: true }));
    // Luật 1 đánh giá/ticket: đã đánh giá rồi thì từ chối, không ghi đè.
    const { created } = await recordFeedbackOnce(t, rating);
    if (!created) return void (await interaction.reply({ content: "Bạn đã đánh giá ticket này rồi. Cảm ơn bạn!", ephemeral: true }));
    // Khoá hàng sao ngay trên DM + ghi nhận sao đã chọn vào embed.
    const msg: any = interaction.message;
    const transcriptUrl = transcriptUrlFromComponents((msg?.components || []).map((r: any) => r.toJSON()));
    const embedJson: any = msg?.embeds?.[0] ? msg.embeds[0].toJSON() : buildTicketClosedEmbed(t, {});
    embedJson.fields = [...(embedJson.fields || []), { name: "⭐ Đánh giá của bạn", value: `${"⭐".repeat(rating)} (${rating}/5)`, inline: false }];
    await interaction.update({
      embeds: [new EmbedBuilder(embedJson)],
      components: rowsFromJson(buildTicketClosedComponents(t, { transcriptUrl, rated: rating })),
    });
    return;
  }
  if (id.startsWith("tk:del:") || id.startsWith("tk:delok:")) {
    const ticketId = parseInt(id.split(":")[2], 10);
    const ticket = await prisma.discordTicket.findUnique({ where: { id: ticketId } });
    if (!ticket || ticket.guildId !== interaction.guildId) return void (await interaction.reply({ content: "Không tìm thấy ticket.", ephemeral: true }));
    // Kiểm quyền staff LẠI ở cả hai chạm (nút Xoá + nút Xác nhận) —
    // nút ở đường auto-close nằm trong kênh, ai còn thấy kênh mà
    // không phải staff bấm vào cũng bị cổng này chặn.
    if (!(await guardDelete(interaction, ticket))) return;
    if (ticket.deletedAt) return void (await interaction.reply({ content: "Kênh ticket này đã được xoá rồi.", ephemeral: true }));
    // Ticket đã mở lại (hoặc chưa từng đóng) → nút cũ vô hiệu, không xoá.
    if (ticket.status !== "CLOSED") return void (await interaction.reply({ content: "Ticket không còn ở trạng thái đã đóng nên không xoá được.", ephemeral: true }));
    if (id.startsWith("tk:del:")) {
      return void (await interaction.reply({
        content: `Xoá hẳn kênh ticket #${String(ticket.number).padStart(4, "0")}? Hồ sơ ticket và bản transcript vẫn được giữ lại.`,
        components: rowsFromJson(buildTicketDeleteConfirmComponents(ticket)),
        ephemeral: true,
      }));
    }
    // tk:delok: — xác nhận một chạm, xoá thật.
    await interaction.deferReply({ ephemeral: true });
    try {
      await deleteTicketChannelFlow(interaction.client, ticket, { id: interaction.user.id, name: interaction.user.username });
      // Kênh vừa xoá có thể là chính kênh chứa tin ephemeral này —
      // editReply lỗi thì bỏ qua: kênh biến mất đã là xác nhận.
      await interaction.editReply({ content: `Đã xoá kênh ticket #${ticket.number}.` }).catch(() => {});
    } catch (e: any) {
      await interaction.editReply({ content: `Không xoá được ticket: ${e?.message || e}` }).catch(() => {});
    }
    return;
  }
  if (id.startsWith("tk:claim:") || id.startsWith("tk:close:")) {
    const ticketId = parseInt(id.split(":")[2], 10);
    const ticket = await prisma.discordTicket.findUnique({ where: { id: ticketId } });
    if (!ticket || ticket.guildId !== interaction.guildId) return void (await interaction.reply({ content: "Không tìm thấy ticket.", ephemeral: true }));
    if (id.startsWith("tk:claim:")) {
      const member = interaction.member as GuildMember;
      const category = ticket.categoryId ? await prisma.discordTicketCategory.findUnique({ where: { id: ticket.categoryId } }) : null;
      const role = await roleOf(ticket.guildId, member, category);
      if (!canHandleTicket(role)) return void (await interaction.reply({ content: "Bạn không có quyền staff.", ephemeral: true }));
      await interaction.deferReply({ ephemeral: true });
      const updated = await assignTicket(ticket, { id: interaction.user.id, name: interaction.user.username }, "CLAIM", interaction.user.id);
      await interaction.editReply({ content: `Đã nhận ticket #${ticket.number}.` });
      const ch = interaction.channel as TextChannel;
      await ch?.send({ embeds: [ticketEmbed(updated, `<@${interaction.user.id}> đã nhận xử lý ticket này.`)] }).catch(() => {});
      return;
    }
    // tk:close → CHỈ staff (guardClose từ chối người mở ngay, không
    // bật modal) → staff thì bật MODAL xác nhận + ô lý do đóng.
    if (!(await guardClose(interaction, ticket))) return;
    return void (await showCloseModal(interaction, ticket));
  }
}

export async function handleModal(interaction: ModalSubmitInteraction) {
  const id = interaction.customId;
  if (id.startsWith("tkf:modal:")) {
    const [, , categoryIdRaw, panelIdRaw] = id.split(":");
    const category = await prisma.discordTicketCategory.findFirst({ where: { id: parseInt(categoryIdRaw, 10), guildId: interaction.guildId!, enabled: true }, include: { form: true } });
    if (!category) return void (await interaction.reply({ content: "Mục hỗ trợ không còn khả dụng.", ephemeral: true }));
    const pending = pendingForms.get(pendingKey(interaction.user.id, category.id));
    const answers: Record<string, string> = { ...(pending?.answers || {}) };
    for (const f of parseFormSchema(category.form?.schemaJson).filter((x) => x.type !== "SELECT")) {
      answers[f.key] = interaction.fields.getTextInputValue(f.key) || "";
    }
    pendingForms.delete(pendingKey(interaction.user.id, category.id));
    await interaction.deferReply({ ephemeral: true });
    const res = await openTicketChannel(interaction.client, {
      guildId: interaction.guildId!, category, opener: interaction.member as GuildMember, answers,
      idempotencyKey: `ix:${interaction.id}`, sourcePanelId: parseInt(panelIdRaw, 10) || pending?.panelId || null,
    });
    await interaction.editReply({ content: res.message });
    return;
  }
  if (id.startsWith("tkc:close:")) {
    const ticket = await prisma.discordTicket.findUnique({ where: { id: parseInt(id.split(":")[2], 10) } });
    if (!ticket || ticket.guildId !== interaction.guildId) return void (await interaction.reply({ content: "Không tìm thấy ticket.", ephemeral: true }));
    // Kiểm quyền LẠI ở bước submit (role có thể đã đổi từ lúc bật modal).
    if (!(await guardClose(interaction, ticket))) return;
    if (ticket.status === "CLOSED" || ticket.status === "CANCELLED") {
      return void (await interaction.reply({ content: "Ticket này đã đóng rồi.", ephemeral: true }));
    }
    const reason = (interaction.fields.getTextInputValue("reason") || "").trim() || undefined;
    await interaction.deferReply({ ephemeral: true });
    try {
      const updated = await closeTicketFlow(interaction.client, ticket, { id: interaction.user.id, name: interaction.user.username }, reason);
      // Nút "Xoá ticket" đi kèm tin ephemeral này — CHỈ người vừa
      // đóng thấy (Tín lệnh 2026-11-29), không đăng công khai trong
      // kênh. Bấm nút → xác nhận ephemeral một chạm mới xoá thật.
      await interaction.editReply({
        content: `Đã đóng ticket #${ticket.number}${reason ? ` — lý do: ${reason}` : ""}.`,
        components: rowsFromJson(buildTicketDeleteComponents(updated)),
      });
    } catch (e: any) {
      await interaction.editReply({ content: `Không đóng được ticket: ${e?.message || e}` });
    }
    return;
  }
  if (id.startsWith("tkn:note:")) {
    const ticket = await prisma.discordTicket.findUnique({ where: { id: parseInt(id.split(":")[2], 10) } });
    if (!ticket || ticket.guildId !== interaction.guildId) return void (await interaction.reply({ content: "Không tìm thấy ticket.", ephemeral: true }));
    // AUDIT 2026-11-29 (F3): kiểm quyền LẠI ở bước submit — cùng
    // chuẩn với modal đóng (guardClose): role có thể đã đổi từ lúc
    // bật modal, và note là dữ liệu nội bộ khách không được thấy
    // nên không để modal thành đường lách ghi note khi đã mất quyền.
    const noteCategory = ticket.categoryId ? await prisma.discordTicketCategory.findUnique({ where: { id: ticket.categoryId } }) : null;
    const noteRole = await roleOf(ticket.guildId, interaction.member as GuildMember | null, noteCategory);
    if (!canHandleTicket(noteRole)) return void (await interaction.reply({ content: "Bạn không có quyền staff để làm việc này.", ephemeral: true }));
    const body = interaction.fields.getTextInputValue("body");
    await addTicketNote(ticket, { id: interaction.user.id, name: interaction.user.username }, body);
    return void (await interaction.reply({ content: "Đã lưu ghi chú nội bộ (khách không thấy).", ephemeral: true }));
  }
}

async function handleCommand(interaction: ChatInputCommandInteraction) {
  const sub = interaction.options.getSubcommand();
  const guildId = interaction.guildId!;
  if (sub === "create") {
    const categoryId = parseInt(interaction.options.getString("category", true), 10);
    const category = await prisma.discordTicketCategory.findFirst({ where: { id: categoryId, guildId, enabled: true }, include: { form: true } });
    if (!category) return void (await interaction.reply({ content: "Mục hỗ trợ không hợp lệ.", ephemeral: true }));
    return void (await beginOpenFlow(interaction as any, category, null));
  }
  if (sub === "stats") {
    const role = await roleOf(guildId, interaction.member as GuildMember);
    if (!canHandleTicket(role)) return void (await interaction.reply({ content: "Chỉ staff mới xem được thống kê.", ephemeral: true }));
    const ov = await ticketOverview(guildId);
    return void (await interaction.reply({
      embeds: [new EmbedBuilder().setColor(BRAND).setTitle("Thống kê ticket")
        .addFields(
          { name: "Đang mở", value: String(ov.open), inline: true },
          { name: "Đã đóng", value: String(ov.closed), inline: true },
          { name: "Mới hôm nay", value: String(ov.newToday), inline: true },
          { name: "Đánh giá TB", value: ov.feedbackAvg ? ov.feedbackAvg.toFixed(2) : "—", inline: true },
        )],
      ephemeral: true,
    }));
  }

  const ticket = await ticketInChannel(interaction);
  if (!ticket) return void (await interaction.reply({ content: "Lệnh này chỉ dùng trong channel ticket.", ephemeral: true }));
  const member = interaction.member as GuildMember;

  switch (sub) {
    case "close": {
      // CHỈ staff mới đóng được (Tín chốt 2026-11-29): người mở bị từ
      // chối ngay ở cổng, staff thì bật MODAL xác nhận + ô lý do.
      if (!(await guardClose(interaction, ticket))) return;
      return void (await showCloseModal(interaction, ticket));
    }
    case "reopen": {
      const role = await roleOf(guildId, member, null);
      if (!canHandleTicket(role) && interaction.user.id !== ticket.openerId) {
        return void (await interaction.reply({ content: "Bạn không có quyền mở lại ticket này.", ephemeral: true }));
      }
      const c = await cfg(guildId);
      const category = ticket.categoryId ? await prisma.discordTicketCategory.findUnique({ where: { id: ticket.categoryId } }) : null;
      if (!effectivePolicy(c, category).allowReopen && !canHandleTicket(role)) {
        return void (await interaction.reply({ content: "Mục này không cho phép khách mở lại ticket.", ephemeral: true }));
      }
      await interaction.deferReply({ ephemeral: true });
      await reopenTicketFlow(interaction.client, ticket, { id: interaction.user.id, name: interaction.user.username });
      await interaction.editReply({ content: `Đã mở lại ticket #${ticket.number}.` });
      return;
    }
    case "claim": case "assign": case "transfer": {
      if (!(await guardStaff(interaction, ticket))) return;
      const target = sub === "claim" ? interaction.user : interaction.options.getUser("user", true);
      const tm = await interaction.guild!.members.fetch(target.id).catch(() => null);
      if (!tm) return void (await interaction.reply({ content: "Không tìm thấy thành viên.", ephemeral: true }));
      const tRole = await roleOf(guildId, tm, null);
      if (!canHandleTicket(tRole)) return void (await interaction.reply({ content: "Người được gán chưa có quyền staff.", ephemeral: true }));
      await interaction.deferReply({ ephemeral: true });
      const kind = sub === "claim" ? "CLAIM" : sub === "assign" ? "ASSIGN" : "TRANSFER";
      const updated = await assignTicket(ticket, { id: target.id, name: target.username }, kind as any, interaction.user.id);
      await interaction.editReply({ content: `Đã gán <@${target.id}> phụ trách ticket #${ticket.number}.` });
      const ch = interaction.channel as TextChannel;
      await ch?.send({ embeds: [ticketEmbed(updated)] }).catch(() => {});
      return;
    }
    case "unclaim": {
      if (!(await guardStaff(interaction, ticket))) return;
      await interaction.deferReply({ ephemeral: true });
      await unclaimTicket(ticket, interaction.user.id);
      await interaction.editReply({ content: `Đã bỏ phụ trách ticket #${ticket.number}.` });
      return;
    }
    case "add": case "remove": {
      if (!(await guardStaff(interaction, ticket))) return;
      const target = interaction.options.getUser("user", true);
      const ch = interaction.channel as TextChannel;
      if (sub === "add") {
        await ch.permissionOverwrites.edit(target.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
        await prisma.discordTicketMember.upsert({
          where: { ticketId_discordId: { ticketId: ticket.id, discordId: target.id } },
          create: { ticketId: ticket.id, discordId: target.id, addedBy: interaction.user.id }, update: {},
        });
        await logTicketEvent({ guildId, ticketId: ticket.id, actorId: interaction.user.id, eventType: "MEMBER_ADDED", metadata: { targetId: target.id } });
        return void (await interaction.reply({ content: `Đã thêm <@${target.id}> vào ticket.`, ephemeral: true }));
      }
      await ch.permissionOverwrites.delete(target.id).catch(() => {});
      await prisma.discordTicketMember.deleteMany({ where: { ticketId: ticket.id, discordId: target.id } });
      await logTicketEvent({ guildId, ticketId: ticket.id, actorId: interaction.user.id, eventType: "MEMBER_REMOVED", metadata: { targetId: target.id } });
      return void (await interaction.reply({ content: `Đã gỡ <@${target.id}> khỏi ticket.`, ephemeral: true }));
    }
    case "rename": {
      if (!(await guardStaff(interaction, ticket))) return;
      const name = interaction.options.getString("name", true).slice(0, 100);
      const ch = interaction.channel as TextChannel;
      await ch.setName(name);
      await logTicketEvent({ guildId, ticketId: ticket.id, actorId: interaction.user.id, eventType: "TICKET_RENAMED", metadata: { name } });
      return void (await interaction.reply({ content: `Đã đổi tên channel thành **${name}**.`, ephemeral: true }));
    }
    case "priority": {
      if (!(await guardStaff(interaction, ticket))) return;
      const level = interaction.options.getString("level", true);
      await prisma.discordTicket.update({ where: { id: ticket.id }, data: { priority: level, lastActivityAt: new Date() } });
      await logTicketEvent({ guildId, ticketId: ticket.id, actorId: interaction.user.id, eventType: "TICKET_PRIORITY", metadata: { from: ticket.priority, to: level } });
      return void (await interaction.reply({ content: `Đã đặt ưu tiên **${level}** cho ticket #${ticket.number}.`, ephemeral: true }));
    }
    case "transcript": {
      if (!(await guardStaff(interaction, ticket))) return;
      await interaction.deferReply({ ephemeral: true });
      const row = await buildTranscriptFor(interaction.client, ticket);
      await interaction.editReply({ content: row ? `Đã tạo transcript (${row.messageCount} tin nhắn) — link xem transcript sẽ kèm trong tin nhắn đóng ticket (DM cho người mở + kênh log).` : "Không tạo được transcript." });
      return;
    }
    case "note": {
      if (!(await guardStaff(interaction, ticket))) return;
      const modal = new ModalBuilder().setCustomId(`tkn:note:${ticket.id}`).setTitle(`Ghi chú nội bộ — ticket #${ticket.number}`);
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("body").setLabel("Ghi chú (khách không thấy)").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(4000)));
      return void (await interaction.showModal(modal));
    }
  }
}
