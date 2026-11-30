// Xử lý hàng đợi MỞ TICKET PHỎNG VẤN tuyển dụng (Tín lệnh
// 2026-11-30): admin bấm nút Phỏng vấn trong Mini App -> web ghi
// 1 job RecruitmentInterviewJob PENDING vào DB puni_store -> poller
// của bot bán hàng quét mỗi 30s (cùng nhịp StockTicketJob) -> mở
// ticket HỖ TRỢ cho ứng viên qua đúng lõi ticket đợt 4
// (claimTicketNumber + createTicketRecord + buildChannelOverwrites,
// danh mục ticket hiện có, ping role Nhân viên), đăng tin tóm tắt
// đơn, ghi ngược ticketId/ticketChannelId + trạng thái
// INTERVIEWING vào đơn.
//
// Ticket phỏng vấn LÀ ticket hỗ trợ (Tín chốt 2026-11-30 18:43):
// record DiscordTicket mang category "hotro" của panel như ticket
// hỗ trợ mở từ panel — đóng (tk:close) + xoá (tk:delete) chạy qua
// đúng handler của bot ticket, không có đường riêng.
//
// Chống mở trùng (idempotent): applicationId @unique ở job; trước
// khi tạo kênh luôn kiểm đơn — đơn đã có ticketChannelId hoặc job
// đã gắn ticket có kênh thì dùng lại, KHÔNG tạo kênh thứ hai; đơn
// đã CLOSED (admin đóng trước khi job chạy) thì job DONE không mở.
//
// Trần 1 ticket mở/người (đúng luật panel): ứng viên đang có ticket
// KHÁC đang mở thì job FAILED kèm lỗi rõ (hiện ở Mini App admin) +
// tự thử lại sau 1 giờ — KHÔNG tạo lén ticket thứ hai; trạng thái
// đơn giữ nguyên PENDING cho tới khi mở được ticket thật.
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
  categoryByKey,
  type TicketGuildConfig,
} from "./ticket-core";
import {
  INTERVIEW_TICKET_LABEL,
  buildInterviewSummaryLines,
  parseRecruitmentAnswers,
  type RecruitmentAnswer,
} from "./recruitment-core";

/** Khoá loại HỖ TRỢ của panel — category của mọi ticket phỏng vấn.
 *  Lấy từ TICKET_CATEGORIES (nguồn sự thật duy nhất của hệ ticket);
 *  "hotro" là khoá đã chốt trong ticket-core. */
const SUPPORT_TICKET_CATEGORY_KEY = categoryByKey("hotro")?.key ?? "hotro";

const SCOPE = "recruitment";

type Db = PrismaClient;

interface InterviewJobRow {
  id: string;
  applicationId: string;
  guildId: string;
  discordId: string;
  attempts: number;
  ticketId: string | null;
}

/** Hàm mở kênh ticket phỏng vấn thật (Discord) — tách riêng để
 *  test thay bằng bản giả ghi nhận số lần gọi. */
export type OpenInterviewChannelFn = (args: {
  cfg: TicketGuildConfig;
  applicantId: string;
  ticketNumber: number;
  postTitle: string;
  answers: RecruitmentAnswer[];
}) => Promise<{ channelId: string }>;

/** Xử lý 1 job phỏng vấn. deps cho phép test bằng DB giả + kênh giả
 *  (không chạm Discord thật). */
