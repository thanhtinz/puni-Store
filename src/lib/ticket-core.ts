// Lõi THUẦN của ticket bản ĐƠN GIẢN (đợt 4) — không chạm Discord gateway
// hay DB, để test harness kiểm được từng chữ:
//   Panel V2 "Ticket hỗ trợ" (mẫu Discohook Tín gửi, đã live ở bản cũ)
//   -> bấm 1 trong 3 nút -> mở kênh riêng (chỉ người mở + staff + bot thấy)
//   -> trần 1 ticket đang mở/người -> bot ping role Nhân viên kèm câu
//      riêng từng loại (nguyên văn Tín viết)
//   -> staff đóng bằng nút Đóng -> người đóng nhận nút Xoá kênh.
// KHÔNG dashboard, KHÔNG cấu hình phức tạp, KHÔNG automation/SLA:
// cấu hình (kênh panel / danh mục chứa kênh con / role staff) nạp thẳng
// vào bảng Setting của DB puni_store (khoá ticket_config:<guildId>).
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  PermissionFlagsBits,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";

/** Id panel trong custom_id — giữ đúng định dạng bản cũ tkp:open:2:<categoryId>
 *  để tin panel đang sống trong kênh 🎫┊ticket bấm là chạy ngay. */
export const TICKET_PANEL_ID = 2;

/** Màu nhấn của khung panel V2 (#58B9FF) — đúng mẫu Tín duyệt. */
export const TICKET_PANEL_ACCENT = 5814783;

export const TICKET_BANNER_FILENAME = "puni-ticket-banner.jpg";

export interface TicketCategoryDef {
  /** Số trong custom_id (2/3/4 — đúng bản cũ). */
  id: number;
  /** Khoá lưu vào DiscordTicket.category. */
  key: string;
  /** Tên loại hiển thị. */
  label: string;
  /** Nhãn trên nút panel. */
  buttonLabel: string;
  emoji: { id: string; name: string };
  /** Câu bot nói khi ping role Nhân viên lúc mở ticket — NGUYÊN VĂN Tín viết. */
  openMessage: string;
}

export const TICKET_CATEGORIES: readonly TicketCategoryDef[] = [
  {
    id: 2,
    key: "muahang",
    label: "Mua hàng",
    buttonLabel: "Mua hàng",
    emoji: { id: "1573586806744555582", name: "muahang" },
    openMessage: "ra bán hàng cho khách nè!",
  },
  {
    id: 3,
    key: "baohanh",
    label: "Bảo hành",
    buttonLabel: "Bảo hành",
    emoji: { id: "1573586882149884004", name: "baohanh" },
    openMessage: "ra bảo hành đi kìa khách đang chờ!",
  },
  {
    id: 4,
    key: "hotro",
    label: "Hỗ trợ khác",
    buttonLabel: "Hỗ trợ",
    emoji: { id: "1573586979906387989", name: "hotro" },
    openMessage: "khách đang muốn hỗ trợ vấn đề gì kìa mau ra giải quyết đi!",
  },
];

export function categoryById(id: number): TicketCategoryDef | null {
  return TICKET_CATEGORIES.find((c) => c.id === id) ?? null;
}

export function categoryByKey(key: string): TicketCategoryDef | null {
  return TICKET_CATEGORIES.find((c) => c.key === key) ?? null;
}

/** Thân panel — nguyên văn tin panel đang sống (đối chiếu qua Discord API). */
export const TICKET_PANEL_BODY =
  "Vui lòng chọn ticket đúng với nhu cầu của bạn:\n\n" +
  "> Bấm vào <:muahang:1573586806744555582> ➜ để được <@&1505406310311657624> tư vấn và hỗ trợ mua hàng.\n\n" +
  "> Bấm vào <:baohanh:1573586882149884004> ➜ để được <@&1505406310311657624> hỗ trợ bảo hành các đơn hàng bị lỗi.\n\n" +
  "> Bấm vào <:hotro:1573586979906387989> ➜ để được <@&1505406310311657624> hỗ trợ các vấn đề khác.\n\n" +
  "» Các trường hợp mà <@&1505406310311657624> không giải quyết được thì <@&1505406211636592780> sẽ can thiệp và giải quyết thay!";

export const TICKET_PANEL_TITLE = "# Ticket hỗ trợ";
export const TICKET_PANEL_FOOTER = "-# Puni Ticket được phát triển và vận hành bởi Puni Store";

/** Cấu hình ticket của 1 guild — nạp thẳng, không có trang cấu hình. */
export interface TicketGuildConfig {
  guildId: string;
  /** Kênh chữ đăng panel. */
  panelChannelId: string;
  /** Danh mục (category channel) chứa các kênh ticket con. */
  parentCategoryId: string;
  /** Các role được vào kênh ticket + được đóng/xoá (Nhân viên + Quản lý). */
  staffRoleIds: string[];
  /** Role bị ping khi mở ticket (Nhân viên). */
  pingRoleId: string;
  /** Message id của panel đang sống (để sửa tại chỗ, không đăng trùng). */
  panelMessageId: string | null;
}

