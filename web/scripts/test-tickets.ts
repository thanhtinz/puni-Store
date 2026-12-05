import "./test-bootstrap";
/* Test hệ Ticket Discord (PRD 2026-11-29):
 *  1. Máy trạng thái §3: chuyển hợp lệ/không hợp lệ.
 *  2. Phân quyền §2: resolveTicketRole + các cổng STAFF/ADMIN/MANAGER.
 *  3. Form: parse schema + validate đáp án (bắt buộc/select/maxLength).
 *  4. SLA: OK/WARN/BREACHED/MET/OFF theo ngân sách + warnPercent.
 *  5. Automation due: nhắc 1 lần/đợt im lặng, warn trước auto-close,
 *     auto-close, cờ SLA chống trùng.
 *  6. DB: tạo ticket idempotent (cùng key → 1 ticket), số tăng theo
 *     guild, giới hạn ticket mở, assign/unclaim + event, đóng sai
 *     chuyển đổi bị chặn, feedback unique, tenant scope theo guild.
 *  7. Transcript: escape HTML + lưu/đọc + checksum.
 *  8. Panel payload: select + buttons, custom_id namespace tkp:.
 *  9. (Đã gỡ cùng dashboard ticket 2026-11-29: session dashboard.)
 * 10. Tên channel từ template.
 * 11. Cổng vận hành: công tắc ticket_bot_enabled (mặc định bật) +
 *     suy trạng thái kết nối từ nhịp tim ticket_bot_status_json.
 * 12. Lõi vận hành MỚI (lib/ticket-ops-admin) sau khi chuyển về tab
 *     Bot ticket của dashboard shop: công tắc + kết nối (token chỉ
 *     ghi), publish panel (fetch Discord stub, scope guild).
 * 14. Luồng ĐÓNG mới (mẫu Tickets v2, Tín lệnh 2026-11-29): định dạng
 *     giờ Việt, embed tóm tắt đóng + fallback, hàng nút transcript/sao
 *     (màu theo sao, khoá khi đã đánh giá), kênh log từ config guild,
 *     closedBy ghi vào record, recordFeedbackOnce chỉ ghi 1 lần,
 *     token transcript (chỉ lưu hash, đọc đúng/sai token), và
 *     closeTicketFlow trọn gói với client Discord giả: đóng tay có lý
 *     do + auto-close đều gửi DM cho người mở và log vào kênh cấu
 *     hình, link trong DM mở được transcript thật.
 * 15. Nút XOÁ TICKET sau khi đóng (Tín lệnh 2026-11-29): payload nút
 *     Xoá/Xác nhận xoá, predicate canDeleteTicketChannel, đóng tay
 *     KHÔNG đăng nút trong kênh (nút đi ephemeral ở tầng handler),
 *     auto-close ĐĂNG nút trong kênh đã đóng, deleteTicketChannelFlow
 *     trọn gói với client giả: xoá kênh + record giữ nguyên với
 *     deletedAt/deletedById + audit, transcript vẫn mở được sau xoá,
 *     xoá lần 2 bị chặn, mở lại rồi bấm nút cũ bị chặn.
 * Chạy: npx tsx scripts/test-tickets.ts (cần DB test đã push). */
process.env.TICKET_TRANSCRIPT_DIR = "/tmp/test-ticket-transcripts";
import { prisma } from "../src/lib/db";
import {
  canTransition, resolveTicketRole, canHandleTicket, canManageConfig, canViewAudit,
  parseFormSchema, validateFormAnswers, slaState, automationDue, effectivePolicy,
  getOrCreateGuildConfig, createTicketRecord, assignTicket, unclaimTicket,
  setTicketStatus, recordFeedback, recordFeedbackOnce, closeLogChannelOf, getTicketScoped, listTickets, renderChannelName,
  buildOpenPing, attachTicketChannel, canDeleteTicketChannel,
} from "../src/lib/tickets";
import { buildTranscriptHtml, saveTranscript, readTranscriptByToken, transcriptTokenHash, escapeHtml } from "../src/lib/ticket-transcript";
import { buildPanelPayload, buildPanelPayloadV2, MESSAGE_FLAG_COMPONENTS_V2, TICKET_BOT_PERMISSION_BITS, buildTicketClosedEmbed, buildTicketClosedComponents, transcriptUrlFromComponents, formatViOpenTime, buildTicketDeleteComponents, buildTicketDeleteConfirmComponents, panelEmojiObject, publishPanel } from "../src/lib/ticket-discord";
import { closeTicketFlow, deleteTicketChannelFlow, handleModal } from "../bot/ticket-bot";
import { ticketBotEnabled, ticketBotConnection, parseTicketBotHeartbeat } from "../src/lib/ticket-ops";
import { getSettings } from "../src/lib/settings";
import {
  setTicketBotEnabled, saveTicketBotConnection, publishTicketPanel,
} from "../src/lib/ticket-ops-admin";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const G = "999000111222333444";
const G2 = "999000111222333555";

