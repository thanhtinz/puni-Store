import { parseFormSchema, type TicketFormField } from "./tickets";

/**
 * REST helpers tới Discord API bằng TOKEN BOT TICKET (dùng chung cho
 * dashboard web — đăng/sửa panel, lưu trữ channel — và các tác vụ
 * không cần gateway). Mọi lời gọi đều mang token truyền vào, KHÔNG
 * đọc token từ nơi khác: token chỉ sống ở settings (mã hoá).
 */

const API = "https://discord.com/api/v10";

export async function discordApi(token: string, path: string, method = "GET", body?: any): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (data && (data.message || data.code)) || `HTTP ${res.status}`;
    const err: any = new Error(`Discord API ${method} ${path}: ${msg}`);
    err.discordCode = data?.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Quyền tối thiểu của bot ticket (PRD §13 least privilege):
 *  ViewChannel, SendMessages, ReadMessageHistory, EmbedLinks,
 *  AttachFiles, ManageChannels, ManageMessages, ManageRoles
 *  (ManageRoles chỉ để gán overwrite theo role trên channel ticket —
 *  thực tế overwrite theo role KHÔNG cần ManageRoles; giữ ở mức
 *  channel-level: bỏ ManageRoles khỏi bộ bắt buộc, xem docs). */
export const TICKET_BOT_PERMISSIONS = [
  "ViewChannel", "SendMessages", "ReadMessageHistory", "EmbedLinks",
  "AttachFiles", "ManageChannels", "ManageMessages",
] as const;
/** Bitfield tính tay theo bảng quyền Discord (khớp PermissionFlagsBits). */
const bit = (n: number) => BigInt(1) << BigInt(n);
export const TICKET_BOT_PERMISSION_BITS = (
  bit(10) | // ViewChannel
  bit(11) | // SendMessages
  bit(16) | // ReadMessageHistory
  bit(14) | // EmbedLinks
  bit(15) | // AttachFiles
  bit(4) |  // ManageChannels
  bit(13)   // ManageMessages
).toString();

export function ticketBotInviteUrl(appId: string): string {
  const q = new URLSearchParams({
    client_id: appId,
    permissions: TICKET_BOT_PERMISSION_BITS,
    scope: "bot applications.commands",
  });
  return `https://discord.com/oauth2/authorize?${q.toString()}`;
}

// ---------------- Panel message payload (raw API JSON) ----------------

export interface PanelCategoryLike { id: number; name: string; buttonLabel?: string | null; emoji?: string | null; description?: string | null }

/** Emoji của category → object Discord: custom emoji lưu dạng
 *  "name:id" (id = snowflake) phải gửi CẢ {id, name} nút mới hiện
 *  đúng emoji của server; emoji unicode chỉ cần {name}. */
export function panelEmojiObject(raw?: string | null): { name: string; id?: string } | undefined {
  const v = String(raw || "").trim();
  if (!v) return undefined;
  // AUDIT 2026-11-29 (F4): cấu hình Tín gửi qua chat/Discohook dùng
  // dạng markdown của Discord "<:name:id>" (và "<a:name:id>" cho
  // emoji động) — không bóc vỏ thì regex dưới trượt vì ký tự ">" ở
  // cuối, emoji rơi thành {name: "<:name:id>..."} và Discord từ
  // chối cả payload panel khi publish.
  const md = v.match(/^<a?:([^:<>]+):(\d{17,20})>$/);
  if (md) return { name: md[1], id: md[2] };
  const m = v.match(/^(.+):(\d{17,20})$/);
  if (m) return { name: m[1], id: m[2] };
  return { name: v };
}

/** Thư mục chứa file ảnh panel trên VPS (dữ liệu bền của app). */
export function panelImageDir(): string {
  const path = require("path") as typeof import("path");
  return process.env.TICKET_PANEL_IMAGE_DIR || path.join(process.cwd(), "data", "panel-images");
}

/** Đọc file ảnh panel theo tên đã lưu (chỉ basename — chống path
 *  traversal). Thiếu file → throw rõ ràng để publish fail-closed,
 *  không âm thầm đăng panel mất ảnh. */
export function readPanelImage(fileName: string): { fileName: string; buffer: Buffer } {
  const fs = require("fs") as typeof import("fs");
  const path = require("path") as typeof import("path");
  const base = path.basename(String(fileName || ""));
  if (!base) throw new Error("Panel có imageFile rỗng.");
  const full = path.join(panelImageDir(), base);
  if (!fs.existsSync(full)) throw new Error(`Không tìm thấy file ảnh panel: ${base} (trong ${panelImageDir()})`);
  return { fileName: base, buffer: fs.readFileSync(full) };
}

