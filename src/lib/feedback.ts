// Feedback theo đơn — PHÍA BOT (Tín chốt 2026-11-30 15:35 EST):
// khách gửi feedback cho từng đơn đã giao ngay trong Mini App /user;
// phía web ghi Feedback + FeedbackPostJob vào DB; poller ở đây nhặt
// job và đăng 1 embed vào kênh feedback đã cấu hình (Setting
// feedback_channel_id, admin đặt trong Mini App admin).
// Idempotent nhiều lớp: job DONE bỏ qua; Feedback đã có messageId ->
// đồng bộ job DONE, không đăng lại; lỗi (chưa cấu hình kênh, kênh
// hỏng...) -> job FAILED + lastError rõ ràng + backoff thử lại, dữ
// liệu feedback KHÔNG mất (admin vẫn đọc được trong Mini App).
import { EmbedBuilder, type Client, type TextChannel } from "discord.js";
import { requirePrisma, type DbClient } from "./db";
import {
  FEEDBACK_CHANNEL_SETTING_KEY,
  buildFeedbackPostEmbedData,
  summarizeOrderItems,
} from "./feedback-core";
import { error as logError, log } from "./logger";
import { getSetting } from "./settings";

const SCOPE = "feedback";

interface FeedbackJobRow {
  id: string;
  feedbackId: string;
  status: string;
  attempts: number;
}

interface FeedbackDeps {
  /** Id kênh feedback đã cấu hình; null/rỗng = chưa cấu hình. */
  getChannelId: () => Promise<string | null>;
  /** Đăng embed vào kênh, trả messageId của tin đã đăng. */
  sendEmbed: (
    channelId: string,
    data: ReturnType<typeof buildFeedbackPostEmbedData>,
  ) => Promise<{ messageId: string }>;
}

/** Xử lý 1 job đăng feedback. Throw -> tầng quét đánh FAILED + backoff. */
export async function processOneFeedbackPostJob(
  db: DbClient,
  job: FeedbackJobRow,
  deps: FeedbackDeps,
): Promise<void> {
  if (job.status === "DONE") return;
  const feedback = await db.feedback.findUnique({
    where: { id: job.feedbackId },
    include: {
      order: {
        select: {
          code: true,
          user: { select: { username: true, globalName: true } },
          items: { select: { productName: true, variantName: true, quantity: true } },
        },
      },
    },
  });
  if (!feedback) {
    // Feedback đã bị xoá — job hết ý nghĩa, chốt DONE để khỏi thử lại.
    await db.feedbackPostJob.update({
      where: { id: job.id },
      data: { status: "DONE", lastError: "Feedback không còn tồn tại — bỏ qua" },
    });
    return;
  }
  if (feedback.messageId) {
    // Đã đăng ở lần chạy trước (idempotent): chỉ đồng bộ job.
    await db.feedbackPostJob.update({
      where: { id: job.id },
      data: { status: "DONE", channelId: feedback.channelId, messageId: feedback.messageId },
    });
    return;
  }
  const channelId = (await deps.getChannelId())?.trim();
  if (!channelId) {
    throw new Error(
      "Chưa cấu hình kênh feedback (Setting feedback_channel_id) — admin đặt kênh trong Mini App admin, khu Góp ý & AI",
    );
  }
  const data = buildFeedbackPostEmbedData({
    orderCode: feedback.order.code,
    customerName: feedback.order.user.globalName || feedback.order.user.username,
    productSummary: summarizeOrderItems(feedback.order.items),
    content: feedback.content,
  });
  const sent = await deps.sendEmbed(channelId, data);
  await db.feedback.update({
    where: { id: feedback.id },
    data: { channelId, messageId: sent.messageId },
  });
  await db.feedbackPostJob.update({
    where: { id: job.id },
    data: { status: "DONE", channelId, messageId: sent.messageId, lastError: null },
  });
  log(SCOPE, `Đã đăng feedback đơn ${feedback.order.code} vào kênh ${channelId} (tin ${sent.messageId})`);
}

let feedbackJobBusy = false;

export async function processFeedbackPostJobs(client: Client): Promise<void> {
  if (feedbackJobBusy) return;
  feedbackJobBusy = true;
  try {
    const db = requirePrisma();
    const jobs = await db.feedbackPostJob.findMany({
      where: { status: { in: ["PENDING", "FAILED"] }, nextRetryAt: { lte: new Date() } },
      orderBy: { createdAt: "asc" },
      take: 3,
    });
    const deps: FeedbackDeps = {
      getChannelId: async () => {
        try {
          return await getSetting(FEEDBACK_CHANNEL_SETTING_KEY);
        } catch {
          return null;
        }
      },
      sendEmbed: async (channelId, data) => {
        const channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel || !channel.isTextBased() || channel.isDMBased()) {
          throw new Error(`Kênh feedback ${channelId} không hợp lệ hoặc bot không xem được`);
        }
        const embed = new EmbedBuilder()
          .setTitle(data.title)
          .setDescription(data.description)
          .setColor(data.color)
          .addFields(
            { name: "Khách hàng", value: data.customerText, inline: true },
            { name: "Sản phẩm", value: data.productText },
          );
        const sent = await (channel as TextChannel).send({
          embeds: [embed],
          allowedMentions: { parse: [] },
        });
        return { messageId: sent.id };
      },
    };
    for (const job of jobs) {
      try {
        await processOneFeedbackPostJob(db, job, deps);
      } catch (e) {
        const attempts = job.attempts + 1;
        const backoff = Math.min(30 * 60_000, 30_000 * 2 ** Math.min(6, attempts));
        await db.feedbackPostJob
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
        logError(SCOPE, `Job đăng feedback ${job.id} lỗi (thử lại sau backoff)`, e);
      }
    }
  } catch (e) {
    logError(SCOPE, "Quét job feedback lỗi", e);
  } finally {
    feedbackJobBusy = false;
  }
}

let feedbackPollerStarted = false;

export function startFeedbackPoller(client: Client): void {
  if (feedbackPollerStarted) return;
  feedbackPollerStarted = true;
  const tick = async () => {
    await processFeedbackPostJobs(client).catch((e) => logError(SCOPE, "Vòng job feedback lỗi", e));
  };
  setTimeout(() => void tick(), 9000);
  setInterval(() => void tick(), 30000);
  log(SCOPE, "Poller feedback đã chạy (job đăng kênh feedback mỗi 30s)");
}