async function main() {
  /* 1. Máy trạng thái */
  check("1a OPEN->IN_PROGRESS", canTransition("OPEN", "IN_PROGRESS"));
  check("1b OPEN->RESOLVED sai", !canTransition("OPEN", "RESOLVED"));
  check("1c CLOSED->REOPENED", canTransition("CLOSED", "REOPENED"));
  check("1d CANCELLED terminal", !canTransition("CANCELLED", "OPEN"));
  check("1e RESOLVED->CLOSED", canTransition("RESOLVED", "CLOSED"));
  check("1f WAITING_CUSTOMER->IN_PROGRESS", canTransition("WAITING_CUSTOMER", "IN_PROGRESS"));

  /* 2. Phân quyền */
  const base = { adminRoleIds: ["10"], managerRoleIds: ["20"], staffRoleIds: ["30"] };
  check("2a owner", resolveTicketRole({ isGuildOwner: true, memberRoleIds: [], ...base }) === "OWNER");
  check("2b admin", resolveTicketRole({ isGuildOwner: false, memberRoleIds: ["10"], ...base }) === "ADMIN");
  check("2c manager", resolveTicketRole({ isGuildOwner: false, memberRoleIds: ["20"], ...base }) === "MANAGER");
  check("2d staff", resolveTicketRole({ isGuildOwner: false, memberRoleIds: ["30"], ...base }) === "STAFF");
  check("2e member", resolveTicketRole({ isGuildOwner: false, memberRoleIds: ["99"], ...base }) === "MEMBER");
  check("2f staff xử lý được, member không", canHandleTicket("STAFF") && !canHandleTicket("MEMBER"));
  check("2g config cần ADMIN", canManageConfig("ADMIN") && !canManageConfig("MANAGER"));
  check("2h audit cần MANAGER", canViewAudit("MANAGER") && !canViewAudit("STAFF"));

  /* 3. Form */
  const fields = parseFormSchema(JSON.stringify([
    { key: "game", label: "Game", type: "TEXT", required: true, maxLength: 10 },
    { key: "kind", label: "Loại", type: "SELECT", required: true, options: ["A", "B"] },
    { key: "note", label: "Ghi chú", type: "PARAGRAPH", required: false },
  ]));
  check("3a parse 3 trường", fields.length === 3);
  check("3b thiếu bắt buộc", !!validateFormAnswers(fields, { kind: "A" }));
  check("3c select sai giá trị", !!validateFormAnswers(fields, { game: "x", kind: "C" }));
  check("3d vượt maxLength", !!validateFormAnswers(fields, { game: "12345678901", kind: "A" }));
  check("3e hợp lệ", validateFormAnswers(fields, { game: "abc", kind: "B" }) === null);
  check("3f schema rác -> rỗng", parseFormSchema("not-json").length === 0);

  /* 4. SLA */
  const policy = effectivePolicy({ slaFirstResponseMinutes: 100, slaResolutionMinutes: 200, slaWarnPercent: 80, reminderMinutes: 0, autoCloseMinutes: 0, autoCloseWarnMinutes: 0, autoAssignEnabled: false, feedbackEnabled: true }, null);
  const t0 = new Date("2026-01-01T00:00:00Z");
  const mk = (over: any) => ({ createdAt: t0, firstResponseAt: null, resolvedAt: null, closedAt: null, status: "OPEN", ...over });
  check("4a first OK", slaState(mk({}), policy, new Date(t0.getTime() + 50 * 60000)).first.state === "OK");
  check("4b first WARN ở 85%", slaState(mk({}), policy, new Date(t0.getTime() + 85 * 60000)).first.state === "WARN");
  check("4c first BREACHED", slaState(mk({}), policy, new Date(t0.getTime() + 101 * 60000)).first.state === "BREACHED");
  check("4d first MET khi trả lời trong hạn", slaState(mk({ firstResponseAt: new Date(t0.getTime() + 10 * 60000) }), policy, new Date(t0.getTime() + 500 * 60000)).first.state === "MET");
  check("4e ngân sách 0 -> OFF", slaState(mk({}), effectivePolicy({ slaFirstResponseMinutes: 0, slaResolutionMinutes: 0 }, null), new Date()).first.state === "OFF");

  /* 5. Automation due */
  const apol = effectivePolicy({ reminderMinutes: 60, autoCloseMinutes: 180, autoCloseWarnMinutes: 30, slaFirstResponseMinutes: 0, slaResolutionMinutes: 0, feedbackEnabled: true }, null);
  const idle = (mins: number, over: any = {}) => ({
    status: "OPEN", createdAt: new Date(Date.now() - mins * 60000), lastActivityAt: new Date(Date.now() - mins * 60000),
    reminderSentAt: null, autoCloseWarnedAt: null, slaFirstWarnedAt: null, slaFirstBreachedAt: null, slaResWarnedAt: null, slaResBreachedAt: null,
    firstResponseAt: null, resolvedAt: null, closedAt: null, ...over,
  });
  check("5a chưa tới hạn nhắc", automationDue(idle(30), apol).reminder === false);
  check("5b tới hạn nhắc", automationDue(idle(61), apol).reminder === true);
  check("5c đã nhắc trong đợt im lặng này thì không nhắc lại",
    automationDue(idle(61, { reminderSentAt: new Date(Date.now() - 30 * 60000) }), apol).reminder === false);
  check("5d warn trước auto-close", automationDue(idle(151), apol).autoCloseWarn === true);
  check("5e auto-close tới hạn", automationDue(idle(181), apol).autoClose === true);
  check("5f ticket CLOSED không automation", automationDue(idle(999, { status: "CLOSED" }), apol).autoClose === false);

  /* 6. DB */
  await prisma.discordTicketEvent.deleteMany({ where: { guildId: { in: [G, G2] } } });
  await prisma.discordTicket.deleteMany({ where: { guildId: { in: [G, G2] } } });
  await prisma.discordTicketCategory.deleteMany({ where: { guildId: { in: [G, G2] } } });
  await prisma.discordTicketCounter.deleteMany({ where: { guildId: { in: [G, G2] } } });
  await getOrCreateGuildConfig(G);
  const cat = await prisma.discordTicketCategory.create({
    data: { guildId: G, name: "Hỗ trợ chung", maxOpenPerUser: 1, defaultPriority: "NORMAL" },
  });
  const r1 = await createTicketRecord({ guildId: G, category: cat, openerId: "111", openerName: "khach1", idempotencyKey: "ix:test-1" });
  check("6a tạo ticket đầu", r1.created === true && r1.ticket.number === 1);
  const r2 = await createTicketRecord({ guildId: G, category: cat, openerId: "111", openerName: "khach1", idempotencyKey: "ix:test-1" });
  check("6b idempotent: cùng key -> cùng ticket, không tạo mới", r2.created === false && r2.ticket.id === r1.ticket.id);
  const countAfter = await prisma.discordTicket.count({ where: { guildId: G } });
  check("6c DB chỉ có 1 ticket", countAfter === 1);
  const r3 = await createTicketRecord({ guildId: G, category: cat, openerId: "111", openerName: "khach1", idempotencyKey: "ix:test-2" });
  check("6d giới hạn 1 ticket mở/người", !!r3.limitError);
  const r4 = await createTicketRecord({ guildId: G, category: cat, openerId: "222", openerName: "khach2", idempotencyKey: "ix:test-3" });
  check("6e người khác tạo được, số tăng", r4.created === true && r4.ticket.number === 2);
  const assigned = await assignTicket(r1.ticket, { id: "900", name: "staffA" }, "CLAIM", "900");
  check("6f claim -> IN_PROGRESS + assignee", assigned.status === "IN_PROGRESS" && assigned.assigneeId === "900");
  const un = await unclaimTicket(assigned, "900");
  check("6g unclaim xoá assignee", un.assigneeId === null);
  let threw = false;
  try { await setTicketStatus(r4.ticket, "RESOLVED", { id: "900" }); } catch { threw = true; }
  check("6h OPEN->RESOLVED bị chặn ở service", threw);
  const closed = await setTicketStatus(un, "CLOSED", { id: "900" }, "xong");
  check("6i IN_PROGRESS->CLOSED hợp lệ + closeReason", closed.status === "CLOSED" && closed.closeReason === "xong", closed.status);
  const fb1 = await recordFeedback(closed, 5, "tốt");
  const fb2 = await recordFeedback(closed, 4, "đổi ý");
  check("6j feedback unique/ticket (upsert)", fb1.id === fb2.id && fb2.rating === 4);
  const fbCount = await prisma.discordTicketFeedback.count({ where: { ticketId: closed.id } });
  check("6k DB đúng 1 feedback", fbCount === 1);
  check("6l tenant scope: guild khác không thấy ticket", (await getTicketScoped(G2, r1.ticket.id)) === null);
  const scoped = await listTickets(G2, {});
  check("6m listTickets guild khác rỗng", scoped.total === 0);
  const events = await prisma.discordTicketEvent.count({ where: { guildId: G, ticketId: r1.ticket.id } });
  check("6n audit events đã ghi (claim/unclaim/close/feedback)", events >= 4, events);

  /* 7. Transcript */
  check("7a escapeHtml", escapeHtml(`<b>"x"</b>`) === "&lt;b&gt;&quot;x&quot;&lt;/b&gt;");
  const html = buildTranscriptHtml(closed, [{ id: "1", authorName: "a<b", authorId: "1", isBot: false, content: "xin chào <script>alert(1)</script>", createdAt: new Date() }]);
  check("7b HTML không chứa script sống", !html.includes("<script>alert(1)</script>") && html.includes("&lt;script&gt;"));
  const row = await saveTranscript(closed, [{ id: "1", authorName: "a", authorId: "1", isBot: false, content: "hi", createdAt: new Date() }], 365);
  const back = await readTranscriptByToken(row.accessToken);
  check("7c lưu/đọc transcript qua token + checksum", !!back && back.html.includes("hi") && back.row.checksum === row.checksum);

  /* 8. Panel payload */
  const panel = { id: 7, title: "Hỗ trợ", description: "Chọn mục", color: 3696332, footer: "Puni", mode: "SELECT" };
  const cats = [{ id: 3, name: "Mua hàng", emoji: null, description: "Hỏi về đơn" }, { id: 4, name: "Kỹ thuật", emoji: null, description: null }];
  const p1 = buildPanelPayload(panel, cats);
  check("8a select custom_id namespace tkp", p1.components[0].components[0].custom_id === "tkp:open:7");
  check("8b select options đủ", p1.components[0].components[0].options.length === 2);
  const p2 = buildPanelPayload({ ...panel, mode: "BUTTONS" }, cats);
  check("8c buttons custom_id mang category", p2.components[0].components[0].custom_id === "tkp:open:7:3");
  check("8d permission bits > 0", BigInt(TICKET_BOT_PERMISSION_BITS) > BigInt(0));
  const catsEmo = [
    { id: 3, name: "Mua hàng", emoji: "muahang:1573586806744555582", description: null },
    { id: 4, name: "Kỹ thuật", emoji: "🎫", description: null },
  ];
  const p3 = buildPanelPayload({ ...panel, mode: "BUTTONS" }, catsEmo);
  const b0 = p3.components[0].components[0];
  const b1 = p3.components[0].components[1];
  check("8e nút custom emoji có cả id+name", b0.emoji?.id === "1573586806744555582" && b0.emoji?.name === "muahang", b0.emoji);
  check("8f nút emoji unicode chỉ có name", b1.emoji?.name === "🎫" && b1.emoji?.id === undefined, b1.emoji);
  const p4 = buildPanelPayload(panel, catsEmo);
  check("8g select option custom emoji có id+name", p4.components[0].components[0].options[0].emoji?.id === "1573586806744555582");
  const p5 = buildPanelPayload({ ...panel, mode: "BUTTONS", imageFile: "puni-ticket-banner.jpg" }, cats);
  check("8h embed có image attachment khi panel có ảnh", p5.embeds[0].image?.url === "attachment://puni-ticket-banner.jpg", p5.embeds[0].image);
  check("8i không image khi panel không có ảnh", buildPanelPayload(panel, cats).embeds[0].image === undefined);
  const p6 = buildPanelPayload({ ...panel, mode: "BUTTONS" }, [{ id: 9, name: "Hỗ trợ khác", buttonLabel: "Hỗ trợ", emoji: null, description: null }]);
  check("8j nhãn nút dùng buttonLabel khi có, fallback tên category", p6.components[0].components[0].label === "Hỗ trợ", p6.components[0].components[0]);

  /* 8k. Panel layout V2 (Components V2 — Tín duyệt 2026-11-29):
   *  nút nằm TRONG container, custom_id + style + emoji giữ nguyên
   *  như layout EMBED để handler bot xử lý không đổi. */
  const panelV2 = { id: 2, title: "Ticket hỗ trợ", description: "Vui lòng chọn…", color: 5814783, footer: "Puni Ticket được phát triển và vận hành bởi Puni Store", mode: "BUTTONS", layout: "V2", imageFile: "puni-ticket-banner.jpg" };
  const catsV2 = [
    { id: 2, name: "Mua hàng", emoji: "muahang:1573586806744555582", description: null },
    { id: 3, name: "Bảo hành", emoji: "baohanh:1573586882149884004", description: null },
    { id: 4, name: "Hỗ trợ khác", buttonLabel: "Hỗ trợ", emoji: "hotro:1573586979906387989", description: null },
  ];
  const v2: any = buildPanelPayload(panelV2, catsV2);
  check("8k1 V2 flags IsComponentsV2", v2.flags === MESSAGE_FLAG_COMPONENTS_V2 && v2.flags === 32768, v2.flags);
  check("8k2 V2 không embed, content rỗng", Array.isArray(v2.embeds) && v2.embeds.length === 0 && v2.content === "");
  const cont = v2.components[0];
  check("8k3 container type 17 + accent = màu panel", cont?.type === 17 && cont?.accent_color === 5814783, cont);
  const kinds = (cont?.components || []).map((c: any) => c.type);
  check("8k4 thứ tự con: gallery→text→separator→row→footer text", JSON.stringify(kinds) === JSON.stringify([12, 10, 14, 1, 10]), kinds);
  check("8k5 gallery trỏ attachment banner", cont.components[0].items?.[0]?.media?.url === "attachment://puni-ticket-banner.jpg", cont.components[0]);
  check("8k6 thân = heading + description nguyên văn", cont.components[1].content === "# Ticket hỗ trợ\n\nVui lòng chọn…", cont.components[1].content);
  const v2btns = cont.components[3].components;
  check("8k7 3 nút custom_id giữ nguyên tkp:open:2:<cat>", v2btns.map((b: any) => b.custom_id).join(",") === "tkp:open:2:2,tkp:open:2:3,tkp:open:2:4", v2btns.map((b: any) => b.custom_id));
  check("8k8 nút style Secondary (2) + nhãn + emoji như bản embed", v2btns.every((b: any) => b.style === 2) && v2btns[0].label === "Mua hàng" && v2btns[2].label === "Hỗ trợ" && v2btns[0].emoji?.id === "1573586806744555582" && v2btns[0].emoji?.name === "muahang", v2btns);
  check("8k9 footer thành subtext trong container", cont.components[4].content === "-# Puni Ticket được phát triển và vận hành bởi Puni Store", cont.components[4]);
  check("8k10 khoá mention (allowed_mentions parse rỗng)", JSON.stringify(v2.allowed_mentions) === JSON.stringify({ parse: [] }), v2.allowed_mentions);
  const v2NoImg: any = buildPanelPayload({ ...panelV2, imageFile: null }, catsV2);
  check("8k11 V2 không ảnh -> không gallery", (v2NoImg.components[0].components || [])[0]?.type === 10, v2NoImg.components[0].components?.map((c: any) => c.type));
  check("8k12 buildPanelPayload nhánh layout V2 = buildPanelPayloadV2", JSON.stringify(buildPanelPayloadV2(panelV2, catsV2)) === JSON.stringify(v2));
  check("8k13 layout EMBED/mặc định giữ payload embed cũ", buildPanelPayload(panel, cats).embeds?.length === 1 && buildPanelPayload({ ...panelV2, layout: "EMBED" }, catsV2).embeds?.length === 1);

  /* 8m. Dòng kẻ "━" dạng CHỮ trong description (mẫu Discohook) ở
   *  layout V2 phải thành Separator component thật — giống hệt
   *  separator phía dưới (Tín bắt lỗi qua ảnh 2026-11-29). Mô
   *  phỏng đúng description panel production: dòng "━" ngay sau
   *  tiêu đề, thân có 3 mục blockquote + dòng "» ...". */
  const RULE = "━".repeat(30);
  const descRule = `${RULE}\nVui lòng chọn ticket đúng với nhu cầu của bạn:\n\n> Bấm vào <:muahang:1573586806744555582> ➜ để được <@&1505406310311657624> tư vấn và hỗ trợ mua hàng.\n\n» Các trường hợp mà <@&1505406310311657624> không giải quyết được thì <@&1505406211636592780> sẽ can thiệp và giải quyết thay!\n`;
  const v2r: any = buildPanelPayload({ ...panelV2, description: descRule }, catsV2);
  const contR = v2r.components[0];
  const kindsR = (contR?.components || []).map((c: any) => c.type);
  check("8m1 thân tách 2 TextDisplay + Separator tại vị trí dòng kẻ", JSON.stringify(kindsR) === JSON.stringify([12, 10, 14, 10, 14, 1, 10]), kindsR);
  const sepsR = (contR?.components || []).filter((c: any) => c.type === 14);
  check("8m2 đúng 2 Separator, cấu hình y hệt nhau (giống separator dưới)", sepsR.length === 2 && JSON.stringify(sepsR[0]) === JSON.stringify({ type: 14, divider: true, spacing: 1 }) && JSON.stringify(sepsR[0]) === JSON.stringify(sepsR[1]), sepsR);
  const textsR = (contR?.components || []).filter((c: any) => c.type === 10).map((c: any) => c.content);
  check("8m3 không TextDisplay nào còn dòng kẻ chữ ━", textsR.every((t: string) => !t.includes("━")), textsR);
  check("8m4 TextDisplay đầu chỉ còn tiêu đề", textsR[0] === "# Ticket hỗ trợ", textsR[0]);
  check("8m5 TextDisplay thân giữ nguyên phần sau dòng kẻ", textsR[1].startsWith("Vui lòng chọn ticket đúng với nhu cầu của bạn:") && textsR[1].includes("can thiệp và giải quyết thay!"), textsR[1]);
  check("8m6 nút + footer không đổi khi thân tách", contR.components[5].components.map((b: any) => b.custom_id).join(",") === "tkp:open:2:2,tkp:open:2:3,tkp:open:2:4" && contR.components[6].content === "-# Puni Ticket được phát triển và vận hành bởi Puni Store", contR.components.map((c: any) => c.type));
  const v2rEmbed: any = buildPanelPayload({ ...panelV2, layout: "EMBED", description: descRule }, catsV2);
  check("8m7 layout EMBED giữ nguyên dòng kẻ chữ trong description", v2rEmbed.embeds[0].description.includes(RULE), v2rEmbed.embeds[0].description);

  /* 9. (ĐÃ GỠ 2026-11-29 cùng dashboard ticket: session/OAuth của
   *  ticket.bntshop.com và lib ticket-dash không còn tồn tại —
   *  vận hành ticket đã chuyển về dashboard shop.) */

  /* 10. Tên channel */
  check("10a render template", renderChannelName("ticket-{number}", { number: 5, opener: "A B", category: "X" }) === "ticket-0005");
  check("10b slug opener", renderChannelName("{opener}-{number}", { number: 12, opener: "Nguyễn Văn A", category: "X" }).startsWith("nguyen-van-a-0012"));

  /* 11. Cổng vận hành bot ticket (trang Vận hành bot): công tắc
   *  ticket_bot_enabled + suy trạng thái kết nối từ nhịp tim. */
  const nowMs = Date.now();
  const hb = (atMs: number) => JSON.stringify({ botTag: "Puni Ticket#2373", username: "Puni Ticket", at: new Date(atMs).toISOString() });
  check("11a chưa set công tắc = BẬT", ticketBotEnabled({}) === true);
  check("11b công tắc '1' = BẬT", ticketBotEnabled({ ticket_bot_enabled: "1" }) === true);
  check("11c công tắc '0' = TẮT", ticketBotEnabled({ ticket_bot_enabled: "0" }) === false);
  check("11d giá trị lạ = BẬT (chỉ '0' mới tắt)", ticketBotEnabled({ ticket_bot_enabled: "off" }) === true);
  check("11e chưa token -> UNCONFIGURED", ticketBotConnection({}, nowMs).state === "UNCONFIGURED");
  check("11f token + nhịp tươi -> ONLINE", ticketBotConnection({ ticket_bot_token: "x", ticket_bot_status_json: hb(nowMs - 30_000) }, nowMs).state === "ONLINE");
  check("11g token + nhịp cũ 10' -> OFFLINE", ticketBotConnection({ ticket_bot_token: "x", ticket_bot_status_json: hb(nowMs - 10 * 60000) }, nowMs).state === "OFFLINE");
  check("11h token + không nhịp -> OFFLINE", ticketBotConnection({ ticket_bot_token: "x" }, nowMs).state === "OFFLINE");
  check("11i tắt công tắc thắng cả nhịp tươi -> DISABLED", ticketBotConnection({ ticket_bot_enabled: "0", ticket_bot_token: "x", ticket_bot_status_json: hb(nowMs - 1000) }, nowMs).state === "DISABLED");
  check("11j json nhịp hỏng + có token -> OFFLINE", ticketBotConnection({ ticket_bot_token: "x", ticket_bot_status_json: "{hong" }, nowMs).state === "OFFLINE");
  check("11k parse nhịp: botTag + at", (() => { const h = parseTicketBotHeartbeat({ ticket_bot_status_json: hb(nowMs - 5000) }); return !!h && h.botTag === "Puni Ticket#2373" && h.at === nowMs - 5000; })());

  /* 12. Vận hành bot ticket qua lõi MỚI (lib/ticket-ops-admin) —
   * nhà hiện tại là tab "Bot ticket" của trang Vận hành bot bên
   * dashboard shop (chuyển từ dashboard ticket riêng 2026-11-29).
   * Action web chỉ là vỏ mỏng quanh các hàm này. */
  const actor = { discordId: "424242", username: "ops-tester" };
  // 12e-f: công tắc + kết nối (ghi vào DB test rồi khôi phục ngay).
  await setTicketBotEnabled(G, actor, false);
  const sOff = await getSettings();
  check("12e tắt công tắc -> setting 0 + ticketBotEnabled false", sOff.ticket_bot_enabled === "0" && ticketBotEnabled(sOff) === false, sOff.ticket_bot_enabled);
  const connRes = await saveTicketBotConnection(G, actor, { token: "", appId: "app 1576 4715" });
  const sConn = await getSettings();
  check("12f lưu kết nối: token rỗng = giữ nguyên (tokenUpdated false), appId lọc còn số",
    connRes.tokenUpdated === false && connRes.appIdUpdated === true && sConn.ticket_bot_app_id === "15764715", { connRes, appId: sConn.ticket_bot_app_id });
  const connRes2 = await saveTicketBotConnection(G, actor, { token: "fake-token-for-test", appId: "" });
  const sConn2 = await getSettings();
  check("12g lưu token mới: tokenUpdated true + đọc lại qua getSettings khớp (đã giải mã)",
    connRes2.tokenUpdated === true && sConn2.ticket_bot_token === "fake-token-for-test");
  // 12h-j: đăng panel với fetch Discord bị stub.
  const opsCat = await prisma.discordTicketCategory.create({
    data: { guildId: G, name: "Ops Cat", enabled: true },
  });
  const opsPanel = await prisma.discordTicketPanel.create({
    data: {
      guildId: G, name: "Ops Panel", channelId: "777000111222333", title: "Hỗ trợ", description: "d",
      color: 0x3866cc, mode: "SELECT", categoryIds: JSON.stringify([opsCat.id]), status: "DRAFT",
    },
  });
  const realFetch = globalThis.fetch;
  let postedUrl = "";
  globalThis.fetch = (async (url: any, init: any) => {
    postedUrl = String(url);
    return new Response(JSON.stringify({ id: "888000111222333" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as any;
  try {
    await publishTicketPanel(G, actor, opsPanel.id);
  } finally { globalThis.fetch = realFetch; }
  const published = await prisma.discordTicketPanel.findUnique({ where: { id: opsPanel.id } });
  check("12h publish: POST đúng kênh + lưu messageId/status PUBLISHED",
    postedUrl.endsWith("/channels/777000111222333/messages") && published?.messageId === "888000111222333" && published?.status === "PUBLISHED",
    { postedUrl, published });
  const emptyPanel = await prisma.discordTicketPanel.create({
    data: { guildId: G, name: "Empty Panel", channelId: "777000111222333", title: "t", description: "", color: 1, mode: "SELECT", categoryIds: "[]", status: "DRAFT" },
  });
  let threwP = "";
  try { await publishTicketPanel(G, actor, emptyPanel.id); } catch (e: any) { threwP = String(e?.message || e); }
  check("12i publish panel không category đang bật -> lỗi rõ", threwP.includes("chưa có category"), threwP);
  let threwG = "";
  try { await publishTicketPanel(G2, actor, opsPanel.id); } catch (e: any) { threwG = String(e?.message || e); }
  check("12j publish panel của guild khác -> Không tìm thấy panel", threwG.includes("Không tìm thấy panel"), threwG);
  // Khôi phục settings đã đụng trong DB test + dọn dữ kiện mục 12.
  await saveTicketBotConnection(G, actor, { token: "", appId: "" });
  await setTicketBotEnabled(G, actor, true);
  await prisma.setting.updateMany({ where: { key: { in: ["ticket_bot_token", "ticket_bot_app_id"] } }, data: { value: "" } });
  await prisma.discordTicketPanel.deleteMany({ where: { id: { in: [opsPanel.id, emptyPanel.id] } } });
  await prisma.discordTicketCategory.deleteMany({ where: { id: opsCat.id } });
  /* 13. Tin ping mở ticket (openMessage theo category) */
  check("13a chưa cấu hình -> null", buildOpenPing(null) === null && buildOpenPing({}) === null && buildOpenPing({ openMessage: "  " }) === null);
  const ping1 = buildOpenPing({ openMessage: "<@&1505406310311657624> ra bán hàng cho khách nè!" });
  check("13b trích đúng role id + giữ nguyên văn", !!ping1 && ping1.roleIds.length === 1 && ping1.roleIds[0] === "1505406310311657624" && ping1.content === "<@&1505406310311657624> ra bán hàng cho khách nè!", ping1);
  const ping2 = buildOpenPing({ openMessage: "<@&11111> <@&11111> <@22222> alo" });
  check("13c role trùng khử trùng, mention user không lọt roleIds", !!ping2 && ping2.roleIds.length === 1 && ping2.roleIds[0] === "11111", ping2);

  /* 14. Luồng đóng ticket mới (mẫu Tickets v2) */
  const openAt = new Date("2026-11-19T07:08:00.000Z"); // 14:08 giờ VN
  check("14a formatViOpenTime", formatViOpenTime(openAt) === "lúc 14:08 ngày 19 tháng 11, 2026", formatViOpenTime(openAt));
  const sample = { id: 99, number: 1800, categoryName: "Mua hàng", openerId: "111", closedById: "222", assigneeId: "333", closeReason: "Đã xử lý xong", createdAt: openAt, closedAt: new Date("2026-11-23T09:42:00.000Z") };
  const emb = buildTicketClosedEmbed(sample, {});
  const fmap = Object.fromEntries((emb.fields as any[]).map((f) => [f.name, f.value]));
  check("14b embed đóng: đủ 6 mục đúng mẫu", emb.title === "Ticket đã đóng"
    && fmap["#️⃣ Ticket ID"] === "1800" && fmap["✅ Mở bởi"] === "<@111>" && fmap["🔒 Đóng bởi"] === "<@222>"
    && fmap["🕐 Thời gian mở"] === "lúc 14:08 ngày 19 tháng 11, 2026" && fmap["👤 Người xử lý"] === "<@333>"
    && fmap["❓ Lý do"] === "Đã xử lý xong", fmap);
  const emb2 = buildTicketClosedEmbed({ ...sample, assigneeId: null, closeReason: null, closedById: "system" }, {});
  const fmap2 = Object.fromEntries((emb2.fields as any[]).map((f) => [f.name, f.value]));
  check("14c fallback: chưa ai nhận / không lý do / hệ thống đóng", fmap2["👤 Người xử lý"] === "Chưa có người nhận" && fmap2["❓ Lý do"] === "Không có lý do" && fmap2["🔒 Đóng bởi"] === "Hệ thống (tự động)", fmap2);
  const embLog = buildTicketClosedEmbed(sample, { forLog: true });
  check("14d bản log có thêm Loại ticket", (embLog.fields as any[]).some((f) => f.name === "🏷️ Loại ticket" && f.value === "Mua hàng"));
  const comps = buildTicketClosedComponents(sample, { transcriptUrl: "https://bntshop.com/transcript/TOK", rated: null });
  const starRow = comps[1].components;
  check("14e nút sao: style đỏ/đỏ/blurple/xanh/xanh + nhãn + custom_id", comps.length === 2
    && comps[0].components[0].style === 5 && comps[0].components[0].label === "Xem transcript" && comps[0].components[0].url === "https://bntshop.com/transcript/TOK"
    && starRow.map((b: any) => b.style).join(",") === "4,4,1,3,3"
    && starRow.map((b: any) => b.label).join(",") === "⭐ 1,⭐ 2,⭐ 3,⭐ 4,⭐ 5"
    && starRow[2].custom_id === "tkfb:rate:99:3" && starRow.every((b: any) => !b.disabled), comps);
  const compsRated = buildTicketClosedComponents(sample, { transcriptUrl: "https://bntshop.com/transcript/TOK", rated: 4 });
  check("14f đã đánh giá -> khoá hết nút sao", compsRated[1].components.every((b: any) => b.disabled === true));
  const compsLog = buildTicketClosedComponents(sample, { transcriptUrl: "https://bntshop.com/transcript/TOK", stars: false });
  check("14g bản log chỉ có nút transcript, không sao", compsLog.length === 1 && compsLog[0].components[0].style === 5);
  check("14h lấy lại URL transcript từ components", transcriptUrlFromComponents(comps) === "https://bntshop.com/transcript/TOK");
  check("14i closeLogChannelOf đọc từ config guild", closeLogChannelOf({ closeLogChannelId: "1505414059628171315" }) === "1505414059628171315"
    && closeLogChannelOf({}) === null && closeLogChannelOf({ closeLogChannelId: "abc" }) === null && closeLogChannelOf(null) === null);
  const gCfg = await getOrCreateGuildConfig(G);
  check("14j config guild có closeLogChannelId khởi tạo = kênh Tín cho", gCfg.closeLogChannelId === "1505414059628171315", gCfg.closeLogChannelId);
  check("14k đóng ghi closedById vào record", (closed as any).closedById === "900", (closed as any).closedById);
  const reopened = await setTicketStatus(closed, "REOPENED", { id: "900" });
  check("14l mở lại xoá closedBy + closeReason", reopened.closedById === null && reopened.closeReason === null);
  const rFb = await createTicketRecord({ guildId: G, category: cat, openerId: "777", openerName: "khachFb", idempotencyKey: "ix:test-14m" });
  const once1 = await recordFeedbackOnce(rFb.ticket, 5);
  const once2 = await recordFeedbackOnce(rFb.ticket, 1);
  check("14m recordFeedbackOnce: lần 2 không ghi đè", once1.created === true && once2.created === false && once2.feedback.rating === 5);
  const trow = await saveTranscript(reopened, [{ id: "1", authorName: "a", authorId: "1", isBot: false, content: "token test", createdAt: new Date() }], 365);
  check("14n saveTranscript trả accessToken + chỉ lưu hash", typeof (trow as any).accessToken === "string" && (trow as any).accessToken.length >= 32
    && trow.tokenHash === transcriptTokenHash((trow as any).accessToken) && trow.tokenHash !== (trow as any).accessToken, trow.tokenHash);
  const byTok = await readTranscriptByToken((trow as any).accessToken);
  check("14o đọc transcript bằng token đúng", !!byTok && byTok.html.includes("token test"));
  check("14p token sai -> null (route 404)", (await readTranscriptByToken("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")) === null
    && (await readTranscriptByToken("ngan")) === null && (await readTranscriptByToken((trow as any).accessToken + "x")) === null);

  /* 14q–14s. closeTicketFlow trọn gói với client Discord giả. */
  function fakeClient(capture: { dm: any[]; log: any[] }, channelId: string) {
    const ticketChannel: any = {
      id: channelId,
      messages: { fetch: async () => ({ size: 0, values: () => [] as any[], last: () => undefined }) },
      permissionOverwrites: { cache: new Map(), set: async () => {} },
      setName: async () => {}, setParent: async () => {},
    };
    return {
      channels: {
        fetch: async (id: string) => {
          if (id === channelId) return ticketChannel;
          if (id === "1505414059628171315") return { id, send: async (p: any) => { capture.log.push(p); } };
          return null;
        },
      },
      users: { fetch: async (id: string) => ({ id, send: async (p: any) => { capture.dm.push(p); } }) },
      guilds: { fetch: async () => ({ name: "Guild Test" }) },
    } as any;
  }
  const catRow = await prisma.discordTicketCategory.findFirst({ where: { guildId: G } });
  const capA: { dm: any[]; log: any[] } = { dm: [], log: [] };
  const rc = await createTicketRecord({ guildId: G, category: catRow, openerId: "424242", openerName: "khachC", idempotencyKey: "ix:test-14a" });
  await attachTicketChannel(rc.ticket.id, "chan-test-14a");
  const closedFlow = await closeTicketFlow(fakeClient(capA, "chan-test-14a"), { ...rc.ticket, channelId: "chan-test-14a" }, { id: "900", name: "staffA" }, "Lý do thử nghiệm");
  const dmEmbed: any = capA.dm[0]?.embeds?.[0]?.toJSON ? capA.dm[0].embeds[0].toJSON() : capA.dm[0]?.embeds?.[0];
  const dmComps: any[] = (capA.dm[0]?.components || []).map((r: any) => r.toJSON ? r.toJSON() : r);
  const dmUrl = transcriptUrlFromComponents(dmComps);
  const dmFields = Object.fromEntries(((dmEmbed?.fields || []) as any[]).map((f) => [f.name, f.value]));
  check("14q đóng tay: record CLOSED + lý do + người đóng", closedFlow.status === "CLOSED" && closedFlow.closeReason === "Lý do thử nghiệm" && closedFlow.closedById === "900", closedFlow.status);
  check("14r đóng tay: DM đủ tóm tắt + nút transcript mở được + hàng sao", capA.dm.length === 1 && dmEmbed?.title === "Ticket đã đóng"
    && dmFields["❓ Lý do"] === "Lý do thử nghiệm" && dmFields["🔒 Đóng bởi"] === "<@900>"
    && !!dmUrl && !!(await readTranscriptByToken(dmUrl.split("/transcript/")[1]))
    && dmComps.length === 2 && dmComps[1].components.length === 5, { dm: capA.dm.length, dmUrl });
  const logEmbed: any = capA.log[0]?.embeds?.[0]?.toJSON ? capA.log[0].embeds[0].toJSON() : capA.log[0]?.embeds?.[0];
  const logComps: any[] = (capA.log[0]?.components || []).map((r: any) => r.toJSON ? r.toJSON() : r);
  check("14s đóng tay: log đăng đúng kênh cấu hình, có Loại ticket + nút transcript, không sao", capA.log.length === 1
    && ((logEmbed?.fields || []) as any[]).some((f) => f.name === "🏷️ Loại ticket")
    && logComps.length === 1 && !!transcriptUrlFromComponents(logComps), { log: capA.log.length });
  const capB: { dm: any[]; log: any[] } = { dm: [], log: [] };
  const rd = await createTicketRecord({ guildId: G, category: catRow, openerId: "535353", openerName: "khachD", idempotencyKey: "ix:test-14b" });
  await attachTicketChannel(rd.ticket.id, "chan-test-14b");
  await closeTicketFlow(fakeClient(capB, "chan-test-14b"), { ...rd.ticket, channelId: "chan-test-14b" }, { id: "system" }, "Tự động đóng do không hoạt động.");
  const dmEmbedB: any = capB.dm[0]?.embeds?.[0]?.toJSON ? capB.dm[0].embeds[0].toJSON() : capB.dm[0]?.embeds?.[0];
  const dmFieldsB = Object.fromEntries(((dmEmbedB?.fields || []) as any[]).map((f) => [f.name, f.value]));
  check("14t auto-close: lý do tự động + Đóng bởi = Hệ thống + vẫn DM & log", dmFieldsB["❓ Lý do"] === "Tự động đóng do không hoạt động."
    && dmFieldsB["🔒 Đóng bởi"] === "Hệ thống (tự động)" && capB.dm.length === 1 && capB.log.length === 1, dmFieldsB);

  /* 15. Nút XOÁ TICKET sau khi đóng */
  const delComps = buildTicketDeleteComponents({ id: 55 });
  check("15a nút Xoá ticket: Danger + nhãn + custom_id tk:del", delComps.length === 1
    && delComps[0].components[0].style === 4 && delComps[0].components[0].label === "Xoá ticket"
    && delComps[0].components[0].custom_id === "tk:del:55", delComps);
  const delOkComps = buildTicketDeleteConfirmComponents({ id: 55 });
  check("15b nút Xác nhận xoá: Danger + nhãn + custom_id tk:delok", delOkComps.length === 1
    && delOkComps[0].components[0].style === 4 && delOkComps[0].components[0].label === "Xác nhận xoá"
    && delOkComps[0].components[0].custom_id === "tk:delok:55", delOkComps);
  check("15c canDeleteTicketChannel: chỉ CLOSED + chưa xoá", canDeleteTicketChannel({ status: "CLOSED", deletedAt: null }) === true
    && canDeleteTicketChannel({ status: "OPEN", deletedAt: null }) === false
    && canDeleteTicketChannel({ status: "REOPENED", deletedAt: null }) === false
    && canDeleteTicketChannel({ status: "CLOSED", deletedAt: new Date() }) === false
    && canDeleteTicketChannel(null) === false);

  /* Client giả cho mục 15: kênh ticket có send + delete để bắt. */
  function fakeClient2(capture: { dm: any[]; log: any[]; channelPosts: any[]; deleted: string[] }, channelId: string) {
    const ticketChannel: any = {
      id: channelId,
      messages: { fetch: async () => ({ size: 0, values: () => [] as any[], last: () => undefined }) },
      permissionOverwrites: { cache: new Map(), set: async () => {} },
      setName: async () => {}, setParent: async () => {},
      send: async (p: any) => { capture.channelPosts.push(p); },
      delete: async () => { capture.deleted.push(channelId); },
    };
    return {
      channels: {
        fetch: async (id: string) => {
          if (id === channelId) return ticketChannel;
          if (id === "1505414059628171315") return { id, send: async (p: any) => { capture.log.push(p); } };
          return null;
        },
      },
      users: { fetch: async (id: string) => ({ id, send: async (p: any) => { capture.dm.push(p); } }) },
      guilds: { fetch: async () => ({ name: "Guild Test" }) },
    } as any;
  }
  const newCap = () => ({ dm: [] as any[], log: [] as any[], channelPosts: [] as any[], deleted: [] as string[] });

  // 15d: đóng tay → KHÔNG có nút xoá đăng trong kênh (nút chỉ đi ephemeral ở handler).
  const capC = newCap();
  const re2 = await createTicketRecord({ guildId: G, category: catRow, openerId: "616161", openerName: "khachE", idempotencyKey: "ix:test-15a" });
  await attachTicketChannel(re2.ticket.id, "chan-test-15a");
  const closedManual = await closeTicketFlow(fakeClient2(capC, "chan-test-15a"), { ...re2.ticket, channelId: "chan-test-15a" }, { id: "900", name: "staffA" }, "Xong việc");
  check("15d đóng tay: không đăng nút xoá trong kênh", !capC.channelPosts.some((p) => JSON.stringify(p.components || []).includes("tk:del:")), capC.channelPosts.length);

  // 15e: staff xác nhận xoá → kênh bị xoá + record giữ nguyên, ghi deletedAt/deletedById, gỡ channelId.
  const delRes = await deleteTicketChannelFlow(fakeClient2(capC, "chan-test-15a"), closedManual, { id: "900", name: "staffA" });
  check("15e xoá kênh: delete() được gọi + record deletedAt/deletedById + channelId gỡ, status vẫn CLOSED",
    capC.deleted.includes("chan-test-15a") && !!delRes.deletedAt && delRes.deletedById === "900" && delRes.channelId === null && delRes.status === "CLOSED",
    { deleted: capC.deleted, delRes });
  const delEvents = await prisma.discordTicketEvent.count({ where: { guildId: G, ticketId: re2.ticket.id, eventType: "TICKET_CHANNEL_DELETED", actorId: "900" } });
  check("15f audit TICKET_CHANNEL_DELETED kèm người xoá", delEvents === 1, delEvents);

  // 15g: link transcript trong DM đóng vẫn mở được SAU khi kênh đã xoá.
  const dmCompsC: any[] = (capC.dm[0]?.components || []).map((r: any) => r.toJSON ? r.toJSON() : r);
  const urlC = transcriptUrlFromComponents(dmCompsC);
  check("15g transcript vẫn mở được sau khi xoá kênh", !!urlC && !!(await readTranscriptByToken(urlC.split("/transcript/")[1])), urlC);

  // 15h: xoá lần 2 → bị chặn.
  let threwDel = "";
  try { await deleteTicketChannelFlow(fakeClient2(capC, "chan-test-15a"), delRes, { id: "900" }); } catch (e: any) { threwDel = String(e?.message || e); }
  check("15h xoá lần 2 bị chặn", threwDel.includes("đã được xoá"), threwDel);

  // 15i: auto-close → nút xoá ĐĂNG trong kênh đã đóng.
  const capD = newCap();
  const rf2 = await createTicketRecord({ guildId: G, category: catRow, openerId: "717171", openerName: "khachF", idempotencyKey: "ix:test-15b" });
  await attachTicketChannel(rf2.ticket.id, "chan-test-15b");
  await closeTicketFlow(fakeClient2(capD, "chan-test-15b"), { ...rf2.ticket, channelId: "chan-test-15b" }, { id: "system" }, "Tự động đóng do không hoạt động.", { deleteButtonInChannel: true });
  const delPost = capD.channelPosts.find((p) => JSON.stringify((p.components || []).map((r: any) => r.toJSON ? r.toJSON() : r)).includes(`tk:del:${rf2.ticket.id}`));
  check("15i auto-close: nút Xoá ticket đăng trong kênh đã đóng", !!delPost, capD.channelPosts.length);

  // 15j: mở lại ticket → bấm nút xoá cũ bị chặn, kênh không bị xoá.
  const capE = newCap();
  const rg2 = await createTicketRecord({ guildId: G, category: catRow, openerId: "818181", openerName: "khachG", idempotencyKey: "ix:test-15c" });
  await attachTicketChannel(rg2.ticket.id, "chan-test-15c");
  const closedG2 = await closeTicketFlow(fakeClient2(capE, "chan-test-15c"), { ...rg2.ticket, channelId: "chan-test-15c" }, { id: "900", name: "staffA" }, "Tạm đóng");
  const reopenedG2 = await setTicketStatus(closedG2, "REOPENED", { id: "900" });
  let threwRe = "";
  try { await deleteTicketChannelFlow(fakeClient2(capE, "chan-test-15c"), reopenedG2, { id: "900" }); } catch (e: any) { threwRe = String(e?.message || e); }
  check("15j mở lại rồi bấm nút xoá cũ → bị chặn, kênh không bị xoá", threwRe.includes("không còn ở trạng thái đã đóng") && !capE.deleted.includes("chan-test-15c"), threwRe);

  /* 16. AUDIT đợt ticket 2026-11-29: race đóng/xoá trùng, modal note
   * thiếu cổng quyền, emoji markdown, publish đăng trùng. */
  // 16a: ĐÓNG TRÙNG — hai staff cùng đóng (hoặc sweep auto-close trùng
  // đóng tay) với cùng một snapshot OPEN: lần 2 phải bị chặn, DM + log
  // chỉ gửi đúng 1 lần.
  const capF = newCap();
  const rh = await createTicketRecord({ guildId: G, category: catRow, openerId: "919191", openerName: "khachH", idempotencyKey: "ix:test-16a" });
  await attachTicketChannel(rh.ticket.id, "chan-test-16a");
  const snapH = { ...rh.ticket, channelId: "chan-test-16a" };
  await closeTicketFlow(fakeClient2(capF, "chan-test-16a"), snapH, { id: "900", name: "staffA" }, "Đóng lần 1");
  let threwClose2 = "";
  try { await closeTicketFlow(fakeClient2(capF, "chan-test-16a"), snapH, { id: "901", name: "staffB" }, "Đóng lần 2"); }
  catch (e: any) { threwClose2 = String(e?.message || e); }
  check("16a đóng trùng: lần 2 bị chặn + DM/log chỉ 1 lần", !!threwClose2 && capF.dm.length === 1 && capF.log.length === 1,
    { threwClose2, dm: capF.dm.length, log: capF.log.length });

  // 16b: XOÁ TRÙNG — hai snapshot stale của cùng ticket đã đóng bấm
  // xác nhận xoá gần như đồng thời: audit TICKET_CHANNEL_DELETED chỉ 1.
  const closedRowH = await prisma.discordTicket.findUnique({ where: { id: rh.ticket.id } });
  const capG = newCap();
  let chanAlive = true;
  const clientG: any = {
    channels: {
      fetch: async (id: string) => {
        if (id === "chan-test-16a") {
          if (!chanAlive) { const e: any = new Error("Unknown Channel"); e.code = 10003; throw e; }
          return { id, delete: async () => { capG.deleted.push(id); chanAlive = false; } };
        }
        return null;
      },
    },
    users: { fetch: async () => null },
    guilds: { fetch: async () => ({ name: "Guild Test" }) },
  };
  await deleteTicketChannelFlow(clientG, { ...closedRowH }, { id: "900", name: "staffA" });
  let threwDel2 = "";
  try { await deleteTicketChannelFlow(clientG, { ...closedRowH }, { id: "901", name: "staffB" }); }
  catch (e: any) { threwDel2 = String(e?.message || e); }
  const delEv2 = await prisma.discordTicketEvent.count({ where: { guildId: G, ticketId: rh.ticket.id, eventType: "TICKET_CHANNEL_DELETED" } });
  check("16b xoá trùng: lần 2 bị chặn + audit xoá chỉ 1 dòng", !!threwDel2 && delEv2 === 1 && capG.deleted.length === 1,
    { threwDel2, delEv2, deleted: capG.deleted.length });

  // 16c: emoji panel dạng markdown Discord (dạng Tín gửi trong cấu
  // hình: <:name:id> và <a:name:id>) phải parse ra {name,id} sạch.
  const emoMd = panelEmojiObject("<:muahang:1573586806744555582>");
  check("16c1 emoji <:name:id> -> {name,id}", emoMd?.name === "muahang" && emoMd?.id === "1573586806744555582", emoMd);
  const emoAnim = panelEmojiObject("<a:spin:1573586806744555583>");
  check("16c2 emoji <a:name:id> -> {name,id}", emoAnim?.name === "spin" && emoAnim?.id === "1573586806744555583", emoAnim);
  const pMd = buildPanelPayload({ ...panel, mode: "BUTTONS" }, [{ id: 3, name: "Mua hàng", emoji: "<:muahang:1573586806744555582>", description: null }]);
  check("16c3 payload nút từ emoji markdown hợp lệ", pMd.components[0].components[0].emoji?.name === "muahang" && pMd.components[0].components[0].emoji?.id === "1573586806744555582",
    pMd.components[0].components[0].emoji);

  // 16d: publishPanel — PATCH lỗi tạm thời (HTTP 500) KHÔNG được rơi
  // xuống POST đăng trùng; chỉ Unknown Message (404/10008) mới đăng mới.
  const panelRow: any = { id: 42, channelId: "777000111222333", messageId: "888000111222333", title: "Hỗ trợ", description: "d", color: 1, mode: "SELECT", footer: null, imageFile: null };
  let posts500 = 0;
  globalThis.fetch = (async (_url: any, init: any) => {
    if (init?.method === "POST") { posts500++; return new Response(JSON.stringify({ id: "999000111222333" }), { status: 200, headers: { "Content-Type": "application/json" } }); }
    return new Response(JSON.stringify({ message: "Internal Server Error", code: 0 }), { status: 500, headers: { "Content-Type": "application/json" } });
  }) as any;
  let threwPub = "";
  try { await publishPanel("tok", panelRow, cats); } catch (e: any) { threwPub = String(e?.message || e); } finally { globalThis.fetch = realFetch; }
  check("16d1 PATCH 500 -> ném lỗi, KHÔNG đăng tin trùng", !!threwPub && posts500 === 0, { threwPub, posts500 });
  let posts404 = 0;
  globalThis.fetch = (async (_url: any, init: any) => {
    if (init?.method === "POST") { posts404++; return new Response(JSON.stringify({ id: "999000111222444" }), { status: 200, headers: { "Content-Type": "application/json" } }); }
    return new Response(JSON.stringify({ message: "Unknown Message", code: 10008 }), { status: 404, headers: { "Content-Type": "application/json" } });
  }) as any;
  let pubRes: any = null;
  try { pubRes = await publishPanel("tok", panelRow, cats); } finally { globalThis.fetch = realFetch; }
  check("16d2 PATCH 404 Unknown Message -> đăng mới", pubRes?.messageId === "999000111222444" && posts404 === 1, pubRes);

  // 16f: publishPanel với panel layout V2 — PATCH tại chỗ phải mang
  // flags IsComponentsV2 + container V2 và GIỮ NGUYÊN messageId
  // (sửa tin panel cũ sang V2, không đăng tin mới).
  const panelV2Row: any = { ...panelRow, layout: "V2", mode: "BUTTONS", imageFile: null };
  let patchBody: any = null;
  globalThis.fetch = (async (_url: any, init: any) => {
    patchBody = JSON.parse(init?.body || "{}");
    return new Response(JSON.stringify({ id: panelV2Row.messageId }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as any;
  let pubV2: any = null;
  try { pubV2 = await publishPanel("tok", panelV2Row, cats); } finally { globalThis.fetch = realFetch; }
  check("16f1 publish V2 giữ nguyên messageId", pubV2?.messageId === panelV2Row.messageId, pubV2);
  check("16f2 PATCH body: flags V2 + container + embeds rỗng", patchBody?.flags === 32768 && patchBody?.components?.[0]?.type === 17 && Array.isArray(patchBody?.embeds) && patchBody.embeds.length === 0,
    patchBody && { flags: patchBody.flags, t: patchBody.components?.[0]?.type });

  // 16e: submit modal GHI CHÚ (tkn:note) — phải kiểm LẠI quyền staff +
  // guild như chuẩn guardClose của modal đóng (role có thể đã đổi từ
  // lúc bật modal; modal không được thành đường lách ghi note nội bộ).
  const noteT = await createTicketRecord({ guildId: G, category: catRow, openerId: "121212", openerName: "khachNote", idempotencyKey: "ix:test-16e" });
  const mkNoteIx = (member: any) => {
    const replies: any[] = [];
    const ix: any = {
      customId: `tkn:note:${noteT.ticket.id}`, guildId: G,
      user: { id: member.id, username: "tester" }, member,
      fields: { getTextInputValue: (k: string) => (k === "body" ? "ghi chú thử" : "") },
      reply: async (p: any) => { replies.push(p); },
    };
    return { ix, replies };
  };
  const memberFake: any = { id: "121212", guild: { ownerId: "chu-guild-khac" }, roles: { cache: new Map() } };
  const notesBefore = await prisma.discordTicketNote.count({ where: { ticketId: noteT.ticket.id } });
  const nm = mkNoteIx(memberFake);
  await handleModal(nm.ix);
  const notesAfterMember = await prisma.discordTicketNote.count({ where: { ticketId: noteT.ticket.id } });
  check("16e1 không phải staff submit modal note -> từ chối, không ghi note",
    notesAfterMember === notesBefore && nm.replies.some((r) => String(r.content || "").includes("không có quyền")),
    { notesAfterMember, replies: nm.replies });
  await prisma.discordTicketGuildConfig.update({ where: { guildId: G }, data: { staffRoleIds: JSON.stringify(["3131313131"]) } });
  const staffFake: any = { id: "343434", guild: { ownerId: "chu-guild-khac" }, roles: { cache: new Map([["3131313131", {}]]) } };
  const ns = mkNoteIx(staffFake);
  await handleModal(ns.ix);
  const notesAfterStaff = await prisma.discordTicketNote.count({ where: { ticketId: noteT.ticket.id } });
  check("16e2 staff submit modal note -> ghi note bình thường", notesAfterStaff === notesAfterMember + 1, { notesAfterStaff });
  await prisma.discordTicketGuildConfig.update({ where: { guildId: G }, data: { staffRoleIds: "[]" } });

  console.log(`\n== test-tickets: ${pass} PASS, ${fail} FAIL ==`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error("test-tickets CRASH", e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