/** Hàng component (nút bấm / select menu) của panel — DÙNG CHUNG
 *  cho cả hai layout EMBED và V2: custom_id mang namespace tkp: để
 *  bot ticket nhận diện, KHÔNG đụng namespace của bot bán hàng, và
 *  GIỮ NGUYÊN ở mọi layout nên handler của bot (chỉ đọc custom_id)
 *  xử lý y hệt bất kể panel dựng theo layout nào. Nút style 2 =
 *  Secondary — Discord KHÔNG có style nút trong suốt; Secondary
 *  (xám đậm) là mức "chìm" nhất API cho phép. */
function panelRows(panel: any, cats: PanelCategoryLike[]): any[] {
  if (panel.mode === "BUTTONS" && cats.length) {
    const rows: any[] = [];
    for (let i = 0; i < cats.length; i += 5) {
      rows.push({
        type: 1,
        components: cats.slice(i, i + 5).map((c) => {
          const emo = panelEmojiObject(c.emoji);
          return {
            type: 2, style: 2, label: String(c.buttonLabel || c.name).slice(0, 80),
            custom_id: `tkp:open:${panel.id}:${c.id}`,
            ...(emo ? { emoji: emo } : {}),
          };
        }),
      });
    }
    return rows;
  }
  if (cats.length) {
    return [{
      type: 1,
      components: [{
        type: 3,
        custom_id: `tkp:open:${panel.id}`,
        placeholder: "Chọn loại yêu cầu hỗ trợ…",
        options: cats.map((c) => {
          const emo = panelEmojiObject(c.emoji);
          return {
            label: c.name.slice(0, 100),
            value: String(c.id),
            ...(c.description ? { description: String(c.description).slice(0, 100) } : {}),
            ...(emo ? { emoji: emo } : {}),
          };
        }),
      }],
    }];
  }
  return [];
}

/** Dựng payload message của panel theo layout của BẢN GHI panel:
 *  - EMBED (mặc định): embed thường + hàng component nằm DƯỚI embed.
 *  - V2 (Components V2): toàn bộ nằm trong MỘT container — banner,
 *    thân chữ, separator, hàng component và footer đều ở TRONG
 *    khung, màu panel thành accent của container. */
export function buildPanelPayload(panel: any, categories: PanelCategoryLike[]) {
  if ((panel as any)?.layout === "V2") return buildPanelPayloadV2(panel, categories);
  const embed: any = {
    title: String(panel.title || "Hỗ trợ").slice(0, 256),
    description: String(panel.description || "").slice(0, 4000),
    color: typeof panel.color === "number" ? panel.color : 0x3866cc,
  };
  if (panel.footer) embed.footer = { text: String(panel.footer).slice(0, 2048) };
  if (panel.imageFile) embed.image = { url: `attachment://${String(panel.imageFile).split("/").pop()}` };
  const cats = categories.slice(0, 25);
  return { embeds: [embed], components: panelRows(panel, cats) };
}

/** Cờ IsComponentsV2 của Discord (1 << 15 = 32768). */
export const MESSAGE_FLAG_COMPONENTS_V2 = 1 << 15;

/** Dòng kẻ ngang dạng CHỮ trong description gốc (mẫu Discohook kẻ
 *  bằng một hàng ký tự "━"): ở layout EMBED nó là một dòng chữ như
 *  mọi dòng khác, nhưng ở layout V2 nó nhìn khác hẳn Separator
 *  component thật của Discord (đường kẻ mảnh giữa thân và hàng nút)
 *  — Tín bắt lỗi qua ảnh kết quả 2026-11-29: "Sửa cái gạch ngang
 *  phía trên cho giống dưới". */
const TEXT_RULE_LINE = /^\s*━+\s*$/;

/** Các component THÂN của panel V2: tiêu đề + description dựng
 *  thành TextDisplay (type 10), NHƯNG mỗi dòng kẻ "━" trong
 *  description được THAY bằng một Separator component thật (type
 *  14, CÙNG cấu hình {divider: true, spacing: 1} với separator
 *  phía dưới) và thân tách thành 2 TextDisplay quanh vị trí đó.
 *  Description không có dòng kẻ "━" thì giữ nguyên MỘT TextDisplay
 *  như trước. Dòng kẻ nằm ở đầu/cuối thân thì không sinh TextDisplay
 *  rỗng. */