export function ticketConfigKey(guildId: string): string {
  return `ticket_config:${guildId}`;
}

function cleanId(v: unknown): string | null {
  return typeof v === "string" && /^\d{5,}$/.test(v.trim()) ? v.trim() : null;
}

/** Parse + kiểm cấu hình từ JSON trong Setting. Thiếu/sai trường -> null (fail-closed). */
export function parseTicketConfig(raw: string | null, guildId: string): TicketGuildConfig | null {
  if (!raw) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const o = obj as Record<string, unknown>;
  const panelChannelId = cleanId(o.panelChannelId);
  const parentCategoryId = cleanId(o.parentCategoryId);
  const pingRoleId = cleanId(o.pingRoleId);
  const staffRoleIds = Array.isArray(o.staffRoleIds)
    ? o.staffRoleIds.map(cleanId).filter((x): x is string => x !== null)
    : [];
  if (!panelChannelId || !parentCategoryId || !pingRoleId || staffRoleIds.length === 0) return null;
  if (!staffRoleIds.includes(pingRoleId)) staffRoleIds.unshift(pingRoleId);
  return {
    guildId,
    panelChannelId,
    parentCategoryId,
    staffRoleIds,
    pingRoleId,
    panelMessageId: cleanId(o.panelMessageId),
  };
}

export function serializeTicketConfig(cfg: TicketGuildConfig): string {
  return JSON.stringify({
    panelChannelId: cfg.panelChannelId,
    parentCategoryId: cfg.parentCategoryId,
    staffRoleIds: cfg.staffRoleIds,
    pingRoleId: cfg.pingRoleId,
    panelMessageId: cfg.panelMessageId,
  });
}

// ---------- custom_id ----------

export function buildOpenCustomId(category: TicketCategoryDef): string {
  return `tkp:open:${TICKET_PANEL_ID}:${category.id}`;
}

/** Parse custom_id nút mở trên panel: tkp:open:<panelId>:<categoryId>. */
export function parseOpenCustomId(
  customId: string,
): { panelId: number; category: TicketCategoryDef } | null {
  const m = /^tkp:open:(\d+):(\d+)$/.exec(customId);
  if (!m) return null;
  const category = categoryById(Number(m[2]));
  if (!category) return null;
  return { panelId: Number(m[1]), category };
}

export const CLOSE_BUTTON_CUSTOM_ID = "tk:close";

// ---------- Nút AI ticket (Đợt C) ----------
// Hàng nút thứ hai trong tin chào ticket — CHỈ staff bấm được (cổng
// quyền kiểm ở handler ticket-ai). Tóm tắt: tkai:summary hiện bản đã
// lưu (chưa có thì sinh + lưu), tkai:summary:regen sinh lại. Phân
// tích: intent/sentiment/spam. Gợi ý + Dịch: ephemeral cho staff.
export const AI_SUMMARY_BUTTON_ID = "tkai:summary";
export const AI_SUMMARY_REGEN_BUTTON_ID = "tkai:summary:regen";
export const AI_ANALYZE_BUTTON_ID = "tkai:analyze";
export const AI_REPLY_BUTTON_ID = "tkai:reply";
export const AI_TRANSLATE_BUTTON_ID = "tkai:translate";

export function isTicketAiButtonId(customId: string): boolean {
  return customId.startsWith("tkai:");
}

/** Hàng nút AI gắn dưới hàng Đóng trong tin chào ticket. */
export function buildTicketAiRow(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(AI_SUMMARY_BUTTON_ID).setLabel("AI tóm tắt").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(AI_ANALYZE_BUTTON_ID).setLabel("AI phân tích").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(AI_REPLY_BUTTON_ID).setLabel("AI gợi ý trả lời").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(AI_TRANSLATE_BUTTON_ID).setLabel("AI dịch").setStyle(ButtonStyle.Secondary),
  );
}

/** Nút "Tạo lại tóm tắt" gắn vào tin ephemeral hiện tóm tắt đã lưu. */
export function buildSummaryRegenRow(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(AI_SUMMARY_REGEN_BUTTON_ID)
      .setLabel("Tạo lại tóm tắt bằng AI")
      .setStyle(ButtonStyle.Secondary),
  );
}

export function buildDeleteCustomId(ticketId: string): string {
  return `tk:delete:${ticketId}`;
}

export function buildDeleteConfirmCustomId(ticketId: string): string {
  return `tk:deleteok:${ticketId}`;
}

