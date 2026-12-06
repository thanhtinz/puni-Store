import { Client, Events, GatewayIntentBits, Partials } from "discord.js";
import { error, log, warn } from "../lib/logger";
import { buildAdminCommand, handleAdminCommand } from "../lib/admin-command";
import { buildUserCommand, handleUserCommand } from "../lib/user-command";
import { applyStaffCommandPermissions, buildStaffCommand, handleStaffCommand } from "../lib/staff-command";
import { startStaffOrderPoller } from "../lib/staff-order";
import { attachClientDiagnostics, replyCommandNotReady, replyEphemeralSafe } from "../lib/interaction";
import { buildPingCommand, handlePing } from "../lib/ping";
import { buildShopCommands, handleShopInteraction, startOrderPoller } from "../lib/shop-commands";
import { startRecruitmentPoller } from "../lib/recruitment";
import { startWebHeartbeat } from "../lib/web-bridge";
import {
  buildGiveawayCommand,
  handleGiveawayInteraction,
  handleGiveawayPrefixMessage,
  handleGiveawayReactionAdd,
  startGiveawayPoller,
} from "../lib/giveaway";
import { handleArSelectInteraction, handleAutoresponderMessage, startArPendingSweep } from "../lib/autoresponder";
import { startFeedbackPoller } from "../lib/feedback";
import { startPricePostPoller } from "../lib/price-post";
import {
  buildFeedbackCommand,
  handleFeedbackCommand,
  handleFeedbackComponent,
  handleFeedbackModalSubmit,
  FEEDBACK_MODAL_ID,
} from "../lib/feedback-command";
import { handleStickyMessage, startStickyPoster } from "../lib/sticky";
import { handleFlashBoardButton, startFlashBoardPoller } from "../lib/flash-board";
import { handleOrderInfoMessage, toInfoInbound } from "../lib/order-info";
import { prisma } from "../lib/db";
import { startLeaderboardPoller } from "../lib/leaderboard";
import { startWarrantyPoller } from "../lib/warranty";
import { handleChatAiMessage } from "../lib/chat-ai";
import {
  buildReactionCommand,
  handleReactionAutocomplete,
  handleReactionPrefixMessage,
  handleReactionSlash,
} from "../lib/reactions";

export const SHOP_COMMANDS = [
  buildPingCommand("ping", "Kiểm tra bot Puni Store còn sống"),
  buildAdminCommand(),
  buildUserCommand(),
  buildStaffCommand(),
  buildGiveawayCommand(),
  buildReactionCommand(),
  buildFeedbackCommand(),
  ...buildShopCommands(),
];

/** Tạo client bot bán hàng: /ping + /user (Mini App người dùng) + /taodon (staff tạo đơn hộ khách), /huydon (lib/shop-commands)
 *  + /feedback (chọn sản phẩm -> chấm sao -> modal nội dung -> job
 *  đăng kênh feedback kèm sao + ảnh) + sticky
 *  kênh (đăng lần đầu lúc khởi động + ghim lại ở cuối pipeline
 *  messageCreate) + poller feedback theo đơn (đăng embed vào kênh feedback) + poller mở
 *  ticket bảo hành theo đơn (job từ Mini App /user) + poller giao
 *  đơn đã thanh toán / huỷ đơn hết hạn + giveaway
 *  (slash/prefix/reaction/poller) + autoresponder + Chat AI khi bị
 *  @mention (cuối pipeline messageCreate) + sweep hàng đợi bền
 *  + board Flash Sale (poller đăng/sửa board ở kênh cấu hình —
 *  board bán hàng do CHÍNH bot bán hàng đăng, Tín chốt 23:33 EST
 *  2026-12-05; nút trên board mở ticket Mua hàng). */
