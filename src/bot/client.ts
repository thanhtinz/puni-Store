import { Client, Events, GatewayIntentBits } from "discord.js";
import { log } from "../lib/logger";
import { buildAdminCommand, handleAdminCommand } from "../lib/admin-command";
import { buildPingCommand, handlePing } from "../lib/ping";
import { buildShopCommands, handleShopInteraction, startOrderPoller } from "../lib/shop-commands";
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
    startWebHeartbeat(c, "shop", "bot");
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (interaction.isChatInputCommand() && interaction.commandName === "ping") {
      await handlePing(interaction);
      return;
    }
    if (interaction.isChatInputCommand() && interaction.commandName === "admin") {
      await handleAdminCommand(interaction);
      return;
    }
    if (
      interaction.isChatInputCommand() ||
      interaction.isButton() ||
      interaction.isStringSelectMenu()
    ) {
      await handleShopInteraction(interaction);
    }
  });

  return client;
}
