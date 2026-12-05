/** PROBE CHỈ ĐỌC: kiểm tra lại token sau lượt join hỏng — còn sống
 *  không (GET @me) + slot còn trống không + có slot nào đã lọt vào
 *  guild đích không (GET subscription-slots). KHÔNG join, KHÔNG áp
 *  boost. Token chỉ đọc từ file đối số, không in ra.
 *    npx tsx .boost-run-once/probe-liveness.ts .boost-run-once/tokens.txt
 */
import { readFileSync } from "node:fs";
import { BoostApiError, createBoostDiscordClient } from "./boost-discord";

const GUILD_ID = "1505404647924564091";
const client = createBoostDiscordClient();

async function main(): Promise<void> {
  const file = process.argv[2];
  if (!file) {
    console.log("USAGE: tsx probe-liveness.ts <file-token>");
    process.exitCode = 2;
    return;
  }
  const tokens: string[] = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    const i = s.indexOf(":");
    tokens.push(i > 20 ? s.slice(0, i).trim() : s);
  }
  console.log(`PROBE tokens=${tokens.length}`);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    try {
      const me = await client.me(t, null);
      const slots = await client.slots(t, null);
      const free = slots.filter((s) => !s.usedGuildId).length;
      const inGuild = slots.filter((s) => s.usedGuildId === GUILD_ID).length;
      console.log(`TOKEN ${i + 1}: alive=yes premium_type=${me.premiumType} slots=${slots.length} free=${free} in_target_guild=${inGuild}`);
    } catch (e) {
      if (e instanceof BoostApiError) {
        console.log(`TOKEN ${i + 1}: alive=no kind=${e.kind} http=${e.status}${e.code !== undefined ? ` code=${e.code}` : ""}`);
      } else {
        console.log(`TOKEN ${i + 1}: alive=unknown err=${(e instanceof Error ? e.message : String(e)).slice(0, 120)}`);
      }
    }
  }
}

main().catch((e) => {
  console.log(`FATAL ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
  process.exitCode = 1;
});