export async function processOneRecruitmentInterviewJob(
  db: Db,
  job: InterviewJobRow,
  deps: { loadConfig: (guildId: string) => Promise<TicketGuildConfig | null>; openChannel: OpenInterviewChannelFn },
): Promise<void> {
  const application = await db.recruitmentApplication.findUnique({
    where: { id: job.applicationId },
    include: { post: true },
  });
  if (!application) {
    await db.recruitmentInterviewJob.update({
      where: { id: job.id },
      data: { status: "FAILED", attempts: job.attempts + 1, lastError: "Đơn ứng tuyển không còn tồn tại", nextRetryAt: new Date(Date.now() + 3600_000) },
    });
    return;
  }

  // Đơn bị đóng trước khi job chạy -> không mở ticket nữa.
  if (application.status === "CLOSED") {
    await db.recruitmentInterviewJob.update({
      where: { id: job.id },
      data: { status: "DONE", lastError: "Đơn đã đóng trước khi mở ticket — bỏ qua" },
    });
    return;
  }

  // Đã có kênh từ lần chạy trước -> đồng bộ job, không mở trùng.
  if (application.ticketChannelId) {
    await db.recruitmentInterviewJob.update({
      where: { id: job.id },
      data: { status: "DONE", ticketId: application.ticketId ?? job.ticketId, channelId: application.ticketChannelId, lastError: null },
    });
    if (application.status !== "INTERVIEWING") {
      await db.recruitmentApplication.update({ where: { id: application.id }, data: { status: "INTERVIEWING" } });
    }
    return;
  }

  const cfg = await deps.loadConfig(job.guildId);
  if (!cfg) {
    await db.recruitmentInterviewJob.update({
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

  // Record ticket (dùng chung bảng + cơ chế đợt 4) — tái dùng record
  // đã gắn ở job nếu lần chạy trước tạo dở.
  let ticket = job.ticketId ? await db.discordTicket.findUnique({ where: { id: job.ticketId } }) : null;
  if (ticket?.channelId) {
    // Record đã có kênh (lần trước ghi ngược đơn dở) -> chốt lại, không mở kênh mới.
    await db.recruitmentApplication.update({
      where: { id: application.id },
      data: { status: "INTERVIEWING", ticketId: ticket.id, ticketChannelId: ticket.channelId },
    });
    await db.recruitmentInterviewJob.update({
      where: { id: job.id },
      data: { status: "DONE", ticketId: ticket.id, channelId: ticket.channelId, lastError: null },
    });
    return;
  }
  // Trần 1 ticket mở/người (luật panel): ứng viên đang có ticket
  // KHÁC đang mở -> FAILED lỗi rõ cho admin, tự thử lại sau 1 giờ;
  // ticket của CHÍNH đơn này (tạo dở lần trước) thì đi tiếp resume.
  const openTicket = await findOpenTicket(db, job.guildId, job.discordId);
  const ownTicketId = ticket?.id ?? application.ticketId ?? null;
  if (openTicket && openTicket.id !== ownTicketId) {
    await db.recruitmentInterviewJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        attempts: job.attempts + 1,
        lastError:
          `Ứng viên đang có ticket khác đang mở (${buildChannelName(openTicket.number)}) — ` +
          "đóng ticket đó trước rồi bấm Phỏng vấn lại (job cũng tự thử lại sau 1 giờ)",
        nextRetryAt: new Date(Date.now() + 3600_000),
      },
    });
    return;
  }

  if (!ticket) {
    const number = await claimTicketNumber(db, job.guildId);
    ticket = await createTicketRecord(db, {
      guildId: job.guildId,
      channelId: null,
      openerId: job.discordId,
      category: SUPPORT_TICKET_CATEGORY_KEY,
      number,
      topic: `${INTERVIEW_TICKET_LABEL} — ${application.post.title}`.slice(0, 200),
    });
    await db.recruitmentInterviewJob.update({
      where: { id: job.id },
      data: { ticketId: ticket.id, attempts: job.attempts + 1 },
    });
  }

  const answers = parseRecruitmentAnswers(application.answersJson);
  const { channelId } = await deps.openChannel({
    cfg,
    applicantId: job.discordId,
    ticketNumber: ticket.number,
    postTitle: application.post.title,
    answers,
  });
  await db.discordTicket.update({ where: { id: ticket.id }, data: { channelId } });
  await db.recruitmentApplication.update({
    where: { id: application.id },
    data: { status: "INTERVIEWING", ticketId: ticket.id, ticketChannelId: channelId },
  });
  await db.recruitmentInterviewJob.update({
    where: { id: job.id },
    data: { status: "DONE", ticketId: ticket.id, channelId, lastError: null },
  });
  log(SCOPE, `Đã mở ticket phỏng vấn ${buildChannelName(ticket.number)} cho ứng viên ${job.discordId} (đơn ${application.id})`);
}

