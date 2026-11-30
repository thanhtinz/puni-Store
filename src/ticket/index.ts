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
import { startWebHeartbeat } from "../lib/web-bridge";

const TICKET_COMMANDS = [buildPingCommand("ping", "Kiểm tra bot ticket Puni Store còn sống")];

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
  });

  attachClientDiagnostics(client, "ticket");

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    // Log mọi lệnh + lệnh chưa có handler (vd /ticket của hệ cũ còn
    // sót đăng ký) phải nhận câu trả lời rõ ràng, không im lặng.
    try {
      log("ticket", `Nhận lệnh /${interaction.commandName} từ ${interaction.user.tag}`);
      if (interaction.commandName === "ping") {
        await handlePing(interaction);
        return;
      }
      warn("ticket", `Lệnh /${interaction.commandName} chưa có handler — đã trả lời chờ dựng`);
      await replyCommandNotReady(
        interaction,
        "ticket",
        "Panel ticket sẽ mở lại ở đợt dựng ticket kế tiếp; hiện bot ticket mới có /ping để kiểm tra bot còn sống.",
      );
    } catch (err) {
      error("ticket", "InteractionCreate lỗi ngoài dự kiến", err);
      await replyEphemeralSafe(interaction, "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.", "ticket");
    }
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
