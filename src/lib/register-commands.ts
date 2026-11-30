import { REST, Routes, type SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from "discord.js";
import { log, warn } from "./logger";

/** Đăng ký slash commands cho một app Discord. guildId có -> đăng ký theo guild (tức thì), không -> global. */
export async function registerCommands(opts: {
  token: string;
  clientId: string | null;
  guildId: string | null;
  commands: (SlashCommandBuilder | SlashCommandOptionsOnlyBuilder)[];
  scope: string;
}): Promise<boolean> {
  if (!opts.clientId) {
    warn(opts.scope, "Thiếu CLIENT_ID trong .env — bỏ qua đăng ký slash command (bot vẫn đăng nhập được, lệnh sẽ chưa hiện)");
    return false;
  }
  const rest = new REST({ version: "10" }).setToken(opts.token);
  const body: unknown[] = opts.commands.map((c) => c.toJSON());
  if (opts.guildId) {
    await rest.put(Routes.applicationGuildCommands(opts.clientId, opts.guildId), { body });
    log(opts.scope, `Đã đăng ký ${body.length} lệnh cho guild ${opts.guildId}`);
  } else {
    // App có Activities sẽ có sẵn 1 lệnh Entry Point (type 4) do Discord quản lý.
    // PUT bulk không được phép xoá nó -> phải giữ lại trong body, nếu không Discord trả lỗi
    // "You cannot remove this app's Entry Point command in a bulk update operation".
    try {
      const existing = (await rest.get(Routes.applicationCommands(opts.clientId))) as Array<Record<string, unknown>>;
      for (const cmd of existing) {
        if (cmd.type === 4) {
          const { id, application_id, version, guild_id, ...keep } = cmd;
          void id; void application_id; void version; void guild_id;
          body.push(keep);
          log(opts.scope, `Giữ lại lệnh Entry Point "${String(cmd.name)}" của app khi đăng ký bulk`);
        }
      }
    } catch (err) {
      warn(opts.scope, `Không đọc được lệnh hiện có để giữ Entry Point (vẫn thử đăng ký tiếp): ${err instanceof Error ? err.message : String(err)}`);
    }
    await rest.put(Routes.applicationCommands(opts.clientId), { body });
    log(opts.scope, `Đã đăng ký ${opts.commands.length} lệnh global`);
  }
  return true;
}
