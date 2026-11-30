import { Client, Events, GatewayIntentBits } from "discord.js";
import { log } from "../lib/logger";
import { buildPingCommand, handlePing } from "../lib/ping";

export const SHOP_COMMANDS = [buildPingCommand("ping", "Kiểm tra bot Puni Store còn sống")];

/** Tạo client bot bán hàng. Handler đợt 1: /ping. Các module bán hàng sẽ gắn thêm ở đợt sau. */
export function createShopBot(): Client {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });

  client.once(Events.ClientReady, (c) => {
    // Tên server lấy động từ guild thật — không hardcode tên shop trong code.
    const guilds = c.guilds.cache.map((g) => g.name).join(", ") || "(chưa vào server nào)";
    log("bot", `Đăng nhập thành công: ${c.user.tag} — server: ${guilds}`);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    if (interaction.commandName === "ping") {
      await handlePing(interaction);
    }
  });

  return client;
}
