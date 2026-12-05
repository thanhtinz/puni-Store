/** PROBE CHỈ ĐỌC: kiểm cấu hình captcha của tool boost cũ trong
 *  settings production (công tắc + có key NoneCap không + số dư
 *  credit NoneCap). KHÔNG in key ra. Chạy trên VPS từ /opt/smmv2:
 *    npx tsx .boost-run-once/probe-captcha.ts
 */
import fs from "node:fs";
import path from "node:path";

// Nạp .env TRƯỚC khi import src/lib/* (mẫu của scripts/seed-*.ts).
const envPath = path.resolve(process.cwd(), ".env");
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const mm = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (!mm) continue;
  let v = mm[2];
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (process.env[mm[1]] === undefined) process.env[mm[1]] = v;
}

async function main(): Promise<void> {
  const { getSettings } = await import("../../src/lib/settings");
  const { checkNoneCapBalance } = await import("./boost-captcha");
  const s = await getSettings();
  const enabled = s.boost_captcha_enabled === "1";
  const key = (s.boost_captcha_nonecap_api_key || "").trim();
  console.log(`captcha_enabled=${enabled} key_present=${key.length > 0}`);
  if (key) {
    const bal = await checkNoneCapBalance(key);
    console.log(bal.ok ? `nonecap_balance=${bal.balance}` : `nonecap_balance_error=${bal.message.slice(0, 160)}`);
  }
}

main().catch((e) => {
  console.log(`FATAL ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
  process.exitCode = 1;
});
