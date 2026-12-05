import "./test-bootstrap";
/* Test tên server ĐỘNG cho lời bot (lib/discord-server-name.ts) —
 * lệnh Tín 2026-11-29 18:53: bot không còn tự xưng/nêu "BNT Shop"
 * (hay tên cứng nào khác); mọi tên trong chuỗi bot gửi ra lấy từ
 * TÊN SERVER Discord tại runtime qua MỘT helper dùng chung.
 *  1. Hằng dự phòng = tên server đã xác minh qua Discord API.
 *  2. Phân giải qua client: cache -> fetch; fetch xong vào cache.
 *  3. Mọi đường đều hỏng -> SERVER_NAME_FALLBACK.
 *  4. Quét source chống hồi quy: không còn "BNT Shop" trong chuỗi
 *     của bot + các lib dựng nội dung cho bot (trừ comment và tên
 *     miền bntshop.com/.local vốn giữ nguyên); bot/index.ts phải
 *     thật sự gọi serverNameFor; 2 lib builder không còn literal
 *     "Puni Store"/"BNT Shop" ngoài comment.
 * Chạy: npx tsx scripts/test-bot-server-name.ts (cần DB local cho
 * đường settings của helper; các ca chính dùng client giả). */
import { readFileSync, readdirSync } from "fs";
import { serverNameFor, SERVER_NAME_FALLBACK } from "../src/lib/discord-server-name";
import { prisma } from "../src/lib/db";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

function fakeClient(cacheEntries: [string, any][], fetchImpl: (id: string) => Promise<any>) {
  return {
    guilds: {
      cache: new Map(cacheEntries),
      fetch: fetchImpl,
    },
  } as any;
}

async function main() {
  /* 1. Hằng dự phòng */
  check("1a fallback = tên server đã xác minh 'Puni Store'", SERVER_NAME_FALLBACK === "Puni Store", SERVER_NAME_FALLBACK);

  /* 2. Phân giải qua client */
  const c1 = fakeClient([["g-cache", { name: "Server Một" }]], async () => { throw new Error("không được gọi fetch khi cache có"); });
  check("2a client cache -> tên server", (await serverNameFor("g-cache", c1)) === "Server Một");
  let fetchCount = 0;
  const c2 = fakeClient([], async () => { fetchCount++; return { name: "Server Hai" }; });
  const r1 = await serverNameFor("g-fetch", c2);
  const r2 = await serverNameFor("g-fetch", c2);
  check("2b client fetch -> tên server + lần 2 vào cache (fetch 1 lần)", r1 === "Server Hai" && r2 === "Server Hai" && fetchCount === 1, { r1, r2, fetchCount });

  /* 3. Mọi đường hỏng -> fallback (guild không tồn tại; REST bằng
   * token trong DB test cũng không ra tên) */
  const c3 = fakeClient([], async () => { throw new Error("discord sập"); });
  check("3a client hỏng + guild lạ -> fallback", (await serverNameFor("999999999999999999", c3)) === SERVER_NAME_FALLBACK);
  check("3b không client + guild lạ -> fallback", (await serverNameFor("999999999999999998", null)) === SERVER_NAME_FALLBACK);

  /* 4. Quét source chống hồi quy */
  const files: string[] = ["bot/index.ts", "bot/ticket-bot.ts", "bot/ticket-index.ts"];
  for (const f of readdirSync(new URL("../src/lib", import.meta.url))) {
    if (f.startsWith("discord-") && f.endsWith(".ts")) files.push(`src/lib/${f}`);
  }
  files.push(
    "src/lib/ticket-discord.ts",
    "src/lib/autoresponder.ts", "src/lib/invoice-success.ts", "src/lib/invoice-status.ts",
  );
  const isComment = (line: string) => {
    const t = line.trim();
    return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*");
  };
  // Tên miền giữ nguyên theo phạm vi nhiệm vụ — loại khỏi phép quét.
  const stripDomains = (line: string) => line.replace(/(discord\.)?bntshop\.(com|local)/gi, "");
  let badLines: string[] = [];
  for (const f of files) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    src.split("\n").forEach((line, i) => {
      if (isComment(line)) return;
      if (/bnt\s?shop/i.test(stripDomains(line))) badLines.push(`${f}:${i + 1}: ${line.trim().slice(0, 90)}`);
    });
  }
  check("4a không còn 'BNT Shop' trong chuỗi bot/lib (trừ comment + tên miền)", badLines.length === 0, badLines);

  const botSrc = readFileSync(new URL("../bot/index.ts", import.meta.url), "utf8");
  check("4b bot/index.ts thật sự gọi serverNameFor", botSrc.includes("serverNameFor("));
  check("4c bot/index.ts không còn mẫu site_name || \"BNT Shop\"", !botSrc.includes("|| \"BNT Shop\"") && !botSrc.includes("site_name ||"));

  for (const f of ["src/lib/invoice-success.ts", "src/lib/discord-order-embed.ts"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    const bad = src.split("\n").filter((l) => !isComment(l) && (l.includes("\"Puni Store\"") || l.includes("\"BNT Shop\"")));
    check(`4d ${f} không còn literal tên cứng ngoài comment`, bad.length === 0, bad);
  }

  console.log(`\n== test-bot-server-name: ${pass} PASS / ${fail} FAIL ==`);
  if (fail > 0) process.exit(1);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
