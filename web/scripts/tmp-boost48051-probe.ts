/**
 * THĂM DÒ (CHỈ ĐỌC) cho việc boost từ file order-48051.txt — chạy trên VPS:
 *   cd /opt/smmv2 && FILE_HASHES='["...","..."]' npx tsx scripts/tmp-boost48051-probe.ts
 * KHÔNG ghi DB, KHÔNG tạo boost, KHÔNG in token/key ở bất kỳ dạng nào.
 */
import fs from "fs";
import path from "path";
import { createHash } from "node:crypto";

const envPath = path.resolve(process.cwd(), ".env");
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const mm = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (!mm) continue;
  let v = mm[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (process.env[mm[1]] === undefined) process.env[mm[1]] = v;
}
const dbUrl = process.env.DATABASE_URL || "";
let dbName = "?";
try { dbName = new URL(dbUrl).pathname.replace(/^\//, ""); } catch { /* keep ? */ }
console.log("DB đích:", dbName);
if (dbName !== "smmv2") { console.error("Không phải production — DỪNG."); process.exit(1); }

const fileHashes: string[] = JSON.parse(process.env.FILE_HASHES || "[]");
console.log("Số hash token từ file:", fileHashes.length);

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { decryptSecret } = await import("../src/lib/secret-box");
  const { getVeyraBalance, VEYRA_API_BASE, VEYRA_SETTING_KEY } = await import("../src/lib/veyra-boost");
  const { getSettings } = await import("../src/lib/settings");
  const { vaultCounts, vaultOrderAvailability } = await import("../src/lib/veyra-vault");

  // 1) Đơn Veyra 48051 có trong sổ local không? Token có khớp file không?
  const rec = await prisma.veyraTokenOrder.findFirst({ where: { number: 48051 } });
  if (!rec) {
    console.log("LOCAL_ORDER_48051: không có bản ghi VeyraTokenOrder số 48051");
  } else {
    let storedHashes: string[] = [];
    try {
      const arr = JSON.parse(decryptSecret(rec.tokensEnc) || "[]");
      if (Array.isArray(arr)) storedHashes = arr.map((t) => createHash("sha256").update(String(t).trim(), "utf8").digest("hex"));
    } catch { /* ignore */ }
    const match = fileHashes.filter((h) => storedHashes.includes(h)).length;
    console.log(`LOCAL_ORDER_48051: có — product=${rec.product} quantity=${rec.quantity} unitPriceEur=${rec.unitPriceEur} totalEur=${rec.totalEur} createdBy=${rec.createdBy} createdAt=${rec.createdAt.toISOString()} | token khớp file: ${match}/${fileHashes.length} (tổng token trong bản ghi: ${storedHashes.length})`);
  }

  // 2) Kho token: dòng nào đã mang hash của file / orderRef 48051?
  const inVault = await prisma.vaultToken.findMany({
    where: { tokenHash: { in: fileHashes } },
    select: { source: true, orderRef: true, product: true, status: true },
  });
  console.log(`VAULT_FILE_TOKENS: ${inVault.length}/${fileHashes.length} token của file đã có trong kho`, JSON.stringify(inVault));
  const vc = await vaultCounts();
  console.log("VAULT_COUNTS:", JSON.stringify(vc));
  const avail = await vaultOrderAvailability();
  console.log("VAULT_ORDER_AVAILABILITY:", JSON.stringify(avail));

  // 3) Số dư Veyra (đọc qua driver chính thức)
  try {
    const bal = await getVeyraBalance();
    console.log(`VEYRA_BALANCE: ${bal.balance} ${bal.currency}`);
  } catch (e) {
    console.log("VEYRA_BALANCE: LỖI", (e as Error).message);
  }

  // 4) Thử endpoint đọc đơn (không có trong tài liệu chính thức — chỉ thăm dò, chỉ in số/không in token)
  const settings = await getSettings();
  const apiKey = String(settings[VEYRA_SETTING_KEY] || "").trim();
  if (apiKey) {
    for (const p of ["/orders/48051", "/orders?limit=5", "/orders/48051/tokens"]) {
      try {
        const res = await fetch(`${VEYRA_API_BASE}${p}`, { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } });
        let summary = "";
        try {
          const j = (await res.json()) as Record<string, unknown>;
          const strip = (o: unknown): unknown => {
            if (Array.isArray(o)) return { __array_len: o.length, first: o.length ? strip(o[0]) : null };
            if (o && typeof o === "object") {
              const out: Record<string, unknown> = {};
              for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
                if (/token/i.test(k)) out[k] = Array.isArray(v) ? `[${v.length} tokens — ẩn]` : "[ẩn]";
                else if (v && typeof v === "object") out[k] = strip(v);
                else out[k] = v;
              }
              return out;
            }
            return o;
          };
          summary = JSON.stringify(strip(j)).slice(0, 600);
        } catch { summary = "(không đọc được JSON)"; }
        console.log(`VEYRA_GET ${p} -> HTTP ${res.status} ${summary}`);
      } catch (e) {
        console.log(`VEYRA_GET ${p} -> LỖI MẠNG`, (e as Error).message);
      }
    }
  } else {
    console.log("VEYRA_GET: chưa có API key trong Setting");
  }

  // 5) Server đích TRƯỚC khi boost: số boost + level qua Discord API (chỉ đọc)
  const botToken = String(settings["discord_bot_token"] || "").trim();
  if (!botToken) {
    console.log("DISCORD_GUILD_BEFORE: không có discord_bot_token trong Setting. Các key chứa 'token':", Object.keys(settings).filter((k) => /token/i.test(k)).join(", "));
  } else {
    const res = await fetch("https://discord.com/api/v10/guilds/1505404647924564091", { headers: { Authorization: `Bot ${botToken}` } });
    if (!res.ok) {
      console.log(`DISCORD_GUILD_BEFORE: HTTP ${res.status}`);
    } else {
      const g = (await res.json()) as Record<string, unknown>;
      console.log(`DISCORD_GUILD_BEFORE: name=${String(g.name)} premium_subscription_count=${String(g.premium_subscription_count)} premium_tier=${String(g.premium_tier)}`);
    }
  }

  await prisma.$disconnect();
}

main().catch((e) => { console.error("PROBE LỖI:", (e as Error).message); process.exit(1); });