/** Mở kênh Discord thật + đăng tin tóm tắt đơn + ping Nhân viên. */
function makeOpenInterviewChannel(client: Client): OpenInterviewChannelFn {
  return async ({ cfg, applicantId, ticketNumber, postTitle, answers }) => {
    if (!client.user) throw new Error("Bot chưa sẵn sàng (chưa đăng nhập)");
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
        openerId: applicantId,
        staffRoleIds: staffRoles,
        botUserId: client.user.id,
      }),
    ];
    // Bot ticket cũng phải THẤY kênh để chạy nút Đóng/Xoá đợt 4
    // (như job ticket Stock Sale).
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
      topic: `${INTERVIEW_TICKET_LABEL} — ${postTitle} — ứng viên ${applicantId}`.slice(0, 1024),
      permissionOverwrites,
    })) as TextChannel;

    const embed = new EmbedBuilder()
      .setColor(TICKET_PANEL_ACCENT)
      .setTitle(`🎫 ${buildChannelName(ticketNumber)} — ${INTERVIEW_TICKET_LABEL}`)
      .setDescription(
        [
          `Xin chào <@${applicantId}>! Đây là kênh phỏng vấn riêng của bạn với đội ngũ Puni Store.`,
          "",
          ...buildInterviewSummaryLines(postTitle, answers),
          "",
          "Nhân viên sẽ vào phỏng vấn ngay — bạn cứ thoải mái trao đổi tại đây nhé.",
        ].join("\n"),
      );
    await channel.send({ embeds: [embed], components: [buildCloseRow()], allowedMentions: { parse: [] } });
    await channel.send({
      content: `<@&${cfg.pingRoleId}> có ứng viên chờ phỏng vấn tuyển dụng nè!`,
      allowedMentions: { parse: [], roles: [cfg.pingRoleId], users: [] },
    });
    return { channelId: channel.id };
  };
}

let interviewJobBusy = false;

/** Quét hàng đợi mở ticket phỏng vấn (poller gọi mỗi vòng). */
export async function processRecruitmentInterviewJobs(client: Client): Promise<void> {
  if (interviewJobBusy) return;
  interviewJobBusy = true;
  try {
    const db = requirePrisma();
    const jobs = await db.recruitmentInterviewJob.findMany({
      where: { status: { in: ["PENDING", "FAILED"] }, nextRetryAt: { lte: new Date() } },
      orderBy: { createdAt: "asc" },
      take: 3,
    });
    const openChannel = makeOpenInterviewChannel(client);
    for (const job of jobs) {
      try {
        await processOneRecruitmentInterviewJob(db, job, {
          loadConfig: (guildId) => getTicketConfig(guildId),
          openChannel,
        });
      } catch (e) {
        const attempts = job.attempts + 1;
        const backoff = Math.min(30 * 60_000, 30_000 * 2 ** Math.min(6, attempts));
        await db.recruitmentInterviewJob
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
        logError(SCOPE, `Job mở ticket phỏng vấn ${job.id} lỗi (thử lại sau backoff)`, e);
      }
    }
  } catch (e) {
    logError(SCOPE, "Quét job phỏng vấn lỗi", e);
  } finally {
    interviewJobBusy = false;
  }
}

let recruitmentPollerStarted = false;

/** Poller tuyển dụng: quét job mở ticket phỏng vấn mỗi 30s. */
export function startRecruitmentPoller(client: Client): void {
  if (recruitmentPollerStarted) return;
  recruitmentPollerStarted = true;
  const tick = async () => {
    await processRecruitmentInterviewJobs(client).catch((e) => logError(SCOPE, "Vòng job phỏng vấn lỗi", e));
  };
  setTimeout(() => void tick(), 7000);
  setInterval(() => void tick(), 30000);
  log(SCOPE, "Poller tuyển dụng đã chạy (job mở ticket phỏng vấn mỗi 30s)");
}