export function createShopBot(): Client {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMessageReactions,
    ],
    // Partials để reaction guard của giveaway vẫn chạy với tin chưa
    // nằm trong cache (sau restart) — handler tự fetch khi cần.
    partials: [Partials.Message, Partials.Reaction, Partials.User],
  });

  client.once(Events.ClientReady, (c) => {
    // Tên server lấy động từ guild thật — không hardcode tên shop trong code.
    const guilds = c.guilds.cache.map((g) => g.name).join(", ") || "(chưa vào server nào)";
    log("bot", `Đăng nhập thành công: ${c.user.tag} — server: ${guilds}`);
    startOrderPoller(c);
    startRecruitmentPoller(c);
    startFeedbackPoller(c);
    startPricePostPoller(c);
    startStickyPoster(c);
    startLeaderboardPoller(c);
    startWarrantyPoller(c);
    startStaffOrderPoller(c);
    // Board Flash Sale: đăng/sửa/xoá board bằng token bot BÁN
    // HÀNG (trước đây chạy ở bot ticket — sai vai, Tín bắt lỗi
    // 23:33 EST 2026-12-05).
    startFlashBoardPoller(c);
    // BEST-EFFORT: cấp quyền guild cho 2 role staff dùng /taodon +
    // /staff (lệnh ẩn default_member_permissions "0") — fail-soft,
    // lỗi chỉ log, không chặn bot (xem staff-command.ts).
    void applyStaffCommandPermissions(c);
    startGiveawayPoller(c);
    startArPendingSweep(c);
    startWebHeartbeat(c, "shop", "bot");
  });

  attachClientDiagnostics(client, "bot");

  client.on(Events.InteractionCreate, async (interaction) => {
    // Lớp dispatch ngoài cùng: log MỌI lệnh được gọi (journal trước
    // đây im lặng hoàn toàn nên không truy vết được), lệnh chưa có
    // handler -> trả lời rõ ràng thay vì im lặng quá 3 giây khiến
    // Discord báo "Ứng dụng không phản hồi", lỗi lọt qua các handler
    // con -> bắt ở đây + trả lời lỗi mềm (bảo vệ nhiều lớp).
    try {
      if (interaction.isAutocomplete()) {
        if (interaction.commandName === "reaction") {
          await handleReactionAutocomplete(interaction);
          return;
        }
        const handled = await handleShopInteraction(interaction);
        if (!handled) {
          await interaction.respond([]).catch(() => {});
        }
        return;
      }
      if (interaction.isChatInputCommand()) {
        log("bot", `Nhận lệnh /${interaction.commandName} từ ${interaction.user.tag}`);
        if (interaction.commandName === "ping") {
          await handlePing(interaction);
          return;
        }
        if (interaction.commandName === "admin") {
          await handleAdminCommand(interaction);
          return;
        }
        if (interaction.commandName === "user") {
          await handleUserCommand(interaction);
          return;
        }
        if (interaction.commandName === "staff") {
          await handleStaffCommand(interaction);
          return;
        }
        if (interaction.commandName === "giveaway") {
          await handleGiveawayInteraction(interaction);
          return;
        }
        if (interaction.commandName === "reaction") {
          await handleReactionSlash(interaction);
          return;
        }
        if (interaction.commandName === "feedback") {
          await handleFeedbackCommand(interaction);
          return;
        }
        const handled = await handleShopInteraction(interaction);
        if (!handled) {
          warn("bot", `Lệnh /${interaction.commandName} chưa có handler — đã trả lời chờ dựng`);
          await replyCommandNotReady(
            interaction,
            "bot",
            "Hiện bot mới đang chạy: /huydon, /user, /ping, /giveaway, /reaction, /feedback (và /admin, /taodon, /staff cho quản trị/nhân viên).",
          );
        }
        return;
      }
      if (interaction.isModalSubmit()) {
        if (interaction.customId === FEEDBACK_MODAL_ID) {
          await handleFeedbackModalSubmit(interaction);
          return;
        }
        warn("bot", `Modal không rõ nguồn (customId=${interaction.customId}) — bỏ qua`);
        return;
      }
      if (interaction.isButton() || interaction.isStringSelectMenu()) {
        // Nút mua trên board Flash Sale (flash:buy:<id>) -> mở
        // ticket Mua hàng chọn sẵn sản phẩm; handler tự trả false
        // cho mọi customId khác.
        if (interaction.isButton() && (await handleFlashBoardButton(interaction))) return;
        const handledFb = await handleFeedbackComponent(interaction);
        if (handledFb) return;
        if (interaction.isStringSelectMenu()) {
          const handledAr = await handleArSelectInteraction(interaction);
          if (handledAr) return;
        }
        const handled = await handleShopInteraction(interaction);
        if (!handled) {
          warn("bot", `Component không rõ nguồn (customId=${interaction.customId}) — bỏ qua`);
        }
      }
    } catch (err) {
      error("bot", "InteractionCreate lỗi ngoài dự kiến", err);
      if (interaction.isChatInputCommand() || interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) {
        await replyEphemeralSafe(interaction, "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.", "bot");
      }
    }
  });

  // Pipeline messageCreate: prefix reaction GIF họ "p" TRƯỚC (đúng
  // thứ tự bản cũ: reaction -> giveaway) -> prefix giveaway ->
  // autoresponder (tin @mention bot thuộc Chat AI nên engine tự bỏ
  // qua) -> Chat AI Ở CUỐI (chỉ phản ứng khi bị @mention; tin của
  // chính bot không bao giờ tự kích hoạt).
  client.on(Events.MessageCreate, async (message) => {
    try {
      if (client.user && message.author.id === client.user.id) return;
      // Thu thập trường tuỳ chỉnh sau thanh toán (Tín lệnh
      // 2026-12-03 19:37): tin của ĐÚNG khách trong ĐÚNG kênh
      // bot đã ping hỏi (ticket của đơn hoặc DM) thuộc về luồng
      // này — xử lý TRƯỚC mọi handler khác (kể cả ở DM, nơi các
      // handler còn lại không chạy). Không khớp đơn chờ nào thì
      // trả false và pipeline chạy như cũ.
      if (prisma && (await handleOrderInfoMessage(prisma, toInfoInbound(message)).catch(() => false))) return;
      if (!message.guild) return;
      // Sticky: ghim lại tin sticky ở đáy kênh trước mọi handler khác
      // (fail-soft bên trong, không chặn/nuốt tin của các luồng sau).
      await handleStickyMessage(client, message);
      const consumedReaction = await handleReactionPrefixMessage(message);
      if (consumedReaction) return;
      const consumed = await handleGiveawayPrefixMessage(message);
      if (consumed) return;
      await handleAutoresponderMessage(client, message);
      await handleChatAiMessage(client, message);
    } catch (err) {
      error("bot", "MessageCreate pipeline lỗi ngoài dự kiến", err);
    }
  });

  // Reaction guard giveaway: người bị ban / thiếu role bắt buộc bị
  // gỡ reaction tham gia ngay khi thả.
  client.on(Events.MessageReactionAdd, async (reaction, user) => {
    try {
      if (reaction.partial) await reaction.fetch().catch(() => {});
      await handleGiveawayReactionAdd(reaction, user);
    } catch (err) {
      warn("bot", `MessageReactionAdd lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  return client;
}
