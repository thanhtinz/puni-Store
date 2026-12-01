// Xử lý hàng đợi MỞ TICKET BẢO HÀNH theo đơn (Tín lệnh
// 2026-11-30 18:43 EST): khách bấm nút "Bảo hành" ở chi tiết đơn
// ĐÃ GIAO trong Mini App /user -> phía web ghi 1 job
// WarrantyTicketJob PENDING vào DB puni_store -> poller của bot
// bán hàng quét mỗi 30s -> mở kênh ticket loại BẢO HÀNH qua ĐÚNG
// lõi ticket đợt 4 (claimTicketNumber + createTicketRecord +
// buildChannelOverwrites, danh mục ticket hiện có, ping role
// Nhân viên bằng câu riêng của loại Bảo hành), tin mở kênh ghi
// mã đơn + sản phẩm/gói + mã sản phẩm (Product.slug) + thời
// gian mua (paidAt, lùi createdAt — Tín bổ sung 19:15 EST) +
// khách — KHÔNG kèm nội dung đã giao.
//
// Chống trùng / fail-closed (nhiều lớp):
//  - Job đã gắn ticket có kênh -> đồng bộ DONE, không mở kênh mới.
//  - Đơn đã có ticket bảo hành ĐANG MỞ (từ job khác — khách bấm
//    2 lần đồng thời phía web) -> job DONE trỏ về ticket đó.
//  - Trần 1 ticket mở/người của hệ ticket: khách đang có ticket
//    mở KHÁC -> job DONE kèm lastError BLOCKED_OTHER_TICKET +
//    channelId của ticket đó, KHÔNG tạo thêm (web báo rõ cho
//    khách kèm đường dẫn kênh đang mở).
//  - Đơn không còn ở trạng thái đã giao (đã hoàn tiền...) -> DONE
//    bỏ qua; thiếu cấu hình ticket -> FAILED + lỗi rõ, job tự
//    chạy lại sau 1 giờ như các job khác.
import { ChannelType, EmbedBuilder, PermissionFlagsBits, type Client, type TextChannel } from "discord.js";
import type { PrismaClient } from "@prisma/client";
import { requirePrisma } from "./db";
import { getConfig } from "./env";
import { error as logError, log } from "./logger";
import { claimTicketNumber, createTicketRecord, findOpenTicket, getTicketConfig } from "./ticket";
import {
  TICKET_PANEL_ACCENT,
  buildChannelName,
  buildChannelOverwrites,
  buildCloseRow,
  buildOpenPing,
  categoryByKey,
  type TicketGuildConfig,
} from "./ticket-core";
import { summarizeOrderItems } from "./feedback-core";
import {
  WARRANTY_BLOCKED_MARKER,
  WARRANTY_ORDER_STATUSES,
  buildWarrantyTicketTopic,
  buildWarrantyWelcomeData,
  resolvePurchaseTime,
  summarizeProductCodes,
} from "./warranty-core";

const SCOPE = "warranty";

type Db = PrismaClient;

interface WarrantyJobRow {
  id: string;
  orderId: string;
  guildId: string;
  discordId: string;
  status: string;
  attempts: number;
  ticketId: string | null;
}

/** Hàm mở kênh ticket bảo hành thật (Discord) — tách riêng để
 *  test thay bằng bản giả ghi nhận số lần gọi. */
export type OpenWarrantyChannelFn = (args: {
  cfg: TicketGuildConfig;
  customerId: string;
  ticketNumber: number;
  orderCode: string;
  customerName: string;
  productSummary: string;
  productCodeSummary: string;
  purchasedAt: Date;
}) => Promise<{ channelId: string }>;

interface WarrantyDeps {
  loadConfig: (guildId: string) => Promise<TicketGuildConfig | null>;
  openChannel: OpenWarrantyChannelFn;
}

/** Xử lý 1 job mở ticket bảo hành. deps cho phép test bằng DB
 *  giả + kênh giả (không chạm Discord thật). */
