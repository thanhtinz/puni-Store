import { Client, Events, GatewayIntentBits } from "discord.js";
import { error, log, warn } from "../lib/logger";
import { buildAdminCommand, handleAdminCommand } from "../lib/admin-command";
import { attachClientDiagnostics, replyCommandNotReady, replyEphemeralSafe } from "../lib/interaction";
import { buildPingCommand, handlePing } from "../lib/ping";
import { buildShopCommands, handleShopInteraction, startOrderPoller } from "../lib/shop-commands";
import { handleStockInteraction, startStockPoller } from "../lib/stock-commands";
import { startWebHeartbeat } from "../lib/web-bridge";

export const SHOP_COMMANDS = [
  buildPingCommand("ping", "Kiểm tra bot Puni Store còn sống"),
  buildAdminCommand(),
  ...buildShopCommands(),
];

/** Tạo client bot bán hàng: /ping + mặt khách /shop, /orders (lib/shop-commands)
 *  + poller giao đơn đã thanh toán / huỷ đơn hết hạn. */
export function createShopBot(): Client {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });

  client.once(Events.ClientReady, (c) => {
    // Tên server lấy động từ guild thật — không hardcode tên shop trong code.
    const guilds = c.guilds.cache.map((g) => g.name).join(", ") || "(chưa vào server nào)";
    log("bot", `Đăng nhập thành công: ${c.user.tag} — server: ${guilds}`);
    startOrderPoller(c);
    startStockPoller(c);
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
        const handled = await handleShopInteraction(interaction);
        if (!handled) {
          warn("bot", `Lệnh /${interaction.commandName} chưa có handler — đã trả lời chờ dựng`);
          await replyCommandNotReady(
            interaction,
            "bot",
            "Hiện bot mới đang chạy: /shop, /orders, /taodon, /huydon, /ping (và /admin cho quản trị).",
          );
        }
        return;
      }
      if (interaction.isButton() || interaction.isStringSelectMenu()) {
        const handledStock = await handleStockInteraction(interaction);
        if (handledStock) return;
        const handled = await handleShopInteraction(interaction);
        if (!handled) {
          warn("bot", `Component không rõ nguồn (customId=${interaction.customId}) — bỏ qua`);
        }
      }
    } catch (err) {
      error("bot", "InteractionCreate lỗi ngoài dự kiến", err);
      if (interaction.isChatInputCommand() || interaction.isButton() || interaction.isStringSelectMenu()) {
        await replyEphemeralSafe(interaction, "❌ Có lỗi xảy ra, thử lại sau ít phút nhé.", "bot");
      }
    }
  });

  return client;
}
