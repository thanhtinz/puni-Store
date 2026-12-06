// Entry point bot ticket Puni Store: `npm run bot:ticket`
// Bot ticket là app Discord RIÊNG (token riêng ở TICKET_BOT_TOKEN), process riêng —
// không dùng chung token với bot bán hàng. Thiếu token -> báo rõ và thoát 0.
import "../lib/tz";
import { Client, Events, GatewayIntentBits } from "discord.js";
import { getConfig } from "../lib/env";
import { error, log, warn } from "../lib/logger";
import { attachClientDiagnostics, replyCommandNotReady, replyEphemeralSafe } from "../lib/interaction";
import { buildPingCommand, handlePing } from "../lib/ping";
import { registerCommands } from "../lib/register-commands";
import {
  buildTicketPanelCommand,
  handleTicketButton,
  handleTicketPanelCommand,
  startTicketPrioritySweeper,
} from "../lib/ticket";
import { startPaymentNoticePoller } from "../lib/payment-notice";
import { parseFlashBuyCustomId } from "../lib/flash-board-core";
import { isTicketAiButtonId } from "../lib/ticket-core";
import { buildAiFaqCommand, handleAiFaqCommand, handleTicketAiButton, handleTicketAiChannelMessage } from "../lib/ticket-ai";
import { startWebHeartbeat } from "../lib/web-bridge";

const TICKET_COMMANDS = [
  buildPingCommand("ping", "Kiểm tra bot ticket Puni Store còn sống"),
  buildTicketPanelCommand(),
  buildAiFaqCommand(),
];

async function main(): Promise<void> {
  const cfg = getConfig();

  if (!cfg.ticketBotToken) {
    log("ticket", "TICKET_BOT_TOKEN chưa cấu hình trong .env — bot ticket chưa chạy. Điền token của app ticket riêng vào .env rồi chạy lại.");
    return;
  }
  if (!cfg.databaseUrl) {
    warn("ticket", "DATABASE_URL chưa cấu hình — bot ticket vẫn đăng nhập và trả lời /ping, nhưng mở/đóng ticket cần DB.");
  }

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });

  client.once(Events.ClientReady, (c) => {
    log("ticket", `Đăng nhập thành công: ${c.user.tag}`);
    startWebHeartbeat(c, "ticket", "ticket");
    // Hàng đợi ticket ưu tiên theo rank khách: quét sắp lại vị trí
    // kênh trong category mỗi 5 phút (chỉ gọi API khi thứ tự đổi).
    startTicketPrioritySweeper(c);
    // Hàng đợi hướng dẫn thanh toán (PaymentNoticeJob): đơn
    // staff/admin tạo xong -> đăng cách trả tiền vào ticket Mua
    // hàng đang mở của khách (chỉ bot ticket có quyền trong kênh
    // panel), không có ticket thì DM cho khách.
    startPaymentNoticePoller(c);
    // Board Flash Sale KHÔNG còn chạy ở bot ticket (Tín bắt lỗi
    // 23:33 EST 2026-12-05: board bán hàng phải do bot BÁN HÀNG
    // đăng) — poller + handler nút board đã chuyển sang tiến
    // trình bot bán hàng (src/bot/client.ts).
  });

  attachClientDiagnostics(client, "ticket");

  client.on(Events.InteractionCreate, async (interaction) => {
    // Log mọi lệnh/nút + thứ chưa có handler phải nhận câu trả lời rõ
    // ràng, không im lặng (dispatch đã cứng hoá — bài học 2026-11-30).
    try {
      if (interaction.isChatInputCommand()) {
        log("ticket", `Nhận lệnh /${interaction.commandName} từ ${interaction.user.tag}`);
        if (interaction.commandName === "ping") {
          await handlePing(interaction);
          return;
        }
        if (interaction.commandName === "ticketpanel") {
          await handleTicketPanelCommand(interaction);
          return;
        }
        if (interaction.commandName === "aifaq") {
          await handleAiFaqCommand(interaction);
          return;
        }
        warn("ticket", `Lệnh /${interaction.commandName} chưa có handler — đã trả lời chờ dựng`);
        await replyCommandNotReady(
          interaction,
          "ticket",
          "Hiện bot ticket đang chạy: panel Ticket hỗ trợ (nút trong kênh ticket), /ticketpanel cho admin và /ping.",
        );
        return;
      }
      if (interaction.isButton()) {
        log("ticket", `Nhận nút ${interaction.customId} từ ${interaction.user.tag}`);
        if (parseFlashBuyCustomId(interaction.customId) != null) {
          // Nút trên board Flash Sale — do BOT BÁN HÀNG (bot đăng
          // board) xử lý mở ticket; bot ticket bỏ qua lặng lẽ,
          // tránh 2 tiến trình cùng giành mở ticket 1 lần bấm.
          return;
        }
        if (isTicketAiButtonId(interaction.customId)) {
          await handleTicketAiButton(interaction);
          return;
        }
        const handled = await handleTicketButton(interaction);
        if (!handled) {
          warn("ticket", `Nút không rõ nguồn (customId=${interaction.customId}) — bỏ qua`);
        }
      }
    } catch (err) {
      error("ticket", "InteractionCreate lỗi ngoài dự kiến", err);
      if (interaction.isChatInputCommand() || interaction.isButton()) {
        await replyEphemeralSafe(interaction, "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.", "ticket");
      }
    }
  });

  // Đợt C: phân loại thụ động tin khách trong kênh ticket (intent/
  // sentiment/spam) — không key thì im lặng, spam chỉ gắn cờ cảnh báo.
  client.on(Events.MessageCreate, async (message) => {
    await handleTicketAiChannelMessage(message);
  });

  try {
    await registerCommands({
      token: cfg.ticketBotToken,
      clientId: cfg.ticketClientId,
      guildId: cfg.guildId,
      commands: TICKET_COMMANDS,
      scope: "ticket",
    });
    await client.login(cfg.ticketBotToken);
  } catch (err) {
    error("ticket", "Đăng nhập Discord thất bại — kiểm tra TICKET_BOT_TOKEN trong .env", err);
    process.exitCode = 1;
    client.destroy();
  }
}

void main();
