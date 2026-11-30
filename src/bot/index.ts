// Entry point bot bán hàng Puni Store: `npm run bot`
// Nguyên tắc an toàn: thiếu token -> báo rõ và thoát 0 (không crash loop);
// token sai -> báo lỗi và thoát 1, KHÔNG tự đăng nhập lại vô hạn.
import "../lib/tz";
import { getConfig } from "../lib/env";
import { error, log, warn } from "../lib/logger";
import { registerCommands } from "../lib/register-commands";
import { createShopBot, SHOP_COMMANDS } from "./client";

async function main(): Promise<void> {
  const cfg = getConfig();

  if (!cfg.shopBotToken) {
    log("bot", "DISCORD_BOT_TOKEN chưa cấu hình trong .env — bot bán hàng chưa chạy. Điền token của app Puni Store vào .env rồi chạy lại.");
    return;
  }
  if (!cfg.databaseUrl) {
    warn("bot", "DATABASE_URL chưa cấu hình — bot vẫn đăng nhập và trả lời /ping, nhưng các tính năng cần DB sẽ báo lỗi khi dùng.");
  }

  const client = createShopBot();

  try {
    await registerCommands({
      token: cfg.shopBotToken,
      clientId: cfg.shopClientId,
      guildId: cfg.guildId,
      commands: SHOP_COMMANDS,
      scope: "bot",
    });
    await client.login(cfg.shopBotToken);
  } catch (err) {
    error("bot", "Đăng nhập Discord thất bại — kiểm tra DISCORD_BOT_TOKEN trong .env", err);
    process.exitCode = 1;
    client.destroy();
  }
}

void main();