export async function processOneWarrantyTicketJob(
  db: Db,
  job: WarrantyJobRow,
  deps: WarrantyDeps,
): Promise<void> {
  if (job.status === "DONE") return;

  const order = await db.order.findUnique({
    where: { id: job.orderId },
    include: {
      user: { select: { username: true, globalName: true } },
      items: {
        select: {
          productName: true,
          variantName: true,
          quantity: true,
          // Mã sản phẩm = slug catalog, tra qua gói -> sản phẩm
          // (OrderItem chỉ snapshot tên, không snapshot slug).
          variant: { select: { product: { select: { slug: true } } } },
        },
      },
    },
  });
  if (!order) {
    await db.warrantyTicketJob.update({
      where: { id: job.id },
      data: { status: "FAILED", attempts: job.attempts + 1, lastError: "Đơn hàng không còn tồn tại", nextRetryAt: new Date(Date.now() + 3600_000) },
    });
    return;
  }
  if (order.userId !== job.discordId) {
    await db.warrantyTicketJob.update({
      where: { id: job.id },
      data: { status: "FAILED", attempts: job.attempts + 1, lastError: "Job lệch chủ đơn — không mở ticket", nextRetryAt: new Date(Date.now() + 3600_000) },
    });
    return;
  }
  // Đơn không còn ở trạng thái đã giao -> không mở bảo hành nữa.
  if (!WARRANTY_ORDER_STATUSES.includes(order.status)) {
    await db.warrantyTicketJob.update({
      where: { id: job.id },
      data: { status: "DONE", lastError: `Đơn ở trạng thái ${order.status} — không mở ticket bảo hành` },
    });
    return;
  }

  // Job đã gắn record ticket từ lần chạy trước: có kênh rồi thì
  // chốt DONE; chưa có kênh thì dùng lại record đó ở bước mở kênh.
  let ticket = job.ticketId ? await db.discordTicket.findUnique({ where: { id: job.ticketId } }) : null;
  if (ticket?.channelId) {
    await db.warrantyTicketJob.update({
      where: { id: job.id },
      data: { status: "DONE", ticketId: ticket.id, channelId: ticket.channelId, lastError: null },
    });
    return;
  }

  // Đơn đã có ticket bảo hành ĐANG MỞ từ job khác (bấm trùng
  // đồng thời) -> trỏ về ticket đó, không mở kênh thứ hai. Record
  // mồ côi của chính job này (đã tạo nhưng chưa có kênh) được
  // đóng lại để không kẹt trần 1 ticket mở/người về sau.
  {
    const siblings = await db.warrantyTicketJob.findMany({
      where: { orderId: job.orderId, ticketId: { not: null } },
      select: { ticketId: true },
    });
    for (const s of siblings) {
      if (!s.ticketId || s.ticketId === job.ticketId) continue;
      const t = await db.discordTicket.findUnique({ where: { id: s.ticketId } });
      if (t && t.status === "OPEN") {
        if (ticket && ticket.id !== t.id && !ticket.channelId) {
          await db.discordTicket.update({
            where: { id: ticket.id },
            data: { status: "CLOSED", closedAt: new Date(), closedById: "system" },
          }).catch(() => {});
        }
        await db.warrantyTicketJob.update({
          where: { id: job.id },
          data: {
            status: "DONE",
            ticketId: t.id,
            channelId: t.channelId,
            lastError: t.channelId ? null : "Ticket bảo hành của đơn đang được mở từ yêu cầu khác — dùng chung ticket đó",
          },
        });
        return;
      }
    }
  }

  // Trần 1 ticket mở/người: đang có ticket mở KHÁC (bất kỳ loại
  // nào) -> không tạo thêm, ghi rõ kênh đang mở cho web báo khách.
  const existing = await findOpenTicket(db, job.guildId, job.discordId);
  if (existing && existing.id !== ticket?.id) {
    // Record mồ côi của chính job (lần chạy trước tạo record mà
    // chưa kịp mở kênh) -> đóng lại, tránh kẹt trần của khách.
    if (ticket && !ticket.channelId) {
      await db.discordTicket.update({
        where: { id: ticket.id },
        data: { status: "CLOSED", closedAt: new Date(), closedById: "system" },
      }).catch(() => {});
    }
    await db.warrantyTicketJob.update({
      where: { id: job.id },
      data: {
        status: "DONE",
        ticketId: null,
        channelId: existing.channelId,
        lastError: `${WARRANTY_BLOCKED_MARKER}: khách đang có ticket đang mở${existing.channelId ? ` (kênh ${existing.channelId})` : ""} — đóng ticket đó trước`,
      },
    });
    return;
  }

  const cfg = await deps.loadConfig(job.guildId);
  if (!cfg) {
    await db.warrantyTicketJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        attempts: job.attempts + 1,
        lastError: "Guild chưa có cấu hình ticket (ticket_config) — nạp cấu hình rồi job tự chạy lại",
        nextRetryAt: new Date(Date.now() + 3600_000),
      },
    });
    return;
  }

  const category = categoryByKey("baohanh");
  if (!category) throw new Error("Thiếu định nghĩa loại ticket Bảo hành trong ticket-core");

  // Record ticket (dùng chung bảng + cơ chế đợt 4).
  if (!ticket) {
    const number = await claimTicketNumber(db, job.guildId);
    ticket = await createTicketRecord(db, {
      guildId: job.guildId,
      channelId: null,
      openerId: job.discordId,
      category: category.key,
      number,
      topic: buildWarrantyTicketTopic(order.code),
    });
    await db.warrantyTicketJob.update({
      where: { id: job.id },
      data: { ticketId: ticket.id, attempts: job.attempts + 1 },
    });
  }

  const customerName = order.user.globalName || order.user.username || "Khách hàng";
  const { channelId } = await deps.openChannel({
    cfg,
    customerId: job.discordId,
    ticketNumber: ticket.number,
    orderCode: order.code,
    customerName,
    productSummary: summarizeOrderItems(order.items),
    productCodeSummary: summarizeProductCodes(
      order.items.map((it) => ({ productSlug: it.variant?.product?.slug ?? null })),
    ),
    purchasedAt: resolvePurchaseTime(order),
  });
  await db.discordTicket.update({ where: { id: ticket.id }, data: { channelId } });
  await db.warrantyTicketJob.update({
    where: { id: job.id },
    data: { status: "DONE", ticketId: ticket.id, channelId, lastError: null },
  });
  log(SCOPE, `Đã mở ticket bảo hành ${buildChannelName(ticket.number)} cho đơn ${order.code} (khách ${job.discordId})`);
}

