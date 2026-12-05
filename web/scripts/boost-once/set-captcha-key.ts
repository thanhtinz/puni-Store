/** GHI KEY NONECAP VÀO SETTINGS PRODUCTION (một lần, chạy tay trên
 *  VPS từ /opt/smmv2): key đọc từ STDIN (không qua argv/file/log),
 *  ghi qua setSetting của app → tự mã hoá enc: vì khoá chứa
 *  "api_key" (isSecretSettingKey). Bật boost_captcha_enabled = "1".
 *  Sau khi ghi: đọc lại settings (chỉ báo key_present + độ dài),
 *  kiểm số dư NoneCap bằng chính key vừa lưu. KHÔNG in key ra.
 *    cat key | npx tsx .boost-run-once/set-captcha-key.ts
 */
import fs from "node:fs";
import path from "node:path";

const envPath = path.resolve(process.cwd(), ".env");
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const mm = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (!mm) continue;
  let v = mm[2];
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (process.env[mm[1]] === undefined) process.env[mm[1]] = v;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8").trim();
}

async function main(): Promise<void> {
  const key = await readStdin();
  if (!key) {
    console.log("NO_KEY_ON_STDIN");
    process.exitCode = 2;
    return;
  }
  const { getSettings, setSetting } = await import("../../src/lib/settings");
  const { checkNoneCapBalance } = await import("./boost-captcha");
  await setSetting("boost_captcha_nonecap_api_key", key);
  await setSetting("boost_captcha_enabled", "1");
  const s = await getSettings();
  const saved = (s.boost_captcha_nonecap_api_key || "").trim();
  console.log(`saved_key_present=${saved.length > 0} saved_key_len=${saved.length} enabled=${s.boost_captcha_enabled === "1"}`);
  const bal = await checkNoneCapBalance(saved);
  console.log(bal.ok ? `nonecap_balance=${bal.balance}` : `nonecap_balance_error=${bal.message.slice(0, 160)}`);
}

main().catch((e) => {
  console.log(`FATAL ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
  process.exitCode = 1;
});
