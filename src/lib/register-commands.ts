import { REST, Routes, SlashCommandBuilder } from "discord.js";
import { log, warn } from "./logger";

/** Đăng ký slash commands cho một app Discord. guildId có -> đăng ký theo guild (tức thì), không -> global. */
export async function registerCommands(opts: {
  token: string;
  clientId: string | null;
  guildId: string | null;
  commands: SlashCommandBuilder[];
  scope: string;
}): Promise<boolean> {
  if (!opts.clientId) {
    warn(opts.scope, "Thiếu CLIENT_ID trong .env — bỏ qua đăng ký slash command (bot vẫn đăng nhập được, lệnh sẽ chưa hiện)");
    return false;
  }
  const rest = new REST({ version: "10" }).setToken(opts.token);
  const body = opts.commands.map((c) => c.toJSON());
  if (opts.guildId) {
    await rest.put(Routes.applicationGuildCommands(opts.clientId, opts.guildId), { body });
    log(opts.scope, `Đã đăng ký ${body.length} lệnh cho guild ${opts.guildId}`);
  } else {
    await rest.put(Routes.applicationCommands(opts.clientId), { body });
    log(opts.scope, `Đã đăng ký ${body.length} lệnh global`);
  }
  return true;
}