/** Mở kênh Discord thật + đăng tin chào gắn đơn + ping Nhân viên. */
function makeOpenWarrantyChannel(client: Client): OpenWarrantyChannelFn {
  return async ({ cfg, customerId, ticketNumber, orderCode, customerName, productSummary, productCodeSummary, purchasedAt }) => {
    if (!client.user) throw new Error("Bot chưa sẵn sàng (chưa đăng nhập)");
    const category = categoryByKey("baohanh");
    if (!category) throw new Error("Thiếu định nghĩa loại ticket Bảo hành trong ticket-core");
    const guild = await client.guilds.fetch(cfg.guildId);
    const parent = await guild.channels.fetch(cfg.parentCategoryId).catch(() => null);
    if (!parent || parent.type !== ChannelType.GuildCategory) {
      throw new Error("Danh mục chứa ticket trong cấu hình không còn đúng");
    }
    const roles = await guild.roles.fetch().catch(() => null);
    const staffRoles = cfg.staffRoleIds.filter((id) => roles?.has(id));
    if (!roles?.has(cfg.pingRoleId) || staffRoles.length === 0) {
      throw new Error("Role nhân viên trong cấu hình không còn đúng");
    }

    const permissionOverwrites = [
      ...buildChannelOverwrites({
        everyoneRoleId: guild.id,
        openerId: customerId,
        staffRoleIds: staffRoles,
        botUserId: client.user.id,
      }),
    ];
    // Bot ticket cũng phải THẤY kênh để chạy nút Đóng/Xoá đợt 4
    // (như job phỏng vấn + job ticket Stock Sale).
    const ticketBotId = getConfig().ticketClientId;
    if (ticketBotId && ticketBotId !== client.user.id) {
      permissionOverwrites.push({
        id: ticketBotId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
        ],
      });
    }

    const channel = (await guild.channels.create({
      name: buildChannelName(ticketNumber),
      type: ChannelType.GuildText,
      parent: parent.id,
      topic: `${buildWarrantyTicketTopic(orderCode)} — khách ${customerId}`.slice(0, 1024),
      permissionOverwrites,
    })) as TextChannel;

    const welcome = buildWarrantyWelcomeData({
      channelName: buildChannelName(ticketNumber),
      orderCode,
      customerName,
      productSummary,
      productCodeSummary,
      purchasedAt,
    });
    const embed = new EmbedBuilder()
      .setColor(TICKET_PANEL_ACCENT)
      .setTitle(welcome.title)
      .setDescription(welcome.description);
    await channel.send({
      content: `<@${customerId}>`,
      embeds: [embed],
      components: [buildCloseRow()],
      allowedMentions: { parse: [], users: [customerId] },
    });
    await channel.send({
      content: buildOpenPing(category, cfg.pingRoleId),
      allowedMentions: { parse: [], roles: [cfg.pingRoleId], users: [] },
    });
    return { channelId: channel.id };
  };
}