function panelBodyComponentsV2(title: string, description: string): any[] {
  const full = `# ${title}\n\n${description}`;
  if (!full.split("\n").some((l) => TEXT_RULE_LINE.test(l))) {
    return [{ type: 10, content: full.slice(0, 4000) }];
  }
  const out: any[] = [];
  let buf: string[] = [];
  const flush = () => {
    const text = buf.join("\n").replace(/^\n+/, "").replace(/\n+$/, "");
    buf = [];
    if (text) out.push({ type: 10, content: text.slice(0, 4000) });
  };
  for (const line of full.split("\n")) {
    if (TEXT_RULE_LINE.test(line)) {
      flush();
      out.push({ type: 14, divider: true, spacing: 1 });
    } else buf.push(line);
  }
  flush();
  return out;
}

/** Payload Components V2 của panel: một Container (type 17) với
 *  accent_color = màu panel; bên trong theo thứ tự: MediaGallery
 *  banner (type 12, chỉ khi panel có ảnh) → thân (TextDisplay
 *  type 10: tiêu đề dạng heading markdown "# ..." + description;
 *  dòng kẻ "━" dạng chữ trong description thành Separator thật —
 *  xem panelBodyComponentsV2) → Separator (type 14) → các hàng
 *  component (nút / select, custom_id giữ nguyên như layout EMBED)
 *  → TextDisplay footer dạng subtext "-# ..." (V2 không có footer
 *  embed cổ điển).
 *  Tin V2 KHÔNG đi kèm embed thường được nên embeds = [] tường minh
 *  (PATCH tại chỗ cũng xoá sạch embed cũ của tin panel).
 *  allowed_mentions khoá parse: nội dung TextDisplay là chữ kiểu
 *  message content (khác embed — mention role trong đó ping thật
 *  theo mặc định); khoá để panel KHÔNG ping @role như bản embed. */
export function buildPanelPayloadV2(panel: any, categories: PanelCategoryLike[]) {
  const cats = categories.slice(0, 25);
  const rows = panelRows(panel, cats);
  const title = String(panel.title || "Hỗ trợ").slice(0, 256);
  const description = String(panel.description || "").slice(0, 4000);
  const children: any[] = [];
  if (panel.imageFile) {
    children.push({ type: 12, items: [{ media: { url: `attachment://${String(panel.imageFile).split("/").pop()}` } }] });
  }
  children.push(...panelBodyComponentsV2(title, description));
  if (rows.length) {
    children.push({ type: 14, divider: true, spacing: 1 });
    children.push(...rows);
  }
  if (panel.footer) children.push({ type: 10, content: `-# ${String(panel.footer).slice(0, 2048)}` });
  const container: any = {
    type: 17,
    accent_color: typeof panel.color === "number" ? panel.color : 0x3866cc,
    components: children,
  };
  return {
    content: "",
    embeds: [],
    flags: MESSAGE_FLAG_COMPONENTS_V2,
    allowed_mentions: { parse: [] },
    components: [container],
  };
}

/** Gửi message kèm 1 file (multipart/form-data): dùng khi panel có
 *  ảnh — cả POST (đăng mới) lẫn PATCH (Gửi lại đều upload lại file
 *  và khai attachments[{id:0}] để embed giữ ảnh sau khi sửa). */
