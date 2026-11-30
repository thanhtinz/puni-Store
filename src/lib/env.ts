// Nạp .env thủ công (không thêm dependency dotenv) — chạy trước mọi module khác
// ở các entry point. File .env nằm ở thư mục gốc repo.
import * as fs from "fs";
import * as path from "path";

let loaded = false;

export function loadDotEnv(): void {
  if (loaded) return;
  loaded = true;
  const envPath = path.resolve(__dirname, "../../.env");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq <= 0) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

export interface AppConfig {
  nodeEnv: string;
  databaseUrl: string | null;
  appEncKey: string | null;
  shopBotToken: string | null;
  shopClientId: string | null;
  ticketBotToken: string | null;
  ticketClientId: string | null;
  guildId: string | null;
  boostWorkerEnabled: boolean;
  webBridgeUrl: string;
  botBridgeSecret: string | null;
}

function clean(v: string | undefined): string | null {
  const t = (v ?? "").trim();
  return t ? t : null;
}

export function getConfig(): AppConfig {
  loadDotEnv();
  return {
    nodeEnv: process.env.NODE_ENV ?? "development",
    databaseUrl: clean(process.env.DATABASE_URL),
    appEncKey: clean(process.env.APP_ENC_KEY),
    shopBotToken: clean(process.env.DISCORD_BOT_TOKEN),
    shopClientId: clean(process.env.DISCORD_CLIENT_ID),
    ticketBotToken: clean(process.env.TICKET_BOT_TOKEN),
    ticketClientId: clean(process.env.TICKET_CLIENT_ID),
    guildId: clean(process.env.DISCORD_GUILD_ID),
    boostWorkerEnabled: (process.env.BOOST_WORKER_ENABLED ?? "").trim().toLowerCase() === "true",
    webBridgeUrl: (clean(process.env.WEB_BRIDGE_URL) ?? "https://store.puni.bot").replace(/\/+$/, ""),
    botBridgeSecret: clean(process.env.BOT_BRIDGE_SECRET),
  };
}

/** APP_ENC_KEY hợp lệ = 32 byte dạng hex (64 ký tự) hoặc base64. Trả Buffer hoặc null. */
export function getEncKey(): Buffer | null {
  const raw = clean(process.env.APP_ENC_KEY);
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  try {
    const b = Buffer.from(raw, "base64");
    return b.length === 32 ? b : null;
  } catch {
    return null;
  }
}