let warrantyJobBusy = false;

/** Quét hàng đợi mở ticket bảo hành (poller gọi mỗi vòng). */
export async function processWarrantyTicketJobs(client: Client): Promise<void> {
  if (warrantyJobBusy) return;
  warrantyJobBusy = true;
  try {
    const db = requirePrisma();
    const jobs = await db.warrantyTicketJob.findMany({
      where: { status: { in: ["PENDING", "FAILED"] }, nextRetryAt: { lte: new Date() } },
      orderBy: { createdAt: "asc" },
      take: 3,
    });
    const openChannel = makeOpenWarrantyChannel(client);
    for (const job of jobs) {
      try {
        await processOneWarrantyTicketJob(db, job, {
          loadConfig: (guildId) => getTicketConfig(guildId),
          openChannel,
        });
      } catch (e) {
        const attempts = job.attempts + 1;
        const backoff = Math.min(30 * 60_000, 30_000 * 2 ** Math.min(6, attempts));
        await db.warrantyTicketJob
          .update({
            where: { id: job.id },
            data: {
              status: "FAILED",
              attempts,
              lastError: e instanceof Error ? e.message.slice(0, 500) : String(e).slice(0, 500),
              nextRetryAt: new Date(Date.now() + backoff),
            },
          })
          .catch(() => {});
        logError(SCOPE, `Job mở ticket bảo hành ${job.id} lỗi (thử lại sau backoff)`, e);
      }
    }
  } catch (e) {
    logError(SCOPE, "Quét job bảo hành lỗi", e);
  } finally {
    warrantyJobBusy = false;
  }
}

let warrantyPollerStarted = false;

/** Poller bảo hành: quét job mở ticket bảo hành mỗi 30s. */
export function startWarrantyPoller(client: Client): void {
  if (warrantyPollerStarted) return;
  warrantyPollerStarted = true;
  const tick = async () => {
    await processWarrantyTicketJobs(client).catch((e) => logError(SCOPE, "Vòng job bảo hành lỗi", e));
  };
  setTimeout(() => void tick(), 11000);
  setInterval(() => void tick(), 30000);
  log(SCOPE, "Poller bảo hành đã chạy (job mở ticket bảo hành mỗi 30s)");
}