async function discordApiMultipart(token: string, path: string, method: string, payload: any, file: { fileName: string; buffer: Buffer }): Promise<any> {
  const form = new FormData();
  const body = { ...payload, attachments: [{ id: 0, filename: file.fileName }] };
  form.append("payload_json", JSON.stringify(body));
  form.append("files[0]", new Blob([new Uint8Array(file.buffer)]), file.fileName);
  const res = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bot ${token}` }, body: form });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (data && (data.message || data.code)) || `HTTP ${res.status}`;
    const err: any = new Error(`Discord API ${method} ${path}: ${msg}`);
    err.discordCode = data?.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Đăng panel lên kênh; đã có messageId thì PATCH tại chỗ (PRD §4.1:
 *  cập nhật panel đã đăng không tạo message mới). */
export async function publishPanel(token: string, panel: any, categories: PanelCategoryLike[]): Promise<{ messageId: string; channelId: string }> {
  if (!panel.channelId) throw new Error("Panel chưa chọn kênh đăng.");
  const payload = buildPanelPayload(panel, categories);
  const file = panel.imageFile ? readPanelImage(panel.imageFile) : null;
  const send = (method: string, path: string) => file
    ? discordApiMultipart(token, path, method, payload, file)
    : discordApi(token, path, method, payload);
  if (panel.messageId) {
    try {
      const msg = await send("PATCH", `/channels/${panel.channelId}/messages/${panel.messageId}`);
      return { messageId: msg.id, channelId: panel.channelId };
    } catch (e: any) {
      // AUDIT 2026-11-29 (F5): chỉ đăng mới khi tin cũ THẬT SỰ biến
      // mất (404 / Unknown Message 10008). Trước đây lỗi nào cũng
      // rơi xuống POST — một lỗi tạm thời (500, mạng, rate limit)
      // khi "Gửi lại" sẽ đăng TRÙNG thêm một panel trong kênh khách
      // và messageId trong DB trỏ sang bản mới, bỏ mồ côi bản cũ.
      // Lỗi tạm thời phải nổ ra để admin thử lại.
      if (!(e?.status === 404 || e?.discordCode === 10008)) throw e;
    }
  }
  const msg = await send("POST", `/channels/${panel.channelId}/messages`);
  return { messageId: msg.id, channelId: panel.channelId };
}

/** Khoá channel + chuyển về category lưu trữ (archive mặc định PRD §19). */
export async function archiveTicketChannel(token: string, channelId: string, opts: { archiveCategoryId?: string | null; everyoneRoleId: string; closedName: string }) {
  const ch = await discordApi(token, `/channels/${channelId}`);
  const overwrites = Array.isArray(ch.permission_overwrites) ? ch.permission_overwrites : [];
  const next = overwrites.map((o: any) => o.id === opts.everyoneRoleId ? { ...o, deny: String(BigInt(o.deny || "0") | (BigInt(1) << BigInt(11))) } : o);
  const body: any = { name: opts.closedName.slice(0, 100), permission_overwrites: next };
  if (opts.archiveCategoryId) body.parent_id = opts.archiveCategoryId;
  await discordApi(token, `/channels/${channelId}`, "PATCH", body);
}

export async function fetchChannelMessages(token: string, channelId: string, limit = 500) {
  const out: any[] = [];
  let before: string | undefined;
  while (out.length < limit) {
    const page = await discordApi(token, `/channels/${channelId}/messages?limit=100${before ? `&before=${before}` : ""}`);
    if (!Array.isArray(page) || !page.length) break;
    out.push(...page);
    before = page[page.length - 1].id;
    if (page.length < 100) break;
  }
  return out.reverse().map((m: any) => ({
    id: m.id,
    authorName: m.author?.username || "?",
    authorId: m.author?.id || "",
    isBot: !!m.author?.bot,
    content: m.content || "",
    createdAt: new Date(m.timestamp),
    editedAt: m.edited_timestamp ? new Date(m.edited_timestamp) : null,
    attachments: (m.attachments || []).map((a: any) => ({ name: a.filename, url: a.url, contentType: a.content_type || null })),
  }));
}

export function formFieldsOf(category: any): TicketFormField[] {
  return parseFormSchema(category?.form?.schemaJson);
}

// ---------------- Đóng ticket: DM cho người mở + log kênh (mẫu Tickets v2, Tín gửi 2026-11-29) ----------------

/** "lúc 14:08 ngày 19 tháng 11, 2026" — giờ Việt Nam (Asia/Ho_Chi_Minh),
 *  dựng tay từ parts để định dạng không lệ thuộc locale của máy chạy. */
export function formatViOpenTime(d: Date | string): string {
  const date = d instanceof Date ? d : new Date(d);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false,
    day: "numeric", month: "numeric", year: "numeric",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const hh = get("hour") === "24" ? "00" : get("hour");
  return `lúc ${hh}:${get("minute")} ngày ${get("day")} tháng ${get("month")}, ${get("year")}`;
}

/** Embed "Ticket đã đóng" theo bố cục mẫu Tickets v2 (nhãn tiếng Việt):
 *  Ticket ID · Mở bởi · Đóng bởi · Thời gian mở · Người xử lý · Lý do.
 *  Bản log (forLog) thêm dòng Loại ticket. Người đóng là "system"
 *  (automation) → hiện "Hệ thống (tự động)", không mention. */
export function buildTicketClosedEmbed(ticket: any, opts: { forLog?: boolean; guildName?: string | null } = {}) {
  const reason = String(ticket.closeReason || "").trim();
  const closedBySystem = !ticket.closedById || ticket.closedById === "system";
  const fields: any[] = [
    { name: "#️⃣ Ticket ID", value: String(ticket.number), inline: false },
  ];
  if (opts.forLog) fields.push({ name: "🏷️ Loại ticket", value: String(ticket.categoryName || "—"), inline: false });
  fields.push(
    { name: "✅ Mở bởi", value: `<@${ticket.openerId}>`, inline: false },
    { name: "🔒 Đóng bởi", value: closedBySystem ? "Hệ thống (tự động)" : `<@${ticket.closedById}>`, inline: false },
    { name: "🕐 Thời gian mở", value: formatViOpenTime(ticket.createdAt), inline: false },
    { name: "👤 Người xử lý", value: ticket.assigneeId ? `<@${ticket.assigneeId}>` : "Chưa có người nhận", inline: false },
    { name: "❓ Lý do", value: reason || "Không có lý do", inline: false },
  );
  const embed: any = {
    title: "Ticket đã đóng",
    color: 0x57f287,
    fields,
  };
  if (opts.guildName) embed.author = { name: String(opts.guildName).slice(0, 256) };
  if (ticket.closedAt) embed.timestamp = new Date(ticket.closedAt).toISOString();
  return embed;
}

/** Hàng nút dưới DM đóng ticket: nút link "Xem transcript" (nếu có
 *  URL) + hàng đánh giá sao 1–5 (⭐1 ⭐2 đỏ, ⭐3 blurple, ⭐4 ⭐5 xanh
 *  lá). Đã đánh giá (rated != null) → khoá toàn bộ nút sao. Bản log
 *  kênh chỉ gồm nút transcript (stars=false). */
export function buildTicketClosedComponents(ticket: any, opts: { transcriptUrl?: string | null; rated?: number | null; stars?: boolean } = {}) {
  const rows: any[] = [];
  if (opts.transcriptUrl) {
    rows.push({
      type: 1,
      components: [{ type: 2, style: 5, label: "Xem transcript", url: opts.transcriptUrl, emoji: { name: "📄" } }],
    });
  }
  if (opts.stars !== false) {
    const styleFor = (n: number) => (n <= 2 ? 4 : n === 3 ? 1 : 3); // 4=Danger đỏ, 1=Primary blurple, 3=Success xanh lá
    rows.push({
      type: 1,
      components: [1, 2, 3, 4, 5].map((n) => ({
        type: 2,
        style: styleFor(n),
        label: `⭐ ${n}`,
        custom_id: `tkfb:rate:${ticket.id}:${n}`,
        disabled: opts.rated != null,
      })),
    });
  }
  return rows;
}

/** Nút "Xoá ticket" (xoá hẳn kênh Discord của ticket ĐÃ ĐÓNG, Tín
 *  lệnh 2026-11-29): đóng tay → nút đi trong tin EPHEMERAL trả cho
 *  người vừa đóng (chỉ người đó thấy); auto-close → nút đăng trong
 *  chính kênh đã đóng (sau archive chỉ staff còn thấy kênh). */
export function buildTicketDeleteComponents(ticket: any) {
  return [{
    type: 1,
    components: [{ type: 2, style: 4, label: "Xoá ticket", custom_id: `tk:del:${ticket.id}` }],
  }];
}

/** Nút xác nhận một chạm trong tin ephemeral hiện ra sau khi bấm
 *  "Xoá ticket" — bấm nút này mới xoá thật. */
export function buildTicketDeleteConfirmComponents(ticket: any) {
  return [{
    type: 1,
    components: [{ type: 2, style: 4, label: "Xác nhận xoá", custom_id: `tk:delok:${ticket.id}` }],
  }];
}

/** Lấy lại URL transcript từ components của một message đã gửi (để
 *  dựng lại hàng nút khi khoá sao sau đánh giá mà không cần token). */
export function transcriptUrlFromComponents(components: any[] | null | undefined): string | null {
  for (const row of components || []) {
    const comps = (row as any)?.components || [];
    for (const c of comps) {
      if (c && c.style === 5 && typeof c.url === "string" && c.url.includes("/transcript/")) return c.url;
    }
  }
  return null;
}