/** Parse nút xoá / xác nhận xoá: trả { ticketId, confirm }. */
export function parseDeleteCustomId(customId: string): { ticketId: string; confirm: boolean } | null {
  const m = /^tk:delete(ok)?:([A-Za-z0-9]+)$/.exec(customId);
  if (!m) return null;
  return { ticketId: m[2], confirm: m[1] === "ok" };
}

// ---------- Nội dung / quyền ----------

export function buildChannelName(number: number): string {
  return `ticket-${String(Math.max(0, number)).padStart(4, "0")}`;
}

/** Tin ping role Nhân viên ngay khi mở — ping nổ thật nhờ allowedMentions ở nơi gửi. */
export function buildOpenPing(category: TicketCategoryDef, pingRoleId: string): string {
  return `<@&${pingRoleId}> ${category.openMessage}`;
}

/** Staff = mang ít nhất 1 role trong staffRoleIds của cấu hình. */
export function isStaffMember(memberRoleIds: Iterable<string>, staffRoleIds: readonly string[]): boolean {
  const staff = new Set(staffRoleIds);
  for (const id of memberRoleIds) if (staff.has(id)) return true;
  return false;
}

export interface OverwriteSpec {
  id: string;
  allow?: bigint[];
  deny?: bigint[];
}

/** Quyền kênh ticket: @everyone KHÔNG thấy; chỉ người mở + role staff + bot vào được. */
export function buildChannelOverwrites(args: {
  everyoneRoleId: string;
  openerId: string;
  staffRoleIds: readonly string[];
  botUserId: string;
  /** Bot phụ cũng phải thấy kênh (vd: ticket mở từ board do bot
   *  BÁN HÀNG xử lý thì bot TICKET vẫn cần vào kênh để chạy nút
   *  Đóng/AI/thông báo thanh toán — và ngược lại khi cần). Cấp
   *  cùng quyền như bot mở kênh. */
  extraBotUserIds?: readonly string[];
}): OverwriteSpec[] {
  const memberPerms = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory,
    PermissionFlagsBits.AttachFiles,
    PermissionFlagsBits.EmbedLinks,
  ];
  const botPerms = [
    ...memberPerms,
    PermissionFlagsBits.ManageMessages,
    PermissionFlagsBits.ManageChannels,
  ];
  const out: OverwriteSpec[] = [
    { id: args.everyoneRoleId, deny: [PermissionFlagsBits.ViewChannel] },
    { id: args.openerId, allow: memberPerms },
  ];
  for (const roleId of args.staffRoleIds) out.push({ id: roleId, allow: memberPerms });
  out.push({ id: args.botUserId, allow: botPerms });
  for (const extraId of args.extraBotUserIds ?? []) {
    if (extraId && extraId !== args.botUserId) out.push({ id: extraId, allow: botPerms });
  }
  return out;
}

// ---------- Payload panel V2 + nút trong kênh ----------

/** Dựng khung panel Components V2 đúng mẫu đang sống:
 *  Container(accent) [ MediaGallery banner -> TextDisplay tiêu đề ->
 *  Separator -> TextDisplay thân -> Separator -> ActionRow 3 nút ->
 *  TextDisplay footer ]. Nút style Secondary (Discord không có nút
 *  trong suốt thật — Secondary là mức chìm nhất). */
export function buildPanelContainer(bannerUrl = `attachment://${TICKET_BANNER_FILENAME}`): ContainerBuilder {
  const row = new ActionRowBuilder<ButtonBuilder>();
  for (const cat of TICKET_CATEGORIES) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(buildOpenCustomId(cat))
        .setLabel(cat.buttonLabel)
        .setStyle(ButtonStyle.Secondary)
        .setEmoji({ id: cat.emoji.id, name: cat.emoji.name }),
    );
  }
  return new ContainerBuilder()
    .setAccentColor(TICKET_PANEL_ACCENT)
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(bannerUrl)),
    )
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(TICKET_PANEL_TITLE))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(TICKET_PANEL_BODY))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addActionRowComponents(row)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(TICKET_PANEL_FOOTER));
}

/** Hàng nút Đóng trong kênh ticket (staff bấm; quyền kiểm ở handler). */
export function buildCloseRow(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(CLOSE_BUTTON_CUSTOM_ID)
      .setLabel("Đóng ticket")
      .setStyle(ButtonStyle.Danger),
  );
}

/** Hàng nút Xoá gắn vào tin ephemeral của NGƯỜI ĐÓNG (chỉ họ thấy). */
export function buildDeleteRow(ticketId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildDeleteCustomId(ticketId))
      .setLabel("Xoá ticket")
      .setStyle(ButtonStyle.Danger),
  );
}

/** Hàng nút xác nhận xoá (chạm thứ hai — chống xoá nhầm). */
export function buildDeleteConfirmRow(ticketId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildDeleteConfirmCustomId(ticketId))
      .setLabel("Xác nhận xoá kênh")
      .setStyle(ButtonStyle.Danger),
  );
}
