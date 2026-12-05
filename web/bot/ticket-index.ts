/**
 * BOT TICKET DISCORD — PROCESS RIÊNG (lệnh Tín 2026-11-29 00:32):
 * token bot riêng, service systemd bntshop-ticket-bot, KHÔNG gắn vào
 * process bot bán hàng Puni. Hai bot CHUNG database với Shop: toàn
 * bộ dữ liệu ticket ở các bảng DiscordTicket* (lib/tickets).
 *
 * Chưa cấu hình token (setting ticket_bot_token trống): process nằm
 * chờ an toàn — log rõ + poll settings mỗi 60 giây, KHÔNG crash-loop.
 * Công tắc vận hành ticket_bot_enabled (dashboard ticket → Vận hành
 * bot): tắt thì không đăng nhập / logout êm nếu đang online.
 */
import { setDefaultAutoSelectFamily } from "node:net";
setDefaultAutoSelectFamily(false); // VPS: IPv6 hỏng + Node 24 (bẫy đã biết)

import { readFileSync, existsSync } from "fs";
if (!process.env.DATABASE_URL && existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

import { getSettings, setSetting } from "../src/lib/settings";
import { ticketBotEnabled } from "../src/lib/ticket-ops";
import { startTicketBot } from "./ticket-bot";

let client: any = null;   // client Discord đang online (null = chưa đăng nhập)
let starting = false;     // chống đăng nhập chồng khi vòng poll chạy lại
let failedToken = "";     // token đã thử đăng nhập và thất bại — token đổi thì thử lại

async function boot() {
  const s = await getSettings();

  // Cổng công tắc vận hành (setting ticket_bot_enabled, trang Vận
  // hành bot của dashboard ticket): tắt = KHÔNG đăng nhập; đang
  // online mà bị tắt = logout êm; bật lại = tự đăng nhập. Mặc định
  // (chưa set) là BẬT — xem lib/ticket-ops.
  if (!ticketBotEnabled(s)) {
    if (client) {
      const c = client;
      client = null;
      failedToken = "";
      await c.destroy().catch(() => {});
      console.log("[ticket-bot] Đã đăng xuất theo công tắc vận hành (ticket_bot_enabled=0). Bật lại tại Dashboard Ticket → Vận hành bot để bot tự đăng nhập.");
    } else {
      console.log("[ticket-bot] Đang tắt theo công tắc vận hành (ticket_bot_enabled=0) — không đăng nhập, kiểm tra lại mỗi 60 giây.");
    }
    return;
  }

  const token = (s.ticket_bot_token || "").trim();
  if (!token) {
    console.log("[ticket-bot] Chưa cấu hình token bot ticket (setting ticket_bot_token) — nằm chờ, kiểm tra lại mỗi 60 giây. Dán token tại Dashboard Ticket → Vận hành bot.");
    return;
  }
  if (client || starting) return;
  if (failedToken === token) return; // token này đã hỏng — chờ token mới, tránh thử lại vô hạn
  starting = true;
  try {
    client = await startTicketBot(token, async (status) => {
      await setSetting("ticket_bot_status_json", JSON.stringify(status)).catch(() => {});
    });
  } catch (e) {
    failedToken = token;
    console.error("[ticket-bot] Đăng nhập thất bại (token sai/hết hạn?) — dán token mới tại Dashboard Ticket → Vận hành bot để thử lại.", e);
  } finally {
    starting = false;
  }
}

async function main() {
  await boot().catch((e) => console.error("[ticket-bot] boot", e));
  setInterval(() => { void boot().catch((e) => console.error("[ticket-bot] boot poll", e)); }, 60000);
}

void main();
